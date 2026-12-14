/**
 * Saved search Commands and --saved-search source handling (APP-21731).
 * Exercises the real Commander program over HTTP against tests/fixtures/saved-search-api.mjs
 * plus real child processes for OS-piped, empty, absent, and open stdin.
 */

import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { seedIsolatedConfig } from '../../scripts/smoke-live-lib.mjs';
// @ts-expect-error the stand-in is plain JavaScript shared with the transcript script
import { ADMIN_KEY, createSavedSearchApi, PERSON_KEY, WORKSPACE_KEY } from '../fixtures/saved-search-api.mjs';

const login = vi.hoisted(() => ({ apiKey: 'person-key' }));
vi.mock('../../src/lib/config.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/config.js')>()),
  readConfig: () => ({ apiKey: login.apiKey, apiEnvironment: 'staging' }),
}));

const { program } = await import('../../src/index.js');

class ExitSignal extends Error {
  constructor(public code: number) { super(`exit ${code}`); }
}

const srcEntryPath = fileURLToPath(new URL('../../src/index.ts', import.meta.url));
const distEntryPath = fileURLToPath(new URL('../../dist/index.js', import.meta.url));
const newestMtime = (p: string): number => {
  const s = fs.statSync(p);
  return s.isDirectory() ? Math.max(s.mtimeMs, ...fs.readdirSync(p).map((e) => newestMtime(join(p, e)))) : s.mtimeMs;
};
const useDistEntry = fs.existsSync(distEntryPath) && fs.statSync(distEntryPath).mtimeMs >= newestMtime(fileURLToPath(new URL('../../src', import.meta.url)));

// Snapshot Commander's initial defaults once so each in-process invocation resets in <1ms.
type MutableCmd = { args: string[]; rawArgs: string[]; processedArgs: unknown[]; _optionValues: Record<string, unknown>; _optionValueSources: Record<string, string>; commands: MutableCmd[] };
const initialCmdState = new Map<MutableCmd, { values: Record<string, unknown>; sources: Record<string, string> }>();
const capture = (cmd: MutableCmd) => {
  initialCmdState.set(cmd, { values: structuredClone(cmd._optionValues), sources: structuredClone(cmd._optionValueSources) });
  cmd.commands.forEach(capture);
};
capture(program as unknown as MutableCmd);
const resetProgram = () => {
  for (const [cmd, init] of initialCmdState) {
    cmd.args = []; cmd.rawArgs = []; cmd.processedArgs = [];
    cmd._optionValues = structuredClone(init.values);
    cmd._optionValueSources = structuredClone(init.sources);
  }
};

const api = createSavedSearchApi();
const olderApi = createSavedSearchApi({ savedSearches: false });
const silentApi = createSavedSearchApi({ acknowledge: false });
const urls = { api: '', olderApi: '', silentApi: '' };
const realStdin = Object.getOwnPropertyDescriptor(process, 'stdin')!;

let out: string[];
let err: string[];
let tempDir: string;
let isolationUrl: string;

beforeAll(async () => {
  [urls.api, urls.olderApi, urls.silentApi] = await Promise.all([api.listen(), olderApi.listen(), silentApi.listen()]);
  tempDir = await mkdtemp(join(tmpdir(), 'dm-saved-search-'));
  const home = join(tempDir, 'home');
  await mkdir(home);
  seedIsolatedConfig(home, PERSON_KEY);
  const preload = join(tempDir, 'isolation.mjs');
  await writeFile(preload, [
    "import os from 'node:os'; import childProcess from 'node:child_process'; import { syncBuiltinESMExports } from 'node:module';",
    `os.homedir = () => ${JSON.stringify(home)};`,
    "childProcess.execFileSync = () => { throw new Error('OS credential store disabled in this test'); };",
    'syncBuiltinESMExports();',
  ].join('\n'));
  isolationUrl = pathToFileURL(preload).href;
}, 30_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await Promise.all([api.close(), olderApi.close(), silentApi.close()]);
  await rm(tempDir, { recursive: true, force: true });
});

