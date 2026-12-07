# Pixel Office for Claude Code

A tiny pixel-art office in your VS Code panel where every Claude Code agent is a character.
Agents waiting for you relax in the **lounge**; when you give one a task it hurries to its **desk**
in the office, types while editing or running commands, reads while searching, raises a flag when it
needs your approval, and heads back to the lounge when it's done.

## Features

- **Launch agents from the office.** Click **+ Agent**, pick a character, a name and a project folder.
  A VS Code terminal opens running `claude --session-id <id>`, so each character is tied to its own session.
- **Live activity.** Each character shows what its agent is doing:
  - typing for Edit / Write / Bash, reading for Read / Grep / Glob / WebFetch
  - a speech bubble with the current tool (pencil, magnifier, terminal, globe…)
  - **amber `!`** with a pulsing desk when it needs your approval, **blue `?`** when it asks you a question
  - **green ✓** when the turn is over and it's waiting for your next prompt
- **Office and lounge.** Two rooms joined by a doorway. Busy agents (thinking, running tools, waiting
  for approval) work at their own desk. A few seconds after a turn ends, the agent walks to the lounge
  (sofas, armchairs, kitchen) and waits there for your next prompt. Newly launched agents start in the lounge.
- **Going home.** When a session ends, its lead waves goodbye ("👋 going home") and walks out of the green exit in
  the office's left wall. Unshipped commits still land in the outbox. Its desk is freed and forgotten:
  a new session gets a fresh seat. A session ends when:
  - its Pixel Office terminal is closed;
  - its Claude Code chat tab is closed (matched by the tab's title; if two open sessions share a title,
    the idle timeout decides);
  - Claude Code reports `SessionEnd` (needs **Precise status** hooks; also covers the sidebar and other terminals);
  - otherwise, after `externalIdleMinutes` without activity.
- **Subagents** spawned via the `Agent` tool appear as helpers at nearby desks and leave when done.
  They are named after their agent type (`.claude/agents`), e.g. `acme-azure-devops-agent` →
  "azure devops agent": a first segment shared by 3+ of your agents (a team prefix) is dropped.
  The tooltip shows the full agent type and the task it was given.
- **Lounge life.** The lounge (right room) has a sofa corner, a coffee bar with an espresso machine,
  a snack vending machine, a game corner (wall TV, console, bean bags), two arcade cabinets and a pool table. Agents waiting
  for a call wander off now and then: they brew a coffee (steam, then they carry the mug around), grab a
  snack, play a racing game on the TV (a second agent often joins), play an arcade shooter, or shoot pool. Balls really roll,
  bounce and drop into pockets. A call always wins: they drop everything and head to a desk.
- **Leads.** Every Claude Code session is a lead: it wears a small gold crown, its name tag has a ★ and a
  gold border, and its tooltip shows a ★ Lead badge plus the team currently working for it. Roster agents
  and helpers it calls don't wear crowns; their tooltips say who they're working for.
- **Leads table.** Leads sit together at a long table on a red rug below the department desks, with a
  "★ LEADS" plate on its front: 8 seats that fill from the middle out. Helpers they call sit at the nearest
  free desks. When the table is full, extra leads take a desk as before. Sessions started as a roster agent
  (`--agent`) still sit with their department. Switch it off (`pixelOffice.leadTable`) for a shorter office.
- **Speech bubbles.** Agents say what's going on beside their heads:
  - a lead calling a teammate: "Hey devops agent, I need you!", and the teammate: "On it: <its task>";
  - a teammate finishing: "Done! Here's my report", and the lead: "Thanks, devops agent!";
  - a lead finishing its turn ("I'm done ✓", "Done. Your turn!"), asking for approval or with a question;
  - test results ("Tests pass ✓", "Tests failed ✗ Fixing…"), a new session ("Hi! Ready when you are")
    and one going home ("Bye! Going home 👋").

  Bubbles avoid each other: they flip to the other side of the head or stack higher.
- **Sounds.** A chime when an agent needs you or finishes. Short action tones for calls, reports, commits,
  pushes, compaction, test passes and failures, arrivals and goodbyes. Optional quiet lo-fi background
  music, generated on the fly. The speaker button in the toolbar mutes everything at once.
