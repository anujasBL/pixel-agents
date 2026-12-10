import { randomBytes } from 'crypto';
import { homedir } from 'os';
import * as vscode from 'vscode';
import { AgentManager, PALETTE_COUNT } from './agentManager';
import { agentLabel, assignDepartments, Department, listAgentDefs } from './agents';
import { installSlashCommand, refreshSlashCommand, slashCommandInstalled, uninstallSlashCommand } from './claudeCommand';
import { cleanOldDecisions, hooksInstalled, installHooks, uninstallHooks, writeOfficePresence } from './hooks';
import { OfficeNotifier } from './notify';
import { AgentView } from './types';

const VIEW_ID = 'pixelOffice.view';

/** The office name: the setting, else the workspace name, else a generic one. */
function officeName(): string {
  const set = vscode.workspace.getConfiguration('pixelOffice').get<string>('officeName', '').trim();
  return set || vscode.workspace.name || 'Pixel HQ';
}

const LAYOUTS = ['teamTables', 'bullpen', 'desks', 'cubicles'] as const;
type OfficeLayout = (typeof LAYOUTS)[number];

function officeLayout(): OfficeLayout {
  const v = vscode.workspace.getConfiguration('pixelOffice').get<string>('layout', 'teamTables');
  return (LAYOUTS as readonly string[]).includes(v) ? (v as OfficeLayout) : 'teamTables';
}

/** Saves the layout where it is already set (workspace beats user), else for the user. */
async function setOfficeLayout(layout: string): Promise<void> {
  if (!(LAYOUTS as readonly string[]).includes(layout)) return;
  const config = vscode.workspace.getConfiguration('pixelOffice');
  const inspect = config.inspect<string>('layout');
  const target = inspect?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  await config.update('layout', layout, target);
}

/** Switches in the office's settings menu: setting name under pixelOffice → default. */
const FEATURES: Record<string, boolean> = {
  muted: false,
  sound: true,
  actionTones: true,
  music: false,
  speechBubbles: true,
  leadTable: true,
  dayNight: true,
  effects: true,
  showExternalSessions: true,
  approveFromOffice: false,
  pet: true,
  hoops: true,
  seasons: true,
  games: true,
  showOnSessionStart: false,
};

function officeFeatures(): Record<string, boolean> {
  const config = vscode.workspace.getConfiguration('pixelOffice');
  return Object.fromEntries(Object.entries(FEATURES).map(([key, def]) => [key, config.get<boolean>(key, def) !== false]));
}

/** Saves a switch where it is already set (workspace beats user), else for the user. */
async function setOfficeFeature(key: string, on: boolean): Promise<void> {
  if (!(key in FEATURES)) return;
  const config = vscode.workspace.getConfiguration('pixelOffice');
  const inspect = config.inspect<boolean>(key);
  const target = inspect?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  await config.update(key, on, target);
}

/** Number settings the office changes itself: setting name under pixelOffice → [default, min, max]. */
const OFFICE_NUMBERS: Record<string, [number, number, number]> = {
  volume: [70, 0, 100],
  leadWaitMinutes: [5, 0, 60],
};

function officeNumbers(): Record<string, number> {
  const config = vscode.workspace.getConfiguration('pixelOffice');
  return Object.fromEntries(
    Object.entries(OFFICE_NUMBERS).map(([key, [def, min, max]]) => {
      const v = Number(config.get<number>(key, def));
      return [key, Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def];
    }),
  );
}

async function setOfficeNumber(key: string, value: number): Promise<void> {
  const spec = OFFICE_NUMBERS[key];
  if (!spec || !Number.isFinite(value)) return;
  const config = vscode.workspace.getConfiguration('pixelOffice');
  const inspect = config.inspect<number>(key);
  const target = inspect?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  await config.update(key, Math.max(spec[1], Math.min(spec[2], Math.round(value))), target);
}

const ORIENTATIONS = ['auto', 'wide', 'stacked'] as const;
type OfficeOrientation = (typeof ORIENTATIONS)[number];

function officeOrientation(): OfficeOrientation {
  const v = vscode.workspace.getConfiguration('pixelOffice').get<string>('orientation', 'auto');
  return (ORIENTATIONS as readonly string[]).includes(v) ? (v as OfficeOrientation) : 'auto';
}

