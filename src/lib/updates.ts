/**
 * Knowing about and installing newer versions of the CLI.
 *
 * Once a day a detached process asks npm for the newest version and keeps the answer in
 * ~/.dealmachine/update-check.json, so no Command waits on the network. After a Command
 * finishes, a person at a terminal is asked once per new version whether to update, and
 * otherwise sees one line on stderr. `dm update` checks and installs on demand.
 */

import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLI_VERSION } from '../version.js';

export const CLI_PACKAGE = '@dealmachine/cli';
export const ALIAS_PACKAGE = 'dealmachine';
const LATEST_URL = `https://registry.npmjs.org/${CLI_PACKAGE}/latest`;
const CHECK_EVERY_MS = 24 * 60 * 60 * 1000;

export interface UpdateCache {
  checkedAt?: string;
  latest?: string;
  /** The newest version the person was already asked about, so they are asked once. */
  askedAbout?: string;
  /** When a Command last said a newer version is out, so it says so at most once a day. */
  notifiedAt?: string;
}

/** A Command says a newer version is out at most once in this long. */
export const NOTICE_EVERY_MS = 24 * 60 * 60 * 1000;

function cacheFile(): string {
  return path.join(os.homedir(), '.dealmachine', 'update-check.json');
}

export function readUpdateCache(): UpdateCache {
  try {
    const value = JSON.parse(fs.readFileSync(cacheFile(), 'utf8')) as unknown;
    return value && typeof value === 'object' ? (value as UpdateCache) : {};
  } catch {
    return {};
  }
}

export function writeUpdateCache(cache: UpdateCache): void {
  try {
    const file = cacheFile();
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, `${JSON.stringify(cache)}\n`, { mode: 0o600 });
  } catch {
    // A notice is a courtesy; a read-only home folder must never fail a Command.
  }
}

/** Compares two versions such as 0.5.10 and 0.5.9. A prerelease sorts before its release. */
export function compareVersions(a: string, b: string): number {
  const parse = (version: string) => {
    const [core, pre] = version.trim().replace(/^v/, '').split('-', 2);
    return { parts: core.split('.').map((part) => Number.parseInt(part, 10) || 0), pre };
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const diff = (left.parts[i] ?? 0) - (right.parts[i] ?? 0);
    if (diff !== 0) return Math.sign(diff);
  }
  if (left.pre === right.pre) return 0;
  if (!left.pre) return 1;
  if (!right.pre) return -1;
  return left.pre < right.pre ? -1 : 1;
}

export function isNewer(latest: string | undefined, current = CLI_VERSION): latest is string {
  return typeof latest === 'string' && /^\d+\.\d+\.\d+$/.test(latest) && compareVersions(latest, current) > 0;
}

/** Asks npm for the newest published version. */
export async function fetchLatestVersion(timeoutMs: number): Promise<string> {
  const response = await fetch(LATEST_URL, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`npm answered ${response.status}`);
  const body = (await response.json()) as { version?: unknown };
  if (typeof body.version !== 'string') throw new Error('npm did not say which version is newest');
  return body.version;
}

export async function refreshUpdateCache(timeoutMs = 3000): Promise<string | undefined> {
  try {
    const latest = await fetchLatestVersion(timeoutMs);
    writeUpdateCache({ ...readUpdateCache(), checkedAt: new Date().toISOString(), latest });
    return latest;
  } catch {
    return undefined;
  }
}

/** Notices are off in CI, in tests and when someone turned them off. */
export function updateNoticesOff(env: NodeJS.ProcessEnv = process.env): boolean {
  return (
    env.CI === 'true' ||
    env.CI === '1' ||
    env.VITEST === 'true' ||
    env.DM_NO_UPDATE_NOTIFIER === '1' ||
    env.NO_UPDATE_NOTIFIER === '1' ||
    env.DM_NO_UPDATE_NOTIFIER === 'true' ||
    env.NO_UPDATE_NOTIFIER === 'true'
  );
}

