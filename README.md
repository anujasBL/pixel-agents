# Pixel HQ for Claude Code

A tiny pixel-art office in your VS Code panel where every Claude Code agent is a character.
Agents waiting for you relax in the **lounge**; when you give one a task it hurries to its **desk**
in the office, types while editing or running commands, reads while searching, raises a flag when it
needs your approval, and heads back to the lounge when it's done.

> **Private by design.** Pixel HQ makes no network requests and sends nothing anywhere. It only reads the
> Claude Code session files already on your machine. The one change it makes outside its own folder is
> optional: **Precise status** adds hooks to `~/.claude/settings.json`, after saving a backup, and you can
> remove them with one command. [Details below](#what-it-reads-and-changes).

[Source on GitHub](https://github.com/anujasBL/pixel-hq) · [Report an issue](https://github.com/anujasBL/pixel-hq/issues) · [VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=semindra-labs.pixel-hq) · [Open VSX](https://open-vsx.org/extension/semindra-labs/pixel-hq) (Cursor, Windsurf, VSCodium)

[![Pixel HQ in 20 seconds: agents at work, a teammate called by paper plane, a rocket on every push, confetti when tests pass and hoops in the lounge](docs/media/pixel-hq-launch.gif)](docs/media/pixel-hq-launch.mp4)

**Pixel HQ in 20 seconds.** [Watch it with sound](docs/media/pixel-hq-launch.mp4) (MP4, 8 MB).

![Pixel HQ: agents at work in the office while others relax in the lounge](docs/media/overview.gif)

## Getting started

**Install.** Search for **Pixel HQ** in the Extensions view. VS Code installs it from the Marketplace; Cursor, Windsurf and VSCodium
install it from [Open VSX](https://open-vsx.org/extension/semindra-labs/pixel-hq). Or [build it yourself](#build--install).

1. **Have Claude Code ready.** Pixel HQ shows your Claude Code sessions; it doesn't run Claude itself.
   Sessions from the Claude Code extension show up on their own. To launch agents from the office,
   the `claude` command needs to work in a terminal.
2. **Open the office.** Pixel HQ lives in the **bottom panel**, next to Terminal and Problems. After
   installing, open it in any of these ways:
   - **View → Open View…**, type **Pixel HQ** and press Enter;
   - the Command Palette (`Ctrl+Shift+P`, or `Cmd+Shift+P` on macOS) → **Pixel HQ: Show Office**;
   - show the panel (`Ctrl+J`, or `Cmd+J` on macOS) and click its **Pixel HQ** tab;
   - once agents are around, click the robot count in the status bar.
3. **Put your agents to work.** Click **+ Agent** to start a new Claude Code session in a terminal, or just
   use Claude Code as usual: every session for the open workspace walks into the office.
4. **Optional: precise status.** Click **Precise status** in the toolbar to install small Claude Code hooks,
   so the office knows exactly when an agent is waiting for your approval (see [below](#precise-status-optional-hooks)).

Tip: drag the **Pixel HQ** tab into the side bar if you'd rather have the office beside your code.

## Features at a glance

**Watch them work**
- **[Teamwork](#teamwork)**: a lead calls a teammate with a paper plane; it walks to its department's desk, works, then reports back.
- **[Ship it](#ship-it)**: every commit is a parcel in the outbox, and a push launches a rocket out of the window.
- **[Office and lounge](#office-and-lounge)**: busy agents work at their desks; when they're done they take a coffee break in the lounge.
- **[Live activity](#live-activity)**: agents type, read, put a hand up for approval and show ✓ when their turn is over.
- **[Rules & skills](#rules-cabinet--skills-library)**: agents fetch rule folders from the cabinet and skill manuals from the bookcase.
- **[Office equipment](#office-equipment)**: docs come out of the printer, web searches spin the globe, long thinks go to the whiteboard.
- **[Task board](#task-board)** and **[change receipt](#change-receipt)**: each lead's to-do list on sticky notes, and the files each turn changed.
- **[Context as coffee](#context-as-coffee)**: a cup drains as the context window fills and refills after compaction.
- **[At the desk](#at-the-desk)** and **[MCP servers](#mcp-servers)**: test lamps, terminal glow, model-coloured nameplates and a blinking server rack.

**Office life**
- **[Hoops](#hoops)**: drag back from the ball and shoot, or play a 30-second shootout for a best score.
- **[Play the lounge games](#play-the-lounge-games)**: throw darts at the board, rally at ping-pong, or drag back from the pool cue ball and clear the rack.
- **[Lounge life](#lounge-life)**: idle agents play pool, darts, ping-pong, chess, video games and arcade machines, and grab coffee and snacks.
- **[Seasons](#seasons)**: string lights, Santa hats and a tree for Christmas; pumpkins and witch hats for Halloween; snow, leaves, blossoms and bunting the rest of the year.
- **[Celebrations](#celebrations)**: confetti and cheering teammates when tests pass.
- **[Time of day](#time-of-day)**: the windows show the real sky, and the office dims to lamp light after dark.
- **[Office cat](#office-cat)**: Pixel wanders, naps and visits the agents.
- **[Going home](#going-home)**: a lead waves goodbye and walks out when its session ends.

**Work with them**
- **[Talk to your agents](#talk-to-your-agents)**: message, stop, or approve tool requests from an agent's card.
- **[Chat window](#chat-window)**: follow a lead's conversation live and reply from the office.
- **[Launch agents](#launch-agents-from-the-office)**: start a Claude Code session, or one of your custom agents, with **+ Agent**.
- **[Daily report](#daily-report)** and **[Record a GIF](#record-a-gif)**: print your day as a receipt; record the office to share.
- **[Notifications](#notifications)**: approvals, questions and finished turns while the office is out of sight.
- **[Open it from Claude Code](#open-it-from-claude-code)** with `/pixel-hq`, or give it **[its own window](#its-own-window)**.

**Make it yours**
- **[Office layout](#office-layout)** and **[orientation](#orientation)**: team tables, bullpen, desks or cubicles, side by side or stacked.
- **[Departments](#departments)**: desk columns grouped into Dev, QA, BA, UI & UX and Support from your agents.
- **[Settings & sounds](#settings--sounds)**: chimes, action tones, lo-fi music and a switch for every effect.

## Features in action

### Teamwork

![A lead calls a code reviewer, who walks to the QA desks, then reports back](docs/media/call-agent.gif)

Every custom agent in `.claude/agents` (and `~/.claude/agents`) is a character
waiting in the lounge, each with its own look. When a session calls one (the `Agent` tool with that
`subagent_type`), that character gets up, walks to its department's desks and works; when the task is
done it waves and walks back. Hover it to see who called it and the task; click a waiting agent to
start a session as that agent. Built-in agents (Explore, Plan, …) still appear as helpers.
`pixelOffice.agentRoster`: `all` (default), `project` or `off`.

**Subagents** spawned via the `Agent` tool appear as helpers at nearby desks and leave when done.
They are named after their agent type (`.claude/agents`), e.g. `acme-azure-devops-agent` →
"azure devops agent": a first segment shared by 3+ of your agents (a team prefix) is dropped.
The tooltip shows the full agent type and the task it was given.

A lead calling an agent throws it a paper plane; the agent flies a yellow one back when
it reports. Hover a lead or a team member to tie the team together with dashed gold lines.

Agents say what's going on beside their heads:
- a lead calling a teammate: "Hey devops agent, I need you!", and the teammate: "On it: <its task>";
- a teammate finishing: "Done! Here's my report", and the lead: "Thanks, devops agent!";
- a lead finishing its turn ("I'm done ✓", "Done. Your turn!"), asking for approval or with a question;
- test results ("Tests pass ✓", "Tests failed ✗ Fixing…"), a new session ("Hi! Ready when you are")
  and one going home ("Bye! Going home 👋").

Bubbles avoid each other: they flip to the other side of the head or stack higher.

### Hoops

![Shooting hoops in the lounge: a 30-second shootout ends with a new best score](docs/media/hoops.gif)

There's a basketball hoop on the lounge wall and a ball on the floor. Drag back from the ball, aim with
the dotted arc, and let go to shoot, like a slingshot. A swish is 3 points, a basket off the rim or the
backboard is 2, and the far spots are worth 1 more. Make three in a row and you're on fire: the ball
leaves a trail and baskets count double until you miss. Agents in the lounge react ("Nothing but net!",
"So close!"), and the cat sometimes chases a loose ball.

Click the hoop for a 30-second shootout. The score and the clock show at the bottom of the office, and a
new best gets confetti and a cheer. Esc or **Stop** ends it early. Hide the hoop with
**Hoop in the lounge** in the ⚙ menu, or `pixelOffice.hoops`.

### Ship it

![Commits land in the outbox, then a push launches a rocket](docs/media/ship-it.gif)

Each `git commit` is a parcel the agent carries to the outbox (even if its turn
has just ended). A `git push` launches a rocket from the outbox out through the window, taking the
parcels with it. Hover the outbox for the commits waiting to be pushed and the last push.

### Lounge life

![Agents playing pool, video games and arcade machines in the lounge](docs/media/lounge-life.gif)

![The lounge with a chess game, a ping-pong match, darts and pool going, dressed for Christmas](docs/media/lounge-games.png)

The lounge (right room) has a sofa corner, a coffee bar with an espresso machine,
a snack vending machine, a game corner (wall TV, console, bean bags), two arcade cabinets, a pool table, a ping-pong table, a dart board and a chess table. Agents waiting
for a call wander off now and then: they brew a coffee (steam, then they carry the mug around), grab a
snack, play a racing game on the TV (a second agent often joins), play an arcade shooter, or shoot pool. Balls really roll,
bounce and drop into pockets.

- **Ping-pong**: two players rally across the net, the ball bouncing on each half, until someone misses and serves again.
- **Darts**: up to two players throw at the board above the coffee bar. The darts stay in the board, in the thrower's shirt colour, and a bullseye gets a sparkle. After six darts the board is cleared.
- **Chess**: two players sit at the table and take turns; pieces move, get taken, and a new game starts when a king falls.

A lone player waits for company, so a second agent often joins. A call always wins: they drop everything and head to a desk.

### Play the lounge games

The agents aren't the only ones who get to play. Three of the lounge games are yours to try, each with a best score that is remembered:

| Game | How to play |
|---|---|
| 🎯 **Darts** | Click the dart board, then click to throw. Your aim drifts, so time the click for when the crosshair is on the bull. Six darts: bullseye 50, outer bull 25, the thin outer ring 30, the wide ring 10. |
| 🏓 **Ping-pong** | Click the table, then move the pointer up and down to work your red paddle. Each return scores a point, and beating the other player scores 5 more. Three misses and the game is over. |
| 🎱 **Pool** | Drag back from the white cue ball and let go to shoot; the further back, the harder. Clear the rack in the fewest shots. Re-rack from the scoreboard. |

A scoreboard appears at the bottom while you play. **Esc** (or **Stop**) ends a game, and the agents step aside while you play. Chess is for the agents to enjoy. Turn the playable games off with
**Playable lounge games** in the ⚙ menu, or `pixelOffice.games`.

### Celebrations

![Tests pass: confetti, cheering teammates and the cat runs over](docs/media/celebration.gif)

When tests pass, confetti falls over the lead, it waves, and up to three teammates nearby cheer
("Nice! 🎉", "Woohoo!"). The office cat runs over to join in. Turn the confetti off with
**Paper planes, rockets and confetti** in the ⚙ menu.

### Talk to your agents

![Messaging an agent from its card, then stopping it](docs/media/agent-card.gif)

Click a lead (or a teammate working for it) to open its card:
- **Open terminal / Open chat** jumps to where the session runs: its Pixel HQ terminal, or its
  Claude Code chat tab (reopened if you closed the tab).
- **Message** sends a prompt. A terminal agent gets it at once and says "You: …" in a blue bubble.
  A chat-tab agent opens its chat with the message filled in: press Enter there to send it.
  While it waits for an answer, answer that first.
- **■ Stop** interrupts a busy agent (Esc in its terminal). For a chat tab it opens the chat: press Esc there.
- **Approve from the office** (opt-in, see below): when an agent asks to use a tool, the card shows
  the request (e.g. `Bash: npm test -- --coverage`) with **Allow**, **Deny**, **Deny & stop** (ends its
  turn) and **Answer in the chat instead**, plus a countdown.

Sessions running in a terminal outside VS Code can be watched but not messaged or stopped.

![Approving a tool request from the office](docs/media/approve-from-office.gif)

### Chat window

![Following a lead’s conversation in the chat window](docs/media/chat-window.gif)

**💬 Chat** on a lead's card opens its conversation, read from its transcript: your prompts
(blue, right), its replies (left, with code blocks), and its tool calls folded into "6 steps · Running npm test"
lines (click to unfold, click a step for the full command; failures are marked ✗). It follows along live, shows
what the agent is doing, a waiting approval (with Allow / Deny when **Approve from the office** is on) and a
■ Stop. Type below to message it the same way as from the card (Enter sends, Shift+Enter for a new line).
- **▾ Collapse** shrinks it to its title bar, with a count of new messages; click the bar to open it again.
- **⤢ Expand** spreads it over the office in a centred reading column; **⤡** puts it back in the corner.

The window remembers which chat was open and how, across reloads. It shows the last 3 MB of the transcript.

### Office and lounge

![Agents finish, walk to the lounge, then hurry back to their desks](docs/media/desk-and-lounge.gif)

Two rooms joined by a doorway. Busy agents (thinking, running tools, waiting
for approval) work at their own desk. Newly launched agents start in the lounge.

When a session lead finishes, it stays at its desk for 5 minutes waiting for more work. It waves now and then
and asks "Got more work for me?". Hover over it to see how long until its break. If you send no new prompt in
that time, it walks to the lounge for a coffee break (sofas, armchairs, kitchen) and waits there for your next
prompt. Change the wait under **Lead waits for more work** in the ⚙ menu, or with
`pixelOffice.leadWaitMinutes`. Set it to Off and the lead heads to the lounge a few seconds after its turn.
Helpers and roster agents still go to the lounge as soon as they finish.

### Live activity

![Agents typing, reading, asking and finishing at the leads table](docs/media/live-activity.gif)

Each character shows what its agent is doing:
- typing for Edit / Write / Bash, reading for Read / Grep / Glob / WebFetch
- a speech bubble with the current tool (pencil, magnifier, terminal, globe…)
- **amber `!`** with a pulsing desk when it needs your approval, **blue `?`** when it asks you a question
- **green ✓** when the turn is over and it's waiting for your next prompt

### Time of day

![The office from sunset to night to morning](docs/media/time-of-day.gif)

The windows show the real sky (dawn, day with clouds, sunset, night with stars and a
moon), the wall clock tells the local time, and after dark the office dims to lamp light at occupied
seats and the glow of the lounge's screens and machines.

### Seasons

![The office at dusk, dressed for Christmas](docs/media/seasons-christmas.png)

The office dresses up for the time of year, following your clock's calendar:

| Season | When | What changes |
|---|---|---|
| Christmas | Dec 1 to Jan 2 | Blinking string lights, a wreath on the door, decorated trees, Santa hats, snow and a snowman in the windows |
| Halloween | Oct 20 to Nov 1 | Orange and purple lights, glowing pumpkins, cobwebs, hanging spiders, witch hats, bats and bare trees outside |
| Winter | rest of Dec to Feb | Icicles, snowy plants, beanies, falling snow |
| Spring | Mar to May | Flower garlands, blossoming plants, falling petals, green hills |
| Summer | Jun to Aug | Bunting, sunflowers, straw hats, a high sun |
| Autumn | Sep to Nov | Leaf garlands, orange and red leaves falling past the windows |

![The office on a Halloween night](docs/media/seasons-halloween.png)

Leads keep their crowns; everyone else gets the season's hat. After dark the lights glow and the pumpkins
and trees light up. Turn it off with **Seasonal decorations** in the ⚙ menu (`pixelOffice.seasons`), or
fix one theme all year with `pixelOffice.season` (for example `halloween`, or `auto` to follow the calendar).

### Rules cabinet & skills library

![An agent fetches a rule folder from the cabinet and a manual from the bookcase](docs/media/rules-and-skills.gif)

In the office's back-right corner stand a filing cabinet and a
bookcase. When an agent loads a rule (CLAUDE.md, `.claude/rules`, memory) it gets up, pulls out a
cabinet drawer, carries a manila folder back to its seat and reads it. When it uses a skill it fetches
a gold manual from the bookcase the same way. Several rules loaded together are fetched in one trip.
Hover the cabinet or bookcase to see every rule or skill in use in the office and who has it.

When an agent uses a skill (the `Skill` tool, or you type `/some-skill`), it shows a book
bubble and a gold `✦ skill-name` tag. Each skill used puts a coloured sticker on the back of its monitor.

When Claude Code loads a rule file (`.claude/rules/**`, nested `CLAUDE.md`), the agent
shows a `§` bubble and a lavender `§ rule-name` tag. A stack of rule books grows on its desk
(1 book for 1+ rules, up to 4 for 10+). The transcript records which rules were *loaded*,
not whether they were followed.

### Office cat

![Pixel the office cat naps, gets a pat and wanders off to visit an agent](docs/media/office-cat.gif)

Pixel, the office cat, wanders the office and the lounge, sits beside the agents for a while, and curls
up for naps (with a little "z z z"). Click it for a meow and a heart. Hide it with **Office cat** in the ⚙
menu, or `pixelOffice.pet`.

### Office equipment

Around the office stand a printer, a web globe and a whiteboard:

**Printer**: when an agent writes a doc (`.md`, `.txt`, `.rst`, `.adoc`…) it walks over, the
pages feed out, and it brings back a printout that lies on its desk for a while. Hover the printer
for the recent print log; click it for [today's report](#daily-report).

![An agent prints the README it wrote](docs/media/printer.gif)

**Web globe**: while an agent searches or browses the web it stands at the globe, which spins fast
and sends out signal waves.

![An agent browsing the web at the globe](docs/media/web-globe.gif)

**Whiteboard**: after 20 s of thinking without a break an agent goes to the whiteboard and fills a
fresh sheet with notes and a diagram (a light bulb when it's got it). If someone else has the board,
it paces beside its desk instead. The rest of the time the whiteboard is the [task board](#task-board).

![A long think at the whiteboard](docs/media/whiteboard.gif)

### Task board

![Sticky notes on the task board, ticked off as a lead works through its list](docs/media/task-board.gif)

When a lead keeps a to-do list (Claude Code's todo or task tools), the whiteboard turns into a task
board with a column of sticky notes per lead (up to three), in the lead's shirt colour: done notes are
ticked and faded, the one in progress is bright. A lead without a list shows the helpers it has sent
off instead. Hover the board for every lead's full list. The lead's card shows the progress too:
"📋 2 of 5 tasks done · now: Add the print errand".

### Change receipt

![A lead finishes a turn and its card lists the files it changed](docs/media/change-receipt.gif)

When a turn ends with files changed, the lead says "Changed 3 files · +57 −12" and its card gets a
receipt: each file with the lines added and removed, and whether it was created or rewritten. Click a
file to open its diff (the Git change view, or the file itself outside a Git repository).

### Context as coffee

![A nearly empty coffee cup refills after compaction](docs/media/context-coffee.gif)

A cup beside each lead's name tag drains as the context window fills (amber,
then red). Past 85 % the agent yawns. When the conversation is compacted, it files a box of old
context in the rules cabinet and the cup is full again.

### Record a GIF

![Recording a GIF of the office from the toolbar](docs/media/record-gif.gif)

The ⏺ button in the toolbar (or **Pixel HQ: Record a GIF of the Office**) records 8 seconds of the
office; click it again to stop early. The GIF is made on your machine and you choose where to save it.
It is about 760 pixels wide and usually well under 1 MB.

### Daily report

![Clicking the printer prints today's report as a receipt](docs/media/daily-report.gif)

Click the printer, choose **Today's report…** in the ⚙ menu, or run **Pixel HQ: Today's Report** to
print the day as a receipt: sessions, turns, time spent working, tool calls, files and lines changed,
commits and pushes, test runs, tokens in and out, and a line per session. ◀ and ▶ step through the last
14 days, and **Copy as text** puts it on the clipboard for a stand-up note. The numbers come from your
Claude Code transcripts and are kept in VS Code's storage on your machine.

### At the desk

![A test lamp blinking amber, turning green, then red with smoke](docs/media/tests.gif)

- **Tests**: a lamp on the monitor (or laptop) blinks amber while tests run (`npm test`, `pytest`,
  `dotnet test`, `go test`…), turns green when they pass and red with a puff of smoke when they fail.
- **Terminal**: a green glow spills round the screen while a command runs; back-row laptops show the prompt.
- **Search**: a magnifier sweeps over the page.
- **Approval or question**: the agent puts its hand up; waiting for approval, it rings a bell.
- **Model**: the desk's nameplate (or laptop logo) shows the model in its colour: Opus purple,
  Sonnet blue, Haiku green, Fable orange. The tooltip names the model.

![Nameplates take the colour of each agent’s model](docs/media/models.gif)

### MCP servers

![MCP calls light up the server rack](docs/media/mcp-servers.gif)

An MCP tool call (`mcp__<server>__<tool>`) shows a plug bubble in that server's colour
(azure-devops blue, chrome-devtools yellow, others get a stable colour from the name). The pose
follows the tool's verb: `get/list/search/query/…` reads, `create/update/write/click/…` types.
Each agent's desk gets a small hub with one light per server it has used; the light blinks while
that server is being called. A shared **server rack** against the partition blinks in server
colours whenever any agent or subagent is making an MCP call. Hover the rack to see the calls
running now and per-server totals for the office.

### Launch agents from the office

![Launching a new agent from the office](docs/media/launch-agent.gif)

Click **+ Agent**, pick a character, a name and a project folder.
A VS Code terminal opens running `claude --session-id <id>`, so each character is tied to its own session.

The launcher lists the agents in the folder's `.claude/agents` and your
`~/.claude/agents`. Pick one to start `claude --agent <name>`; the character is named after it.
A session started without `--agent` (a plain chat, or one from the Claude Code extension) is
named after its session title, because it isn't running as any particular agent.

### Departments

![Department plaques, their tooltips and switching departments off and on](docs/media/departments.gif)

The office's five desk columns are grouped into departments worked out from your
agents, e.g. Dev, QA, BA, UI & UX and Support. Each column has a coloured floor zone and a plaque on
the wall; hover a plaque to see its members and who is working. An agent's department comes from its
name (`qa-engineer` → QA, `trd-analyst` → BA, `ui-designer` → UI & UX), else from its description.
Only departments that have agents appear. With more than five, the specific ones fold into broader
ones: Security → QA, Architecture → BA, Data → Dev, DevOps and Docs & Release → Support. To choose
yourself, add `department: QA` to an agent's front matter or use `pixelOffice.departmentOverrides`.
Session leads take the back-row desks, so the front rows stay free for department agents.

### Office layout

![Switching between team tables, bullpen, desks and cubicles](docs/media/layouts.gif)

The **Layout** button in the toolbar (or *Pixel HQ: Change Office Layout*)
picks the furniture; each option shows a small floor plan in your department colours:
- **Team tables** (default): two shared 4-seat tables per department, 8 seats each. Two sit facing
  you behind laptops, two with their backs to you, their screens showing what they're doing. The
  table's divider takes the department colour.
- **Bullpen**: three team tables per department, 12 seats each, for big rosters.
- **Desks**: one desk each, 3 per department.
- **Cubicles**: desks with partition walls trimmed in the department colour, 3 per department.

The choice is saved in `pixelOffice.layout`; each layout remembers its own seats.

### Orientation

![Switching the rooms between wide and stacked](docs/media/orientation.gif)

The switch next to **Layout** (or *Pixel HQ: Change Office Orientation*) arranges the
two rooms: **Wide** (office and lounge side by side) or **Stacked** (office on top, lounge underneath),
which suits a tall pane beside the Claude Code chat. **Auto** (default, marked "A") picks whichever shows
the office bigger for the pane's shape, and changes as you resize. Saved in `pixelOffice.orientation`.
Either way, the rooms widen to fill the pane (up to 12 extra columns each): the department columns spread
apart and the lounge's furniture groups move apart, so there are no empty bars at the sides. When a resize
settles on a clearly different shape, the office reloads with the new width and everyone is placed again.

### Going home

![A lead says goodbye and walks out of the exit](docs/media/going-home.gif)

When a session ends, its lead waves goodbye ("👋 going home") and walks out of the green exit in
the office's left wall. Unshipped commits still land in the outbox. Its desk is freed and forgotten:
a new session gets a fresh seat. A session ends when:
- its Pixel HQ terminal is closed;
- its Claude Code chat tab is closed (matched by the tab's title; if two open sessions share a title,
  the idle timeout decides);
- Claude Code reports `SessionEnd` (needs **Precise status** hooks; also covers the sidebar and other terminals);
- otherwise, after `externalIdleMinutes` without activity.

### Leads

Every Claude Code session is a lead: it wears a small gold crown, its name tag has a ★ and a
gold border, and its tooltip shows a ★ Lead badge plus the team currently working for it. Roster agents
and helpers it calls don't wear crowns; their tooltips say who they're working for.

Leads sit together at a long table on a red rug below the department desks, with a
"★ LEADS" plate on its front: 8 seats that fill from the middle out. Helpers they call sit at the nearest
free desks. When the table is full, extra leads take a desk as before. Sessions started as a roster agent
(`--agent`) still sit with their department. Switch it off (`pixelOffice.leadTable`) for a shorter office.

### Notifications

When an agent needs your approval, has a question, or finishes a turn that took more than 20 seconds,
VS Code shows a notification, but only while you can't see the office: another panel is open, or VS Code
is in the background. A request has **Allow** / **Deny** (when **Approve from the office** is on),
**Open terminal** or **Open chat**, and **Show office**. A finished turn says what changed and whether
the tests passed ("Ada finished: changed 3 files (+57 −12), tests passed ✓"). Set
`pixelOffice.notifications` to `always` or `off` to change when they appear.

### Settings & sounds

![Switching speech bubbles and day and night from the settings menu](docs/media/settings.gif)

The ⚙ button in the toolbar opens these settings: a volume slider; switches for the chime, action tones,
background music, speech bubbles, the leads table, day and night, paper planes, rockets and confetti,
the office cat, seasonal decorations, the playable lounge games, the hoop, sessions started elsewhere, approving from the office and showing the office when a session
starts; how long a lead waits for more work; and links to add the `/pixel-hq` command and to today's report.
Each is a VS Code setting, so it is remembered. **All settings…** (or *Pixel HQ: Open Settings*)
opens the full list.

A chime when an agent needs you or finishes. Short action tones for calls, reports, commits,
pushes, compaction, test passes and failures, arrivals and goodbyes. Optional quiet lo-fi background
music, generated on the fly. The speaker button in the toolbar mutes everything at once. To change the
volume, scroll over the speaker button or use the slider in the ⚙ menu. Volume 70 is the default, and 100 is
about twice as loud.

### Its own window

To give the office a window of its own, click the pop-out button at the right end of the toolbar, the
window icon in the panel's title bar, or run **Pixel HQ: Open in New Window**. You can move that window
to another monitor or maximise it. Everything still works there: chat, approvals, the agent card, settings
and sounds. While it is open, the panel shows a note with **Show window** and **Bring it back**.

To put the office back in the panel, close the window, click the toolbar button again, or run
**Pixel HQ: Move Office Back to the Panel**. If you restart VS Code with the window open, VS Code reopens it.
The window needs desktop VS Code 1.90 or later. Where floating windows are not available, such as VS Code in
a browser, the office opens as an editor tab instead.

### Open it from Claude Code

Choose **Add /pixel-hq to Claude Code…** in the ⚙ menu (or run **Pixel HQ: Add the /pixel-hq Command to
Claude Code**). Then, in any Claude Code session, in a terminal or the chat panel:

| Type | To |
| --- | --- |
| `/pixel-hq` | show the office |
| `/pixel-hq window` | open it in a window of its own |
| `/pixel-hq dock` | put it back in the panel |
| `/pixel-hq report` | open today's report |
| `/pixel-hq record` | record a GIF of the office |

It adds `~/.claude/commands/pixel-hq.md` and a small Node script in `~/.pixel-office`. The command runs only
that script, which hands a `vscode://semindra-labs.pixel-hq/…` link to VS Code. Claude then answers with one short
line, so each use is a tiny turn. The first time, VS Code asks whether Pixel HQ may open the link. Remove the
command from the same menu, or with **Pixel HQ: Remove the /pixel-hq Command from Claude Code**.

The links work on their own too, e.g. `code --open-url vscode://semindra-labs.pixel-hq/report` from any terminal.

To have the office come up by itself, turn on **Show the office when a session starts** (⚙ menu, or
`pixelOffice.showOnSessionStart`). It doesn't take focus. With the office in the panel, sessions started in a
terminal are skipped, so the panel stays on that terminal.

### And more

- **Tooltip** lists the skills used (with counts), MCP servers used (with counts and the last tool),
  and the rules & instruction files loaded in the session.
- **Office name.** A nameplate on the office wall and the panel title show the office's name
  (default: the workspace name). Click the sign, or run **Pixel HQ: Rename Office**, to change it;
  it is saved in the workspace settings as `pixelOffice.officeName`.
- **Context meter** in each chip and tooltip (tokens used vs. context window).
- **Click a chip** to jump straight to its terminal or chat. **×** on a chip closes that agent.
- **External sessions**: Claude Code sessions for the open workspace that were started elsewhere
  (another terminal, the Claude Code extension) show up too, named after their AI-generated title.
- **Status bar** item with agent count and how many need you; optional chime.
- Survives window reloads: agents re-attach to their restored terminals.

## How it works

Claude Code writes every session to `~/.claude/projects/<project-slug>/<session-id>.jsonl`.
Pixel HQ tails those files and derives state from:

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

### What it reads and changes

- **Network:** none. Pixel HQ makes no requests and sends no telemetry; nothing leaves your machine.
- **Reads:** Claude Code's session files in `~/.claude/projects/`, your `.claude/agents` folders, and (with hooks) `~/.pixel-office/events.jsonl`.
- **Writes:** only its own state in VS Code's storage and `~/.pixel-office/`, plus the optional hooks below.
- **`~/.claude/settings.json`:** untouched unless you click **Precise status**; then a backup is saved first, and **Pixel HQ: Remove Claude Code Hooks** undoes it.

### Precise status (optional hooks)

The transcript has no record for "waiting for permission". Without hooks, Pixel HQ guesses:
a tool call with no result for `pixelOffice.permissionTimeoutSeconds` (default 7 s) is shown as
"Probably waiting for approval". A long build can trigger this guess even though no approval is needed.

For exact status, click **Precise status** in the toolbar (or run **Pixel HQ: Install Claude Code Hooks**).
This copies a small Node script to `~/.pixel-office/hook.js` and registers it in `~/.claude/settings.json`
for `UserPromptSubmit`, `Stop`, `Notification`, `PermissionRequest`, `SessionStart` and `SessionEnd`. A backup of
your settings is saved as `settings.json.pixel-office-backup`. The script appends a status line to
`~/.pixel-office/events.jsonl` and exits 0 straight away, so it doesn't change what Claude does.
Hooks also let an agent follow its terminal across `/clear`, and send a lead home the moment its session ends.
If you installed hooks before 0.13, click **Precise status** again: the button reappears whenever the
installed hooks are out of date. Remove them with **Pixel HQ: Remove Claude Code Hooks**.
Hooks need `node` on your PATH.

#### Approve from the office

Turn on **Approve from the office** in ⚙ (`pixelOffice.approveFromOffice`, off by default; it needs the
hooks above). Then, while the Pixel HQ panel is **visible**, a permission request waits for your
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
| `pixelOffice.showExternalSessions` | `true` | Show sessions started outside Pixel HQ |
| `pixelOffice.externalIdleMinutes` | `15` | Remove idle external sessions after this long |
| `pixelOffice.permissionTimeoutSeconds` | `7` | Approval guess without hooks; `0` disables it |
| `pixelOffice.sound` | `true` | Chime when an agent needs you or finishes |
| `pixelOffice.muted` | `false` | Mute every sound (the speaker button) |
| `pixelOffice.volume` | `70` | Volume of every sound, 0 to 100 (slider in the ⚙ menu, or scroll over the speaker) |
| `pixelOffice.leadWaitMinutes` | `5` | Minutes a lead waits at its desk for more work before a coffee break; `0` = straight to the lounge |
| `pixelOffice.actionTones` | `true` | Tones for calls, reports, commits, pushes, compaction and tests |
| `pixelOffice.music` | `false` | Quiet generated lo-fi background music |
| `pixelOffice.speechBubbles` | `true` | Speech bubbles ("Hey devops agent, I need you!", "I'm done ✓") |
| `pixelOffice.leadTable` | `true` | Seat session leads together at their own table |
| `pixelOffice.dayNight` | `true` | Sky and lights follow your clock; off = always daytime |
| `pixelOffice.effects` | `true` | Paper planes for calls and reports, rockets for pushes, confetti when tests pass |
| `pixelOffice.pet` | `true` | Pixel, the office cat |
| `pixelOffice.hoops` | `true` | A basketball hoop in the lounge, with 30-second shootouts |
| `pixelOffice.games` | `true` | Playable lounge games: darts, ping-pong and the pool cue ball |
| `pixelOffice.seasons` | `true` | Seasonal decorations: lights, hats, plants and weather in the windows |
| `pixelOffice.season` | `auto` | Fix a theme (`spring`, `summer`, `autumn`, `winter`, `halloween`, `christmas`) or follow the calendar with `auto` |
| `pixelOffice.notifications` | `whenHidden` | VS Code notifications for approvals, questions and finished turns: `whenHidden`, `always` or `off` |
| `pixelOffice.showOnSessionStart` | `false` | Bring the office into view, without taking focus, when a Claude Code session starts |
| `pixelOffice.approveFromOffice` | `false` | Answer permission requests in the office while it's visible (needs hooks) |
| `pixelOffice.approvalWaitSeconds` | `30` | How long a request waits for you in the office (5–110 s) before Claude Code asks |
| `pixelOffice.contextWindow` | `0` | Context window for the meter; `0` = auto (200k / 1M) |

## Build & install

```bash
npm install
npm run package          # compiles and produces releases/pixel-hq-<version>.vsix
code --install-extension releases/pixel-hq-<version>.vsix
```

Then open the **Pixel HQ** tab in the bottom panel (or run **Pixel HQ: Show Office**). To give it a window
of its own, run **Pixel HQ: Open in New Window**.

### Develop

- `F5` in VS Code runs the extension in an Extension Development Host.
- `dev/preview.html` opens the office in a normal browser with fake agents ("Cycle statuses",
  "Add agent", "Remove agent"), handy for working on the art.
- `npm run compile && node dev/test-tracker.js [some-session.jsonl]` tests the transcript state machine.

## Limitations

- The office takes 55% of the floor and the lounge 45%. The office seats 40 with team tables (60 in the bullpen, 15 with desks or cubicles); the lounge holds about 55 agents comfortably and 95 at a squeeze. Big rosters get crowded: set `pixelOffice.agentRoster` to `project` or `off`. A called agent whose department column is full takes the nearest free desk, or stands beside its caller's desk if none is free. A department with more busy agents than seats overflows into its neighbours' seats.
- Without hooks, a `/clear` is followed only if that agent's terminal is the focused one when the new session starts.
- Transcript format details are internal to Claude Code and may change between versions.
