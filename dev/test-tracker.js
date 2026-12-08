// Exercises SessionTracker against a synthetic transcript and (optionally) a real one.
// Usage: node dev/test-tracker.js [path/to/real-session.jsonl]
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { SessionTracker } = require('../out/transcript');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pixel-office-test-'));
const sid = 'test-session';
const file = path.join(dir, sid + '.jsonl');
fs.writeFileSync(file, '');
const ts = () => new Date().toISOString();
const write = (o) => fs.appendFileSync(file, JSON.stringify({ timestamp: ts(), sessionId: sid, ...o }) + '\n');

const tr = new SessionTracker(sid, () => file, 'start');
let t = 1_000_000;
const view = (delay = 7000) => {
  tr.poll(t);
  return tr.activityView(t, delay);
};

assert.strictEqual(view().status, 'idle');
assert.strictEqual(view().label, 'Ready');

write({ type: 'user', message: { role: 'user', content: 'fix the bug' } });
assert.strictEqual(view().status, 'thinking');

write({
  type: 'assistant',
  message: {
    stop_reason: 'tool_use',
    usage: { input_tokens: 5, cache_read_input_tokens: 40000, cache_creation_input_tokens: 1000, output_tokens: 200 },
    content: [{ type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: 'C:/x/src/app.ts' } }],
  },
});
let v = view();
assert.deepStrictEqual([v.status, v.activity, v.icon, v.detail], ['tool', 'type', 'edit', 'app.ts']);
assert.strictEqual(tr.contextUsed, 41205);

t += 8000; // silent for 8s with a pending Edit → probably a permission prompt
assert.strictEqual(view().status, 'permission');
assert.strictEqual(view(0).status, 'tool', 'heuristic disabled with delay 0');

write({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } });
assert.strictEqual(view().status, 'thinking');

write({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't2', name: 'Agent', input: { description: 'Explore code' } }] } });
t += 60_000;
assert.strictEqual(view().status, 'tool', 'long-running Agent tool is not a permission prompt');
write({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', content: 'done' }] } });

write({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't3', name: 'AskUserQuestion', input: { questions: [{ question: 'Which DB?' }] } }] } });
v = view();
assert.deepStrictEqual([v.status, v.detail], ['question', 'Which DB?']);
write({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't3', content: 'Postgres' }] } });

write({ type: 'assistant', message: { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done!' }] } });
v = view();
assert.deepStrictEqual([v.status, v.icon, v.label], ['idle', 'done', 'Waiting for your input']);

// slash-command echo must not start a turn
write({ type: 'user', message: { content: '<command-name>/model</command-name>' } });
assert.strictEqual(view().status, 'idle');

// interrupt ends a turn
write({ type: 'user', message: { content: 'next task' } });
write({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't4', name: 'Bash', input: { command: 'npm test' } }] } });
assert.strictEqual(view().status, 'tool');
write({ type: 'user', message: { content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] } });
assert.strictEqual(view().status, 'idle');

// hooks: precise permission + stop, heuristic off
write({ type: 'user', message: { content: 'deploy it' } });
write({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't5', name: 'Bash', input: { command: 'make deploy' } }] } });
tr.applyHook({ t: Date.now(), e: 'PermissionRequest', s: sid });
assert.strictEqual(view().status, 'permission');
assert.strictEqual(view().label, 'Needs your approval');
write({ type: 'user', timestamp: new Date(Date.now() + 50).toISOString(), message: { content: [{ type: 'tool_result', tool_use_id: 't5', content: 'ok' }] } });
t += 30_000;
assert.strictEqual(view().status, 'thinking', 'no heuristic once hooks are seen');
tr.applyHook({ t: Date.now(), e: 'Stop', s: sid });
assert.strictEqual(view().status, 'idle');

