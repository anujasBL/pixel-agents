// Prints the skills and rules SessionTracker finds in real transcripts.
// Usage: node dev/scan-skills.js <session.jsonl> [...]
const path = require('path');
const { SessionTracker } = require('../out/transcript');

for (const file of process.argv.slice(2)) {
  const t = new SessionTracker(path.basename(file, '.jsonl'), () => file, 'start');
  while (t.poll(Date.now())); // each poll reads up to 8 MB
  console.log('\n' + path.basename(file), '|', t.title || '');
  console.log('  skills:', [...t.skills.values()].map((s) => `${s.name}×${s.count}`).join(', ') || '-');
  const rules = [...t.rules.values()];
  console.log(`  rules (${rules.length}):`, rules.slice(0, 8).map((r) => `${r.name} [${r.kind}]`).join(', ') || '-');
  console.log(`  events (${t.events.length}):`, t.events.slice(-5).map((e) => `${e.kind}:${e.name}`).join(', '));
}
