import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/** A custom agent defined in .claude/agents (project) or ~/.claude/agents (user). */
export interface AgentDef {
  name: string;
  description: string;
  scope: 'project' | 'user';
  /** Optional `department:` from the agent's front matter. */
  department?: string;
}

const CACHE_MS = 10_000;
const cache = new Map<string, { at: number; defs: AgentDef[] }>();

function userAgentsDir(): string {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(configDir, 'agents');
}

/** Reads `name:` and `description:` from a markdown file's YAML front matter. */
function readFrontMatter(file: string): { name?: string; description?: string; department?: string } {
  let text: string;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      const buf = Buffer.alloc(8192);
      const n = fs.readSync(fd, buf, 0, buf.length, 0);
      text = buf.subarray(0, n).toString('utf8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return {};
  }
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const field = (key: string) => {
    const f = new RegExp(`^${key}:\\s*(.*)$`, 'm').exec(m[1]);
    if (!f) return undefined;
    return f[1].trim().replace(/^(['"])(.*)\1$/, '$2').trim() || undefined;
  };
  return { name: field('name'), description: field('description'), department: field('department') };
}

function readDir(dir: string, scope: AgentDef['scope']): AgentDef[] {
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith('.md') && f.toLowerCase() !== 'readme.md');
  } catch {
    return [];
  }
  return files.map((f) => {
    const fm = readFrontMatter(path.join(dir, f));
    const description = (fm.description ?? '').replace(/\\n/g, ' ').replace(/\s+/g, ' ');
    return {
      name: fm.name || f.slice(0, -3),
      description: description.length > 160 ? description.slice(0, 159) + '…' : description,
      scope,
      ...(fm.department ? { department: fm.department } : {}),
    };
  });
}

/** Custom agents available in a folder: project agents first, then user agents not overridden by them. */
export function listAgentDefs(cwd?: string): AgentDef[] {
  const key = cwd ?? '';
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.defs;
  const project = cwd ? readDir(path.join(cwd, '.claude', 'agents'), 'project') : [];
  const names = new Set(project.map((d) => d.name));
  const user = readDir(userAgentsDir(), 'user').filter((d) => !names.has(d.name));
  const defs = [...project, ...user].sort((a, b) => a.name.localeCompare(b.name));
  cache.set(key, { at: Date.now(), defs });
  return defs;
}

/** A first segment like "transpay-" shared by at least 3 agents is a team prefix, not part of the name. */
export function teamPrefix(names: Iterable<string>): string | undefined {
  const counts = new Map<string, number>();
  for (const n of names) {
    const m = /^([a-z0-9]+)[-_]/i.exec(n);
    if (m) counts.set(m[0].toLowerCase(), (counts.get(m[0].toLowerCase()) ?? 0) + 1);
  }
  let best: string | undefined;
  let bestCount = 2;
  for (const [p, c] of counts) {
    if (c > bestCount) {
      best = p;
      bestCount = c;
    }
  }
  return best;
}

/** "transpay-azure-devops-agent" → "azure devops agent" (team prefix dropped, dashes to spaces). */
export function agentLabel(type: string, known: Iterable<string> = []): string {
  let t = type.includes(':') ? type.split(':').pop()! : type;
  const prefix = teamPrefix([...known, t]);
  if (prefix && t.toLowerCase().startsWith(prefix) && t.length > prefix.length) t = t.slice(prefix.length);
  return t.replace(/[-_]+/g, ' ').trim() || type;
}

/** Agent names that are safe to pass on a shell command line. */
export function isSafeAgentName(name: string): boolean {
  return /^[\w.:-]{1,80}$/.test(name);
}

// ---------------------------------------------------------------- departments

export interface Department {
  id: string;
  name: string;
  color: string;
  /** Agent names (types) in this department. */
  members: string[];
}

interface DeptRule {
  id: string;
  name: string;
  color: string;
  /** Merged into this department when there are more departments than desk columns. */
  parent?: string;
  words: string[];
}

/** Matching order matters: the first department whose words match an agent's name wins. */
const RULES: DeptRule[] = [
  { id: 'security', name: 'Security', color: '#e5584f', parent: 'qa', words: ['security', 'secure', 'pentest', 'vulnerability', 'vuln', 'threat'] },
  { id: 'qa', name: 'QA', color: '#36b979', words: ['qa', 'test', 'tests', 'tester', 'testing', 'quality', 'sonar', 'review', 'reviewer', 'e2e', 'playwright', 'cypress', 'lint', 'linter', 'bug', 'bugs'] },
  { id: 'ui', name: 'UI & UX', color: '#ee6fa0', words: ['ui', 'ux', 'design', 'designer', 'styling', 'style', 'styles', 'css', 'scss', 'theme', 'theming', 'devextreme', 'figma', 'accessibility', 'a11y'] },
  { id: 'ba', name: 'BA', color: '#f2a33c', words: ['ba', 'analyst', 'business', 'bizlogic', 'spec', 'specs', 'srs', 'trd', 'brd', 'requirement', 'requirements', 'story', 'stories', 'product', 'pm', 'po'] },
  { id: 'arch', name: 'Architecture', color: '#f2c14e', parent: 'ba', words: ['architect', 'architecture'] },
  { id: 'devops', name: 'DevOps', color: '#7b83eb', parent: 'support', words: ['devops', 'ops', 'pipeline', 'pipelines', 'ci', 'cd', 'deploy', 'deployment', 'infra', 'infrastructure', 'terraform', 'kubernetes', 'k8s', 'docker', 'azure', 'aws', 'gcp', 'sprint', 'planner'] },
  { id: 'docs', name: 'Docs & Release', color: '#c49a6c', parent: 'support', words: ['doc', 'docs', 'documentation', 'documenter', 'wiki', 'writer', 'notes', 'release', 'releases', 'changelog', 'handoff', 'readme'] },
  { id: 'support', name: 'Support', color: '#a56ee8', words: ['support', 'helpdesk', 'incident', 'incidents', 'triage', 'customer', 'ticket', 'tickets', 'troubleshoot', 'troubleshooting', 'oncall'] },
  { id: 'data', name: 'Data', color: '#2fb3c4', parent: 'dev', words: ['data', 'database', 'db', 'sql', 'etl', 'analytics', 'warehouse'] },
  { id: 'dev', name: 'Dev', color: '#4f86f7', words: ['dev', 'developer', 'development', 'backend', 'frontend', 'fullstack', 'dotnet', 'net', 'csharp', 'java', 'python', 'node', 'react', 'angular', 'api', 'code', 'coder', 'engineer', 'implement', 'implementer', 'refactor', 'programmer', 'integration'] },
];
/** Column order in the working room. */
const DISPLAY_ORDER = ['dev', 'qa', 'ba', 'ui', 'support', 'security', 'arch', 'data', 'devops', 'docs'];
const GENERAL: DeptRule = { id: 'general', name: 'General', color: '#9aa3b4', words: [] };

const tokens = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

function customDept(name: string): DeptRule {
  const known = RULES.find((r) => r.name.toLowerCase() === name.trim().toLowerCase() || r.id === name.trim().toLowerCase());
  if (known) return known;
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  const palette = ['#4f86f7', '#36b979', '#f2a33c', '#ee6fa0', '#a56ee8', '#2fb3c4', '#e5584f', '#f2c14e'];
  return { id: 'custom:' + name.trim().toLowerCase(), name: name.trim(), color: palette[Math.abs(h) % palette.length], words: [] };
}

/** The department an agent belongs to, from its name first and its description second. */
export function classifyAgent(def: { name: string; description?: string; department?: string }, override?: string): DeptRule {
  if (override && override.trim()) return customDept(override);
  if (def.department && def.department.trim()) return customDept(def.department);
  const nameTokens = new Set(tokens(def.name.includes(':') ? def.name.split(':').pop()! : def.name));
  for (const r of RULES) if (r.words.some((w) => nameTokens.has(w))) return r;
  // Name says nothing: score the description, ties go to the rule order.
  const desc = tokens(def.description ?? '');
  let best: DeptRule | undefined;
  let bestScore = 0;
  for (const r of RULES) {
    const score = desc.filter((w) => r.words.includes(w)).length;
    if (score > bestScore) {
      best = r;
      bestScore = score;
    }
  }
  return best ?? GENERAL;
}

/**
 * Group agents into at most `columns` departments. Specific departments (Security, Data, DevOps, …)
 * fold into their broader parent (QA, Dev, Support, …) until they fit; as a last resort the smallest
 * ones share an "Other" column.
 */
export function assignDepartments(
  defs: { name: string; description?: string; department?: string }[],
  columns: number,
  overrides: Record<string, string> = {},
): { departments: Department[]; byAgent: Map<string, string> } {
  const rules = new Map<string, DeptRule>();
  const member = new Map<string, string>(); // agent -> dept id
  for (const d of defs) {
    const r = classifyAgent(d, overrides[d.name]);
    rules.set(r.id, r);
    member.set(d.name, r.id);
  }
  const count = () => {
    const c = new Map<string, number>();
    for (const id of member.values()) c.set(id, (c.get(id) ?? 0) + 1);
    return c;
  };
  const reassign = (from: string, to: string) => {
    for (const [a, id] of member) if (id === from) member.set(a, to);
  };
  let counts = count();
  while (counts.size > columns) {
    const mergeable = [...counts.entries()].filter(([id]) => rules.get(id)?.parent).sort((a, b) => a[1] - b[1]);
    if (!mergeable.length) break;
    const [id] = mergeable[0];
    const parent = RULES.find((r) => r.id === rules.get(id)!.parent)!;
    rules.set(parent.id, parent);
    reassign(id, parent.id);
    counts = count();
  }
  if (counts.size > columns && columns > 0) {
    const sorted = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    const other: DeptRule = { id: 'other', name: 'Other', color: '#9aa3b4', words: [] };
    rules.set(other.id, other);
    for (const [id] of sorted.slice(columns - 1)) reassign(id, other.id);
    counts = count();
  }
  const order = (id: string) => {
    const i = DISPLAY_ORDER.indexOf(id);
    return i >= 0 ? i : id === 'general' || id === 'other' ? 1000 : 500;
  };
  const departments = [...counts.keys()]
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b))
    .map((id) => {
      const r = rules.get(id)!;
      return { id, name: r.name, color: r.color, members: [...member].filter(([, d]) => d === id).map(([a]) => a).sort() };
    });
  return { departments, byAgent: member };
}