- **Agent roster.** Every custom agent in `.claude/agents` (and `~/.claude/agents`) is a character
  waiting in the lounge, each with its own look. When a session calls one (the `Agent` tool with that
  `subagent_type`), that character gets up, walks to its department's desks and works; when the task is
  done it waves and walks back. Hover it to see who called it and the task; click a waiting agent to
  start a session as that agent. Built-in agents (Explore, Plan, …) still appear as helpers.
  `pixelOffice.agentRoster`: `all` (default), `project` or `off`.
- **Departments.** The office's five desk columns are grouped into departments worked out from your
  agents, e.g. Dev, QA, BA, UI & UX and Support. Each column has a coloured floor zone and a plaque on
  the wall; hover a plaque to see its members and who is working. An agent's department comes from its
  name (`qa-engineer` → QA, `trd-analyst` → BA, `ui-designer` → UI & UX), else from its description.
  Only departments that have agents appear. With more than five, the specific ones fold into broader
  ones: Security → QA, Architecture → BA, Data → Dev, DevOps and Docs & Release → Support. To choose
  yourself, add `department: QA` to an agent's front matter or use `pixelOffice.departmentOverrides`.
  Session leads take the back-row desks, so the front rows stay free for department agents.
- **Rules cabinet & skills library.** In the office's back-right corner stand a filing cabinet and a
  bookcase. When an agent loads a rule (CLAUDE.md, `.claude/rules`, memory) it gets up, pulls out a
  cabinet drawer, carries a manila folder back to its seat and reads it. When it uses a skill it fetches
  a gold manual from the bookcase the same way. Several rules loaded together are fetched in one trip.
  Hover the cabinet or bookcase to see every rule or skill in use in the office and who has it.
- **Office equipment.** Along the front wall stand a printer, a web globe and a "Ship it" outbox:
  - **Printer**: when an agent writes a doc (`.md`, `.txt`, `.rst`, `.adoc`…) it walks over, the
    pages feed out, and it brings back a printout that lies on its desk for a while. Hover the printer
    for the recent print log.
  - **Web globe**: while an agent searches or browses the web it stands at the globe, which spins fast
    and sends out signal waves.
  - **Ship it outbox**: each `git commit` is a parcel the agent carries to the outbox (even if its turn
    has just ended). A `git push` launches a rocket from the outbox out through the window, taking the
    parcels with it. Hover the outbox for the commits waiting to be pushed and the last push.
  - **Whiteboard**: after 20 s of thinking without a break an agent goes to the whiteboard and fills a
    fresh sheet with notes and a diagram (a light bulb when it's got it). If someone else has the board,
    it paces beside its desk instead.
- **At the desk.**
  - **Tests**: a lamp on the monitor (or laptop) blinks amber while tests run (`npm test`, `pytest`,
    `dotnet test`, `go test`…), turns green when they pass and red with a puff of smoke when they fail.
  - **Terminal**: a green glow spills round the screen while a command runs; back-row laptops show the prompt.
  - **Search**: a magnifier sweeps over the page.
  - **Approval or question**: the agent puts its hand up; waiting for approval, it rings a bell.
  - **Model**: the desk's nameplate (or laptop logo) shows the model in its colour: Opus purple,
    Sonnet blue, Haiku green, Fable orange. The tooltip names the model.
- **Context as coffee.** A cup beside each lead's name tag drains as the context window fills (amber,
  then red). Past 85 % the agent yawns. When the conversation is compacted, it files a box of old
  context in the rules cabinet and the cup is full again.
- **Teamwork.** A lead calling an agent throws it a paper plane; the agent flies a yellow one back when
  it reports. Hover a lead or a team member to tie the team together with dashed gold lines.
- **Time of day.** The windows show the real sky (dawn, day with clouds, sunset, night with stars and a
  moon), the wall clock tells the local time, and after dark the office dims to lamp light at occupied
  seats and the glow of the lounge's screens and machines.
