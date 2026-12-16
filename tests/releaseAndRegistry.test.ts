import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readVersions, targetBranch, versionProblems } from '../scripts/check-release-version.mjs';
import { planRegistryPublish } from '../scripts/mcp-registry-sync.mjs';
import { planRelease, verifyPublishedPackage } from '../scripts/release-plan.mjs';
import { registry as readRegistry, waitForPublishedPackage } from '../scripts/release-registry.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const sourceSha = 'a'.repeat(40);
const otherSha = 'b'.repeat(40);
const published = (sha = otherSha, integrity = 'sha512-reviewed') => ({
  dealmachineRelease: { sourceSha: sha },
  dist: { integrity },
  dependencies: { '@dealmachine/cli': '0.4.1' },
});
const snapshot = (versions = {}, latest = '0.3.0') => ({ versions, 'dist-tags': { latest } });
const registries = (impl = snapshot(), alias = snapshot()) => ({ '@dealmachine/cli': impl, dealmachine: alias });

describe('automatic CLI release contract and npm registry recovery', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('plans stable versions, resumes partial alias releases, and rejects mixed-source or rollback plans', () => {
    for (const [base, existing, expected] of [
      ['0.4.0', ['0.3.0', '0.4.0-rc.4'], '0.4.0'],
      ['0.4.0', ['0.4.1', '0.4.10', '0.4.9'], '0.4.11'],
      ['1.0.0', ['0.4.12'], '1.0.0'],
    ] as const) {
      expect(planRelease(base, sourceSha, registries(snapshot(Object.fromEntries(existing.map((v) => [v, published()]))))).version).toBe(expected);
    }

    const partial = snapshot({ '0.4.1': published(sourceSha) }, '0.4.1');
    const plan = planRelease('0.4.0', sourceSha, registries(partial));
    expect(plan).toEqual({ version: '0.4.1', sourceSha, tag: 'latest' });
    expect(() => verifyPublishedPackage({ name: '@dealmachine/cli', integrity: 'sha512-reviewed' }, partial, plan, { requireTag: true })).not.toThrow();
    expect(() => verifyPublishedPackage({ name: 'dealmachine', integrity: 'sha512-reviewed' }, snapshot(), plan, { requireTag: true })).toThrow(/missing from npm/);

    expect(() => planRelease('0.4.0', sourceSha, registries(snapshot({ '0.4.1': published(sourceSha) }), snapshot({ '0.4.1': published(otherSha) })))).toThrow(/mixed release/);
    expect(() => planRelease('0.4.0', sourceSha, registries(snapshot({ '0.4.1': published(sourceSha), '0.4.2': published(otherSha) })))).toThrow(/move latest backward/);
  });

  it('rejects published package integrity, alias dependency, tag, and source mismatches', () => {
    for (const [metadata, latest, error] of [
      [{ ...published(sourceSha), dist: { integrity: 'sha512-different' } }, '0.4.1', /published bytes differ/],
      [{ ...published(sourceSha), dependencies: { '@dealmachine/cli': '^0.4.1' } }, '0.4.1', /exact implementation/],
      [published(sourceSha), '0.3.0', /latest is not this version/],
      [published(otherSha), '0.4.1', /source does not match/],
    ] as const) {
      expect(() => verifyPublishedPackage(
        { name: 'dealmachine', integrity: 'sha512-reviewed' },
        snapshot({ '0.4.1': metadata }, latest),
        { version: '0.4.1', tag: 'latest', sourceSha },
        { requireTag: true }
      )).toThrow(error);
    }
  });

  it('recovers from dropped npm registry connections and delayed publish visibility', async () => {
    const response = (available = true) =>
      Response.json({ name: '@dealmachine/cli', ...snapshot(available ? { '0.4.1': published(sourceSha) } : {}, available ? '0.4.1' : '0.3.0') });

    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn()
      .mockRejectedValueOnce(new TypeError('fetch failed', { cause: Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }) }))
      .mockImplementation(async () => response()));
    const readPending = readRegistry('@dealmachine/cli').then((value) => ({ value, error: null }), (error) => ({ value: null, error }));
    await vi.advanceTimersByTimeAsync(180_000);
    const readResult = await readPending;
    expect(readResult.error).toBeNull();
    expect(readResult.value?.versions['0.4.1'].dealmachineRelease.sourceSha).toBe(sourceSha);

    vi.setSystemTime(0);
    vi.stubGlobal('fetch', async () => response(Date.now() >= 12_000));
    const waitPending = waitForPublishedPackage({ name: '@dealmachine/cli', integrity: 'sha512-reviewed' }, { version: '0.4.1', tag: 'latest', sourceSha })
      .then((value) => ({ value, error: null }), (error) => ({ value: null, error }));
    await vi.advanceTimersByTimeAsync(180_000);
    const waitResult = await waitPending;
    expect(waitResult.error).toBeNull();
    expect(waitResult.value?.['dist-tags'].latest).toBe('0.4.1');
  });
});