const setStdin = (stream: Readable & { isTTY?: boolean }) => Object.defineProperty(process, 'stdin', { value: stream, configurable: true });
const setTtyStdin = () => setStdin(Object.assign(new Readable({ read() {} }), { isTTY: true }));
const setPipedStdin = (text: string) => setStdin(Object.assign(Readable.from([Buffer.from(text)]), { isTTY: false }));

beforeEach(() => {
  api.reset(); olderApi.reset(); silentApi.reset();
  vi.stubEnv('DM_API_URL', urls.api);
  login.apiKey = PERSON_KEY;
  setTtyStdin();
  out = []; err = [];
  vi.spyOn(console, 'log').mockImplementation((...parts) => void out.push(parts.join(' ')));
  vi.spyOn(console, 'error').mockImplementation((...parts) => void err.push(parts.join(' ')));
  vi.spyOn(process, 'exit').mockImplementation((code) => { throw new ExitSignal(Number(code ?? 0)); });
});

afterEach(() => {
  Object.defineProperty(process, 'stdin', realStdin);
  vi.restoreAllMocks();
});

async function dm(...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  out = []; err = []; resetProgram();
  let code = 0;
  try { await program.parseAsync(['node', 'dm', ...args]); }
  catch (error) { if (!(error instanceof ExitSignal)) throw error; code = error.code; }
  return { code, stdout: out.join('\n'), stderr: err.join('\n') };
}

type ChildStdin = { kind: 'piped'; text: string } | { kind: 'open' } | { kind: 'none' };

function spawnDm(args: string[], stdin: ChildStdin): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const nodeArgs = useDistEntry
    ? ['--import', isolationUrl, distEntryPath, ...args]
    : ['--import', isolationUrl, '--import', 'tsx', srcEntryPath, ...args];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, nodeArgs, {
      env: { PATH: process.env.PATH, DM_API_URL: urls.api, NO_COLOR: '1', FORCE_COLOR: '0' },
      stdio: [stdin.kind === 'none' ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    });
    let stdout = ''; let stderr = '';
    child.stdout!.on('data', (c) => (stdout += c));
    child.stderr!.on('data', (c) => (stderr += c));
    const hung = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`dm ${args.join(' ')} hung:\n${stderr}`)); }, 15_000);
    child.on('error', reject);
    child.on('close', (code) => { clearTimeout(hung); resolve({ code, stdout, stderr }); });
    if (stdin.kind === 'piped') child.stdin!.end(stdin.text);
  });
}

const json = (result: { stdout: string }) => JSON.parse(result.stdout);
const lastRequest = () => api.requests.at(-1);
const sentExactly = (method: string, path: string, body?: unknown) => ({ method, path, query: {}, body, source: 'cli' });