- **Settings.** The ⚙ button in the toolbar opens switches for the chime, action tones, background music,
  speech bubbles, the leads table, day and night, paper planes and rockets, sessions started elsewhere,
  and approving from the office.
  Each is a VS Code setting, so it is remembered. **All settings…** (or *Pixel Office: Open Settings*)
  opens the full list.
- **Office layout.** The **Layout** button in the toolbar (or *Pixel Office: Change Office Layout*)
  picks the furniture; each option shows a small floor plan in your department colours:
  - **Team tables** (default): two shared 4-seat tables per department, 8 seats each. Two sit facing
    you behind laptops, two with their backs to you, their screens showing what they're doing. The
    table's divider takes the department colour.
  - **Bullpen**: three team tables per department, 12 seats each, for big rosters.
  - **Desks**: one desk each, 3 per department.
  - **Cubicles**: desks with partition walls trimmed in the department colour, 3 per department.

  The choice is saved in `pixelOffice.layout`; each layout remembers its own seats.
- **Orientation.** The switch next to **Layout** (or *Pixel Office: Change Office Orientation*) arranges the
  two rooms: **Wide** (office and lounge side by side) or **Stacked** (office on top, lounge underneath),
  which suits a tall pane beside the Claude Code chat. **Auto** (default, marked "A") picks whichever shows
  the office bigger for the pane's shape, and changes as you resize. Saved in `pixelOffice.orientation`.
  Either way, the rooms widen to fill the pane (up to 12 extra columns each): the department columns spread
  apart and the lounge's furniture groups move apart, so there are no empty bars at the sides. When a resize
  settles on a clearly different shape, the office reloads with the new width and everyone is placed again.
- **Custom agents.** The launcher lists the agents in the folder's `.claude/agents` and your
  `~/.claude/agents`. Pick one to start `claude --agent <name>`; the character is named after it.
  A session started without `--agent` (a plain chat, or one from the Claude Code extension) is
  named after its session title, because it isn't running as any particular agent.
- **Skills.** When an agent uses a skill (the `Skill` tool, or you type `/some-skill`), it shows a book
  bubble and a gold `✦ skill-name` tag. Each skill used puts a coloured sticker on the back of its monitor.
- **Rules.** When Claude Code loads a rule file (`.claude/rules/**`, nested `CLAUDE.md`), the agent
  shows a `§` bubble and a lavender `§ rule-name` tag. A stack of rule books grows on its desk
  (1 book for 1+ rules, up to 4 for 10+). The transcript records which rules were *loaded*,
  not whether they were followed.
- **MCP servers.** An MCP tool call (`mcp__<server>__<tool>`) shows a plug bubble in that server's colour
  (azure-devops blue, chrome-devtools yellow, others get a stable colour from the name). The pose
  follows the tool's verb: `get/list/search/query/…` reads, `create/update/write/click/…` types.
  Each agent's desk gets a small hub with one light per server it has used; the light blinks while
  that server is being called. A shared **server rack** against the partition blinks in server
  colours whenever any agent or subagent is making an MCP call. Hover the rack to see the calls
  running now and per-server totals for the office.
- **Tooltip** lists the skills used (with counts), MCP servers used (with counts and the last tool),
  and the rules & instruction files loaded in the session.
- **Office name.** A nameplate on the office wall and the panel title show the office's name
  (default: the workspace name). Click the sign, or run **Pixel Office: Rename Office**, to change it;
  it is saved in the workspace settings as `pixelOffice.officeName`.
- **Context meter** in each chip and tooltip (tokens used vs. context window).
- **Talk to your agents.** Click a lead (or a teammate working for it) to open its card:
  - **Open terminal / Open chat** jumps to where the session runs: its Pixel Office terminal, or its
    Claude Code chat tab (reopened if you closed the tab).
  - **Message** sends a prompt. A terminal agent gets it at once and says "You: …" in a blue bubble.
    A chat-tab agent opens its chat with the message filled in: press Enter there to send it.
    While it waits for an answer, answer that first.
  - **■ Stop** interrupts a busy agent (Esc in its terminal). For a chat tab it opens the chat: press Esc there.
  - **Approve from the office** (opt-in, see below): when an agent asks to use a tool, the card shows
    the request (e.g. `Bash: npm test -- --coverage`) with **Allow**, **Deny**, **Deny & stop** (ends its
    turn) and **Answer in the chat instead**, plus a countdown.

  Sessions running in a terminal outside VS Code can be watched but not messaged or stopped.