// ai-title + subagents
write({ type: 'ai-title', aiTitle: 'Fix login bug' });
view();
assert.strictEqual(tr.title, 'Fix login bug');
const subDir = path.join(dir, sid, 'subagents');
fs.mkdirSync(subDir, { recursive: true });
fs.writeFileSync(path.join(subDir, 'agent-a1.meta.json'), JSON.stringify({ description: 'Security review', agentType: 'acme-security-reviewer' }));
fs.writeFileSync(
  path.join(subDir, 'agent-a1.jsonl'),
  [
    { type: 'user', isSidechain: true, message: { content: 'review this' } },
    { type: 'assistant', isSidechain: true, message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 's1', name: 'Grep', input: { pattern: 'token' } }] } },
  ].map((o) => JSON.stringify(o)).join('\n') + '\n',
);
tr.pollSubagents(Date.now());
let subs = tr.subagentViews(Date.now());
assert.deepStrictEqual(
  subs.map((s) => [s.name, s.agentType, s.task, s.status, s.icon, s.detail]),
  [['acme-security-reviewer', 'acme-security-reviewer', 'Security review', 'tool', 'search', 'token']],
);
fs.writeFileSync(path.join(subDir, 'agent-a1.meta.json'), JSON.stringify({ description: 'Security review', finished: true }));
const later = Date.now() + 10;
fs.utimesSync(path.join(subDir, 'agent-a1.meta.json'), new Date(later), new Date(later));
tr.pollSubagents(Date.now());
assert.strictEqual(tr.subagentViews(Date.now()).length, 0, 'finished subagent removed');

// skills & rules
const at = (ms) => new Date(Date.now() + ms).toISOString();
write({ type: 'attachment', timestamp: at(100), attachment: { type: 'skill_listing', names: ['xlsx', 'daily-log'] } });
write({ type: 'attachment', timestamp: at(200), attachment: { type: 'instructions', files: [{ path: 'D:/Repo/CLAUDE.md', type: 'Project' }] } });
write({ type: 'user', timestamp: at(300), message: { content: '<command-message>daily-log</command-message>\n<command-name>/daily-log</command-name>' } });
write({ type: 'attachment', timestamp: at(400), attachment: { type: 'invoked_skills', skills: [{ name: 'daily-log' }] } });
write({ type: 'assistant', timestamp: at(500), message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'k1', name: 'Skill', input: { skill: 'quality-gate' } }] } });
v = view();
assert.deepStrictEqual([v.icon, v.label, v.detail], ['skill', 'Using skill', 'quality-gate']);
write({ type: 'attachment', timestamp: at(600), attachment: { type: 'nested_memory', path: 'D:\\Repo\\.claude\\rules\\dotnet\\testing.md', content: { type: 'Project' } } });
write({ type: 'attachment', timestamp: at(700), attachment: { type: 'invoked_skills', skills: [{ name: 'daily-log' }, { name: 'quality-gate' }] } });
view();
assert.deepStrictEqual([...tr.skills.values()].map((s) => [s.name, s.count]), [['daily-log', 1], ['quality-gate', 1]], 're-attachments are not counted twice');
assert.deepStrictEqual([...tr.rules.values()].map((r) => [r.name, r.kind]), [['Repo/CLAUDE.md', 'project'], ['testing', 'rule']]);
assert.deepStrictEqual(tr.events.map((e) => `${e.kind}:${e.name}`), ['skill:daily-log', 'skill:quality-gate', 'rule:testing'], 'instruction files at startup do not flash');

// agent names
const { agentLabel, teamPrefix, isSafeAgentName } = require('../out/agents');
const team = ['acme-azure-devops-agent', 'acme-code-reviewer', 'acme-jpm-api-agent', 'devops-sprint-planner'];
assert.strictEqual(teamPrefix(team), 'acme-');
assert.strictEqual(teamPrefix(['acme-a', 'acme-b']), undefined, 'two agents are not a team prefix');
assert.strictEqual(agentLabel('acme-azure-devops-agent', team), 'azure devops agent');
assert.strictEqual(agentLabel('devops-sprint-planner', team), 'devops sprint planner');
assert.strictEqual(agentLabel('general-purpose', team), 'general purpose');
assert.strictEqual(agentLabel('plugin:code-reviewer', team), 'code reviewer');
assert.strictEqual(agentLabel('acme-azure-devops-agent'), 'acme azure devops agent', 'no prefix stripped without context');
assert.ok(isSafeAgentName('acme-azure-devops-agent') && isSafeAgentName('plugin:x_y.z'));
assert.ok(!isSafeAgentName('x; rm -rf /') && !isSafeAgentName('a b') && !isSafeAgentName(''));