describe('release version gate before staging and master (WORK-13683)', () => {
  const everywhere = (version: string) => ({
    'package.json': version, 'npm-alias/package.json': version, 'npm-alias/package.json dependency on @dealmachine/cli': version,
    'package-lock.json': version, 'package-lock.json root package': version, 'src/version.ts': version,
  });

  it('validates stable vs test versions, mismatched files, CI branch detection, and checkout agreement', () => {
    for (const branch of ['staging', 'master']) {
      const problems = versionProblems(everywhere('0.5.1-archive-mail.1'), branch);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toContain(`0.5.1-archive-mail.1 is a test version, and this change is headed for ${branch}`);
      expect(problems[0]).toContain('npm run release:version');
    }

    const [problem] = versionProblems({ ...everywhere('0.5.5'), 'src/version.ts': '0.5.1-archive-mail.1', 'package-lock.json root package': undefined }, 'staging');
    expect(problem).toContain('src/version.ts (0.5.1-archive-mail.1)');
    expect(problem).toContain('package-lock.json root package (missing)');
    expect(problem).not.toContain('npm-alias/package.json (');

    expect(versionProblems(everywhere('0.5.5'), 'staging')).toEqual([]);
    expect(versionProblems(everywhere('0.5.5'), 'master')).toEqual([]);
    expect(versionProblems(everywhere('0.5.1-archive-mail.1'), 'codex/feat/archive-mail')).toEqual([]);
    expect(versionProblems(everywhere('0.5.1-archive-mail.1'), '')).toEqual([]);

    expect(targetBranch({ GITHUB_BASE_REF: 'staging', GITHUB_REF_NAME: '61/merge' })).toBe('staging');
    expect(targetBranch({ MERGE_GROUP_BASE_REF: 'refs/heads/master', GITHUB_REF_NAME: 'gh-readonly-queue/master/pr-59-7c12c9e' })).toBe('master');
    expect(targetBranch({ GITHUB_REF_NAME: 'gh-readonly-queue/staging/pr-61-1f3b69a' })).toBe('staging');
    expect(targetBranch({ GITHUB_REF_NAME: 'master' })).toBe('master');

    const checkoutVersions = readVersions(root);
    expect(Object.keys(checkoutVersions)).toHaveLength(6);
    expect(new Set(Object.values(checkoutVersions)).size).toBe(1);
  });

  it('executes check-release-version.mjs through a symlinked scripts directory', () => {
    const temp = mkdtempSync(join(tmpdir(), 'cli-version-check-'));
    try {
      const checkout = join(temp, 'checkout');
      mkdirSync(join(checkout, 'npm-alias'), { recursive: true });
      mkdirSync(join(checkout, 'src'));
      symlinkSync(join(root, 'scripts'), join(temp, 'linked-scripts'), process.platform === 'win32' ? 'junction' : 'dir');
      for (const [version, status] of [['0.5.1-archive-mail.1', 1], ['0.5.5', 0]] as const) {
        writeFileSync(join(checkout, 'package.json'), JSON.stringify({ version }));
        writeFileSync(join(checkout, 'npm-alias/package.json'), JSON.stringify({ version, dependencies: { '@dealmachine/cli': version } }));
        writeFileSync(join(checkout, 'package-lock.json'), JSON.stringify({ version, packages: { '': { version } } }));
        writeFileSync(join(checkout, 'src/version.ts'), `export const CLI_VERSION = '${version}';\n`);
        const run = spawnSync(process.execPath, [join(temp, 'linked-scripts', 'check-release-version.mjs'), checkout], {
          encoding: 'utf8', env: { PATH: process.env.PATH, GITHUB_BASE_REF: 'staging' },
        });
        expect(run.status).toBe(status);
        if (status) expect(run.stderr).toContain(`${version} is a test version, and this change is headed for staging`);
        else expect(run.stdout).toContain(`CLI version ${version} may merge into staging`);
      }
    } finally { rmSync(temp, { recursive: true, force: true }); }
  });
});