/** Saves the orientation where it is already set (workspace beats user), else for the user. */
async function setOfficeOrientation(value: string): Promise<void> {
  if (!(ORIENTATIONS as readonly string[]).includes(value)) return;
  const config = vscode.workspace.getConfiguration('pixelOffice');
  const inspect = config.inspect<string>('orientation');
  const target = inspect?.workspaceValue !== undefined ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  await config.update('orientation', value, target);
}

async function pickOfficeOrientation(): Promise<void> {
  const current = officeOrientation();
  const items = [
    { id: 'auto', label: 'Auto', description: 'Stacked in a tall, narrow pane, wide otherwise' },
    { id: 'wide', label: 'Wide', description: 'Office and lounge side by side' },
    { id: 'stacked', label: 'Stacked', description: 'Office above the lounge, for a pane beside the Claude Code chat' },
  ].map((i) => ({ ...i, label: (i.id === current ? '$(check) ' : '') + i.label }));
  const pick = await vscode.window.showQuickPick(items, { title: 'Office orientation' });
  if (pick) await setOfficeOrientation(pick.id);
}

async function pickOfficeLayout(): Promise<void> {
  const current = officeLayout();
  const items = [
    { id: 'teamTables', label: 'Team tables', description: 'Two shared 4-seat tables · 8 seats per department' },
    { id: 'bullpen', label: 'Bullpen', description: 'Three team tables · 12 seats per department' },
    { id: 'desks', label: 'Desks', description: 'One desk each · 3 seats per department' },
    { id: 'cubicles', label: 'Cubicles', description: 'Desks with partition walls · 3 seats per department' },
  ].map((i) => ({ ...i, label: (i.id === current ? '$(check) ' : '') + i.label }));
  const pick = await vscode.window.showQuickPick(items, { title: 'Office layout' });
  if (pick) await setOfficeLayout(pick.id);
}

function openSettings(context: vscode.ExtensionContext): Thenable<unknown> {
  return vscode.commands.executeCommand('workbench.action.openSettings', '@ext:' + context.extension.id);
}

async function renameOffice(): Promise<void> {
  const name = await vscode.window.showInputBox({
    title: 'Name this office',
    value: officeName(),
    prompt: 'Shown on the office wall and in the panel title. Leave empty to use the workspace name.',
    validateInput: (v) => (v.trim().length > 40 ? 'Keep it under 40 characters' : undefined),
  });
  if (name === undefined) return;
  const target = vscode.workspace.workspaceFolders?.length
    ? vscode.ConfigurationTarget.Workspace
    : vscode.ConfigurationTarget.Global;
  await vscode.workspace.getConfiguration('pixelOffice').update('officeName', name.trim() || undefined, target);
}

/** Desk columns in the office: one department each. */
const DESK_COLUMNS = 5;

interface RosterAgent {
  name: string;
  label: string;
  description: string;
  scope: string;
  folder?: string;
  /** Department id, when departments are on. */
  dept?: string;
}

