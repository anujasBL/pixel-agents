import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export function claudeProjectsDir(): string {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  return path.join(configDir, 'projects');
}

/** Claude Code names a project's transcript folder after its cwd with every non-alphanumeric char replaced by '-'. */
export function slugForCwd(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

function listProjectDirs(): string[] {
  try {
    return fs
      .readdirSync(claudeProjectsDir(), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
}

/**
 * Transcript folders for a cwd. Matched case-insensitively because the drive letter's
 * case differs between launches on Windows (d--Repos-X and D--Repos-X both occur).
 */
export function findProjectDirs(cwd: string): string[] {
  const want = slugForCwd(cwd).toLowerCase();
  return listProjectDirs()
    .filter((n) => n.toLowerCase() === want)
    .map((n) => path.join(claudeProjectsDir(), n));
}

/** Locate <sessionId>.jsonl, preferring the cwd's project folder and falling back to all folders. */
export function locateSessionFile(sessionId: string, cwd?: string): string | undefined {
  const name = sessionId + '.jsonl';
  const preferred = cwd ? findProjectDirs(cwd) : [];
  for (const dir of preferred) {
    const f = path.join(dir, name);
    if (fs.existsSync(f)) return f;
  }
  for (const n of listProjectDirs()) {
    const f = path.join(claudeProjectsDir(), n, name);
    if (fs.existsSync(f)) return f;
  }
  return undefined;
}

export function mtimeMs(file: string | undefined): number {
  if (!file) return 0;
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}