- **Chat window.** **💬 Chat** on a lead's card opens its conversation, read from its transcript: your prompts
  (blue, right), its replies (left, with code blocks), and its tool calls folded into "6 steps · Running npm test"
  lines (click to unfold, click a step for the full command; failures are marked ✗). It follows along live, shows
  what the agent is doing, a waiting approval (with Allow / Deny when **Approve from the office** is on) and a
  ■ Stop. Type below to message it the same way as from the card (Enter sends, Shift+Enter for a new line).
  - **▾ Collapse** shrinks it to its title bar, with a count of new messages; click the bar to open it again.
  - **⤢ Expand** spreads it over the office in a centred reading column; **⤡** puts it back in the corner.

  The window remembers which chat was open and how, across reloads. It shows the last 3 MB of the transcript.
- **Click a chip** to jump straight to its terminal or chat. **×** on a chip closes that agent.
- **External sessions**: Claude Code sessions for the open workspace that were started elsewhere
  (another terminal, the Claude Code extension) show up too, named after their AI-generated title.
- **Status bar** item with agent count and how many need you; optional chime.
- Survives window reloads: agents re-attach to their restored terminals.

## How it works

Claude Code writes every session to `~/.claude/projects/<project-slug>/<session-id>.jsonl`.
Pixel Office tails those files (no network, nothing is sent anywhere) and derives state from:

| Transcript record | Meaning |
|---|---|
| `user` with text | a turn starts |
| `assistant` `tool_use` / `user` `tool_result` | a tool starts / finishes |
| `assistant` with `stop_reason: "end_turn"`, `system:stop_hook_summary`, `[Request interrupted…]` | turn over |
| `assistant.message.usage` | context size |
| `ai-title` | session name for external sessions |
| `Skill` tool_use, `attachment: invoked_skills`, `<command-name>/skill</command-name>` | skills used |
| `attachment: nested_memory`, `attachment: instructions` | rules / instruction files loaded |
| `tool_use` named `mcp__<server>__<tool>` | MCP server call (`claude_ai_` prefix dropped from the name) |
| `<session-id>/subagents/*.meta.json` | running subagents |

### Precise status (optional hooks)

The transcript has no record for "waiting for permission". Without hooks, Pixel Office guesses:
a tool call with no result for `pixelOffice.permissionTimeoutSeconds` (default 7 s) is shown as
"Probably waiting for approval". A long build can trigger this guess even though no approval is needed.

For exact status, click **Precise status** in the toolbar (or run **Pixel Office: Install Claude Code Hooks**).
This copies a small Node script to `~/.pixel-office/hook.js` and registers it in `~/.claude/settings.json`
for `UserPromptSubmit`, `Stop`, `Notification`, `PermissionRequest`, `SessionStart` and `SessionEnd`. A backup of
your settings is saved as `settings.json.pixel-office-backup`. The script appends a status line to
`~/.pixel-office/events.jsonl` and exits 0 straight away, so it doesn't change what Claude does.
Hooks also let an agent follow its terminal across `/clear`, and send a lead home the moment its session ends.
If you installed hooks before 0.13, click **Precise status** again: the button reappears whenever the
installed hooks are out of date. Remove them with **Pixel Office: Remove Claude Code Hooks**.
Hooks need `node` on your PATH.

#### Approve from the office

Turn on **Approve from the office** in ⚙ (`pixelOffice.approveFromOffice`, off by default; it needs the
hooks above). Then, while the Pixel Office panel is **visible**, a permission request waits for your
answer in the office for up to `pixelOffice.approvalWaitSeconds` (default 30 s) before Claude Code
shows its usual dialog. Your answer goes back through a file in `~/.pixel-office/decisions/`.

