import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'dm-cli-update-'));

vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  homedir: () => home,
}));

const child = vi.hoisted(() => ({
  execFileSync: vi.fn(),
  spawnSync: vi.fn(),
  spawn: vi.fn(),
}));
vi.mock('node:child_process', () => child);

import { afterCommand, update } from '../src/commands/update.js';
import {
  cliPackagePath,
  compareVersions,
  detectInstall,
  isNewer,
  readUpdateCache,
  writeUpdateCache,
} from '../src/lib/updates.js';
import { CLI_VERSION } from '../src/version.js';

const newer = (() => {
  const [major, minor, patch] = CLI_VERSION.split('.').map(Number);
  return `${major}.${minor}.${patch + 4}`;
})();

function npmAnswers(version: string) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ name: '@dealmachine/cli', version }), { status: 200 }))
  );
}

let out: string[];
let err: string[];

beforeEach(() => {
  fs.rmSync(path.join(home, '.dealmachine'), { recursive: true, force: true });
  out = [];
  err = [];
  vi.spyOn(console, 'log').mockImplementation((...args) => void out.push(args.join(' ')));
  vi.spyOn(console, 'error').mockImplementation((...args) => void err.push(args.join(' ')));
  // This copy counts as a global npm install: npm's global folder holds the package folder.
  child.execFileSync.mockReturnValue(`${path.dirname(cliPackagePath())}\n`);
  child.spawnSync.mockReturnValue({ status: 0 });
  process.exitCode = undefined;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

describe('versions', () => {
  it('orders versions by number, with a prerelease before its release', () => {
    expect(compareVersions('0.5.10', '0.5.9')).toBe(1);
    expect(compareVersions('0.5.9', '0.5.10')).toBe(-1);
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0);
    expect(compareVersions('0.5.11-feature.1', '0.5.11')).toBe(-1);
    expect(isNewer(newer)).toBe(true);
    expect(isNewer(CLI_VERSION)).toBe(false);
    expect(isNewer('9.9.9-beta.1')).toBe(false);
    expect(isNewer(undefined)).toBe(false);
  });
});

describe('how dm was installed', () => {
  it('updates a global npm install with npm, under the name it was installed by', () => {
    expect(detectInstall('/usr/local/lib/node_modules/@dealmachine/cli', '/usr/local/lib/node_modules')).toMatchObject({
      kind: 'npm',
      packageName: '@dealmachine/cli',
      command: { file: 'npm', args: ['install', '-g', '@dealmachine/cli@latest'] },
    });
    expect(
      detectInstall(
        '/opt/homebrew/lib/node_modules/dealmachine/node_modules/@dealmachine/cli',
        '/opt/homebrew/lib/node_modules'
      )
    ).toMatchObject({ kind: 'npm', command: { args: ['install', '-g', 'dealmachine@latest'] } });
  });

  it('uses pnpm, yarn, bun or Volta when one of them installed it', () => {
    expect(detectInstall('/Users/a/Library/pnpm/global/5/node_modules/@dealmachine/cli').command).toEqual({
      file: 'pnpm',
      args: ['add', '-g', '@dealmachine/cli@latest'],
    });
    expect(detectInstall('/Users/a/.config/yarn/global/node_modules/@dealmachine/cli').command?.file).toBe('yarn');
    expect(detectInstall('/Users/a/.bun/install/global/node_modules/@dealmachine/cli').command?.file).toBe('bun');
    expect(detectInstall('/Users/a/.volta/tools/image/packages/dealmachine/lib/node_modules/dealmachine/node_modules/@dealmachine/cli').command).toEqual({
      file: 'volta',
      args: ['install', 'dealmachine@latest'],
    });
  });

  it('says what to do instead of installing for npx, a project install and a source checkout', () => {
    const npx = detectInstall('/Users/a/.npm/_npx/123/node_modules/@dealmachine/cli', '/usr/local/lib/node_modules');
    expect(npx.kind).toBe('npx');
    expect(npx.command).toBeUndefined();
    const project = detectInstall('/Users/a/site/node_modules/@dealmachine/cli', '/usr/local/lib/node_modules');
    expect(project.kind).toBe('project');
    expect(project.command).toBeUndefined();
    expect(project.advice).toContain('/Users/a/site');
    expect(detectInstall('/Users/a/code/dealmachine-cli', '/usr/local/lib/node_modules').kind).toBe('source');
  });
});

describe('dm update', () => {
  it('reports a newer version as JSON without installing it', async () => {
    npmAnswers(newer);
    await update({ check: true, json: true });
    expect(JSON.parse(out.join('\n'))).toMatchObject({
      current_version: CLI_VERSION,
      latest_version: newer,
      update_available: true,
      installed_with: 'npm',
      update_command: 'npm install -g @dealmachine/cli@latest',
    });
    expect(child.spawnSync).not.toHaveBeenCalled();
    expect(readUpdateCache().latest).toBe(newer);
  });

  it('installs with --yes and remembers the new version', async () => {
    npmAnswers(newer);
    await update({ yes: true });
    expect(child.spawnSync).toHaveBeenCalledWith(
      'npm',
      ['install', '-g', '@dealmachine/cli@latest'],
      expect.objectContaining({ stdio: 'inherit' })
    );
    expect(err.join('\n')).toContain(`Updated the DealMachine CLI to ${newer}.`);
    expect(process.exitCode).toBeUndefined();
  });

  it('never installs without --yes when nobody is at the terminal', async () => {
    npmAnswers(newer);
    await update({});
    expect(child.spawnSync).not.toHaveBeenCalled();
    expect(out.join('\n')).toContain('Pass --yes');
  });

  it('says so when this is already the newest version', async () => {
    npmAnswers(CLI_VERSION);
    await update({ yes: true });
    expect(child.spawnSync).not.toHaveBeenCalled();
    expect(out.join('\n')).toContain(`You have the newest DealMachine CLI (${CLI_VERSION}).`);
  });

  it('fails plainly when the package manager fails', async () => {
    npmAnswers(newer);
    child.spawnSync.mockReturnValue({ status: 1 });
    await update({ yes: true });
    expect(process.exitCode).toBe(1);
    expect(err.join('\n')).toContain('The update did not finish');
  });

  it('fails plainly when npm cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    await update({ check: true });
    expect(process.exitCode).toBe(1);
    expect(err.join('\n')).toContain('Could not reach npm');
  });
});