// MCP tools
const { parseMcpName, mcpActivity } = require('../out/toolInfo');
assert.deepStrictEqual(parseMcpName('mcp__azure-devops__wit_query'), { server: 'azure-devops', tool: 'wit_query' });
assert.deepStrictEqual(parseMcpName('mcp__claude_ai_Microsoft_365__outlook_email_search'), { server: 'Microsoft 365', tool: 'outlook_email_search' });
assert.strictEqual(parseMcpName('Read'), undefined);
assert.strictEqual(mcpActivity('wit_query'), 'read');
assert.strictEqual(mcpActivity('take_screenshot'), 'read');
assert.strictEqual(mcpActivity('wit_work_item_write'), 'type', 'write verbs win over read verbs');
assert.strictEqual(mcpActivity('click'), 'type');
assert.strictEqual(mcpActivity('frobnicate'), 'type', 'unknown verbs count as work');

write({ type: 'user', message: { content: 'check the board' } });
write({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'm1', name: 'mcp__azure-devops__wit_query', input: {} }] } });
v = view(0);
assert.deepStrictEqual([v.status, v.activity, v.icon, v.label, v.detail, v.server], ['tool', 'read', 'mcp', 'azure-devops', 'wit query', 'azure-devops']);
write({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'm1', content: 'ok' }] } });
write({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'm2', name: 'mcp__azure-devops__wit_work_item_write', input: {} }] } });
v = view(0);
assert.deepStrictEqual([v.activity, v.server], ['type', 'azure-devops']);
write({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'm2', content: 'ok' }] } });
write({ type: 'assistant', message: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'm3', name: 'mcp__chrome-devtools__click', input: {} }] } });
write({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'm3', content: 'ok' }] } });
v = view(0);
assert.strictEqual(v.server, undefined, 'no server once the MCP call has finished');
assert.deepStrictEqual(
  [...tr.mcp.values()].map((m) => [m.server, m.count, m.lastTool]),
  [['azure-devops', 2, 'wit_work_item_write'], ['chrome-devtools', 1, 'click']],
);


// Session origin and title, used to match a closed Claude Code chat tab to its session.
write({ type: 'user', entrypoint: 'claude-vscode', message: { role: 'user', content: 'hi' } });
write({ type: 'ai-title', aiTitle: 'Pixel Agents VS Code extension work' });
view();
assert.strictEqual(tr.entrypoint, 'claude-vscode');
assert.strictEqual(tr.title, 'Pixel Agents VS Code extension work');
write({ type: 'custom-title', customTitle: 'My rename' });
write({ type: 'ai-title', aiTitle: 'Something newer' });
view();
assert.strictEqual(tr.title, 'My rename');
const { tabMatchesTitle } = require('../out/toolInfo');
assert.ok(tabMatchesTitle('Pixel Agents VS Code ext…', 'Pixel Agents VS Code extension work'));
assert.ok(tabMatchesTitle('Short title  ', 'Short title'));
assert.ok(!tabMatchesTitle('Short title', 'Short title, longer'));
assert.ok(tabMatchesTitle('Claude Code', undefined));
assert.ok(!tabMatchesTitle('Claude Code', 'Anything'));
assert.ok(!tabMatchesTitle('…', 'Anything'));
console.log('synthetic transcript: all assertions passed');

// Partial line written in two chunks must be parsed once complete.
const f2 = path.join(dir, 'chunk.jsonl');
fs.writeFileSync(f2, '');
const tr2 = new SessionTracker('chunk', () => f2, 'start');
const line = JSON.stringify({ type: 'user', message: { content: 'héllo ünïcode' } });
const buf = Buffer.from(line + '\n');
fs.appendFileSync(f2, buf.subarray(0, 20));
tr2.poll(1);
assert.strictEqual(tr2.turnActive, false);
fs.appendFileSync(f2, buf.subarray(20));
tr2.poll(2);
assert.strictEqual(tr2.turnActive, true);
console.log('chunked writes: ok');

