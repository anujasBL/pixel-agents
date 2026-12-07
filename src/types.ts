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
  a?: string;
}
