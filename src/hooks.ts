import { execFile } from 'child_process';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { JsonlTail } from './transcript';
import { HookEvent } from './types';

export const HOOK_DIR = path.join(os.homedir(), '.pixel-office');
export const EVENTS_FILE = path.join(HOOK_DIR, 'events.jsonl');
const HOOK_SCRIPT = path.join(HOOK_DIR, 'hook.js');
const OFFICE_FILE = path.join(HOOK_DIR, 'office.json');
const DECISIONS_DIR = path.join(HOOK_DIR, 'decisions');
/** The permission hook may wait for an answer from the office: Claude Code must give it this long. */
const PERMISSION_HOOK_TIMEOUT = 120;
const MARKER = '.pixel-office';
const MAX_EVENTS_BYTES = 1024 * 1024;

/** Events registered in Claude Code settings. Per-tool hooks are left out to keep tool calls fast. */
const HOOK_EVENTS: { event: string; matcher?: string }[] = [
  { event: 'UserPromptSubmit' },
  { event: 'Stop' },
  { event: 'Notification' },
  { event: 'PermissionRequest', matcher: '*' },
  { event: 'SessionStart' },
  { event: 'SessionEnd' },
];

function settingsFile(): string {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(configDir, 'settings.json');
}

/** Reads hook events appended after the extension started. */
export class HookEventReader {
  private tail: JsonlTail | undefined;
  /** Content present at startup is history; a file created later is read from its start. */
  private readonly existedAtStart = fs.existsSync(EVENTS_FILE);

  poll(): HookEvent[] {
    if (!this.tail) {
      if (!fs.existsSync(EVENTS_FILE)) return [];
      this.tail = new JsonlTail(EVENTS_FILE, this.existedAtStart ? 'end' : 'start');
    }
    const events = this.tail.read().filter((e) => e && typeof e.e === 'string') as HookEvent[];
    try {
      if (fs.statSync(EVENTS_FILE).size > MAX_EVENTS_BYTES) {
        fs.truncateSync(EVENTS_FILE, 0);
      }
    } catch {
      // ignore
    }
    return events;
  }
}

function readSettings(file: string): any {
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, 'utf8');
  if (!raw.trim()) return {};
  return JSON.parse(raw); // Throws on invalid JSON: never overwrite a file we can't parse.
}

function isOurs(group: any): boolean {
  return Array.isArray(group?.hooks) && group.hooks.some((h: any) => typeof h?.command === 'string' && h.command.includes(MARKER));
}

/**
 * Our hooks are registered for every event, the permission hook may wait long enough, and the installed
 * script is this version's (an older install shows the Precise status button again, to update it).
 */
export function hooksInstalled(extensionUri?: vscode.Uri): boolean {
  try {
    const s = readSettings(settingsFile());
    const registered = HOOK_EVENTS.every(({ event }) => Array.isArray(s.hooks?.[event]) && s.hooks[event].some(isOurs));
    if (!registered) return false;
    const perm = s.hooks.PermissionRequest.find(isOurs);
    if (!perm.hooks.some((h: any) => Number(h?.timeout) >= PERMISSION_HOOK_TIMEOUT)) return false;
    if (extensionUri) {
      const bundled = fs.readFileSync(vscode.Uri.joinPath(extensionUri, 'resources', 'hook.js').fsPath, 'utf8');
      if (fs.readFileSync(HOOK_SCRIPT, 'utf8') !== bundled) return false;
    }
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- approve from the office

const windowId = randomBytes(6).toString('hex');

/**
 * Tell the hook whether this window's office can take permission answers right now. While on, it is
 * refreshed every few seconds; the hook ignores it once it is stale, so a closed window stops counting.
 * Off is written only by the window that last turned it on, so other windows don't fight over it.
 */
export function writeOfficePresence(approve: boolean, waitSeconds: number): void {
  try {
    if (!approve) {
      const cur = JSON.parse(fs.readFileSync(OFFICE_FILE, 'utf8'));
      if (cur.owner !== windowId || !cur.approve) return;
    }
    fs.mkdirSync(HOOK_DIR, { recursive: true });
    fs.writeFileSync(OFFICE_FILE, JSON.stringify({ approve, waitSeconds, aliveAt: Date.now(), owner: windowId }));
  } catch {
    // no file yet and nothing to turn off, or the folder is not writable
  }
}

export type OfficeDecision = 'allow' | 'deny' | 'stop' | 'ask';

/** Answer a waiting permission request (the hook polls for this file). */
export function writeDecision(requestId: string, decision: OfficeDecision): boolean {
  if (!/^[a-f0-9]{16}$/.test(requestId)) return false;
  const body =
    decision === 'allow'
      ? { behavior: 'allow' }
      : decision === 'deny'
        ? { behavior: 'deny', message: 'Denied from Pixel HQ.' }
        : decision === 'stop'
          ? { behavior: 'deny', message: 'Denied from Pixel HQ. Stop and wait for the user.', interrupt: true }
          : { behavior: 'ask' };
  try {
    fs.mkdirSync(DECISIONS_DIR, { recursive: true });
    const tmp = path.join(DECISIONS_DIR, requestId + '.tmp');
    fs.writeFileSync(tmp, JSON.stringify(body));
    fs.renameSync(tmp, path.join(DECISIONS_DIR, requestId + '.json')); // never read half-written
    return true;
  } catch {
    return false;
  }
}

/** Answers nobody picked up (the hook had already given up) are removed after a while. */
export function cleanOldDecisions(): void {
  try {
    for (const f of fs.readdirSync(DECISIONS_DIR)) {
      const p = path.join(DECISIONS_DIR, f);
      if (Date.now() - fs.statSync(p).mtimeMs > 5 * 60_000) fs.unlinkSync(p);
    }
  } catch {
    // no folder yet
  }
}

export function nodeAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    // One command string: with a shell, separate arguments are deprecated (DEP0190).
    execFile('node --version', [], { timeout: 5000, shell: true }, (err) => resolve(!err));
  });
}

