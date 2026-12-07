#!/usr/bin/env node
// Pixel Office hook for Claude Code.
// Appends one compact line per event to ~/.pixel-office/events.jsonl so the VS Code
// extension can show precise agent status. It never alters what Claude does on its own.
//
// Approve from the office (opt-in): when the office is open and visible and the user switched
// "Approve from the office" on, a PermissionRequest waits a short while for an answer given in the
// office (Allow / Deny / Deny & stop). No answer in time, or "Answer in chat": it exits without output
// and Claude Code shows its usual permission dialog.
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = path.join(os.homedir(), '.pixel-office');
const OFFICE_FRESH_MS = 12_000;
let data = '';
let timer = setTimeout(() => process.exit(0), 2000);
const done = () => process.exit(0);
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (data += d));
process.stdin.on('error', done);
process.stdin.on('end', () => {
  let wait = null;
  try {
    const i = JSON.parse(data || '{}');
    const ev = {
      t: Date.now(),
      e: i.hook_event_name,
      s: i.session_id,
      p: i.transcript_path,
      n: i.notification_type,
      m: typeof i.message === 'string' ? i.message.slice(0, 200) : undefined,
      tool: i.tool_name,
      src: i.source,
      r: i.reason,
      a: process.env.PIXEL_OFFICE_AGENT_ID || undefined,
    };
    if (i.hook_event_name === 'PermissionRequest') {
      ev.d = describe(i.tool_input);
      const seconds = officeWaitSeconds();
      if (seconds > 0) {
        ev.q = crypto.randomBytes(8).toString('hex');
        ev.w = seconds;
        wait = { id: ev.q, until: Date.now() + seconds * 1000 };
      }
    }
    fs.mkdirSync(DIR, { recursive: true });
    fs.appendFileSync(path.join(DIR, 'events.jsonl'), JSON.stringify(ev) + '\n');
  } catch {
    // Never fail the hook.
  }
  if (!wait) return done();
  clearTimeout(timer);
  timer = setTimeout(done, wait.until - Date.now() + 1000);
  awaitDecision(wait);
});

/** What the tool wants to do, in one line: the command, file, URL or first text field. */
function describe(input) {
  if (!input || typeof input !== 'object') return undefined;
  const v = input.command ?? input.file_path ?? input.url ?? input.path ?? input.pattern ?? input.query ?? Object.values(input).find((x) => typeof x === 'string');
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').slice(0, 300) : undefined;
}

/** Seconds to wait for an answer from the office: only while it is open, visible and the user opted in. */
function officeWaitSeconds() {
  try {
    const o = JSON.parse(fs.readFileSync(path.join(DIR, 'office.json'), 'utf8'));
    if (!o.approve || Date.now() - o.aliveAt > OFFICE_FRESH_MS) return 0;
    return Math.max(5, Math.min(110, Number(o.waitSeconds) || 30));
  } catch {
    return 0;
  }
}

function awaitDecision(wait) {
  const file = path.join(DIR, 'decisions', wait.id + '.json');
  const check = () => {
    let d = null;
    try {
      d = JSON.parse(fs.readFileSync(file, 'utf8'));
      fs.unlinkSync(file);
    } catch {
      d = null;
    }
    if (d && (d.behavior === 'allow' || d.behavior === 'deny')) {
      const decision = d.behavior === 'allow' ? { behavior: 'allow' } : { behavior: 'deny', message: String(d.message || 'Denied from Pixel Office'), ...(d.interrupt ? { interrupt: true } : {}) };
      // Exit once the answer is flushed: a pipe write can still be pending when write() returns.
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision } }), done);
      return;
    }
    if (d) return done(); // "ask": let Claude Code show its own dialog now
    if (Date.now() >= wait.until) return done();
    setTimeout(check, 200);
  };
  check();
}
