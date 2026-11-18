import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Maps a project path recorded on another device to this device's copy of it.
 *
 * Sessions synced from other devices carry their own working paths (a Windows
 * drive path on a Linux host, say), and Claude cannot start in a folder that is
 * not here. A project-paths.json file lists, per device, the local path of each
 * shared folder by a common id: `{ "<device>": [{ "id": "<folder id>", "path": "<local path>" }] }`.
 * A path inside one device's copy of a folder maps to the same place inside this
 * device's copy.
 *
 * The file is CLAUDE_PROJECT_PATHS_FILE, or project-paths.json beside the folder
 * ~/.claude/projects resolves to. This device's key is CLAUDE_PROJECT_PATHS_DEVICE,
 * or the hostname.
 */

type FolderRoot = { id: string; path: string };
type PathMaps = Record<string, FolderRoot[]>;

export type SharedProjectPathDependencies = {
  mapFile?: string | null;
  device?: string;
  existsSync?: (p: string) => boolean;
};

function defaultMapFile(): string | null {
  if (process.env.CLAUDE_PROJECT_PATHS_FILE) {
    return process.env.CLAUDE_PROJECT_PATHS_FILE;
  }
  try {
    const projects = fs.realpathSync(path.join(os.homedir(), '.claude', 'projects'));
    return path.join(path.dirname(projects), 'project-paths.json');
  } catch {
    return null;
  }
}

function readMaps(mapFile: string | null): PathMaps | null {
  if (!mapFile) {
    return null;
  }
  try {
    return JSON.parse(stripBom(fs.readFileSync(mapFile, 'utf8'))) as PathMaps;
  } catch {
    return null;
  }
}

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function isWindowsPath(value: string): boolean {
  return value.length > 1 && value[1] === ':';
}

/** Returns this device's path for `value`, or null when no shared folder holds it. */
export function mapSharedProjectPath(value: string, deps: SharedProjectPathDependencies = {}): string | null {
  const maps = readMaps(deps.mapFile === undefined ? defaultMapFile() : deps.mapFile);
  if (!maps) {
    return null;
  }
  const windows = isWindowsPath(value);
  const sep = windows ? '\\' : '/';
  const trimEnd = (p: string) => (p.endsWith(sep) ? p.replace(new RegExp(`\\${sep}+$`), '') : p);
  const norm = trimEnd(value);

  let best: { id: string; root: string } | null = null;
  for (const roots of Object.values(maps)) {
    for (const root of roots || []) {
      const rootPath = trimEnd(root.path);
      if (isWindowsPath(rootPath) !== windows) {
        continue;
      }
      const [a, b] = windows ? [norm.toLowerCase(), rootPath.toLowerCase()] : [norm, rootPath];
      if ((a === b || a.startsWith(b + sep)) && (!best || rootPath.length > best.root.length)) {
        best = { id: root.id, root: rootPath };
      }
    }
  }
  if (!best) {
    return null;
  }

  const parts = norm.slice(best.root.length).split(sep).filter(Boolean);
  const device = deps.device ?? process.env.CLAUDE_PROJECT_PATHS_DEVICE ?? os.hostname();
  const local = (maps[device] || []).find((root) => root.id === best!.id);
  if (!local) {
    return null;
  }
  let base = local.path;
  if (base.length === 2 && base[1] === ':') {
    base += '\\'; // "G:" alone means the current folder on G:, not its root
  }
  const api = isWindowsPath(base) ? path.win32 : path.posix;
  return api.join(base, ...parts);
}

/**
 * Returns the folder to run in: `cwd` when it exists here, else its mapped copy.
 * Throws a message naming the folder when neither exists, so the user sees that
 * instead of the SDK's spawn error.
 */
export function resolveLocalProjectPath(cwd: string | undefined, deps: SharedProjectPathDependencies = {}): string | undefined {
  if (!cwd) {
    return cwd;
  }
  const exists = deps.existsSync ?? fs.existsSync;
  if (exists(cwd)) {
    return cwd;
  }
  const mapped = mapSharedProjectPath(cwd, deps);
  if (mapped && exists(mapped)) {
    return mapped;
  }
  throw new Error(
    mapped
      ? `Project folder ${cwd} is not on this machine, and its copy here, ${mapped}, does not exist.`
      : `Project folder ${cwd} is not on this machine, and project-paths.json maps it to no folder here.`,
  );
}
