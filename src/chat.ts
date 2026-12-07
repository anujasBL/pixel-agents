import { describeTool } from './toolInfo';
import { JsonlTail } from './transcript';

/** How far back the chat window reaches when it opens. */
const HISTORY_BYTES = 3 * 1024 * 1024;
/** Most entries kept or sent at once. */
export const CHAT_MAX_ENTRIES = 400;
const TEXT_MAX = 12_000;

/**
 * One line in an agent's chat window, read from its Claude Code transcript.
 *  - you: a prompt you sent; claude: its reply text; tool: a tool call (with the command or file when useful);
 *  - result: a tool call finished (error or not), applied to its tool line; note: interrupted, compacted, …
 */
export type ChatEntry =
  | { k: 'you'; id: string; at: number; text: string }
  | { k: 'claude'; id: string; at: number; text: string }
  | { k: 'tool'; id: string; at: number; name: string; label: string; detail?: string; full?: string }
  | { k: 'result'; id: string; at: number; error: boolean }
  | { k: 'note'; id: string; at: number; text: string };

const clip = (s: string, n = TEXT_MAX) => (s.length > n ? s.slice(0, n) + '\n…' : s);

/** Text of a prompt as the user typed it: without injected reminders, IDE context and command wrappers. */
function promptText(raw: string): string | undefined {
  let t = raw
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<task-notification>[\s\S]*?<\/task-notification>/g, '')
    .replace(/<ide_[a-z_]+>[\s\S]*?<\/ide_[a-z_]+>/g, '')
    .trim();
  const cmd = /<command-name>\/?([^<\s]+)<\/command-name>/.exec(t);
  if (cmd) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(t);
    return '/' + cmd[1] + (args && args[1].trim() ? ' ' + args[1].trim() : '');
  }
  if (/^<(local-command-|command-message|bash-stdout|bash-stderr)/.test(t)) return undefined;
  const bash = /^<bash-input>([\s\S]*?)<\/bash-input>/.exec(t);
  if (bash) return '! ' + bash[1].trim();
  t = t.replace(/<\/?[a-z_-]+>/g, '').trim();
  return t || undefined;
}

/** The longer form of a tool call, shown when its line is expanded. */
function toolFull(name: string, input: any): string | undefined {
  const i = input && typeof input === 'object' ? input : {};
  const s = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
  const full =
    s(i.command) ??
    s(i.file_path) ??
    s(i.notebook_path) ??
    s(i.url) ??
    s(i.query) ??
    s(i.pattern) ??
    s(i.prompt) ??
    s(i.description) ??
    (Array.isArray(i.questions) ? s(i.questions[0]?.question) : undefined);
  return full ? clip(full, 2000) : undefined;
}

/** Turns transcript records into chat entries. One reader per open chat window. */
export class ChatReader {
  private readonly tail: JsonlTail;
  private n = 0;

  constructor(readonly file: string) {
    this.tail = new JsonlTail(file, HISTORY_BYTES);
  }

  /** Entries for the lines written since the last call (the history on the first call). */
  read(): ChatEntry[] {
    const out: ChatEntry[] = [];
    for (const r of this.tail.read()) this.convert(r, out);
    return out.length > CHAT_MAX_ENTRIES ? out.slice(out.length - CHAT_MAX_ENTRIES) : out;
  }

  private id(o: any): string {
    return (typeof o?.uuid === 'string' ? o.uuid : 'r') + ':' + this.n++;
  }

  private convert(o: any, out: ChatEntry[]): void {
    if (!o || typeof o !== 'object' || o.isSidechain) return;
    const at = Date.parse(o.timestamp ?? '') || Date.now();
    if (o.type === 'system' && o.subtype === 'compact_boundary') {
      out.push({ k: 'note', id: this.id(o), at, text: 'Conversation compacted' });
      return;
    }
    const c = o.message?.content;
    if (o.type === 'user') {
      if (Array.isArray(c) && c.some((b: any) => b?.type === 'tool_result')) {
        for (const b of c) {
          if (b?.type === 'tool_result' && typeof b.tool_use_id === 'string') out.push({ k: 'result', id: b.tool_use_id, at, error: b.is_error === true });
        }
        return;
      }
      if (o.isMeta || o.isCompactSummary || o.isVisibleInTranscriptOnly) return;
      // Background-task notices and messages from helper agents are not something you typed.
      const kind = o.origin && typeof o.origin === 'object' ? o.origin.kind : undefined;
      if (typeof kind === 'string' && kind !== 'human') return;
      let raw = '';
      let images = 0;
      if (typeof c === 'string') raw = c;
      else if (Array.isArray(c)) {
        raw = c.filter((b: any) => b?.type === 'text').map((b: any) => String(b.text ?? '')).join('\n');
        images = c.filter((b: any) => b?.type === 'image').length;
      }
      if (/^\s*\[Request interrupted/.test(raw)) {
        out.push({ k: 'note', id: this.id(o), at, text: 'Interrupted' });
        return;
      }
      const text = promptText(raw);
      if (!text && !images) return;
      const pics = images ? (images === 1 ? '[image]' : `[${images} images]`) : '';
      out.push({ k: 'you', id: this.id(o), at, text: clip([text, pics].filter(Boolean).join('\n')) });
      return;
    }
    if (o.type === 'assistant' && Array.isArray(c)) {
      if (o.isApiErrorMessage) {
        const t = c.filter((b: any) => b?.type === 'text').map((b: any) => String(b.text ?? '')).join('\n');
        out.push({ k: 'note', id: this.id(o), at, text: t || 'API error' });
        return;
      }
      for (const b of c) {
        if (b?.type === 'text' && typeof b.text === 'string' && b.text.trim()) {
          out.push({ k: 'claude', id: this.id(o), at, text: clip(b.text.trim()) });
        } else if (b?.type === 'tool_use' && typeof b.id === 'string') {
          const name = String(b.name ?? 'tool');
          const d = describeTool(name, b.input);
          out.push({ k: 'tool', id: b.id, at, name, label: d.label, detail: d.detail, full: toolFull(name, b.input) });
        }
      }
    }
  }
}
