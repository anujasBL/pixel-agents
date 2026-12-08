#!/usr/bin/env node
// Pixel HQ: opens the office in VS Code from Claude Code's /pixel-hq command.
// Installed into ~/.pixel-office by the Pixel HQ extension, next to open.json (the editor's CLI and URL scheme).
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ACTIONS = {
  '': 'open', open: 'open', show: 'open', office: 'open',
  window: 'window', 'new-window': 'window', popout: 'window', 'pop-out': 'window',
  dock: 'dock', panel: 'dock',
  report: 'report', today: 'report', stats: 'report',
  record: 'record', gif: 'record',
};
const SAID = {
  open: 'Showing Pixel HQ in VS Code.',
  window: 'Opening Pixel HQ in a window of its own.',
  dock: 'Moving Pixel HQ back to the VS Code panel.',
  report: "Opening today's report in Pixel HQ.",
  record: 'Pixel HQ is recording an 8 s GIF of the office.',
};

const word = (process.argv.slice(2).join(' ').trim().toLowerCase().split(/\s+/)[0] || '').replace(/^-+/, '');
const action = ACTIONS[word];
if (!action) {
  console.log(`Pixel HQ: unknown option "${word}". Try /pixel-hq, or /pixel-hq window | dock | report | record.`);
  process.exit(0);
}

let cfg = {};
try {
  cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'open.json'), 'utf8'));
} catch {
  // no config: fall back to the system's URL opener and the vscode scheme
}
const scheme = /^[a-z][a-z0-9+.-]*$/i.test(String(cfg.scheme || '')) ? cfg.scheme : 'vscode';
const url = `${scheme}://semindra-labs.pixel-hq/${action}`;
const win = process.platform === 'win32';

/** Run a command; resolves true if it started and exited cleanly (or is still running after a while). */
function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (ok) => {
      if (!done) (done = true), resolve(ok);
    };
    let child;
    try {
      child = spawn(cmd, args, { stdio: 'ignore', windowsHide: true, ...opts });
    } catch {
      return finish(false);
    }
    child.on('error', () => finish(false));
    child.on('exit', (code) => finish(code === 0));
    setTimeout(() => {
      child.unref();
      finish(true);
    }, 15000).unref();
  });
}

async function main() {
  const cli = typeof cfg.cli === 'string' && fs.existsSync(cfg.cli) ? cfg.cli : '';
  let ok = false;
  if (cli) {
    // The editor's own CLI hands the link to the running window. A .cmd needs a shell on Windows;
    // the arguments are fixed words, so nothing from the command line reaches it.
    ok = win
      ? await run(`"${cli}" --open-url ${url}`, [], { shell: true })
      : await run(cli, ['--open-url', url]);
  }
  if (!ok) {
    ok = win
      ? await run('cmd.exe', ['/d', '/s', '/c', `start "" "${url}"`], { windowsVerbatimArguments: true })
      : await run(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
  }
  console.log(ok ? `Pixel HQ: ${SAID[action]}` : `Pixel HQ: couldn't reach VS Code. Open ${url} or run "Pixel HQ: Show Office" in VS Code.`);
}

main();