The trade-off: Claude Code waits for hooks before it shows its own dialog, so during that time you can
only answer from the office. Click **Answer in the chat instead** to stop waiting at once. When the
panel is hidden or closed, or VS Code is not running, the hook doesn't wait at all (the office reports
that it is visible every few seconds; a report older than 12 s counts as gone).

## Settings

| Setting | Default | |
|---|---|---|
| `pixelOffice.officeName` | | Name on the wall sign and panel title; empty = workspace name |
| `pixelOffice.layout` | `teamTables` | Office furniture: `teamTables`, `bullpen`, `desks` or `cubicles` (also the Layout button) |
| `pixelOffice.orientation` | `auto` | Rooms side by side (`wide`), office above lounge (`stacked`), or `auto` by pane shape |
| `pixelOffice.agentRoster` | `all` | Custom agents waiting in the lounge: `all`, `project` (only .claude/agents) or `off` |
| `pixelOffice.departments` | `true` | Group the desk columns into departments worked out from your agents |
| `pixelOffice.departmentOverrides` | `{}` | Put agents in departments yourself, e.g. `{ "code-reviewer": "QA" }` |
| `pixelOffice.claudeCommand` | `claude` | Command that starts Claude Code |
| `pixelOffice.claudeArgs` | | Extra arguments, e.g. `--model opus` |
| `pixelOffice.showExternalSessions` | `true` | Show sessions started outside Pixel Office |
| `pixelOffice.externalIdleMinutes` | `15` | Remove idle external sessions after this long |
| `pixelOffice.permissionTimeoutSeconds` | `7` | Approval guess without hooks; `0` disables it |
| `pixelOffice.sound` | `true` | Chime when an agent needs you or finishes |
| `pixelOffice.muted` | `false` | Mute every sound (the speaker button) |
| `pixelOffice.actionTones` | `true` | Tones for calls, reports, commits, pushes, compaction and tests |
| `pixelOffice.music` | `false` | Quiet generated lo-fi background music |
| `pixelOffice.speechBubbles` | `true` | Speech bubbles ("Hey devops agent, I need you!", "I'm done ✓") |
| `pixelOffice.leadTable` | `true` | Seat session leads together at their own table |
| `pixelOffice.dayNight` | `true` | Sky and lights follow your clock; off = always daytime |
| `pixelOffice.effects` | `true` | Paper planes for calls and reports, rockets for pushes |
| `pixelOffice.approveFromOffice` | `false` | Answer permission requests in the office while it's visible (needs hooks) |
| `pixelOffice.approvalWaitSeconds` | `30` | How long a request waits for you in the office (5–110 s) before Claude Code asks |
| `pixelOffice.contextWindow` | `0` | Context window for the meter; `0` = auto (200k / 1M) |

## Build & install

```bash
npm install
npm run package          # compiles and produces pixel-office-0.1.0.vsix
code --install-extension pixel-office-0.1.0.vsix
```

Then open the **Pixel Office** tab in the bottom panel (or run **Pixel Office: Show Office**).

### Develop

- `F5` in VS Code runs the extension in an Extension Development Host.
- `dev/preview.html` opens the office in a normal browser with fake agents ("Cycle statuses",
  "Add agent", "Remove agent"), handy for working on the art.
- `npm run compile && node dev/test-tracker.js [some-session.jsonl]` tests the transcript state machine.

## Limitations

- The office takes 55% of the floor and the lounge 45%. The office seats 40 with team tables (60 in the bullpen, 15 with desks or cubicles); the lounge holds about 55 agents comfortably and 95 at a squeeze. Big rosters get crowded: set `pixelOffice.agentRoster` to `project` or `off`. A called agent whose department column is full takes the nearest free desk, or stands beside its caller's desk if none is free. A department with more busy agents than seats overflows into its neighbours' seats.
- Without hooks, a `/clear` is followed only if that agent's terminal is the focused one when the new session starts.
- Transcript format details are internal to Claude Code and may change between versions.

## Credits

Inspired by [Pixel Agents](https://github.com/pixel-agents-hq/pixel-agents) by Pablo De Lucca.
This is an independent implementation; all art here is drawn procedurally in `media/sprites.js`.
