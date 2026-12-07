#!/usr/bin/env node
// Pixel Office hook for Claude Code.
// Appends one compact line per event to ~/.pixel-office/events.jsonl so the VS Code
// extension can show precise agent status. It never blocks or alters Claude Code:
// no output, always exits 0.
const fs = require('fs');
const os = require('os');
const path = require('path');

let data = '';
const done = () => process.exit(0);
setTimeout(done, 2000);
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => (data += d));
process.stdin.on('error', done);
process.stdin.on('end', () => {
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
    const dir = path.join(os.homedir(), '.pixel-office');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, 'events.jsonl'), JSON.stringify(ev) + '\n');
  } catch {
    // Never fail the hook.
  }
  done();
});