describe('dm saved-searches CRUD and permissions', () => {
  it('lists visible searches with table formatting, query params, JSON envelope, and empty state', async () => {
    const listed = await dm('saved-searches', 'list');
    expect(listed.code).toBe(0);
    expect(lastRequest()).toEqual(sentExactly('GET', '/v1/saved-searches'));
    expect(listed.stdout).not.toContain('ss_mate_private');
    expect(listed.stdout).toMatch(/ss_probate\s+Probate leads Austin\s+properties\s+no\s+yes\s+Sam Ortiz\s+not run/);
    expect(listed.stdout).toMatch(/ss_absentee\s+Absentee owners in Austin\s+properties\s+yes\s+no\s+you\s+1,840/);
    expect(listed.stdout).toContain('Page 1: 4 total saved searches');

    await dm('saved-searches', 'ls', '--search', 'austin', '--kind', 'properties', '--pinned', '--shared', '--include-filters', '-p', '2', '--per-page', '1', '--json');
    expect(lastRequest()?.query).toEqual({ search: 'austin', kind: 'properties', pinned: 'true', shared: 'true', include: 'filters', page: '2', per_page: '1' });

    const notPinned = json(await dm('saved-searches', 'list', '--no-pinned', '--no-shared', '--json'));
    expect(lastRequest()?.query).toEqual({ pinned: 'false', shared: 'false' });
    expect(notPinned.data.map((s: { saved_search_id: string }) => s.saved_search_id)).toEqual(['ss_city_limits']);

    await dm('saved-searches', 'list', '--json');
    expect(lastRequest()?.query).toEqual({});

    const plain = json(await dm('saved-searches', 'list', '--search', 'absentee', '--json'));
    expect(plain.pagination).toEqual({ page: 1, per_page: 25, total: 1, has_more: false });
    expect(plain.data[0]).toMatchObject({ saved_search_id: 'ss_absentee', is_owner: true, shared_by: null, result_count: 1840, app_path: '/find-properties/ss_absentee' });
    expect(plain.data[0].filters).toBeUndefined();

    const withFilters = json(await dm('saved-searches', 'list', '--search', 'absentee', '--include-filters', '--json'));
    expect(withFilters.data[0]).toMatchObject({ filters: expect.any(Array), locations: [{ type: 'city', code: '4805000', state: 'TX' }], complete: true });

    const empty = await dm('saved-searches', 'list', '--search', 'nothing like this');
    expect(empty.stdout).toContain('No saved searches found.');
    expect(empty.stdout).toContain('Page 1: 0 total saved searches');
  });

  it('gets complete, unsupported, incomplete, and missing searches with appropriate hints', async () => {
    const complete = await dm('saved-searches', 'get', 'ss_absentee');
    expect(lastRequest()).toEqual(sentExactly('GET', '/v1/saved-searches/ss_absentee'));
    expect(complete.stdout).toContain('Saved Search ss_absentee');
    expect(complete.stdout).toMatch(/Filters\s+2/);
    expect(complete.stdout).toMatch(/Excluded lists\s+1/);
    expect(complete.stdout).toContain('Run it with: dm properties count --saved-search ss_absentee');

    expect(json(await dm('saved-searches', 'get', 'ss_probate', '--json')).data).toMatchObject({
      saved_search_id: 'ss_probate', is_owner: false, shared_by: 'Sam Ortiz',
      filter_groups: [{ operator: 'or', filters: expect.any(Array) }], unsupported: [], complete: true,
    });

    const unsupported = await dm('saved-searches', 'get', 'ss_city_limits');
    expect(unsupported.stdout).toContain('cannot be used with --saved-search');
    expect(unsupported.stdout).toContain('Marshall: This city is kept to its city limits');
    expect(unsupported.stdout).not.toContain('Run it with');

    login.apiKey = ADMIN_KEY;
    const incomplete = await dm('saved-searches', 'get', 'ss_incomplete');
    expect(incomplete.stdout).toContain('The API does not say this search is complete, so it cannot be used with --saved-search.');
    expect(incomplete.stdout).not.toContain('Run it with');

    login.apiKey = PERSON_KEY;
    for (const id of ['ss_mate_private', 'ss_does_not_exist']) {
      const missing = await dm('saved-searches', 'get', id);
      expect(missing.code).toBe(1);
      expect(missing.stderr).toContain(`No saved search found with ID ${id} [not_found]`);
      expect(missing.stderr).toContain('Resource not found. Verify the ID is correct.');
      expect(missing.stderr).not.toContain('does not have saved searches yet');
    }
  });

  it('renames, pins, shares, duplicates, and removes owned searches with --dry-run and blank-name guards', async () => {
    const emptyName = await dm('saved-searches', 'rename', 'ss_absentee', '   ');
    expect(emptyName.code).toBe(1);
    expect(emptyName.stderr).toContain('a new name is required');
    expect(api.requests).toEqual([]);

    const renamed = await dm('saved-searches', 'rename', 'ss_absentee', '  Austin absentee owners  ');
    expect(lastRequest()).toEqual(sentExactly('PATCH', '/v1/saved-searches/ss_absentee', { name: 'Austin absentee owners' }));
    expect(renamed.stdout).toContain('Saved search ss_absentee renamed to "Austin absentee owners".');

    api.reset();
    for (const [action, id, line, change] of [
      ['pin', 'ss_landlords', 'Saved search "Tired landlords Dallas" is pinned.', { pinned: true }],
      ['unpin', 'ss_absentee', 'Saved search "Absentee owners in Austin" is unpinned.', { pinned: false }],
      ['share', 'ss_absentee', 'Saved search "Absentee owners in Austin" is shared with your team.', { shared: true }],
      ['unshare', 'ss_landlords', 'Saved search "Tired landlords Dallas" is no longer shared with your team.', { shared: false }],
    ] as const) {
      const res = await dm('saved-searches', action, id);
      expect(lastRequest()).toEqual(sentExactly('POST', `/v1/saved-searches/${id}/${action}`));
      expect(res.stdout).toContain(line);
      expect(json(await dm('saved-searches', 'get', id, '--json')).data).toMatchObject(change);
    }

    api.reset();
    const duplicated = await dm('saved-searches', 'duplicate', 'ss_absentee');
    expect(lastRequest()).toEqual(sentExactly('POST', '/v1/saved-searches/ss_absentee/duplicate'));
    expect(duplicated.stdout).toMatch(/Saved Search ID\s+ss_copy_1/);
    expect(duplicated.stdout).toMatch(/Name\s+Absentee owners in Austin \(copy\)/);

    api.reset();
    const dryRun = await dm('saved-searches', 'remove', 'ss_absentee', '--dry-run');
    expect(dryRun.stdout).toContain('No changes made (--dry-run).');
    expect(api.requests).toEqual([]);

    const removedPrivate = await dm('saved-searches', 'remove', 'ss_absentee');
    expect(lastRequest()).toEqual(sentExactly('DELETE', '/v1/saved-searches/ss_absentee'));
    expect(removedPrivate.stdout).toContain('Saved search ss_absentee removed from your history.');
    expect(removedPrivate.stdout).not.toContain('still shared');

    const removedShared = await dm('saved-searches', 'remove', 'ss_landlords');
    expect(removedShared.stdout).toContain('It is still shared with your team.');
    expect(removedShared.stdout).toContain('dm saved-searches unshare ss_landlords');
    expect(json(await dm('saved-searches', 'remove', 'ss_city_limits', '--json'))).toEqual({ data: { removed: true, still_shared: false } });
  });

  it('surfaces owner, admin, and workspace-key permission boundaries from the API', async () => {
    const memberRename = await dm('saved-searches', 'rename', 'ss_probate', 'Mine now');
    expect(memberRename.code).toBe(1);
    expect(memberRename.stderr).toContain('Only the person who saved this search can change it. [forbidden]');

    const memberUnshare = await dm('saved-searches', 'unshare', 'ss_probate');
    expect(memberUnshare.code).toBe(1);
    expect(memberUnshare.stderr).toContain('Only the person who shared this search or a workspace admin can stop sharing it. [forbidden]');

    login.apiKey = ADMIN_KEY;
    expect((await dm('saved-searches', 'rename', 'ss_probate', 'Admin')).code).toBe(1);
    const adminUnshare = await dm('saved-searches', 'unshare', 'ss_probate');
    expect(adminUnshare.code).toBe(0);
    expect(adminUnshare.stdout).toContain('is no longer shared with your team.');

    api.reset();
    login.apiKey = WORKSPACE_KEY;
    expect(json(await dm('saved-searches', 'list', '--json')).data.map((s: { saved_search_id: string }) => s.saved_search_id)).toEqual(['ss_landlords', 'ss_probate']);
    expect((await dm('saved-searches', 'get', 'ss_absentee')).code).toBe(1);
    const workspaceMutate = await dm('saved-searches', 'rename', 'ss_landlords', 'New name');
    expect(workspaceMutate.code).toBe(1);
    expect(workspaceMutate.stderr).toContain('This API key is not tied to a person');
    expect(workspaceMutate.stderr).toContain('[forbidden]');
  });
});

