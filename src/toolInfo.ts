import * as path from 'path';
import { Activity } from './types';

export interface ToolDescription {
  activity: Activity;
  icon: string;
  label: string;
  detail?: string;
  /** MCP server display name, for MCP tools. */
  server?: string;
}

/** Parsed `mcp__<server>__<tool>` name. */
export interface McpToolName {
  server: string;
  tool: string;
}

export function parseMcpName(name: string): McpToolName | undefined {
  if (!name.startsWith('mcp__')) return undefined;
  const [, rawServer = 'mcp', ...rest] = name.split('__');
  const server = rawServer.replace(/^claude_ai_/, '').replace(/_/g, ' ').trim() || 'mcp';
  return { server, tool: rest.join('__') };
}

const MCP_WRITE_WORDS = new Set([
  'write', 'create', 'update', 'delete', 'upsert', 'put', 'post', 'set', 'add', 'remove', 'run', 'click', 'fill',
  'type', 'press', 'navigate', 'upload', 'send', 'edit', 'publish', 'drag', 'emulate', 'resize', 'close', 'new',
  'replace', 'insert', 'execute', 'trigger', 'start', 'stop', 'merge', 'comment', 'share', 'unshare', 'certify',
]);
const MCP_READ_WORDS = new Set([
  'get', 'list', 'search', 'read', 'query', 'find', 'fetch', 'describe', 'show', 'view', 'snapshot', 'screenshot',
  'lookup', 'check', 'count', 'diagnose', 'whoami', 'usage', 'profiles', 'log', 'logs', 'results', 'history', 'me',
]);

/** Guess from the tool name whether an MCP call reads or changes something. Writes win; unknown = write. */
export function mcpActivity(tool: string): Activity {
  const words = tool.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (words.some((w) => MCP_WRITE_WORDS.has(w))) return 'type';
  if (words.some((w) => MCP_READ_WORDS.has(w))) return 'read';
  return 'type';
}

/** Tools that wait on the user by design. */
export const QUESTION_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode']);

/** Tools that legitimately run for a long time without writing to the transcript. */
export const LONG_RUNNING_TOOLS = new Set([
  'Agent', 'Task', 'Monitor', 'TaskOutput', 'SendMessage', 'ScheduleWakeup', 'Workflow', 'Sleep',
]);

export function short(s: unknown, n = 48): string | undefined {
  if (typeof s !== 'string') return undefined;
  const one = s.replace(/\s+/g, ' ').trim();
  if (!one) return undefined;
  return one.length > n ? one.slice(0, n - 1) + '…' : one;
}

function base(p: unknown): string | undefined {
  return typeof p === 'string' && p ? path.basename(p) : undefined;
}

function host(u: unknown): string | undefined {
  if (typeof u !== 'string') return undefined;
  try {
    return new URL(u).host;
  } catch {
    return short(u, 32);
  }
}

export function describeTool(name: string, input: any): ToolDescription {
  const i = input && typeof input === 'object' ? input : {};
  switch (name) {
    case 'Edit':
    case 'MultiEdit':
      return { activity: 'type', icon: 'edit', label: 'Editing', detail: base(i.file_path) };
    case 'Write':
      return { activity: 'type', icon: 'edit', label: 'Writing', detail: base(i.file_path) };
    case 'NotebookEdit':
      return { activity: 'type', icon: 'edit', label: 'Editing notebook', detail: base(i.notebook_path) };
    case 'Read':
      return { activity: 'read', icon: 'read', label: 'Reading', detail: base(i.file_path) };
    case 'Grep':
      return { activity: 'read', icon: 'search', label: 'Searching', detail: short(i.pattern, 32) };
    case 'Glob':
      return { activity: 'read', icon: 'search', label: 'Finding files', detail: short(i.pattern, 32) };
    case 'LS':
      return { activity: 'read', icon: 'search', label: 'Listing', detail: base(i.path) };
    case 'Bash':
    case 'PowerShell':
      return { activity: 'type', icon: 'terminal', label: 'Running', detail: short(i.description || i.command, 40) };
    case 'WebFetch':
      return { activity: 'read', icon: 'web', label: 'Browsing', detail: host(i.url) };
    case 'WebSearch':
      return { activity: 'read', icon: 'web', label: 'Searching the web', detail: short(i.query, 36) };
    case 'Agent':
    case 'Task':
      return { activity: 'think', icon: 'agent', label: 'Delegating', detail: short(i.description, 36) };
    case 'TodoWrite':
    case 'TaskCreate':
    case 'TaskUpdate':
      return { activity: 'type', icon: 'list', label: 'Planning' };
    case 'AskUserQuestion': {
      const q = Array.isArray(i.questions) ? i.questions[0]?.question : i.question;
      return { activity: 'idle', icon: 'question', label: 'Has a question for you', detail: short(q, 48) };
    }
    case 'ExitPlanMode':
      return { activity: 'idle', icon: 'question', label: 'Plan ready for review' };
    case 'Skill':
      return { activity: 'read', icon: 'skill', label: 'Using skill', detail: short(i.skill || i.command, 32) };
    case 'ToolSearch':
      return { activity: 'read', icon: 'search', label: 'Looking up tools' };
    case 'Monitor':
      return { activity: 'think', icon: 'think', label: 'Watching', detail: short(i.description, 36) };
  }
  const mcp = parseMcpName(name);
  if (mcp) {
    return {
      activity: mcpActivity(mcp.tool),
      icon: 'mcp',
      label: mcp.server,
      detail: mcp.tool.replace(/_/g, ' '),
      server: mcp.server,
    };
  }
  return { activity: 'type', icon: 'tool', label: name };
}

/**
 * Does a Claude Code tab label belong to a session with this title? The extension labels a tab with the
 * session title cut to 24 characters plus "…", pads duplicates with trailing spaces, and shows
 * "Claude Code" until a title exists. Same matching rule as the extension's own.
 */
export function tabMatchesTitle(label: string, title: string | undefined): boolean {
  const l = label.trim();
  const t = title?.trim();
  if (l === 'Claude Code') return !t;
  if (!t || !l) return false;
  if (l.endsWith('…')) {
    const prefix = l.slice(0, -1);
    return prefix !== '' && t.startsWith(prefix);
  }
  return l === t;
}
