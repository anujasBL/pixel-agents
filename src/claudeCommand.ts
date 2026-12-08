import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { HOOK_DIR, nodeAvailable } from './hooks';

/**
 * The /pixel-hq command for Claude Code: a custom slash command that runs a small Node script, which
 * hands a vscode://semindra-labs.pixel-hq/<action> link to the editor. The extension's URI handler does the rest.
 */
const OPEN_SCRIPT = path.join(HOOK_DIR, 'open.js');
const OPEN_CONFIG = path.join(HOOK_DIR, 'open.json');
const MARK = '<!-- Added by Pixel HQ (semindra-labs.pixel-hq). Remove it with "Pixel HQ: Remove the /pixel-hq Command from Claude Code". -->';
export const URI_ACTIONS = ['open', 'window', 'dock', 'report', 'record'] as const;
export type UriAction = (typeof URI_ACTIONS)[number];

function commandFile(): string {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(configDir, 'commands', 'pixel-hq.md');
}

function commandText(): string {
  const script = OPEN_SCRIPT.replace(/\\/g, '/');
  return [
    '---',
    'description: Show Pixel HQ, the pixel office for your Claude Code sessions, in VS Code',
    'argument-hint: "[window | dock | report | record]"',
    `allowed-tools: Bash(node "${script}":*)`,
    '---',
    MARK,
    '',
    `!\`node "${script}" $ARGUMENTS\``,
    '',
    "The line above is Pixel HQ's answer (a VS Code extension). Reply with just that line. Don't run anything else.",
    '',
  ].join('\n');
}

/** The editor's command-line launcher (code, code-insiders, cursor…), next to the app. Not on a remote host. */
function editorCli(): string | undefined {
  if (vscode.env.remoteName) return undefined;
  const root = vscode.env.appRoot;
  const win = process.platform === 'win32';
  for (const dir of [path.join(root, 'bin'), path.join(root, '..', '..', 'bin')]) {
    let names: string[];
    try {
      names = fs.readdirSync(dir);
    } catch {
      continue;
    }
    const pick = names.find((n) => (win ? /\.cmd$/i.test(n) : !n.includes('.')) && !/tunnel|shim/i.test(n));
    if (pick) return path.join(dir, pick);
  }
  return undefined;
}

function writeIfChanged(file: string, text: string): void {
  try {
    if (fs.readFileSync(file, 'utf8') === text) return;
  } catch {
    // not there yet
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function writeFiles(extensionUri: vscode.Uri): void {
  writeIfChanged(OPEN_SCRIPT, fs.readFileSync(vscode.Uri.joinPath(extensionUri, 'resources', 'open.js').fsPath, 'utf8'));
  writeIfChanged(OPEN_CONFIG, JSON.stringify({ cli: editorCli() || null, scheme: vscode.env.uriScheme }, null, 2) + '\n');
  writeIfChanged(commandFile(), commandText());
}

function ours(): boolean {
  try {
    return fs.readFileSync(commandFile(), 'utf8').includes(MARK);
  } catch {
    return false;
  }
}

export function slashCommandInstalled(): boolean {
  return ours();
}

/** Keep an installed command current: a new version's script, or the editor moved. Never installs it. */
export function refreshSlashCommand(extensionUri: vscode.Uri): void {
  if (!ours()) return;
  try {
    writeFiles(extensionUri);
  } catch {
    // read-only home or similar: the old copy keeps working
  }
}

export async function installSlashCommand(extensionUri: vscode.Uri): Promise<boolean> {
  const file = commandFile();
  if (fs.existsSync(file) && !ours()) {
    vscode.window.showErrorMessage(`${file} already exists and wasn't made by Pixel HQ, so it was left unchanged.`);
    return false;
  }
  const pick = await vscode.window.showInformationMessage(
    'Add a /pixel-hq command to Claude Code?',
    {
      modal: true,
      detail:
        `Writes ${file}, plus a small Node script in ${HOOK_DIR}. In Claude Code, type /pixel-hq to show the office, ` +
        'or /pixel-hq window, dock, report or record. The command runs only that script, which asks VS Code to show the office. ' +
        'Claude then answers with one short line, so each use is a tiny turn.',
    },
    'Add',
  );
  if (pick !== 'Add') return false;
  if (!(await nodeAvailable())) {
    vscode.window.showErrorMessage('The /pixel-hq command needs Node.js on your PATH ("node" was not found).');
    return false;
  }
  try {
    writeFiles(extensionUri);
  } catch (e) {
    vscode.window.showErrorMessage(`Couldn't add the /pixel-hq command: ${(e as Error).message}`);
    return false;
  }
  vscode.window.showInformationMessage('Added /pixel-hq to Claude Code. Type /pixel-hq in a Claude Code session to show the office.');
  return true;
}

export async function uninstallSlashCommand(): Promise<boolean> {
  if (!ours()) {
    vscode.window.showInformationMessage('No /pixel-hq command from Pixel HQ found.');
    return false;
  }
  for (const f of [commandFile(), OPEN_SCRIPT, OPEN_CONFIG]) {
    try {
      fs.unlinkSync(f);
    } catch {
      // already gone
    }
  }
  vscode.window.showInformationMessage('Removed the /pixel-hq command from Claude Code.');
  return true;
}