describe('older APIs and missing saved_search_id acknowledgement', () => {
  it('fails clearly on an API without saved search routes and names any empty list created', async () => {
    vi.stubEnv('DM_API_URL', urls.olderApi);
    for (const cmd of [['list'], ['get', 'ss_absentee'], ['rename', 'ss_absentee', 'New'], ['pin', 'ss_absentee'], ['unpin', 'ss_absentee'], ['share', 'ss_absentee'], ['unshare', 'ss_absentee'], ['duplicate', 'ss_absentee'], ['remove', 'ss_absentee']]) {
      const res = await dm('saved-searches', ...cmd);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Error: This API does not have saved searches yet.');
      expect(res.stderr).toContain('Nothing was changed.');
      expect(res.stderr).not.toContain('Verify the ID is correct');
      expect(res.stdout).toBe('');
    }

    for (const extra of [[], ['--json']]) {
      olderApi.reset();
      const created = await dm('lists', 'create', '--name', 'Absentee owners', '--saved-search', 'ss_absentee', ...extra);
      expect(created.code).toBe(1);
      expect(created.stderr).toContain('A list named "Absentee owners" was created empty (list_fixture_1).');
      expect(created.stderr).toContain('Delete it with: dm lists delete list_fixture_1');
      expect(created.stdout).toBe('');
    }

    for (const cmd of [['properties', 'count'], ['properties', 'search'], ['properties', 'export'], ['people', 'count'], ['lists', 'build', 'list_123']]) {
      const res = await dm(...cmd, '--saved-search', 'ss_absentee', '--json');
      expect(res.code).toBe(1);
      expect(res.stdout).toBe('');
    }
  });

  it('rejects unacknowledged saved-search responses across all commands while allowing normal requests', async () => {
    vi.stubEnv('DM_API_URL', urls.silentApi);
    for (const [cmd, id, lines] of [
      [['properties', 'count'], 'ss_absentee', []],
      [['properties', 'search', '--estimate-cost'], 'ss_absentee', []],
      [['properties', 'search', '--yes'], 'ss_absentee', ['This was not an estimate, so credits may have been spent. Check with: dm usage']],
      [['properties', 'export'], 'ss_absentee', ['An export was made (export_fixture) and may have spent credits.', 'See it with: dm exports get export_fixture']],
      [['people', 'count'], 'ss_landlords', []],
      [['people', 'search', '--estimate-cost'], 'ss_landlords', []],
      [['people', 'export'], 'ss_landlords', ['See it with: dm exports get export_fixture']],
      [['lists', 'build', 'list_123'], 'ss_absentee', ['Whatever list list_123 is building now did not come from the saved search. Check it with: dm lists get list_123']],
      [['lists', 'create', '--name', 'Absentee owners'], 'ss_absentee', ['Delete it with: dm lists delete list_fixture_1']],
    ] as const) {
      silentApi.reset();
      const res = await dm(...cmd, '--saved-search', id, '--json');
      expect(silentApi.requests.at(-1)?.body).toMatchObject({ saved_search_id: id });
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Error: This API does not support saved searches yet, so it did not use --saved-search.');
      for (const line of lines) expect(res.stderr).toContain(line);
      expect(res.stdout).toBe('');
    }

    const normal = await dm('properties', 'count', '--json', '--body', '{"locations":[{"type":"state","code":"TX"}]}');
    expect(normal.code).toBe(0);
    expect(json(normal)).toMatchObject({ total_results: 25 });
  });
});