/** Custom agents shown in the lounge (per pixelOffice.agentRoster), grouped into departments. */
function rosterAgents(): { agents: RosterAgent[]; departments: Department[] } {
  const config = vscode.workspace.getConfiguration('pixelOffice');
  const mode = config.get<string>('agentRoster', 'all');
  if (mode === 'off') return { agents: [], departments: [] };
  const byName = new Map<string, { name: string; description: string; scope: string; folder?: string; department?: string }>();
  for (const f of vscode.workspace.workspaceFolders ?? []) {
    for (const d of listAgentDefs(f.uri.fsPath)) {
      if (d.scope === 'project' && !byName.has(d.name)) byName.set(d.name, { ...d, folder: f.uri.fsPath });
    }
  }
  if (mode === 'all') {
    for (const d of listAgentDefs(undefined)) if (!byName.has(d.name)) byName.set(d.name, { ...d });
  }
  const names = [...byName.keys()];
  const defs = [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
  const useDepts = config.get<boolean>('departments', true);
  const overrides = config.get<Record<string, string>>('departmentOverrides', {}) ?? {};
  const { departments, byAgent } = useDepts && defs.length
    ? assignDepartments(defs, DESK_COLUMNS, overrides)
    : { departments: [] as Department[], byAgent: new Map<string, string>() };
  const agents = defs.map(({ department: _d, ...d }) => ({
    ...d,
    label: agentLabel(d.name, names),
    ...(byAgent.has(d.name) ? { dept: byAgent.get(d.name) } : {}),
  }));
  return { agents, departments };
}

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

/** The office as an editor tab, moved into its own VS Code window. */
const WINDOW_TYPE = 'pixelOffice.window';

/**
 * Runs the office in one of two hosts: the panel view, or an editor tab in a window of its own.
 * Only one host runs the office at a time; while the window is open the panel shows a short note.
 */
class OfficeViewProvider implements vscode.WebviewViewProvider, vscode.WebviewPanelSerializer {
  private view?: vscode.WebviewView;
  private panel?: vscode.WebviewPanel;
  private ready = false;
  private lastRoster = '';
  private openLauncherWhenReady = false;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly manager: AgentManager,
  ) {
    context.subscriptions.push(
      manager.onDidChange((agents) => this.post({ type: 'agents', agents })),
      manager.onChat((u) => this.post({ type: 'chat', ...u })),
      vscode.workspace.onDidChangeWorkspaceFolders(() => this.postInit()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (['officeName', 'orientation', 'season', ...Object.keys(FEATURES), ...Object.keys(OFFICE_NUMBERS)].some((k) => e.affectsConfiguration('pixelOffice.' + k))) this.postInit();
        if (['agentRoster', 'departments', 'departmentOverrides'].some((k) => e.affectsConfiguration('pixelOffice.' + k))) this.postRoster();
        if (e.affectsConfiguration('pixelOffice.layout') || e.affectsConfiguration('pixelOffice.leadTable')) this.rerender();
      }),
    );
    // Agent files come and go: re-read the roster now and then (listAgentDefs caches for 10 s).
    const timer = setInterval(() => this.postRoster(), 10_000);
    context.subscriptions.push({ dispose: () => clearInterval(timer) });
    // Approve from the office: tell the permission hook whether this office can take answers right now.
    cleanOldDecisions();
    const presence = setInterval(() => this.updatePresence(), 4_000);
    context.subscriptions.push({
      dispose: () => {
        clearInterval(presence);
        writeOfficePresence(false, 0);
      },
    });
  }

  private get media(): vscode.Uri {
    return vscode.Uri.joinPath(this.context.extensionUri, 'media');
  }

  /** The webview the office runs in right now. */
  private get host(): vscode.Webview | undefined {
    return this.panel ? this.panel.webview : this.view?.webview;
  }

  private get hostVisible(): boolean {
    return this.panel ? this.panel.visible : !!this.view?.visible;
  }

  get isVisible(): boolean {
    return this.hostVisible;
  }

  /** Messages for a page that is still loading: sent once it says it's ready. */
  private whenReady: unknown[] = [];

  /** Show the office, then send it a message (at once, or when the page has loaded). */
  private async showAndPost(msg: unknown): Promise<void> {
    if (this.host && this.ready) {
      await this.show();
      this.post(msg);
      return;
    }
    this.whenReady.push(msg);
    await this.show();
  }

  showChat(id: string): Promise<void> {
    return this.showAndPost({ type: 'showChat', id });
  }

  showReport(): Promise<void> {
    return this.showAndPost({ type: 'openReport' });
  }

  recordGif(): Promise<void> {
    return this.showAndPost({ type: 'recordGif' });
  }

  /** Save a GIF the office recorded: ask where, then offer to open it. */
  private async saveGif(base64: string): Promise<void> {
    if (!base64) return;
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
    const folder = vscode.workspace.workspaceFolders?.[0]?.uri ?? vscode.Uri.file(homedir());
    const target = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.joinPath(folder, `pixel-hq-${stamp}.gif`),
      filters: { 'GIF image': ['gif'] },
      saveLabel: 'Save GIF',
    });
    if (!target) return;
    await vscode.workspace.fs.writeFile(target, Buffer.from(base64, 'base64'));
    const pick = await vscode.window.showInformationMessage(`Saved ${target.fsPath.split(/[\\/]/).pop()}`, 'Open', 'Show in folder');
    if (pick === 'Open') await vscode.commands.executeCommand('vscode.open', target);
    else if (pick === 'Show in folder') await vscode.commands.executeCommand('revealFileInOS', target);
  }

  /** The layout is fixed when the page loads: reload the page to switch. Characters are placed again at once. */
  private rerender(): void {
    const host = this.host;
    if (!host) return;
    this.ready = false;
    this.lastRoster = '';
    host.html = this.html(host, this.media, !!this.panel);
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    view.webview.options = { enableScripts: true, localResourceRoots: [this.media] };
    if (this.panel) view.webview.html = this.awayHtml(view.webview);
    else {
      this.ready = false;
      view.webview.html = this.html(view.webview, this.media, false);
    }
    this.updateTitle();
    view.webview.onDidReceiveMessage((m) => this.onMessage(m, view.webview));
    view.onDidChangeVisibility(() => this.updatePresence());
    view.onDidDispose(() => {
      if (this.view !== view) return;
      this.view = undefined;
      if (!this.panel) this.ready = false;
    });
  }

  /** VS Code restores the office window after a restart: run the office there again. */
  async deserializeWebviewPanel(panel: vscode.WebviewPanel): Promise<void> {
    if (this.panel) {
      panel.dispose(); // one office window is enough
      return;
    }
    this.adoptPanel(panel);
  }

  /** Open the office as an editor tab and move it into a VS Code window of its own. */
  async openInNewWindow(): Promise<void> {
    if (this.panel) {
      this.panel.reveal(undefined, false);
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      WINDOW_TYPE,
      officeName(),
      { viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
      { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [this.media] },
    );
    this.adoptPanel(panel);
    try {
      await vscode.commands.executeCommand('workbench.action.moveEditorToNewWindow');
    } catch {
      // No floating windows here (e.g. VS Code in a browser): the office stays an editor tab.
    }
  }

  /** Close the office window: the office runs in the panel again. */
  async dock(): Promise<void> {
    if (this.panel) this.panel.dispose();
    else await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
  }

  private adoptPanel(panel: vscode.WebviewPanel): void {
    this.panel = panel;
    this.ready = false;
    this.lastRoster = '';
    panel.iconPath = vscode.Uri.joinPath(this.media, 'panel-icon.svg');
    panel.webview.options = { enableScripts: true, localResourceRoots: [this.media] };
    panel.webview.html = this.html(panel.webview, this.media, true);
    panel.webview.onDidReceiveMessage((m) => this.onMessage(m, panel.webview));
    panel.onDidChangeViewState(() => this.updatePresence());
    panel.onDidDispose(() => {
      if (this.panel !== panel) return;
      this.panel = undefined;
      this.ready = false;
      this.manager.closeChat();
      void vscode.commands.executeCommand('setContext', 'pixelOffice.inWindow', false);
      if (this.view) {
        this.lastRoster = '';
        this.view.webview.html = this.html(this.view.webview, this.media, false);
      }
      this.updatePresence();
    });
    void vscode.commands.executeCommand('setContext', 'pixelOffice.inWindow', true);
    this.updateTitle();
    if (this.view) this.view.webview.html = this.awayHtml(this.view.webview);
  }

  get inOwnWindow(): boolean {
    return !!this.panel;
  }

  /** A link from outside (Claude Code's /pixel-hq): vscode://semindra-labs.pixel-hq/<action>. */
  async openFromUri(uri: vscode.Uri): Promise<void> {
    switch (uri.path.replace(/^\/+|\/+$/g, '').toLowerCase()) {
      case 'window':
        return this.openInNewWindow();
      case 'dock':
        return this.dock();
      case 'report':
        return this.showReport();
      case 'record':
        return this.recordGif();
      default:
        return this.show();
    }
  }

  /** Bring the office into view without taking the keyboard (the first time in a window it has to take it once). */
  async showQuietly(): Promise<void> {
    if (this.panel) this.panel.reveal(undefined, true);
    else if (this.view) this.view.show(true);
    else await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
  }

  /** Bring the office into view, wherever it runs. */
  async show(): Promise<void> {
    if (this.panel) this.panel.reveal(undefined, false);
    else await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
  }

  async openLauncher(): Promise<void> {
    if (this.host && this.ready) {
      if (this.panel) this.panel.reveal(undefined, false);
      else this.view?.show(true);
      this.post({ type: 'openLauncher' });
      return;
    }
    this.openLauncherWhenReady = true;
    await this.show();
  }

  private post(msg: unknown): void {
    const host = this.host;
    if (host && this.ready) void host.postMessage(msg);
  }

  private postRoster(force = false): void {
    if (!this.host || !this.ready) return;
    const { agents, departments } = rosterAgents();
    const json = JSON.stringify({ agents, departments });
    if (!force && json === this.lastRoster) return;
    this.lastRoster = json;
    this.post({ type: 'roster', agents, departments });
  }

  /** On only while the office is visible, the switch is on and the hooks are in place. */
  private updatePresence(): void {
    const config = vscode.workspace.getConfiguration('pixelOffice');
    const on = this.hostVisible && config.get<boolean>('approveFromOffice', false) && hooksInstalled();
    writeOfficePresence(on, Math.max(5, Math.min(110, config.get<number>('approvalWaitSeconds', 30))));
  }

  private updateTitle(): void {
    if (this.view) this.view.title = officeName();
    if (this.panel) this.panel.title = officeName();
  }

  private postInit(): void {
    this.updateTitle();
    this.post({
      officeName: officeName(),
      type: 'init',
      folders: (vscode.workspace.workspaceFolders ?? []).map((f) => ({ name: f.name, path: f.uri.fsPath })),
      features: officeFeatures(),
      numbers: officeNumbers(),
      orientation: officeOrientation(),
      season: vscode.workspace.getConfiguration('pixelOffice').get<string>('season', 'auto'),
      hooks: hooksInstalled(this.context.extensionUri),
      slashCommand: slashCommandInstalled(),
      palettes: PALETTE_COUNT,
    });
  }

  private async onMessage(m: any, from: vscode.Webview): Promise<void> {
    // The note in the panel while the office has its own window.
    if (m?.type === 'showWindow') {
      this.panel?.reveal(undefined, false);
      return;
    }
    if (m?.type === 'dock') return this.dock();
    if (m?.type === 'popOut') return this.openInNewWindow();
    if (from !== this.host) return; // a page that is being replaced
    switch (m?.type) {
      case 'ready':
        this.ready = true;
        this.manager.closeChat(); // the page (re)loaded: it asks again for the chat it shows
        this.postInit();
        this.postRoster(true); // before the agents, so roster characters are placed in one go
        this.post({ type: 'agents', agents: this.manager.current });
        if (this.openLauncherWhenReady) {
          this.openLauncherWhenReady = false;
          this.post({ type: 'openLauncher' });
        }
        for (const msg of this.whenReady.splice(0)) this.post(msg);
        break;
      case 'getReport':
        this.post({ type: 'report', ...this.manager.report(typeof m.day === 'string' ? m.day : undefined) });
        break;
      case 'saveGif':
        await this.saveGif(typeof m.data === 'string' ? m.data : '');
        break;
      case 'openFileChange': {
        const file = typeof m.path === 'string' ? m.path : '';
        if (!file) break;
        const uri = vscode.Uri.file(file);
        // The change against git's version when there is one, else just the file.
        try {
          await vscode.commands.executeCommand('git.openChange', uri);
        } catch {
          await vscode.commands.executeCommand('vscode.open', uri);
        }
        break;
      }
      case 'launch': {
        let folder: string | undefined = typeof m.folder === 'string' && m.folder ? m.folder : undefined;
        if (!folder) {
          const picked = await vscode.window.showOpenDialog({
            canSelectFolders: true,
            canSelectFiles: false,
            openLabel: 'Launch agent here',
          });
          folder = picked?.[0]?.fsPath;
        }
        if (!folder) return;
        this.manager.launch({
          name: String(m.name ?? ''),
          palette: Number(m.palette) || 0,
          folder,
          agent: typeof m.agent === 'string' && m.agent ? m.agent : undefined,
        });
        break;
      }
      case 'listAgents': {
        const folder = typeof m.folder === 'string' && m.folder ? m.folder : undefined;
        const defs = listAgentDefs(folder);
        const names = defs.map((d) => d.name);
        this.post({
          type: 'agentDefs',
          folder: folder ?? '',
          agents: defs.map((d) => ({ ...d, label: agentLabel(d.name, names) })),
        });
        break;
      }
      case 'focus':
        this.manager.focus(String(m.id));
        break;
      case 'openChat':
        this.manager.openChat(String(m.id));
        break;
      case 'closeChat':
        this.manager.closeChat(String(m.id));
        break;
      case 'sendPrompt':
        this.post({ type: 'notice', id: String(m.id), text: this.manager.sendPrompt(String(m.id), String(m.text ?? '')) });
        break;
      case 'stop':
        this.post({ type: 'notice', id: String(m.id), text: this.manager.stop(String(m.id)) });
        break;
      case 'decide': {
        const decision = ['allow', 'deny', 'stop', 'ask'].includes(m.decision) ? m.decision : 'ask';
        this.post({ type: 'notice', id: String(m.id), text: this.manager.decide(String(m.id), String(m.requestId), decision) });
        break;
      }
      case 'close':
        await this.manager.close(String(m.id));
        break;
      case 'setFeature':
        await setOfficeFeature(String(m.key), !!m.on);
        if (m.key === 'approveFromOffice') {
          this.updatePresence();
          if (m.on && !hooksInstalled(this.context.extensionUri)) {
            const pick = await vscode.window.showInformationMessage(
              'Approving from the office needs the Pixel HQ hooks (Precise status), up to date.',
              'Install hooks',
            );
            if (pick) {
              await installHooks(this.context.extensionUri);
              this.postInit();
            }
          }
        }
        break;
      case 'setNumber':
        await setOfficeNumber(String(m.key), Number(m.value));
        break;
      case 'setSound':
        await vscode.workspace
          .getConfiguration('pixelOffice')
          .update('sound', !!m.on, vscode.ConfigurationTarget.Global);
        break;
      case 'renameOffice':
        await renameOffice();
        break;
      case 'openSettings':
        await openSettings(this.context);
        break;
      case 'setLayout':
        await setOfficeLayout(String(m.layout));
        break;
      case 'reload': // the pane's shape calls for wider or narrower rooms
        this.rerender();
        break;
      case 'setOrientation':
        await setOfficeOrientation(String(m.orientation));
        break;
      case 'installHooks':
        await installHooks(this.context.extensionUri);
        this.postInit();
        break;
      case 'installSlashCommand':
        await installSlashCommand(this.context.extensionUri);
        this.postInit();
        break;
      case 'uninstallSlashCommand':
        await uninstallSlashCommand();
        this.postInit();
        break;
    }
  }

  /** What the panel shows while the office runs in its own window. */
  private awayHtml(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString('base64');
    const csp = [
      "default-src 'none'",
      `img-src ${webview.cspSource}`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src 'nonce-${nonce}'`,
    ].join('; ');
    const icon = webview.asWebviewUri(vscode.Uri.joinPath(this.media, 'panel-icon.svg')).toString();
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Pixel HQ</title>
<style>
  body { display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0;
    font: 13px var(--vscode-font-family); color: var(--vscode-foreground); }
  .away { text-align: center; max-width: 360px; padding: 16px; }
  .away img { width: 28px; height: 28px; opacity: 0.8; }
  .away h2 { margin: 8px 0 4px; font-size: 14px; }
  .away p { margin: 0 0 14px; opacity: 0.75; }
  button { margin: 0 4px; padding: 5px 12px; border: 0; border-radius: 2px; cursor: pointer; font: inherit;
    color: var(--vscode-button-foreground); background: var(--vscode-button-background); }
  button:hover { background: var(--vscode-button-hoverBackground); }
  button.secondary { color: var(--vscode-button-secondaryForeground); background: var(--vscode-button-secondaryBackground); }
  button.secondary:hover { background: var(--vscode-button-secondaryHoverBackground); }
</style>
</head>
<body>
<div class="away">
  <img src="${icon}" alt="">
  <h2>${escapeHtml(officeName())} is open in its own window</h2>
  <p>Your agents keep working there. Close that window, or bring the office back here.</p>
  <button id="show">Show window</button>
  <button id="dock" class="secondary">Bring it back</button>
</div>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  document.getElementById('show').onclick = () => vscode.postMessage({ type: 'showWindow' });
  document.getElementById('dock').onclick = () => vscode.postMessage({ type: 'dock' });
</script>
</body>
</html>`;
  }

  private html(webview: vscode.Webview, media: vscode.Uri, inWindow: boolean): string {
    const nonce = randomBytes(16).toString('base64');
    const uri = (f: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, f)).toString();
    const csp = [
      "default-src 'none'",
      `img-src ${webview.cspSource} data:`,
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src 'nonce-${nonce}'`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${uri('office.css')}">
<title>Pixel HQ</title>
</head>
<body data-layout="${officeLayout()}" data-orientation="${officeOrientation()}" data-lead-table="${officeFeatures().leadTable ? 'on' : 'off'}" data-host="${inWindow ? 'window' : 'panel'}">
<div id="app">
  <div id="toolbar">
    <button id="add" class="primary" title="Launch a new Claude Code agent">+ Agent</button>
    <div id="chips"></div>
    <div class="spacer"></div>
    <button id="orientBtn" class="icon" title="Orientation"></button>
    <button id="layoutBtn" class="ghost" title="Change the office layout" aria-haspopup="true">Layout</button>
    <button id="hooks" class="ghost" hidden title="Install Claude Code hooks for exact approval / done detection">Precise status</button>
    <button id="settingsBtn" class="icon" title="Pixel HQ settings: sounds, speech bubbles, leads table…" aria-label="Pixel HQ settings" aria-haspopup="true"><svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M9.1 1l.4 1.9c.4.1.8.3 1.1.5l1.7-1 1.5 1.5-1 1.7c.2.3.4.7.5 1.1L15 7.1v2.1l-1.9.4c-.1.4-.3.8-.5 1.1l1 1.7-1.5 1.5-1.7-1c-.3.2-.7.4-1.1.5L9.1 15H6.9l-.4-1.9c-.4-.1-.8-.3-1.1-.5l-1.7 1-1.5-1.5 1-1.7c-.2-.3-.4-.7-.5-1.1L1 9.1V6.9l1.9-.4c.1-.4.3-.8.5-1.1l-1-1.7 1.5-1.5 1.7 1c.3-.2.7-.4 1.1-.5L6.9 1h2.2zM8 5.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z"/></svg></button>
    <button id="sound" class="icon" title="Mute all sounds"></button>
    <button id="zoomOut" class="icon" title="Zoom out">−</button>
    <button id="zoomFit" class="icon" title="Fit office to panel">⤢</button>
    <button id="zoomIn" class="icon" title="Zoom in">+</button>
    <button id="popBtn" class="icon"></button>
  </div>
  <div id="stage">
    <canvas id="office"></canvas>
    <div id="empty" hidden>No agents yet. Click <b>+ Agent</b> to launch Claude Code.</div>
    <div id="tip" hidden></div>
  </div>
</div>
<div id="layoutMenu" role="menu" hidden></div>
<div id="settingsMenu" role="menu" hidden></div>
<div id="agentCard" role="dialog" aria-label="Agent actions" hidden></div>
<div id="chatWin" role="dialog" aria-label="Chat" hidden></div>
<div id="launcher" hidden>
  <form id="launchForm" class="dialog">
    <h2>New agent</h2>
    <label class="field-label">Character</label>
    <div id="characters"></div>
    <label class="field-label" for="agentFolder">Project folder</label>
    <select id="agentFolder"></select>
    <label class="field-label" for="agentType">Claude agent</label>
    <select id="agentType"><option value="">Default Claude (no custom agent)</option></select>
    <div id="agentHint" class="hint"></div>
    <label class="field-label" for="agentName">Name</label>
    <input id="agentName" maxlength="24" autocomplete="off" spellcheck="false">
    <div class="actions">
      <button type="button" id="cancelLaunch" class="ghost">Cancel</button>
      <button type="submit" class="primary">Launch</button>
    </div>
  </form>
</div>
<script nonce="${nonce}" src="${uri('sprites.js')}"></script>
<script nonce="${nonce}" src="${uri('office.js')}"></script>
</body>
</html>`;
  }
}

function attentionCount(agents: AgentView[]): number {
  return agents.filter((a) => a.status === 'permission' || a.status === 'question').length;
}

export function activate(context: vscode.ExtensionContext): void {
  const manager = new AgentManager(context);
  const provider = new OfficeViewProvider(context, manager);

  const status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
  status.command = 'pixelOffice.show';
  const updateStatus = (agents: AgentView[]) => {
    if (!agents.length) {
      status.hide();
      return;
    }
    const need = attentionCount(agents);
    const working = agents.filter((a) => a.status === 'tool' || a.status === 'thinking').length;
    status.text = `$(hubot) ${agents.length}${need ? `  $(bell-dot) ${need}` : working ? `  $(sync~spin) ${working}` : ''}`;
    status.tooltip = agents
      .map((a) => `${a.name} (${a.folder}): ${a.label}${a.detail ? ' · ' + a.detail : ''}`)
      .join('\n');
    status.backgroundColor = need ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
    status.show();
  };

  context.subscriptions.push(
    manager,
    status,
    manager.onDidChange(updateStatus),
    vscode.window.registerWebviewViewProvider(VIEW_ID, provider, { webviewOptions: { retainContextWhenHidden: true } }),
    vscode.window.registerWebviewPanelSerializer(WINDOW_TYPE, provider),
    vscode.commands.registerCommand('pixelOffice.show', () => provider.show()),
    vscode.commands.registerCommand('pixelOffice.openInNewWindow', () => provider.openInNewWindow()),
    vscode.commands.registerCommand('pixelOffice.dock', () => provider.dock()),
    vscode.commands.registerCommand('pixelOffice.showReport', () => provider.showReport()),
    vscode.commands.registerCommand('pixelOffice.recordGif', () => provider.recordGif()),
    new OfficeNotifier(manager, provider),
    vscode.commands.registerCommand('pixelOffice.newAgent', () => provider.openLauncher()),
    vscode.commands.registerCommand('pixelOffice.renameOffice', () => renameOffice()),
    vscode.commands.registerCommand('pixelOffice.changeLayout', () => pickOfficeLayout()),
    vscode.commands.registerCommand('pixelOffice.changeOrientation', () => pickOfficeOrientation()),
    vscode.commands.registerCommand('pixelOffice.openSettings', () => openSettings(context)),
    vscode.commands.registerCommand('pixelOffice.installHooks', () => installHooks(context.extensionUri)),
    vscode.commands.registerCommand('pixelOffice.uninstallHooks', () => uninstallHooks()),
    vscode.commands.registerCommand('pixelOffice.installSlashCommand', () => installSlashCommand(context.extensionUri)),
    vscode.commands.registerCommand('pixelOffice.uninstallSlashCommand', () => uninstallSlashCommand()),
    vscode.window.registerUriHandler({ handleUri: (uri) => provider.openFromUri(uri) }),
    manager.onDidChange(showOnNewSession(provider)),
  );
  refreshSlashCommand(context.extensionUri);
}

/**
 * pixelOffice.showOnSessionStart: a session that starts brings the office into view, without taking focus.
 * Sessions already running when VS Code starts don't count. With the office in the panel, a session typed
 * into a terminal is skipped: showing the office would switch the panel away from that terminal.
 */
function showOnNewSession(provider: OfficeViewProvider): (agents: AgentView[]) => void {
  const seen = new Set<string>();
  const since = Date.now();
  return (agents) => {
    const fresh = agents.filter((a) => !seen.has(a.id));
    for (const a of agents) seen.add(a.id);
    if (!fresh.length || Date.now() - since < 20_000) return;
    if (!vscode.workspace.getConfiguration('pixelOffice').get<boolean>('showOnSessionStart', false)) return;
    if (provider.isVisible) return;
    if (!provider.inOwnWindow && fresh.every((a) => a.channel === 'terminal')) return;
    void provider.showQuietly();
  };
}

export function deactivate(): void {
  // Disposables registered on the context clean up everything.
}