describe('after a Command', () => {
  const vitest = process.env.VITEST;
  const ci = process.env.CI;
  beforeEach(() => {
    // Notices stay off in tests and in CI unless a test asks for them.
    delete process.env.VITEST;
    delete process.env.CI;
  });
  afterEach(() => {
    process.env.VITEST = vitest;
    if (ci === undefined) delete process.env.CI;
    else process.env.CI = ci;
  });

  it('says on stderr that a newer version is out, from the saved daily check', async () => {
    writeUpdateCache({ checkedAt: new Date().toISOString(), latest: newer });
    await afterCommand({});
    expect(err.join('\n')).toContain(`DealMachine CLI ${newer} is out (you have ${CLI_VERSION}). Run dm update`);
    expect(out).toEqual([]);
  });

  it('says so at most once a day, however many Commands run', async () => {
    const start = Date.parse('2026-12-16T12:00:00Z');
    writeUpdateCache({ checkedAt: new Date(start).toISOString(), latest: newer });
    await afterCommand({}, start);
    await afterCommand({}, start + 60_000);
    await afterCommand({}, start + 23 * 60 * 60 * 1000);
    expect(err.filter((line) => line.includes(`${newer} is out`))).toHaveLength(1);
    await afterCommand({}, start + 25 * 60 * 60 * 1000);
    expect(err.filter((line) => line.includes(`${newer} is out`))).toHaveLength(2);
  });

  it('stays quiet for --json, for an up to date CLI and when notices are turned off', async () => {
    writeUpdateCache({ checkedAt: new Date().toISOString(), latest: newer });
    await afterCommand({ json: true });
    process.env.DM_NO_UPDATE_NOTIFIER = '1';
    await afterCommand({});
    delete process.env.DM_NO_UPDATE_NOTIFIER;
    writeUpdateCache({ checkedAt: new Date().toISOString(), latest: CLI_VERSION });
    await afterCommand({});
    expect(err).toEqual([]);
  });
});
