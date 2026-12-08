import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { agentLabel, isSafeAgentName, listAgentDefs } from './agents';
import { ChatEntry, ChatReader } from './chat';
import { HookEventReader, OfficeDecision, writeDecision } from './hooks';
import { findProjectDirs, locateSessionFile, mtimeMs } from './paths';
import { short, tabMatchesTitle } from './toolInfo';
import { dayKey, SessionTracker } from './transcript';
import { AgentView, emptyStats, HookEvent, PendingApproval, UsageStats } from './types';

/** Usage per day and session, kept across restarts for the daily report. */
const STATS_KEY = 'pixelOffice.dailyStats';
const STATS_DAYS = 14;
export interface SessionDay extends UsageStats {
  name: string;
  folder: string;
}
type DailyStore = Record<string, Record<string, SessionDay>>;
export interface DayReport {
  day: string;
  /** Days that have a report, newest first. */
  days: string[];
  total: UsageStats;
  sessions: SessionDay[];
}

export const PALETTE_COUNT = 8;

export interface ChatUpdate {
  id: string;
  entries: ChatEntry[];
  /** Replace the window's lines instead of adding to them. */
  reset: boolean;
  /** The agent is gone. */
  gone?: boolean;
}
const STATE_KEY = 'pixelOffice.agents';
const POLL_MS = 400;
/** When adopting an existing transcript, only its tail is needed to know the current state. */
const ADOPT_TAIL_BYTES = 2 * 1024 * 1024;
/** External sessions are picked up only if written to this recently. */
const EXTERNAL_FRESH_MS = 2 * 60_000;
/** A session that ended is not picked up again unless it is written to after this grace period. */
const ENDED_GRACE_MS = 15_000;

/** A Claude Code chat tab (the extension's editor panel; its view type may carry a prefix). */
function isClaudeTab(tab: vscode.Tab): boolean {
  return tab.input instanceof vscode.TabInputWebview && tab.input.viewType.endsWith('claudeVSCodePanel');
}

interface Agent {
  id: string;
  name: string;
  agentType?: string;
  palette: number;
  cwd: string;
  sessionId: string;
  external: boolean;
  terminal?: vscode.Terminal;
  createdAt: number;
  tracker: SessionTracker;
  /** A permission request waiting for an answer from the office. */
  approval?: PendingApproval;
}

interface SavedAgent {
  id: string;
  name: string;
  agentType?: string;
  palette: number;
  cwd: string;
  sessionId: string;
  terminalName: string;
  createdAt: number;
}

export interface LaunchOptions {
  name: string;
  palette: number;
  folder: string;
  /** A custom agent from .claude/agents, passed as --agent. */
  agent?: string;
}

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function cfg() {
  return vscode.workspace.getConfiguration('pixelOffice');
}

/** Open (or reveal) a session in the Claude Code extension's chat, optionally with a message ready to send. */
function openClaudeChat(sessionId: string, prompt?: string): Thenable<boolean> {
  const query = 'session=' + encodeURIComponent(sessionId) + (prompt ? '&prompt=' + encodeURIComponent(prompt) : '');
  return vscode.env.openExternal(vscode.Uri.from({ scheme: vscode.env.uriScheme, authority: 'anthropic.claude-code', path: '/open', query }));
}

/** How the user can reach an agent: its terminal, its chat tab, or not at all from here. */
function channelOf(a: { terminal?: vscode.Terminal; external: boolean; tracker: SessionTracker }): 'terminal' | 'chat' | 'none' {
  if (a.terminal) return 'terminal';
  return a.external && a.tracker.entrypoint === 'claude-vscode' ? 'chat' : 'none';
}