// Test runs, git commit / push, compaction, model
{
  const f3 = path.join(dir, 'shell.jsonl');
  fs.writeFileSync(f3, '');
  const w = (o) => fs.appendFileSync(f3, JSON.stringify({ timestamp: new Date().toISOString(), sessionId: 'shell', ...o }) + '\n');
  const tr3 = new SessionTracker('shell', () => f3, 'start');
  let t3 = 5_000_000;
  const poll = () => tr3.poll((t3 += 100));
  const bash = (id, command) =>
    w({ type: 'assistant', message: { model: 'claude-sonnet-5-5', stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });
  const result = (id, content, is_error) => w({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, ...(is_error ? { is_error } : {}) }] } });

  w({ type: 'user', message: { content: 'run the tests' } });
  bash('b1', 'cd app && npm test');
  poll();
  assert.strictEqual(tr3.model, 'claude-sonnet-5-5');
  assert.deepStrictEqual([tr3.test.state, tr3.test.command], ['running', 'cd app && npm test']);
  result('b1', 'Tests: 2 failed, 40 passed');
  poll();
  assert.strictEqual(tr3.test.state, 'failed', 'failure text counts even on exit 0');
  bash('b2', 'dotnet test src/App.Tests');
  result('b2', 'Passed!  - Failed: 0, Passed: 12');
  poll();
  assert.strictEqual(tr3.test.state, 'passed');
  bash('b3', 'npx vitest run');
  result('b3', 'Exit code 1\nboom', true);
  poll();
  assert.strictEqual(tr3.test.state, 'failed', 'is_error means failed');
  bash('b4', 'npm run build');
  result('b4', 'ok');
  poll();
  assert.strictEqual(tr3.test.command, 'npx vitest run', 'a build is not a test run');

  bash('g1', 'git add -A && git commit -m "Fix login redirect" && git push origin main');
  result('g1', '[main 1a2b3c] Fix login redirect');
  poll();
  const kinds = tr3.events.map((e) => e.kind + ':' + e.name);
  assert.ok(kinds.includes('commit:Fix login redirect'), kinds.join());
  assert.ok(kinds.includes('push:push'), kinds.join());
  bash('g2', 'git commit -m "nope"');
  result('g2', 'Exit code 1\nnothing to commit', true);
  poll();
  assert.ok(!tr3.events.some((e) => e.name === 'nope'), 'a failed commit is not an event');
  bash('g3', 'git status');
  result('g3', 'clean');
  poll();
  assert.strictEqual(tr3.events.filter((e) => e.kind === 'commit').length, 1);

  w({ type: 'system', subtype: 'compact_boundary', content: 'Conversation compacted' });
  poll();
  assert.ok(tr3.events.some((e) => e.kind === 'compact'));
  console.log('tests, git and compaction: ok');
}

// Departments
{
  const { classifyAgent, assignDepartments } = require('../out/agents');
  const id = (name, description, department) => classifyAgent({ name, description, department }).id;
  assert.strictEqual(id('acme-qa-engineer'), 'qa');
  assert.strictEqual(id('unit-test-writer'), 'qa');
  assert.strictEqual(id('security-reviewer'), 'security');
  assert.strictEqual(id('trd-analyst'), 'ba');
  assert.strictEqual(id('ui-designer'), 'ui');
  assert.strictEqual(id('angular-styling'), 'ui');
  assert.strictEqual(id('angular-dev'), 'dev');
  assert.strictEqual(id('database-expert'), 'data');
  assert.strictEqual(id('azure-devops-agent'), 'devops');
  assert.strictEqual(id('release-notes'), 'docs');
  assert.strictEqual(id('helpdesk-bot'), 'support');
  assert.strictEqual(id('helper', 'Writes unit tests and checks test coverage'), 'qa'); // from the description
  assert.strictEqual(id('helper', 'Does things'), 'general');
  assert.strictEqual(id('wiki-writer', '', 'QA'), 'qa'); // front matter wins
  assert.strictEqual(classifyAgent({ name: 'qa-engineer' }, 'Platform').name, 'Platform'); // setting wins

  const names = ['angular-dev', 'angular-styling', 'azure-devops-agent', 'bizlogic-documenter', 'code-reviewer', 'database-expert', 'devextreme-expert', 'devops-agent', 'dotnet-analyser', 'dotnet-backend', 'jpm-api-agent', 'qa-engineer', 'release-doc-generator', 'release-handoff', 'release-notes', 'security-reviewer', 'solution-architect', 'solution-documenter', 'sonar-fixer', 'spec-author', 'trd-analyst', 'ui-designer', 'unit-test-writer', 'wiki-writer'];
  const { departments, byAgent } = assignDepartments(names.map((name) => ({ name })), 5);
  assert.deepStrictEqual(departments.map((d) => d.name), ['Dev', 'QA', 'BA', 'UI & UX', 'Support']);
  assert.strictEqual(byAgent.get('security-reviewer'), 'qa'); // Security folded into QA
  assert.strictEqual(byAgent.get('database-expert'), 'dev'); // Data folded into Dev
  assert.strictEqual(byAgent.get('release-notes'), 'support'); // Docs folded into Support
  // Room to spare: specific departments stay on their own.
  const wide = assignDepartments(['qa-engineer', 'security-reviewer', 'angular-dev'].map((name) => ({ name })), 5);
  assert.deepStrictEqual(wide.departments.map((d) => d.name), ['Dev', 'QA', 'Security']);
  // Nothing left to fold: the smallest share an "Other" column.
  const many = assignDepartments(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => ({ name: n, department: 'Team ' + n })), 3);
  assert.strictEqual(many.departments.length, 3);
  assert.strictEqual(many.departments[2].name, 'Other');
  console.log('departments: ok');
}