/** Starts the once-a-day check in a detached process when the saved answer is old. */
export function refreshInBackgroundWhenStale(now = Date.now()): void {
  if (updateNoticesOff()) return;
  const cache = readUpdateCache();
  const checkedAt = cache.checkedAt ? Date.parse(cache.checkedAt) : Number.NaN;
  if (Number.isFinite(checkedAt) && now - checkedAt < CHECK_EVERY_MS) return;
  // Stamp the check first so commands run in a burst start one check, not many.
  writeUpdateCache({ ...cache, checkedAt: new Date(now).toISOString() });
  try {
    const worker = fileURLToPath(new URL('./updateCheckWorker.js', import.meta.url));
    if (!fs.existsSync(worker)) return;
    spawn(process.execPath, [worker], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch {
    // Never let the check get in the way of the Command.
  }
}

export function updateNoticeLine(latest: string, current = CLI_VERSION): string {
  return `DealMachine CLI ${latest} is out (you have ${current}). Run dm update to install it.`;
}

// ---------------------------------------------------------------------------
// How this copy was installed, and the command that updates it
// ---------------------------------------------------------------------------

export type InstallKind = 'npm' | 'pnpm' | 'yarn' | 'bun' | 'volta' | 'npx' | 'project' | 'source';

export interface InstallInfo {
  kind: InstallKind;
  packageName: string;
  /** The command that updates this copy, when the CLI can run it for the person. */
  command?: { file: string; args: string[] };
  /** What to tell the person when the CLI cannot update itself. */
  advice?: string;
}

/** The folder of the installed package that holds this file. */
export function cliPackagePath(): string {
  return path.resolve(fileURLToPath(new URL('../..', import.meta.url)));
}

/**
 * Works out how this copy was installed from where its files are. `npmGlobalRoot` is what
 * `npm root -g` prints, when npm is there to ask.
 */
export function detectInstall(cliPath: string, npmGlobalRoot?: string): InstallInfo {
  const where = cliPath.split(path.sep).join('/');
  const packageName = /\/node_modules\/dealmachine\/node_modules\/@dealmachine\/cli(\/|$)/.test(where)
    ? ALIAS_PACKAGE
    : CLI_PACKAGE;
  const spec = `${packageName}@latest`;

  if (/\/_npx\//.test(where)) {
    return {
      kind: 'npx',
      packageName,
      advice: `This dm runs through npx. Run npx ${spec} to get the newest each time, or install it with npm install -g ${packageName}.`,
    };
  }
  if (/\/\.volta\//.test(where)) {
    return { kind: 'volta', packageName, command: { file: 'volta', args: ['install', spec] } };
  }
  if (/\/\.bun\/install\/global\//.test(where)) {
    return { kind: 'bun', packageName, command: { file: 'bun', args: ['add', '-g', spec] } };
  }
  if (/\/pnpm\/global\//.test(where)) {
    return { kind: 'pnpm', packageName, command: { file: 'pnpm', args: ['add', '-g', spec] } };
  }
  if (/\/yarn\/global\//.test(where) || /\/\.config\/yarn\/global\//.test(where)) {
    return { kind: 'yarn', packageName, command: { file: 'yarn', args: ['global', 'add', spec] } };
  }
  const globalRoot = npmGlobalRoot?.trim().split(path.sep).join('/');
  if (globalRoot && where.startsWith(`${globalRoot.replace(/\/$/, '')}/`)) {
    return { kind: 'npm', packageName, command: { file: 'npm', args: ['install', '-g', spec] } };
  }
  const project = where.lastIndexOf('/node_modules/');
  if (project >= 0) {
    const folder = where.slice(0, project) || '/';
    return {
      kind: 'project',
      packageName,
      advice: `This dm is installed in the project at ${folder}. Run npm install ${spec} there.`,
    };
  }
  return {
    kind: 'source',
    packageName,
    advice: 'This dm runs from a source checkout. Pull the newest code and build it again.',
  };
}

export function commandText(command: { file: string; args: string[] }): string {
  return [command.file, ...command.args].join(' ');
}