export class AgentManager implements vscode.Disposable {
  private agents = new Map<string, Agent>();
  private readonly hookReader = new HookEventReader();
  private readonly changeEmitter = new vscode.EventEmitter<AgentView[]>();
  readonly onDidChange = this.changeEmitter.event;
  private readonly disposables: vscode.Disposable[] = [];
  private timer: NodeJS.Timeout;
  private lastJson = '';
  private views: AgentView[] = [];
  private tick = 0;
  /** Open chat windows: agent id -> its transcript reader (null until the transcript is found). */
  private readonly chats = new Map<string, ChatReader | null>();
  private readonly chatEmitter = new vscode.EventEmitter<ChatUpdate>();
  /** Chat lines for an open chat window: the history (reset) or what was written since. */
  readonly onChat = this.chatEmitter.event;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.restore();
    this.disposables.push(
      vscode.window.onDidCloseTerminal((t) => {
        if ([...this.agents.values()].some((a) => a.terminal === t)) this.saveStats(Date.now());
        for (const a of this.agents.values()) {
          if (a.terminal === t) {
            this.agents.delete(a.id);
            this.save();
          }
        }
        this.refresh(true);
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('pixelOffice')) this.refresh(true);
      }),
      vscode.window.tabGroups.onDidChangeTabs((e) => this.onTabsChanged(e)),
    );
    this.timer = setInterval(() => this.refresh(), POLL_MS);
  }

  dispose(): void {
    clearInterval(this.timer);
    this.saveStats(Date.now());
    this.disposables.forEach((d) => d.dispose());
    this.changeEmitter.dispose();
    this.chatEmitter.dispose();
  }

  get current(): AgentView[] {
    return this.views;
  }

  // ---------------------------------------------------------------- launch / control

  launch(opts: LaunchOptions): void {
    const id = randomUUID();
    const sessionId = randomUUID();
    const name = (opts.name || 'Agent').trim().slice(0, 24) || 'Agent';
    const terminalName = this.uniqueTerminalName(`Pixel · ${name}`);
    const terminal = vscode.window.createTerminal({
      name: terminalName,
      cwd: opts.folder,
      env: { PIXEL_OFFICE_AGENT_ID: id },
      iconPath: new vscode.ThemeIcon('hubot'),
    });
    const cmd = String(cfg().get('claudeCommand') || 'claude').trim();
    const args = String(cfg().get('claudeArgs') || '').trim();
    terminal.show();
    const agentType = opts.agent && isSafeAgentName(opts.agent) ? opts.agent : undefined;
    terminal.sendText(`${cmd} --session-id ${sessionId}${agentType ? ' --agent ' + agentType : ''}${args ? ' ' + args : ''}`);

    const palette = ((opts.palette % PALETTE_COUNT) + PALETTE_COUNT) % PALETTE_COUNT;
    this.agents.set(id, {
      id,
      name,
      ...(agentType ? { agentType } : {}),
      palette,
      cwd: opts.folder,
      sessionId,
      external: false,
      terminal,
      createdAt: Date.now(),
      tracker: this.makeTracker(sessionId, opts.folder, 'start'),
    });
    this.save();
    this.refresh(true);
  }

  /** Open where the agent runs: its terminal, or its Claude Code chat tab. */
  focus(id: string): void {
    const a = this.agents.get(id);
    if (!a) return;
    const channel = channelOf(a);
    if (channel === 'terminal') a.terminal!.show(false);
    else if (channel === 'chat') void openClaudeChat(a.sessionId);
    else {
      vscode.window.showInformationMessage(
        `"${this.displayName(a)}" runs in a terminal outside Pixel HQ, so it can't be opened from here.`,
      );
    }
  }

  /**
   * Send a message. A Pixel HQ terminal gets it typed in and submitted (Claude Code queues it while
   * busy). A chat tab is opened with the message ready to send. Returns a note for the office to show.
   */
  sendPrompt(id: string, text: string): string {
    const a = this.agents.get(id);
    const msg = text.replace(/\s+/g, ' ').trim().slice(0, 4000);
    if (!a || !msg) return '';
    const channel = channelOf(a);
    if (channel === 'terminal') {
      const status = this.views.find((v) => v.id === id)?.status;
      // Keystrokes would answer the open dialog (a stray "n" picks "No"): answer it first.
      if (status === 'permission' || status === 'question') return 'It is waiting for your answer. Answer it first.';
      a.terminal!.sendText(msg, true);
      return 'Sent';
    }
    if (channel === 'chat') {
      void openClaudeChat(a.sessionId, msg);
      return 'Opened its chat with your message: press Enter there to send';
    }
    return "Can't send: it runs in a terminal outside Pixel HQ";
  }

  /** Interrupt the current turn: Esc in its terminal. A chat tab has no command for it: open the tab. */
  stop(id: string): string {
    const a = this.agents.get(id);
    if (!a) return '';
    const channel = channelOf(a);
    if (channel === 'terminal') {
      a.terminal!.sendText('\u001b', false);
      return 'Stopped';
    }
    if (channel === 'chat') {
      void openClaudeChat(a.sessionId);
      return 'Opened its chat: press Esc there to stop it';
    }
    return "Can't stop it from here: it runs in a terminal outside Pixel HQ";
  }

  /** Start following an agent's transcript for its chat window; the history is sent at once. */
  openChat(id: string): void {
    this.chats.set(id, null);
    this.pollChat(id, true);
  }

  /** Stop following a chat; without an id, every chat (the office reloaded). */
  closeChat(id?: string): void {
    if (id === undefined) this.chats.clear();
    else this.chats.delete(id);
  }

  private pollChat(id: string, opening = false): void {
    const a = this.agents.get(id);
    if (!a) {
      this.chats.delete(id);
      this.chatEmitter.fire({ id, entries: [], reset: true, gone: true });
      return;
    }
    const file = a.tracker.file;
    const reader = this.chats.get(id);
    if (!file) {
      if (opening) this.chatEmitter.fire({ id, entries: [], reset: true });
      return;
    }
    if (!reader || reader.file !== file) {
      // First read, or the agent moved on to a new session (/clear): start the window over.
      const r = new ChatReader(file);
      this.chats.set(id, r);
      this.chatEmitter.fire({ id, entries: r.read(), reset: true });
      return;
    }
    const entries = reader.read();
    if (entries.length) this.chatEmitter.fire({ id, entries, reset: false });
  }

  /** Answer a permission request that is waiting for the office. */
  decide(id: string, requestId: string, decision: OfficeDecision): string {
    const a = this.agents.get(id);
    if (!a?.approval || a.approval.id !== requestId) return 'That request is no longer waiting';
    const late = Date.now() > a.approval.until;
    a.approval = undefined;
    this.refresh(true);
    if (late) return 'Too late: it is asking in the chat now';
    return writeDecision(requestId, decision) ? '' : 'Could not pass on the answer';
  }

  async close(id: string): Promise<void> {
    const a = this.agents.get(id);
    if (!a) return;
    if (!a.terminal) {
      this.agents.delete(id);
      this.dismissed.add(a.sessionId);
      this.refresh(true);
      return;
    }
    const pick = await vscode.window.showWarningMessage(
      `Close ${a.name}? This closes its terminal and ends the Claude session.`,
      { modal: true },
      'Close',
    );
    if (pick === 'Close') a.terminal.dispose();
  }

  // ---------------------------------------------------------------- polling

  private readonly dismissed = new Set<string>();
  /** Sessions that ended (chat tab closed, SessionEnd hook): session id → when. */
  private readonly ended = new Map<string, number>();

  /** The session went away: its lead goes home, and discovery leaves it alone unless it comes back to life. */
  private endSession(a: Agent): void {
    this.saveStats(Date.now());
    this.agents.delete(a.id);
    this.ended.set(a.sessionId, Date.now());
  }

  /**
   * A Claude Code chat tab was closed: the session shown in it ended. Matched by tab label; when that
   * is ambiguous (two sessions fit, or the title is still open in another tab) the idle timeout decides.
   */
  private onTabsChanged(e: vscode.TabChangeEvent): void {
    const closed = e.closed.filter(isClaudeTab);
    if (!closed.length) return;
    const open = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter(isClaudeTab).map((t) => t.label);
    let changed = false;
    for (const tab of closed) {
      const fits = [...this.agents.values()].filter(
        (a) => a.external && a.tracker.entrypoint !== 'cli' && tabMatchesTitle(tab.label, a.tracker.title),
      );
      if (fits.length !== 1) continue;
      const [a] = fits;
      if (open.some((label) => tabMatchesTitle(label, a.tracker.title))) continue; // moved, or shown twice
      this.endSession(a);
      changed = true;
    }
    if (changed) this.refresh(true);
  }

  private refresh(force = false): void {
    const now = Date.now();
    this.tick++;

    for (const a of this.agents.values()) a.tracker.poll(now);
    for (const ev of this.hookReader.poll()) this.applyHook(ev);
    for (const id of [...this.chats.keys()]) this.pollChat(id);
    if (force || this.tick % 3 === 0) {
      for (const a of this.agents.values()) a.tracker.pollSubagents(now);
    }
    if (force || this.tick % 6 === 0) this.discover(now);

    if (this.tick % 25 === 0) this.saveStats(now);
    this.views = this.buildViews(now);
    const json = JSON.stringify(this.views);
    if (force || json !== this.lastJson) {
      this.lastJson = json;
      this.changeEmitter.fire(this.views);
    }
  }

  /**
   * Keep each session's usage per day. Counts only grow, and a session read again from part of its
   * transcript (after a restart) has smaller counts: keeping the larger of each makes saving safe to repeat.
   */
  private saveStats(now: number): void {
    const store = this.context.globalState.get<DailyStore>(STATS_KEY, {});
    const oldest = dayKey(now - STATS_DAYS * 86_400_000);
    let changed = false;
    for (const a of this.agents.values()) {
      for (const [day, s] of a.tracker.daily) {
        if (day < oldest) continue;
        const prev = store[day]?.[a.sessionId];
        const merged: SessionDay = { ...emptyStats(), ...prev, name: this.displayName(a), folder: path.basename(a.cwd) };
        let grew = !prev || prev.name !== merged.name;
        for (const k of Object.keys(s) as (keyof UsageStats)[]) {
          if (s[k] > (merged[k] ?? 0)) {
            merged[k] = s[k];
            grew = true;
          }
        }
        if (!grew) continue;
        (store[day] ??= {})[a.sessionId] = merged;
        changed = true;
      }
    }
    for (const day of Object.keys(store)) {
      if (day < oldest) {
        delete store[day];
        changed = true;
      }
    }
    if (changed) void this.context.globalState.update(STATS_KEY, store);
  }

  /** The usage report for a day (default today): every session's numbers and their total. */
  report(day?: string): DayReport {
    this.saveStats(Date.now());
    const store = this.context.globalState.get<DailyStore>(STATS_KEY, {});
    const want = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : dayKey(Date.now());
    const sessions = Object.values(store[want] ?? {}).sort((x, y) => y.workMs - x.workMs || y.turns - x.turns);
    const total = emptyStats();
    for (const s of sessions) for (const k of Object.keys(total) as (keyof UsageStats)[]) total[k] += s[k] ?? 0;
    const days = Object.keys(store).sort().reverse();
    if (!days.includes(want)) days.unshift(want);
    return { day: want, days, total, sessions };
  }

  private makeTracker(sessionId: string, cwd: string, startAt: 'start' | number): SessionTracker {
    return new SessionTracker(sessionId, () => locateSessionFile(sessionId, cwd), startAt);
  }

  private applyHook(ev: HookEvent): void {
    if (ev.e === 'SessionEnd' && ev.s) {
      // Exact for sessions started elsewhere (chat tabs, the sidebar, other terminals). A launched agent
      // stays while its terminal is open: `claude` may be started again there, or /clear continues it.
      const ext = [...this.agents.values()].find((a) => a.external && a.sessionId === ev.s);
      if (ext) this.endSession(ext);
      else if (![...this.agents.values()].some((a) => a.sessionId === ev.s)) this.ended.set(ev.s, Date.now());
      return;
    }
    let agent = ev.a ? this.agents.get(ev.a) : undefined;
    if (agent && ev.s && agent.sessionId !== ev.s && (ev.e === 'SessionStart' || ev.e === 'UserPromptSubmit')) {
      // /clear or a fresh `claude` in the same terminal: follow the new session.
      this.reassign(agent, ev.s);
    }
    if (!agent && ev.s) agent = [...this.agents.values()].find((a) => a.sessionId === ev.s);
    if (agent && agent.sessionId === ev.s) {
      agent.tracker.applyHook(ev);
      // A request the hook holds for the office; anything else that happens in the session ends it.
      if (ev.e === 'PermissionRequest' && ev.q && ev.w) {
        agent.approval = { id: ev.q, tool: ev.tool || 'a tool', ...(ev.d ? { detail: ev.d } : {}), until: ev.t + ev.w * 1000 };
      } else if (ev.e !== 'Notification') {
        agent.approval = undefined;
      }
    }
  }

  private reassign(agent: Agent, sessionId: string): void {
    this.saveStats(Date.now());
    for (const other of [...this.agents.values()]) {
      if (other !== agent && other.sessionId === sessionId) this.agents.delete(other.id);
    }
    agent.sessionId = sessionId;
    agent.tracker = this.makeTracker(sessionId, agent.cwd, 'start');
    this.save();
  }

  /** Pick up sessions started elsewhere, and new sessions that replaced a launched one (/clear). */
  private discover(now: number): void {
    const showExternal = cfg().get<boolean>('showExternalSessions', true);
    const idleMs = Math.max(1, cfg().get<number>('externalIdleMinutes', 15)) * 60_000;

    for (const a of [...this.agents.values()]) {
      if (!a.external) continue;
      if (!showExternal || now - mtimeMs(a.tracker.file) > idleMs) this.agents.delete(a.id);
    }

    const tracked = new Set([...this.agents.values()].map((a) => a.sessionId));
    for (const folder of vscode.workspace.workspaceFolders ?? []) {
      for (const dir of findProjectDirs(folder.uri.fsPath)) {
        let names: string[];
        try {
          names = fs.readdirSync(dir);
        } catch {
          continue;
        }
        for (const n of names) {
          if (!n.endsWith('.jsonl')) continue;
          const sessionId = n.slice(0, -'.jsonl'.length);
          if (tracked.has(sessionId) || this.dismissed.has(sessionId)) continue;
          const file = path.join(dir, n);
          let st: fs.Stats;
          try {
            st = fs.statSync(file);
          } catch {
            continue;
          }
          if (now - st.mtimeMs > EXTERNAL_FRESH_MS) continue;
          const endedAt = this.ended.get(sessionId);
          if (endedAt !== undefined) {
            if (st.mtimeMs < endedAt + ENDED_GRACE_MS) continue; // last writes on the way out
            this.ended.delete(sessionId); // resumed: welcome back
          }

          if (this.tryHandover(sessionId, folder.uri.fsPath, st)) {
            tracked.add(sessionId);
            continue;
          }
          if (!showExternal) continue;
          this.agents.set('ext-' + sessionId, {
            id: 'ext-' + sessionId,
            name: 'Session ' + sessionId.slice(0, 4),
            palette: hash(sessionId) % PALETTE_COUNT,
            cwd: folder.uri.fsPath,
            sessionId,
            external: true,
            createdAt: st.birthtimeMs || now,
            tracker: new SessionTracker(sessionId, () => file, ADOPT_TAIL_BYTES),
          });
          tracked.add(sessionId);
        }
      }
    }
  }

  /**
   * Without hooks there is no direct link between a terminal and a new session id. When a brand-new
   * transcript appears while one of our terminals is focused (the user typed /clear there), hand it over.
   */
  private tryHandover(sessionId: string, cwd: string, st: fs.Stats): boolean {
    const active = vscode.window.activeTerminal;
    if (!active) return false;
    const agent = [...this.agents.values()].find((a) => a.terminal === active);
    if (!agent || agent.tracker.hooksSeen) return false;
    if (path.resolve(agent.cwd).toLowerCase() !== path.resolve(cwd).toLowerCase()) return false;
    const created = st.birthtimeMs || st.mtimeMs;
    if (created < agent.createdAt) return false;
    if (agent.tracker.found && created < mtimeMs(agent.tracker.file)) return false;
    this.reassign(agent, sessionId);
    return true;
  }

  // ---------------------------------------------------------------- views

  private displayName(a: Agent): string {
    if (a.external && a.tracker.title) return short(a.tracker.title, 28) ?? a.name;
    return a.name;
  }

  private buildViews(now: number): AgentView[] {
    const delay = Math.max(0, cfg().get<number>('permissionTimeoutSeconds', 7)) * 1000;
    const configured = cfg().get<number>('contextWindow', 0);
    return [...this.agents.values()]
      .sort((x, y) => x.createdAt - y.createdAt)
      .map((a) => {
        const t = a.tracker;
        const contextMax =
          configured > 0
            ? configured
            : /\[1m\]/i.test(t.requestedModel) || t.contextUsed > 200_000
              ? 1_000_000
              : 200_000;
        const known = listAgentDefs(a.cwd).map((d) => d.name);
        return {
          id: a.id,
          name: this.displayName(a),
          ...(a.agentType ? { agentType: a.agentType } : {}),
          palette: a.palette,
          external: a.external,
          hasTerminal: !!a.terminal,
          folder: path.basename(a.cwd),
          contextUsed: t.contextUsed,
          contextMax,
          hadTurn: t.hadTurn,
          hooks: t.hooksSeen,
          subagents: t.subagentViews(now).map((s) => (s.agentType ? { ...s, name: agentLabel(s.agentType, known) } : s)),
          skills: [...t.skills.values()].sort((x, y) => y.last - x.last),
          rules: [...t.rules.values()].sort((x, y) => y.last - x.last).slice(0, 40),
          events: t.events,
          mcp: [...t.mcp.values()].sort((x, y) => y.last - x.last),
          ...(t.model || t.requestedModel ? { model: t.model || t.requestedModel } : {}),
          ...(t.test ? { test: t.test } : {}),
          channel: channelOf(a),
          ...(a.approval && a.approval.until > now ? { approval: a.approval } : {}),
          ...(t.title ? { title: short(t.title, 80) } : {}),
          todos: t.todos.map(({ text, status }) => ({ text, status })),
          delegations: t.delegations.slice(-8),
          ...(t.receipt ? { receipt: { ...t.receipt, files: t.receipt.files.slice(0, 30) } } : {}),
          stats: t.stats,
          ...t.activityView(now, delay),
        };
      });
  }

  // ---------------------------------------------------------------- persistence

  private uniqueTerminalName(want: string): string {
    const taken = new Set(vscode.window.terminals.map((t) => t.name));
    if (!taken.has(want)) return want;
    for (let i = 2; ; i++) if (!taken.has(`${want} ${i}`)) return `${want} ${i}`;
  }

  private save(): void {
    const saved: SavedAgent[] = [...this.agents.values()]
      .filter((a) => a.terminal)
      .map((a) => ({
        id: a.id,
        name: a.name,
        ...(a.agentType ? { agentType: a.agentType } : {}),
        palette: a.palette,
        cwd: a.cwd,
        sessionId: a.sessionId,
        terminalName: a.terminal!.name,
        createdAt: a.createdAt,
      }));
    void this.context.workspaceState.update(STATE_KEY, [...saved, ...this.pendingRestore]);
  }

  private pendingRestore: SavedAgent[] = [];

  /** Re-attach to agents whose terminals survived a window reload (they may reappear a bit later). */
  private restore(): void {
    this.pendingRestore = this.context.workspaceState.get<SavedAgent[]>(STATE_KEY, []);
    for (const t of vscode.window.terminals) this.adoptRestoredTerminal(t);
    this.disposables.push(
      vscode.window.onDidOpenTerminal((t) => {
        if (this.adoptRestoredTerminal(t)) this.refresh(true);
      }),
    );
    // Forget entries whose terminals never came back.
    setTimeout(() => {
      this.pendingRestore = [];
      this.save();
    }, 15_000);
  }

  private adoptRestoredTerminal(terminal: vscode.Terminal): boolean {
    const i = this.pendingRestore.findIndex((s) => s.terminalName === terminal.name);
    if (i < 0) return false;
    const [s] = this.pendingRestore.splice(i, 1);
    this.agents.set(s.id, {
      id: s.id,
      name: s.name,
      ...(s.agentType ? { agentType: s.agentType } : {}),
      palette: s.palette,
      cwd: s.cwd,
      sessionId: s.sessionId,
      createdAt: s.createdAt,
      external: false,
      terminal,
      tracker: this.makeTracker(s.sessionId, s.cwd, ADOPT_TAIL_BYTES),
    });
    return true;
  }
}
