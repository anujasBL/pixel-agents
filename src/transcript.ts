import * as fs from 'fs';
import * as path from 'path';
import { describeTool, LONG_RUNNING_TOOLS, parseMcpName, QUESTION_TOOLS, short } from './toolInfo';
import { ActivityView, HookEvent, McpUse, OfficeEvent, RuleLoad, SkillUse, SubagentView, TestRun } from './types';

const MAX_READ = 8 * 1024 * 1024;

/** Incrementally reads complete JSON lines appended to a file. */
export class JsonlTail {
  private offset = 0;
  private leftover: Buffer = Buffer.alloc(0);
  private skipFirstLine = false;

  /** startAt: 'start', 'end', or a number of trailing bytes to begin with. */
  constructor(readonly file: string, startAt: 'start' | 'end' | number = 'start') {
    if (startAt === 'start') return;
    let size = 0;
    try {
      size = fs.statSync(file).size;
    } catch {
      return;
    }
    if (startAt === 'end') {
      this.offset = size;
    } else if (size > startAt) {
      this.offset = size - startAt;
      this.skipFirstLine = true;
    }
  }

  read(): any[] {
    let size: number;
    try {
      size = fs.statSync(this.file).size;
    } catch {
      return [];
    }
    if (size < this.offset) {
      // Truncated or replaced: start over.
      this.offset = 0;
      this.leftover = Buffer.alloc(0);
      this.skipFirstLine = false;
    }
    if (size === this.offset) return [];

    const len = Math.min(size - this.offset, MAX_READ);
    const buf = Buffer.alloc(len);
    let fd: number | undefined;
    try {
      fd = fs.openSync(this.file, 'r');
      fs.readSync(fd, buf, 0, len, this.offset);
    } catch {
      return [];
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
    this.offset += len;

    let data = this.leftover.length ? Buffer.concat([this.leftover, buf]) : buf;
    if (this.skipFirstLine) {
      const nl = data.indexOf(10);
      if (nl < 0) {
        this.leftover = data;
        return [];
      }
      data = data.subarray(nl + 1);
      this.skipFirstLine = false;
    }
    const last = data.lastIndexOf(10);
    if (last < 0) {
      this.leftover = Buffer.from(data);
      return [];
    }
    this.leftover = Buffer.from(data.subarray(last + 1));

    const out: any[] = [];
    for (const line of data.subarray(0, last).toString('utf8').split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try {
        out.push(JSON.parse(t));
      } catch {
        // Ignore malformed lines.
      }
    }
    return out;
  }
}

interface PendingTool {
  id: string;
  name: string;
  input: any;
  startedAt: number;
}

interface SubagentEntry {
  id: string;
  name: string;
  agentType?: string;
  task?: string;
  metaMtime: number;
  tracker: SessionTracker;
}

/** A skill or rule seen again within this window doesn't produce a new event. */
const SKILL_REPEAT_MS = 30_000;
const RULE_REPEAT_MS = 5 * 60_000;
const MAX_EVENTS = 20;

/** Shell commands that run a test suite. */
const TEST_COMMAND =
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test\b|\b(?:jest|vitest|pytest|mocha|phpunit|rspec|karma)\b|\bnpx\s+playwright\s+test\b|\b(?:dotnet|go|cargo|ng|deno)\s+test\b|\b(?:mvn|mvnw|gradle|gradlew)\b[^|;&]*\btest\b|\bpython\s+-m\s+(?:pytest|unittest)\b/i;
/** Test output that means failure even when the command exited 0. */
const TEST_FAILURE = /\b[1-9]\d*\s+(?:failed|failing|failures?)\b|\bFailed:\s*[1-9]|^FAIL\b|\bTests? failed\b|\bBUILD FAILED\b/m;

function shortCommand(c: string): string {
  const line = c.split('\n')[0].trim();
  return line.length > 60 ? line.slice(0, 59) + '…' : line;
}

/** Short display name for an instruction/rule file. */
export function ruleName(p: string): string {
  const base = path.basename(p);
  if (/^(CLAUDE(\.local)?|MEMORY|AGENTS|README|index)\.md$/i.test(base)) return `${path.basename(path.dirname(p))}/${base}`;
  return base.replace(/\.md$/i, '');
}

function ruleKind(p: string, declared?: unknown): string {
  const norm = p.replace(/\\/g, '/');
  if (/\/rules\//i.test(norm)) return 'rule';
  if (/\/memory\/|MEMORY\.md$/i.test(norm)) return 'memory';
  if (typeof declared === 'string' && declared) return declared.toLowerCase();
  return 'instructions';
}

/** Subagent transcripts not written for this long are treated as gone. */
const SUBAGENT_STALE_MS = 5 * 60_000;

/**
 * Follows one Claude Code transcript and derives what the agent is doing.
 *
 * Signals used (Claude Code JSONL):
 *  - user record with text           → a turn starts
 *  - assistant tool_use / tool_result → tool running / finished
 *  - assistant stop_reason end_turn, system:stop_hook_summary, "[Request interrupted" → turn over
 *  - assistant usage                  → context size
 *  - <session>/subagents/*.meta.json  → subagents (description, finished)
 *  - Skill tool_use, attachment:invoked_skills, /<skill> commands → skills used
 *  - attachment:nested_memory / attachment:instructions → rules & instruction files loaded
 */
export class SessionTracker {
  file?: string;
  private tail?: JsonlTail;

  turnActive = false;
  hadTurn = false;
  private pending = new Map<string, PendingTool>();
  private lastLineAt = 0;
  contextUsed = 0;
  requestedModel = '';
  /** Model of the latest assistant reply. */
  model = '';
  /** Latest test run seen in a Bash / PowerShell command. */
  test?: TestRun;
  /** Shell tool calls we wait on: test runs and git commit / push. */
  private watchedShell = new Map<string, { test?: string; git?: ('commit' | 'push')[]; message?: string }>();
  permissionMode = '';
  title?: string;
  /** A rename by the user: wins over the generated title. */
  private customTitle?: string;
  /** Where the session runs: 'cli' (a terminal), 'claude-vscode' (the extension's chat tabs), … */
  entrypoint = '';

  hooksSeen = false;
  private hookAttention?: 'permission' | 'question';
  private hookAttentionAt = 0;
  /** Timestamp of the record being handled (Infinity while applying a hook). */
  private recordTs = NaN;

  private subagents = new Map<string, SubagentEntry>();
  private ignoredSubs = new Map<string, number>();

  readonly skills = new Map<string, SkillUse>();
  readonly rules = new Map<string, RuleLoad>();
  readonly mcp = new Map<string, McpUse>();
  events: OfficeEvent[] = [];
  private knownSkills = new Set<string>();
  private typedCommands = new Map<string, number>();

  constructor(
    public readonly sessionId: string,
    private readonly resolveFile: () => string | undefined,
    private readonly startAt: 'start' | number = 'start',
    private readonly sidechain = false,
  ) {}

  get found(): boolean {
    return !!this.tail;
  }

  /** Read new transcript lines. Returns true if any were read. */
  poll(now: number): boolean {
    if (!this.tail) {
      const f = this.resolveFile();
      if (!f) return false;
      this.file = f;
      this.tail = new JsonlTail(f, this.startAt);
    }
    const recs = this.tail.read();
    if (!recs.length) return false;
    this.lastLineAt = now;
    for (const r of recs) this.handle(r, now);
    return true;
  }

  private handle(o: any, now: number): void {
    if (!o || typeof o !== 'object') return;
    if (o.isSidechain && !this.sidechain) return;
    this.recordTs = Date.parse(o.timestamp ?? '');
    if (typeof o.entrypoint === 'string' && o.entrypoint) this.entrypoint = o.entrypoint;
    switch (o.type) {
      case 'ai-title':
        if (typeof o.aiTitle === 'string') this.title = this.customTitle ?? o.aiTitle;
        return;
      case 'custom-title':
        if (typeof o.customTitle === 'string' && o.customTitle.trim()) this.title = this.customTitle = o.customTitle;
        return;
      case 'permission-mode':
        if (typeof o.permissionMode === 'string') this.permissionMode = o.permissionMode;
        return;
      case 'system':
        if (o.subtype === 'stop_hook_summary' && !this.sidechain) this.endTurn();
        if (o.subtype === 'compact_boundary') this.pushEvent({ kind: 'compact', name: 'context', at: this.at(now) });
        return;
      case 'user':
        this.onUser(o, now);
        return;
      case 'assistant':
        this.onAssistant(o, now);
        return;
      case 'attachment':
        this.onAttachment(o.attachment, this.at(now));
        return;
    }
  }

  /** Wall-clock time of the record being handled. */
  private at(now: number): number {
    return Number.isFinite(this.recordTs) ? this.recordTs : now;
  }

  private onAttachment(a: any, at: number): void {
    if (!a || typeof a !== 'object') return;
    switch (a.type) {
      case 'skill_listing':
        if (Array.isArray(a.names)) for (const n of a.names) if (typeof n === 'string') this.knownSkills.add(n);
        return;
      case 'invoked_skills':
        if (Array.isArray(a.skills)) {
          for (const s of a.skills) {
            if (typeof s?.name !== 'string') continue;
            this.noteSkill(s.name, at, false);
            // Project commands aren't in skill_listing: reconcile with how often they were typed.
            const sk = this.skills.get(s.name.replace(/^\//, ''));
            const typed = this.typedCommands.get(s.name) ?? 0;
            if (sk && typed > sk.count) sk.count = typed;
          }
        }
        return;
      case 'nested_memory': {
        const p = a.path ?? a.content?.path;
        if (typeof p === 'string') this.noteRule(p, a.content?.type, at, true);
        return;
      }
      case 'instructions':
        if (Array.isArray(a.files)) for (const f of a.files) if (typeof f?.path === 'string') this.noteRule(f.path, f.type, at, false);
        return;
    }
  }

  /**
   * counted = an explicit use (Skill tool call or typed /skill). Claude Code also re-attaches
   * invoked skills (e.g. after compaction); those only register the skill once.
   */
  private noteSkill(rawName: string, at: number, counted: boolean): void {
    const name = rawName.trim().replace(/^\//, '');
    if (!name) return;
    let s = this.skills.get(name);
    const prevLast = s ? s.last : -Infinity;
    if (!s) {
      s = { name, count: 0, last: at };
      this.skills.set(name, s);
    }
    const sameUse = at - prevLast < 5000; // tool call / command plus its attachment
    if ((counted && !sameUse) || s.count === 0) s.count++;
    s.last = Math.max(prevLast, at);
    if (at - prevLast > SKILL_REPEAT_MS) this.pushEvent({ kind: 'skill', name, at });
  }

  private noteRule(p: string, declaredType: unknown, at: number, event: boolean): void {
    const key = p.toLowerCase();
    const prev = this.rules.get(key);
    const prevLast = prev ? prev.last : -Infinity;
    const name = ruleName(p);
    this.rules.set(key, { name, kind: ruleKind(p, declaredType), path: p, last: Math.max(prevLast, at) });
    if (event && at - prevLast > RULE_REPEAT_MS) this.pushEvent({ kind: 'rule', name, at });
  }

  private pushEvent(e: OfficeEvent): void {
    this.events.push(e);
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS);
  }

  private onUser(o: any, _now: number): void {
    if (typeof o.permissionMode === 'string') this.permissionMode = o.permissionMode;
    const c = o.message?.content;
    if (Array.isArray(c) && c.some((b: any) => b?.type === 'tool_result')) {
      for (const b of c) {
        if (b?.type !== 'tool_result') continue;
        this.pending.delete(b.tool_use_id);
        this.onShellResult(b, this.at(_now));
      }
      this.clearAttention();
      this.turnActive = true;
      return;
    }
    if (o.isMeta || o.isCompactSummary || o.isVisibleInTranscriptOnly) return;
    const text =
      typeof c === 'string'
        ? c
        : Array.isArray(c)
          ? c.filter((b: any) => b?.type === 'text').map((b: any) => b.text ?? '').join('\n')
          : '';
    if (/^\s*\[Request interrupted/.test(text)) {
      this.endTurn();
      return;
    }
    const cmd = /<command-name>\/?([^<\s]+)<\/command-name>/.exec(text);
    if (cmd) {
      this.typedCommands.set(cmd[1], (this.typedCommands.get(cmd[1]) ?? 0) + 1);
      if (this.knownSkills.has(cmd[1]) || this.skills.has(cmd[1])) this.noteSkill(cmd[1], this.at(_now), true);
    }
    // Slash-command echoes (/clear, /model …) don't start a model turn by themselves.
    if (/^\s*<(local-command-|command-name|command-message|bash-input|bash-stdout|bash-stderr)/.test(text)) return;
    this.startTurn();
  }

  private onAssistant(o: any, now: number): void {
    const m = o.message ?? {};
    const u = m.usage;
    if (u) {
      const total =
        (u.input_tokens || 0) +
        (u.cache_creation_input_tokens || 0) +
        (u.cache_read_input_tokens || 0) +
        (u.output_tokens || 0);
      if (total > 0) this.contextUsed = total;
    }
    if (typeof o.requestedModel === 'string') this.requestedModel = o.requestedModel;
    if (typeof m.model === 'string' && m.model.startsWith('claude')) this.model = m.model;

    const content: any[] = Array.isArray(m.content) ? m.content : [];
    this.turnActive = true;
    this.hadTurn = true;
    this.clearAttention();
    for (const b of content) {
      if (b?.type === 'tool_use' && typeof b.id === 'string') {
        this.pending.set(b.id, { id: b.id, name: String(b.name ?? 'tool'), input: b.input, startedAt: now });
        if (b.name === 'Skill' && typeof b.input?.skill === 'string') this.noteSkill(b.input.skill, this.at(now), true);
        if ((b.name === 'Bash' || b.name === 'PowerShell') && typeof b.input?.command === 'string') this.onShellCommand(b.id, b.input.command, this.at(now));
        const mcp = parseMcpName(String(b.name ?? ''));
        if (mcp) {
          const use = this.mcp.get(mcp.server) ?? { server: mcp.server, count: 0, last: 0, lastTool: '' };
          use.count++;
          use.last = Math.max(use.last, this.at(now));
          use.lastTool = mcp.tool;
          this.mcp.set(mcp.server, use);
        }
      }
    }
    if (o.isApiErrorMessage || (m.stop_reason === 'end_turn' && content.some((b) => b?.type === 'text'))) {
      this.endTurn();
    }
  }

  /** Remember shell commands that run tests or commit / push, to read their outcome from the result. */
  private onShellCommand(id: string, command: string, at: number): void {
    const watch: { test?: string; git?: ('commit' | 'push')[]; message?: string } = {};
    if (TEST_COMMAND.test(command)) {
      watch.test = shortCommand(command);
      this.test = { state: 'running', command: watch.test, at };
    }
    const git: ('commit' | 'push')[] = [];
    if (/\bgit\s+(-C\s+\S+\s+)?commit\b/.test(command)) git.push('commit');
    if (/\bgit\s+(-C\s+\S+\s+)?push\b/.test(command)) git.push('push');
    if (git.length) {
      watch.git = git;
      const msg = /\s-m\s+(?:"([^"\n]+)|'([^'\n]+)|(\S+))/.exec(command);
      const heredoc = /<<\s*'?EOF'?\s*\n([^\n]+)/.exec(command);
      watch.message = (msg && (msg[1] || msg[2] || msg[3])) || (heredoc && heredoc[1]) || undefined;
    }
    if (watch.test || watch.git) this.watchedShell.set(id, watch);
  }

  private onShellResult(b: any, at: number): void {
    const watch = this.watchedShell.get(b.tool_use_id);
    if (!watch) return;
    this.watchedShell.delete(b.tool_use_id);
    const text =
      typeof b.content === 'string'
        ? b.content
        : Array.isArray(b.content)
          ? b.content.map((x: any) => (typeof x?.text === 'string' ? x.text : '')).join('\n')
          : '';
    const failed = b.is_error === true || TEST_FAILURE.test(text);
    if (watch.test) this.test = { state: failed ? 'failed' : 'passed', command: watch.test, at };
    if (watch.git && b.is_error !== true) {
      for (const kind of watch.git) {
        const name = kind === 'commit' ? (watch.message ?? 'commit').trim().slice(0, 80) : 'push';
        this.pushEvent({ kind, name, at });
      }
    }
  }

  private startTurn(): void {
    this.turnActive = true;
    this.hadTurn = true;
    this.pending.clear();
    this.clearAttention();
  }

  private endTurn(): void {
    this.turnActive = false;
    this.pending.clear();
    this.clearAttention();
  }

  /**
   * A hook event can be read before transcript lines that were written earlier. Only a record
   * newer than the hook's attention event may clear it.
   */
  private clearAttention(): void {
    if (this.hookAttention && this.recordTs <= this.hookAttentionAt) return;
    this.hookAttention = undefined;
  }

  /** Apply an event from the Claude Code hook script (more precise than transcript guesses). */
  applyHook(ev: HookEvent): void {
    this.hooksSeen = true;
    this.recordTs = Infinity;
    switch (ev.e) {
      case 'UserPromptSubmit':
        this.startTurn();
        break;
      case 'Stop':
        this.endTurn();
        break;
      case 'PermissionRequest':
        this.hookAttention = 'permission';
        this.hookAttentionAt = ev.t;
        break;
      case 'Notification':
        if (ev.n === 'permission_prompt' || (!ev.n && /permission/i.test(ev.m ?? ''))) {
          this.hookAttention = 'permission';
          this.hookAttentionAt = ev.t;
        } else if (ev.n === 'elicitation_dialog') {
          this.hookAttention = 'question';
          this.hookAttentionAt = ev.t;
        }
        break;
    }
  }

  get activeSubagents(): number {
    return this.subagents.size;
  }

  activityView(now: number, permissionDelayMs: number): ActivityView {
    if (!this.tail) return { status: 'starting', activity: 'idle', icon: 'think', label: 'Starting…' };
    if (!this.turnActive) {
      return this.hadTurn
        ? { status: 'idle', activity: 'idle', icon: 'done', label: 'Waiting for your input' }
        : { status: 'idle', activity: 'idle', icon: 'idle', label: 'Ready' };
    }
    const tools = [...this.pending.values()];
    const question = tools.find((t) => QUESTION_TOOLS.has(t.name));
    if (question) {
      const d = describeTool(question.name, question.input);
      return { status: 'question', activity: 'idle', icon: 'question', label: d.label, detail: d.detail };
    }
    const cur = tools[tools.length - 1];
    const curDesc = cur ? describeTool(cur.name, cur.input) : undefined;
    const curText = curDesc ? [curDesc.label, curDesc.detail].filter(Boolean).join(' ') : undefined;

    if (this.hookAttention === 'permission') {
      return { status: 'permission', activity: 'idle', icon: 'alert', label: 'Needs your approval', detail: curText };
    }
    if (this.hookAttention === 'question') {
      return { status: 'question', activity: 'idle', icon: 'question', label: 'Needs your input' };
    }
    if (cur && curDesc) {
      const waiting = tools.filter((t) => !LONG_RUNNING_TOOLS.has(t.name) && !t.input?.run_in_background);
      const quietFor = now - Math.max(this.lastLineAt, cur.startedAt);
      if (
        !this.sidechain &&
        !this.hooksSeen &&
        permissionDelayMs > 0 &&
        this.permissionMode !== 'bypassPermissions' &&
        this.subagents.size === 0 &&
        waiting.length > 0 &&
        quietFor > permissionDelayMs
      ) {
        return {
          status: 'permission',
          activity: 'idle',
          icon: 'alert',
          label: 'Probably waiting for approval',
          detail: curText,
        };
      }
      return {
        status: 'tool',
        activity: curDesc.activity,
        icon: curDesc.icon,
        label: curDesc.label,
        detail: curDesc.detail,
        ...(curDesc.server ? { server: curDesc.server } : {}),
      };
    }
    return { status: 'thinking', activity: 'think', icon: 'think', label: 'Thinking…' };
  }

  /** Discover and follow subagent transcripts in <projectDir>/<sessionId>/subagents/. */
  pollSubagents(now: number): void {
    if (!this.file || this.sidechain) return;
    const dir = path.join(path.dirname(this.file), this.sessionId, 'subagents');
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      this.subagents.clear();
      return;
    }
    const seen = new Set<string>();
    for (const n of names) {
      if (!n.endsWith('.meta.json')) continue;
      const id = n.slice(0, -'.meta.json'.length);
      const metaFile = path.join(dir, n);
      const jsonl = path.join(dir, id + '.jsonl');
      let metaM: number, logM: number;
      try {
        metaM = fs.statSync(metaFile).mtimeMs;
        logM = fs.statSync(jsonl).mtimeMs;
      } catch {
        continue;
      }
      if (now - Math.max(metaM, logM) > SUBAGENT_STALE_MS) continue;
      if (this.ignoredSubs.get(id) === metaM) continue;

      let entry = this.subagents.get(id);
      if (!entry || entry.metaMtime !== metaM) {
        let meta: any;
        try {
          meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
        } catch {
          continue;
        }
        if (meta?.finished === true) {
          this.ignoredSubs.set(id, metaM);
          this.subagents.delete(id);
          continue;
        }
        const task = short(meta?.description, 60) || undefined;
        const agentType = typeof meta?.agentType === 'string' && meta.agentType ? meta.agentType : undefined;
        const name = agentType || task || 'Subagent';
        if (entry) {
          Object.assign(entry, { metaMtime: metaM, name, agentType, task });
        } else {
          entry = { id, name, agentType, task, metaMtime: metaM, tracker: new SessionTracker(id, () => jsonl, 'start', true) };
          this.subagents.set(id, entry);
        }
      }
      entry.tracker.poll(now);
      if (entry.tracker.hadTurn && !entry.tracker.turnActive) {
        // Final answer written: it's done even if meta isn't updated yet.
        this.ignoredSubs.set(id, metaM);
        this.subagents.delete(id);
        continue;
      }
      seen.add(id);
    }
    for (const id of [...this.subagents.keys()]) if (!seen.has(id)) this.subagents.delete(id);
  }

  subagentViews(now: number): SubagentView[] {
    return [...this.subagents.values()].map((s) => ({
      id: s.id,
      name: s.name,
      ...(s.agentType ? { agentType: s.agentType } : {}),
      ...(s.task ? { task: s.task } : {}),
      ...s.tracker.activityView(now, 0),
    }));
  }
}
