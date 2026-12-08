export type AgentStatus = 'starting' | 'idle' | 'thinking' | 'tool' | 'permission' | 'question';

/** What the character's body is doing at the desk. */
export type Activity = 'type' | 'read' | 'think' | 'idle';

export interface ActivityView {
  status: AgentStatus;
  activity: Activity;
  /** Bubble icon: edit, read, search, terminal, web, agent, list, tool, think, question, alert, done, idle */
  icon: string;
  label: string;
  detail?: string;
  /** MCP server display name while an MCP tool is running. */
  server?: string;
}

export interface McpUse {
  server: string;
  count: number;
  last: number;
  lastTool: string;
}

export interface SkillUse {
  name: string;
  count: number;
  /** epoch ms of the most recent use */
  last: number;
}

export interface RuleLoad {
  name: string;
  /** rule | memory | instructions | (type reported by Claude Code) */
  kind: string;
  path: string;
  last: number;
}

/** Something worth a short on-screen flash. */
export interface OfficeEvent {
  /** compact = the conversation was compacted; commit / push = a git commit or push succeeded. */
  kind: 'skill' | 'rule' | 'compact' | 'commit' | 'push';
  name: string;
  at: number;
}

export interface SubagentView extends ActivityView {
  id: string;
  name: string;
  /** The custom or built-in agent type, e.g. "transpay-azure-devops-agent". */
  agentType?: string;
  /** What it was asked to do (the Agent tool's description). */
  task?: string;
}

export interface AgentView extends ActivityView {
  id: string;
  name: string;
  /** Set when launched with --agent. */
  agentType?: string;
  palette: number;
  external: boolean;
  hasTerminal: boolean;
  folder: string;
  contextUsed: number;
  contextMax: number;
  hadTurn: boolean;
  hooks: boolean;
  subagents: SubagentView[];
  skills: SkillUse[];
  rules: RuleLoad[];
  events: OfficeEvent[];
  mcp: McpUse[];
  /** The model of the latest reply, e.g. claude-opus-5-5. */
  model?: string;
  /** The latest test run seen in a shell command. */
  test?: TestRun;
  /** How to reach it: its Pixel HQ terminal, its Claude Code chat tab, or neither (another terminal). */
  channel: 'terminal' | 'chat' | 'none';
  /** A permission request waiting for an answer from the office. */
  approval?: PendingApproval;
  /** The session's title (what it is about), for the task board. */
  title?: string;
  /** Claude's to-do list (TodoWrite, or TaskCreate / TaskUpdate). */
  todos: TodoItem[];
  /** Tasks handed to helpers with the Agent tool, latest last. */
  delegations: Delegation[];
  /** Files changed in the latest finished turn. */
  receipt?: ChangeReceipt;
  /** Usage over the part of the session the office has read. */
  stats: UsageStats;
}

export interface TodoItem {
  text: string;
  status: 'pending' | 'active' | 'done';
}

export interface Delegation {
  id: string;
  task: string;
  agent?: string;
  status: 'active' | 'done' | 'failed';
  at: number;
}

export interface FileChange {
  path: string;
  added: number;
  removed: number;
  /** A new file (Write that created it). */
  created?: boolean;
  /** Overwritten with Write: the old line count is unknown. */
  rewritten?: boolean;
}

export interface ChangeReceipt {
  /** epoch ms the turn ended */
  at: number;
  files: FileChange[];
  added: number;
  removed: number;
}

export interface UsageStats {
  turns: number;
  /** Time spent working on turns, ms. */
  workMs: number;
  /** New input tokens (prompt plus cache writes). */
  tokensIn: number;
  tokensOut: number;
  cacheRead: number;
  tools: number;
  filesChanged: number;
  linesAdded: number;
  linesRemoved: number;
  commits: number;
  pushes: number;
  testsPassed: number;
  testsFailed: number;
}

export const emptyStats = (): UsageStats => ({
  turns: 0,
  workMs: 0,
  tokensIn: 0,
  tokensOut: 0,
  cacheRead: 0,
  tools: 0,
  filesChanged: 0,
  linesAdded: 0,
  linesRemoved: 0,
  commits: 0,
  pushes: 0,
  testsPassed: 0,
  testsFailed: 0,
});

export interface PendingApproval {
  /** Request id the hook waits on. */
  id: string;
  tool: string;
  /** The command, file or URL, when known. */
  detail?: string;
  /** epoch ms the hook stops waiting */
  until: number;
}

export interface TestRun {
  state: 'running' | 'passed' | 'failed';
  command: string;
  /** epoch ms it started or finished */
  at: number;
}

/** One line of ~/.pixel-office/events.jsonl, written by the hook script. */
export interface HookEvent {
  t: number;
  e: string;
  s?: string;
  p?: string;
  n?: string;
  m?: string;
  tool?: string;
  src?: string;
  /** SessionEnd reason: clear, logout, prompt_input_exit, other… */
  r?: string;
  /** PermissionRequest: what the tool wants to do (command, file, URL). */
  d?: string;
  /** PermissionRequest waiting for an answer from the office: request id and seconds it waits. */
  q?: string;
  w?: number;
  a?: string;
}
