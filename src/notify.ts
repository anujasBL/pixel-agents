import * as vscode from 'vscode';
import { AgentManager } from './agentManager';
import { AgentStatus, AgentView } from './types';

const BUSY: ReadonlySet<AgentStatus> = new Set(['tool', 'thinking', 'permission', 'question']);
/** A finished turn shorter than this is not worth a notification: you were probably watching it. */
const DONE_MIN_MS = 20_000;
/** A receipt or test this old belongs to an earlier turn. */
const RECENT_MS = 90_000;

export interface OfficeHost {
  /** The office can be seen right now (its panel or window is showing). */
  readonly isVisible: boolean;
  show(): Promise<void>;
  /** Show the office and open this agent's chat window in it. */
  showChat(id: string): Promise<void>;
}

type Mode = 'whenHidden' | 'always' | 'off';

/**
 * VS Code notifications for what needs you: an approval, a question, a long turn that finished.
 * By default only while the office can't be seen (another panel is open, or VS Code is in the background).
 */
export class OfficeNotifier implements vscode.Disposable {
  private readonly prev = new Map<string, { status: AgentStatus; busySince: number }>();
  private first = true;
  private readonly sub: vscode.Disposable;

  constructor(
    private readonly manager: AgentManager,
    private readonly host: OfficeHost,
  ) {
    this.sub = manager.onDidChange((views) => this.onViews(views));
  }

  dispose(): void {
    this.sub.dispose();
  }

  private get mode(): Mode {
    const m = vscode.workspace.getConfiguration('pixelOffice').get<string>('notifications', 'whenHidden');
    return m === 'always' || m === 'off' ? m : 'whenHidden';
  }

  private wanted(): boolean {
    const mode = this.mode;
    if (mode === 'off') return false;
    if (mode === 'always') return true;
    return !this.host.isVisible || !vscode.window.state.focused;
  }

  private onViews(views: AgentView[]): void {
    const now = Date.now();
    const seen = new Set<string>();
    for (const v of views) {
      seen.add(v.id);
      const before = this.prev.get(v.id);
      const busySince = BUSY.has(v.status) ? (before && BUSY.has(before.status) ? before.busySince : now) : 0;
      this.prev.set(v.id, { status: v.status, busySince });
      if (this.first || !before || before.status === v.status || !this.wanted()) continue;
      if (v.status === 'permission' || v.status === 'question') void this.attention(v);
      else if (v.status === 'idle' && BUSY.has(before.status) && now - before.busySince >= DONE_MIN_MS) void this.done(v, now);
    }
    for (const id of [...this.prev.keys()]) if (!seen.has(id)) this.prev.delete(id);
    this.first = false;
  }

  private async attention(v: AgentView): Promise<void> {
    const ap = v.approval;
    const what = ap ? `${ap.tool}${ap.detail ? ': ' + ap.detail : ''}` : v.detail || '';
    const text =
      v.status === 'question'
        ? `${v.name} has a question for you.`
        : `${v.name} needs your approval${what ? ' to use ' + clip(what, 120) : ''}.`;
    const actions: string[] = [];
    if (ap && v.status === 'permission') actions.push('Allow', 'Deny');
    if (v.channel !== 'none') actions.push(v.channel === 'terminal' ? 'Open terminal' : 'Open chat');
    actions.push('Show office');
    const pick = await vscode.window.showWarningMessage(text, ...actions);
    if (!pick) return;
    if (pick === 'Allow' || pick === 'Deny') {
      const note = this.manager.decide(v.id, ap!.id, pick === 'Allow' ? 'allow' : 'deny');
      if (note) void vscode.window.showInformationMessage(`${v.name}: ${note}`);
    } else if (pick === 'Show office') await this.host.show();
    else this.manager.focus(v.id);
  }

  private async done(v: AgentView, now: number): Promise<void> {
    const bits: string[] = [];
    const r = v.receipt;
    if (r && now - r.at < RECENT_MS) bits.push(`changed ${r.files.length} file${r.files.length === 1 ? '' : 's'} (+${r.added} −${r.removed})`);
    if (v.test && v.test.state !== 'running' && now - v.test.at < RECENT_MS) bits.push(v.test.state === 'passed' ? 'tests passed ✓' : 'tests failed ✗');
    const text = `${v.name} finished${bits.length ? ': ' + bits.join(', ') : ''}.`;
    const pick = await vscode.window.showInformationMessage(text, 'Open chat', 'Show office');
    if (pick === 'Open chat') await this.host.showChat(v.id);
    else if (pick === 'Show office') await this.host.show();
  }
}

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