{
  // Chat window: transcript records become chat lines.
  const { ChatReader } = require('../out/chat');
  const file = path.join(dir, 'chat.jsonl');
  const ts = '2026-12-07T10:00:00.000Z';
  const rec = (o) => JSON.stringify({ timestamp: ts, uuid: 'u' + Math.random(), ...o }) + '\n';
  fs.writeFileSync(
    file,
    rec({ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: '<system-reminder>ignore me</system-reminder>Add a printer' } }) +
      rec({ type: 'user', isMeta: true, message: { role: 'user', content: 'meta' } }) +
      rec({ type: 'user', origin: { kind: 'task-notification' }, message: { role: 'user', content: '<task-notification>x</task-notification>' } }) +
      rec({ type: 'assistant', message: { content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'On it.' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test', description: 'Run the tests' } }] } }) +
      rec({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true, content: 'boom' }] } }) +
      rec({ type: 'user', message: { role: 'user', content: '<command-name>/compact</command-name><command-args>keep it short</command-args>' } }) +
      rec({ type: 'system', subtype: 'compact_boundary' }) +
      rec({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user]' }] } }) +
      rec({ type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'helper text' }] } }),
  );
  const r = new ChatReader(file);
  const got = r.read().map((e) => [e.k, e.text || e.label || '', e.error, e.full].filter((x) => x !== undefined));
  assert.deepStrictEqual(got, [
    ['you', 'Add a printer'],
    ['claude', 'On it.'],
    ['tool', 'Running', 'npm test'],
    ['result', '', true],
    ['you', '/compact keep it short'],
    ['note', 'Conversation compacted'],
    ['note', 'Interrupted'],
  ]);
  fs.appendFileSync(file, rec({ type: 'assistant', message: { content: [{ type: 'text', text: 'Fixed.' }] } }));
  assert.deepStrictEqual(r.read().map((e) => e.text), ['Fixed.']);
  assert.deepStrictEqual(r.read(), []);
  console.log('chat lines: ok');
}

