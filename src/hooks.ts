import { execFile } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { JsonlTail } from './transcript';
import { HookEvent } from './types';

export const HOOK_DIR = path.join(os.homedir(), '.pixel-office');
export const EVENTS_FILE = path.join(HOOK_DIR, 'events.jsonl');
const HOOK_SCRIPT = path.join(HOOK_DIR, 'hook.js');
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

export function hooksInstalled(): boolean {
  try {
    const s = readSettings(settingsFile());
    return HOOK_EVENTS.every(({ event }) => Array.isArray(s.hooks?.[event]) && s.hooks[event].some(isOurs));
  } catch {
    return false;
  }
}

function nodeAvailable(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('node', ['--version'], { timeout: 5000, shell: process.platform === 'win32' }, (err) => resolve(!err));
  });
}

export async function installHooks(extensionUri: vscode.Uri): Promise<void> {
  const file = settingsFile();
  const pick = await vscode.window.showInformationMessage(
    'Install Pixel Office hooks into Claude Code?',
    {
      modal: true,
      detail:
        `Adds entries for ${HOOK_EVENTS.map((h) => h.event).join(', ')} to ${file} ` +
        `(a backup is saved next to it). Each hook runs a tiny Node script that appends a status line to ${EVENTS_FILE}. ` +
        'It never blocks or changes what Claude does. Restart running Claude sessions to pick them up.',
    },
    'Install',
  );
  if (pick !== 'Install') return;

  if (!(await nodeAvailable())) {
    vscode.window.showErrorMessage('Pixel Office hooks need Node.js on your PATH ("node" was not found). Status falls back to transcript-based detection.');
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
    const group: any = { hooks: [{ type: 'command', command, timeout: 5 }] };
    if (matcher) group.matcher = matcher;
    groups.push(group);
    settings.hooks[event] = groups;
  }

  if (fs.existsSync(file)) fs.copyFileSync(file, file + '.pixel-office-backup');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
  vscode.window.showInformationMessage('Pixel Office hooks installed. Restart running Claude sessions to use them.');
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
    vscode.window.showInformationMessage('No Pixel Office hooks found.');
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
    vscode.window.showInformationMessage('No Pixel Office hooks found.');
    return;
  }
  fs.copyFileSync(file, file + '.pixel-office-backup');
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + '\n');
  vscode.window.showInformationMessage(`Removed ${removed} Pixel Office hook entr${removed === 1 ? 'y' : 'ies'}.`);
}