describe('--saved-search as search source and piped input', () => {
  it('sends saved_search_id across all 8 commands and preserves output, export, and list options', async () => {
    for (const [cmd, id, path, rest] of [
      [['properties', 'count'], 'ss_absentee', '/v1/properties/search/count', {}],
      [['properties', 'search'], 'ss_absentee', '/v1/properties/search', { estimate_cost: true }],
      [['properties', 'export'], 'ss_absentee', '/v1/properties/export', { contact_audience: 'owners', anchor: 'person' }],
      [['people', 'count'], 'ss_landlords', '/v1/people/search/count', {}],
      [['people', 'search'], 'ss_landlords', '/v1/people/search', { estimate_cost: true }],
      [['people', 'export'], 'ss_landlords', '/v1/people/export', {}],
      [['lists', 'build', 'list_123'], 'ss_absentee', '/v1/lists/list_123/build', {}],
      [['lists', 'create', '--name', 'From my search'], 'ss_absentee', '/v1/lists', { name: 'From my search' }],
    ] as const) {
      const res = await dm(...cmd, '--saved-search', id, '--json');
      expect(res.code).toBe(0);
      expect(lastRequest()).toMatchObject({ method: 'POST', path, body: { saved_search_id: id, ...rest } });
      if (path === '/v1/properties/search/count') {
        expect(json(res)).toEqual({ saved_search_id: 'ss_absentee', total_properties: 1840, total_people: 0, total_results: 1840 });
      }
    }

    await dm('properties', 'search', '--saved-search', 'ss_absentee', '--estimate-cost', '--json', '--body', '{"fields":["estimated_value"],"pagination":{"per_page":5}}');
    expect(lastRequest()?.body).toEqual({ saved_search_id: 'ss_absentee', fields: ['estimated_value'], pagination: { per_page: 5 }, estimate_cost: true });

    await dm('properties', 'export', '--saved-search', 'ss_absentee', '--require-phone', '--scrub-dnc', '--anchor', 'property', '--contact-audience', 'none', '--json');
    expect(lastRequest()?.body).toEqual({ saved_search_id: 'ss_absentee', contact_audience: 'none', anchor: 'property', require_phone: true, scrub_dnc: true });

    await dm('lists', 'build', 'list_123', '--saved-search', 'ss_absentee', '--no-prospects', '--json');
    expect(lastRequest()?.body).toEqual({ saved_search_id: 'ss_absentee', add_as_prospects: false });

    expect(json(await dm('lists', 'create', '--name', 'Landlords', '--saved-search', 'ss_landlords', '--json')).data).toMatchObject({ source_type: 'people', saved_search_id: 'ss_landlords' });
    const mismatch = await dm('lists', 'create', '--name', 'Mixed', '--source-type', 'properties', '--saved-search', 'ss_landlords', '--json');
    expect(mismatch.code).toBe(1);
    expect(mismatch.stderr).toContain('This saved search finds people, and this request is for properties. [invalid_request]');
  });

  it('refuses criteria conflicts and empty IDs before requests, allows empty criteria, and surfaces API refusals', async () => {
    for (const [cmd, alsoSent] of [
      [['properties', 'count', '--body', '{"locations":[{"type":"state","code":"TX"}]}'], 'locations'],
      [['properties', 'search', '--body', '{"filters":[{"filter_id":"is_vacant","value":true}],"filter_groups":[{"operator":"or","filters":[{"filter_id":"is_vacant","value":true}]}]}'], 'filters, filter_groups'],
      [['people', 'export', '--body', '{"people_ids":["per_1"]}'], 'people_ids'],
      [['properties', 'count', '--include-lists', '12'], 'include_lists'],
      [['people', 'count', '--exclude-lists', 'list_a'], 'exclude_lists'],
      [['properties', 'export', '--exclude-previously-exported'], 'exclude_previously_exported'],
      [['lists', 'create', '--name', 'Mixed', '--ids', '1,2'], 'record_ids'],
      [['lists', 'create', '--name', 'Two sources', '--body', '{"prospect_search_id":"ss_other"}'], 'prospect_search_id'],
      [['lists', 'build', 'list_123', '--body', '{"prospect_search_id":"ss_other"}'], 'prospect_search_id'],
      [['properties', 'count', '--body', '{"saved_search_id":"ss_other"}'], 'saved_search_id'],
    ] as const) {
      const res = await dm(...cmd, '--saved-search', 'ss_absentee', '--json');
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Use --saved-search or your own filters and locations, not both.');
      expect(res.stderr).toContain(`Also sent: ${alsoSent}`);
      expect(api.requests).toEqual([]);
    }

    for (const [id, cmd] of [['', ['properties', 'count']], ['  ', ['properties', 'count']], ['', ['people', 'export']], ['', ['lists', 'build', 'list_123']], ['', ['lists', 'create', '--name', 'No search']]] as const) {
      const res = await dm(...cmd, '--saved-search', id);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Error: --saved-search needs a saved search ID');
      expect(res.stderr).not.toContain('No request body provided');
      expect(api.requests).toEqual([]);
    }

    const emptyCriteria = await dm('properties', 'count', '--saved-search', 'ss_absentee', '--json', '--body', '{"filters":[],"locations":[],"include_lists":{}}');
    expect(emptyCriteria.code).toBe(0);
    expect(lastRequest()?.body).toMatchObject({ saved_search_id: 'ss_absentee' });

    for (const [group, id, message] of [
      ['properties', 'ss_mate_private', 'No saved search found with ID ss_mate_private [not_found]'],
      ['properties', 'ss_landlords', 'This saved search finds people, and this request is for properties. [invalid_request]'],
      ['properties', 'ss_city_limits', 'Marshall (This city is kept to its city limits, which the Public API cannot ask for.) [saved_search_not_supported]'],
    ] as const) {
      const res = await dm(group, 'count', '--saved-search', id, '--json');
      expect(res.code).toBe(1);
      expect(res.stderr).toContain(message);
    }

    const body = { locations: [{ type: 'zip_code', code: '78704' }], filters: [] };
    await dm('properties', 'count', '--body', JSON.stringify(body), '--include-lists', '12', '--json');
    expect(lastRequest()?.body).toEqual({ ...body, include_lists: { property_list_ids: [12] } });
    expect(lastRequest()?.body).not.toHaveProperty('saved_search_id');
  });

  it('refuses piped input across all 7 commands in-process and verifies real OS stdin behavior in child processes', async () => {
    const CRITERIA = '{"locations":[{"type":"state","code":"TX"}],"filters":[{"filter_id":"is_vacant","value":true}]}';
    const SOURCE = ['--saved-search', 'ss_absentee', '--json'];

    for (const cmd of [['properties', 'count'], ['properties', 'search'], ['properties', 'export'], ['people', 'count'], ['people', 'search'], ['people', 'export'], ['lists', 'build', 'list_123']]) {
      setPipedStdin(CRITERIA);
      const res = await dm(...cmd, ...SOURCE);
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Also sent: input piped to this Command (stdin)');
      expect(res.stdout).toBe('');
    }
    expect(api.requests).toEqual([]);

    const [pipedCriteria, pipedOptions, emptyOpen, emptyPiped, emptyNone] = await Promise.all([
      spawnDm(['properties', 'count', ...SOURCE], { kind: 'piped', text: CRITERIA }),
      spawnDm(['properties', 'count', ...SOURCE], { kind: 'piped', text: '{"fields":["estimated_value"]}' }),
      spawnDm(['properties', 'count', '--saved-search', ''], { kind: 'open' }),
      spawnDm(['properties', 'count', '--saved-search', ''], { kind: 'piped', text: CRITERIA }),
      spawnDm(['properties', 'count', '--saved-search', ''], { kind: 'none' }),
    ]);
    expect(pipedCriteria.code).toBe(1);
    expect(pipedCriteria.stderr).toContain('Also sent: input piped to this Command (stdin)');
    expect(pipedOptions.code).toBe(1);
    expect(pipedOptions.stderr).toContain('pass output options such as fields in --body or -f');
    for (const res of [emptyOpen, emptyPiped, emptyNone]) {
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('Error: --saved-search needs a saved search ID');
      expect(res.stderr).not.toContain('No request body provided');
    }
    expect(api.requests).toEqual([]);

    const [closedEmpty, blankPipe, noStdin, openCount, openBuild, normalPiped, normalEmpty] = await Promise.all([
      spawnDm(['properties', 'count', ...SOURCE], { kind: 'piped', text: '' }),
      spawnDm(['properties', 'count', ...SOURCE], { kind: 'piped', text: ' \n\n' }),
      spawnDm(['properties', 'count', ...SOURCE], { kind: 'none' }),
      spawnDm(['properties', 'count', ...SOURCE], { kind: 'open' }),
      spawnDm(['lists', 'build', 'list_123', ...SOURCE], { kind: 'open' }),
      spawnDm(['properties', 'count', '--json'], { kind: 'piped', text: CRITERIA }),
      spawnDm(['properties', 'count', '--json'], { kind: 'piped', text: '' }),
    ]);
    for (const res of [closedEmpty, blankPipe, noStdin, openCount]) {
      expect(res.code).toBe(0);
      expect(JSON.parse(res.stdout)).toMatchObject({ saved_search_id: 'ss_absentee', total_results: 1840 });
    }
    expect(openBuild.code).toBe(0);
    expect(normalPiped.code).toBe(0);
    expect(api.requests.some((r: { body?: unknown }) => JSON.stringify(r.body) === CRITERIA)).toBe(true);
    expect(api.requests.find((r: { path: string }) => r.path === '/v1/lists/list_123/build')?.body).toEqual({ saved_search_id: 'ss_absentee' });
    expect(normalEmpty.code).toBe(1);
    expect(normalEmpty.stderr).toContain('Error: No request body provided.');
  }, 30_000);
});