// Task board, change receipt and usage stats
{
  const { editLines, dayKey } = require('../out/transcript');
  assert.deepStrictEqual(editLines('a\nb\nc', 'a\nB\nc'), { added: 1, removed: 1 });
  assert.deepStrictEqual(editLines('a\nb', 'a\nb\nc\nd'), { added: 2, removed: 0 });
  assert.deepStrictEqual(editLines('', 'x\ny\n'), { added: 2, removed: 0 });

  const file = path.join(dir, 'work.jsonl');
  const t0 = Date.parse('2026-12-08T09:00:00Z');
  const at = (s) => new Date(t0 + s * 1000).toISOString();
  const rec = (s, o) => JSON.stringify({ timestamp: at(s), ...o }) + '\n';
  const usage = { input_tokens: 100, cache_creation_input_tokens: 50, cache_read_input_tokens: 1000, output_tokens: 20 };
  fs.writeFileSync(
    file,
    rec(0, { type: 'user', message: { role: 'user', content: 'Fix the parser' } }) +
      // One reply written as two records with the same id and usage: tokens count once.
      rec(2, { type: 'assistant', message: { id: 'm1', usage, content: [{ type: 'tool_use', id: 'e1', name: 'Edit', input: { file_path: '/p/a.ts', old_string: 'x\ny', new_string: 'x\nY\nz' } }] } }) +
      rec(2, { type: 'assistant', message: { id: 'm1', usage, content: [{ type: 'tool_use', id: 'w1', name: 'Write', input: { file_path: '/p/new.md', content: '# Hi\n\ntext\n' } }] } }) +
      rec(3, { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'e1', content: 'ok' }, { type: 'tool_result', tool_use_id: 'w1', content: 'File created successfully at: /p/new.md' }] } }) +
      rec(4, { type: 'assistant', message: { id: 'm2', usage: { ...usage, output_tokens: 30 }, content: [
        { type: 'tool_use', id: 'td', name: 'TodoWrite', input: { todos: [{ content: 'Read code', status: 'completed' }, { content: 'Fix bug', status: 'in_progress' }, { content: 'Add test', status: 'pending' }] } },
        { type: 'tool_use', id: 'ag', name: 'Agent', input: { description: 'Review the fix', subagent_type: 'code-reviewer' } },
        { type: 'tool_use', id: 'bg', name: 'Agent', input: { description: 'Write docs', run_in_background: true } },
        { type: 'tool_use', id: 'b1', name: 'Bash', input: { command: 'npm test' } },
        { type: 'tool_use', id: 'bad', name: 'Edit', input: { file_path: '/p/b.ts', old_string: 'q', new_string: 'r' } },
      ] } }) +
      rec(5, { type: 'user', message: { role: 'user', content: [
        { type: 'tool_result', tool_use_id: 'ag', content: 'looks good' },
        { type: 'tool_result', tool_use_id: 'bg', content: 'Async agent launched' },
        { type: 'tool_result', tool_use_id: 'b1', content: 'Tests: 12 passed' },
        { type: 'tool_result', tool_use_id: 'bad', is_error: true, content: 'String not found' },
      ] } }) +
      rec(65, { type: 'assistant', message: { id: 'm3', stop_reason: 'end_turn', content: [{ type: 'text', text: 'Done.' }] } }) +
      rec(66, { type: 'system', subtype: 'stop_hook_summary' }),
  );
  const tr = new SessionTracker('work', () => file, 'start');
  tr.poll(Date.now());
  assert.deepStrictEqual(tr.todos.map((x) => x.status), ['done', 'active', 'pending']);
  assert.deepStrictEqual(tr.delegations.map((d) => [d.task, d.agent, d.status]), [['Review the fix', 'code-reviewer', 'done'], ['Write docs', undefined, 'active']]);
  assert.ok(tr.receipt, 'receipt after the turn');
  assert.deepStrictEqual(tr.receipt.files.map((f) => [f.path, f.added, f.removed, !!f.created]), [['/p/a.ts', 2, 1, false], ['/p/new.md', 3, 0, true]]);
  const s = tr.stats;
  assert.strictEqual(s.turns, 1, 'one turn, though both end_turn and the stop summary end it');
  assert.strictEqual(s.workMs, 65_000);
  assert.strictEqual(s.tokensIn, 300);
  assert.strictEqual(s.tokensOut, 50);
  assert.strictEqual(s.cacheRead, 2000);
  assert.strictEqual(s.tools, 7);
  assert.strictEqual(s.filesChanged, 2);
  assert.strictEqual(s.testsPassed, 1);
  assert.strictEqual(tr.daily.get(dayKey(t0)).turns, 1);

  // The background helper reports back; a TaskCreate / TaskUpdate list.
  fs.appendFileSync(
    file,
    rec(70, { type: 'user', message: { role: 'user', content: '<task-notification><tool-use-id>bg</tool-use-id><status>completed</status></task-notification>' } }) +
      rec(71, { type: 'assistant', message: { id: 'm4', content: [{ type: 'tool_use', id: 'tc1', name: 'TaskCreate', input: { subject: 'Ship it' } }, { type: 'tool_use', id: 'tu1', name: 'TaskUpdate', input: { taskId: '1', status: 'in_progress' } }] } }),
  );
  tr.poll(Date.now());
  assert.strictEqual(tr.delegations[1].status, 'done');
  assert.deepStrictEqual(tr.todos.at(-1), { id: '1', text: 'Ship it', status: 'active' });
  console.log('task board, receipt and stats: ok');
}

const real = process.argv[2];
if (real) {
  const r = new SessionTracker(path.basename(real, '.jsonl'), () => real, 2 * 1024 * 1024);
  r.poll(Date.now());
  r.pollSubagents(Date.now());
  console.log('real session:', JSON.stringify({ ...r.activityView(Date.now(), 7000), title: r.title, context: r.contextUsed, model: r.requestedModel }));
}
fs.rmSync(dir, { recursive: true, force: true });