export async function installHooks(extensionUri: vscode.Uri): Promise<void> {
  const file = settingsFile();
  const pick = await vscode.window.showInformationMessage(
    'Install Pixel HQ hooks into Claude Code?',
    {
      modal: true,
      detail:
        `Adds entries for ${HOOK_EVENTS.map((h) => h.event).join(', ')} to ${file} ` +
        `(a backup is saved next to it). Each hook runs a tiny Node script that appends a status line to ${EVENTS_FILE}. ` +
        'It never changes what Claude does, unless you turn on "Approve from the office": then a permission request waits a few seconds for your answer in the office while it is visible. Restart running Claude sessions to pick them up.',
    },
    'Install',
  );
  if (pick !== 'Install') return;

  if (!(await nodeAvailable())) {
    vscode.window.showErrorMessage('Pixel HQ hooks need Node.js on your PATH ("node" was not found). Status falls back to transcript-based detection.');
    return;
  }

  let settings: any;
  try {
    settings = readSettings(file);
  } catch (e) {
    vscode.window.showErrorMessage(`Could not parse ${file}; left it unchanged. ${(e as Error).message}`);
    return;
  }

  fs.mkdirSync(HOOK_DIR, { recursive: true });
  fs.copyFileSync(vscode.Uri.joinPath(extensionUri, 'resources', 'hook.js').fsPath, HOOK_SCRIPT);

  const command = `node "${HOOK_SCRIPT.replace(/\\/g, '/')}"`;
  settings.hooks = settings.hooks && typeof settings.hooks === 'object' ? settings.hooks : {};
  for (const { event, matcher } of HOOK_EVENTS) {
    const groups: any[] = Array.isArray(settings.hooks[event]) ? settings.hooks[event].filter((g: any) => !isOurs(g)) : [];
    const timeout = event === 'PermissionRequest' ? PERMISSION_HOOK_TIMEOUT : 5;
    const group: any = { hooks: [{ type: 'command', command, timeout }] };
    if (matcher) group.matcher = matcher;
    groups.push(group);
    settings.hooks[event] = groups;
  }

  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.pixel-office-backup');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
  vscode.window.showInformationMessage('Pixel HQ hooks installed. Restart running Claude sessions to use them.');
}

export async function uninstallHooks(): Promise<void> {
  const file = settingsFile();
  let settings: any;
  try {
    settings = readSettings(file);
  } catch (e) {
    vscode.window.showErrorMessage(`Could not parse ${file}; left it unchanged. ${(e as Error).message}`);
    return;
  }
  if (!settings.hooks) {
    vscode.window.showInformationMessage('No Pixel HQ hooks found.');
    return;
  }
  let removed = 0;
  for (const event of Object.keys(settings.hooks)) {
    const groups = settings.hooks[event];
    if (!Array.isArray(groups)) continue;
    const kept = groups.filter((g: any) => !isOurs(g));
    removed += groups.length - kept.length;
    if (kept.length) settings.hooks[event] = kept;
    else delete settings.hooks[event];
  }
  if (!Object.keys(settings.hooks).length) delete settings.hooks;
  if (!removed) {
    vscode.window.showInformationMessage('No Pixel HQ hooks found.');
    return;
  }
  fs.copyFileSync(file, file + '.pixel-office-backup');
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
  vscode.window.showInformationMessage(`Removed ${removed} Pixel HQ hook entr${removed === 1 ? 'y' : 'ies'}.`);
}