describe('MCP registry sync decision and script entry', () => {
  const serverJson = JSON.parse(readFileSync(resolve(__dirname, '../server.json'), 'utf8'));
  const listing = (changes: Record<string, unknown> = {}) => ({ ...serverJson, version: '0.4.0', description: 'New wording.', ...changes });
  const older = listing({ version: '0.3.9', description: 'Old wording.' });

  it('decides publish, skip, or wait accurately and rejects mismatched or downgraded listings', () => {
    expect(planRegistryPublish({ listing: listing(), live: listing(), published: [older] }).action).toBe('publish');
    expect(planRegistryPublish({ listing: listing(), live: listing(), published: [older, listing()] }).action).toBe('skip');
    expect(planRegistryPublish({ listing: listing(), live: older, published: [older] })).toMatchObject({ action: 'wait', message: expect.stringMatching(/still serves 0\.3\.9/) });
    const reordered = { ...listing(), repository: { source: 'github', url: serverJson.repository.url } };
    expect(planRegistryPublish({ listing: listing(), live: reordered, published: [reordered] }).action).toBe('skip');
    expect(planRegistryPublish({ listing: serverJson, live: serverJson, published: [serverJson] }).action).toBe('skip');

    const oldWording = listing({ description: 'Wording already in the registry.' });
    for (const [args, pattern] of [
      [{ listing: listing(), live: oldWording, published: [oldWording] }, /server\.json changed its description but kept version 0\.4\.0/],
      [{ listing: listing(), live: listing({ description: 'Reworded on the server.' }), published: [listing()] }, /mcp\.dealmachine\.com changed its description but kept version 0\.4\.0/],
      [{ listing: older, live: listing(), published: [older] }, /newer than 0\.3\.9 in server\.json/],
      [{ listing: listing(), live: listing({ description: 'Other wording.' }), published: [older] }, /differ in description/],
      [{ listing: listing(), live: listing(), published: [listing({ version: '0.5.0' })] }, /already has version 0\.5\.0, newer than 0\.4\.0/],
    ] as const) {
      expect(() => planRegistryPublish(args)).toThrow(pattern);
    }
  });

  it('executes mcp-registry-sync.mjs through a symlinked scripts directory', () => {
    const linked = mkdtempSync(join(tmpdir(), 'mcp-registry-'));
    try {
      symlinkSync(resolve(__dirname, '../scripts'), join(linked, 'scripts'), 'dir');
      const result = spawnSync(process.execPath, [join(linked, 'scripts/mcp-registry-sync.mjs'), 'unknown'], { encoding: 'utf8' });
      expect(result.status).toBe(2);
      expect(result.stderr).toMatch(/Usage: node scripts\/mcp-registry-sync\.mjs <plan\|verify>/);
    } finally { rmSync(linked, { recursive: true, force: true }); }
  });
});
