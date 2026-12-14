import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertAccountShape,
  assertEstimateShape,
  assertFieldsShape,
  assertFiltersShape,
  checkAllowedRequest,
  redact,
  seedIsolatedConfig,
} from '../../scripts/smoke-live-lib.mjs';

const execute = promisify(execFile);
const syntheticKey = 'dm_sk_synthetic_smoke_integration_only';
const pagination = { page: 1, per_page: 5, total_results: 1, total_pages: 1 };
const newestMtime = (p: string): number => {
  const s = fs.statSync(p);
  return s.isDirectory() ? Math.max(s.mtimeMs, ...fs.readdirSync(p).map((e) => newestMtime(join(p, e)))) : s.mtimeMs;
};

const requests: Array<{ method: string; path: string; source?: string; authorization?: string; agent?: string; body: unknown }> = [];
const server = createServer(async (request, response) => {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString();
  const pathname = new URL(request.url!, 'http://localhost').pathname;
  requests.push({
    method: request.method!, path: pathname, source: request.headers['x-dealmachine-source'] as string,
    authorization: request.headers.authorization, agent: request.headers['user-agent'], body: raw ? JSON.parse(raw) : undefined,
  });
  const routes: Record<string, unknown> = {
    '/v1/account': { data: { organization: { id: 1, name: 'Synthetic QA' }, user: { authType: 'api_key' }, plan: { name: 'QA' } } },
    '/v1/fields': { data: [{ field_id: 'property_id', name: 'Property ID' }], pagination },
    '/v1/filters': { data: [{ filter_id: 'property_id', name: 'Property ID', allowed_operators: ['eq'] }], pagination },
    '/v1/properties/search': { totals: { properties: 1 }, estimated_credits: { this_page: 1, total_all_pages: 1 }, pagination },
  };
  response.writeHead(pathname in routes ? 200 : 404, { 'content-type': 'application/json' });
  response.end(JSON.stringify(routes[pathname] ?? { error: 'Unexpected request' }));
});

let target: string;
let callerHome: string;
let callerSentinel: string;
let smokeTemporary: string;

beforeAll(async () => {
  if (!fs.existsSync('dist/index.js') || Math.max(newestMtime('src'), newestMtime('package.json')) > fs.statSync('dist/index.js').mtimeMs) {
    await execute(process.execPath, ['scripts/build.mjs'], { timeout: 60_000 });
  }
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  target = `http://127.0.0.1:${(server.address() as { port: number }).port}/v1`;
  callerHome = await mkdtemp(join(tmpdir(), 'dm-smoke-caller-'));
  await mkdir(join(callerHome, '.dealmachine'));
  callerSentinel = join(callerHome, '.dealmachine', 'config.json');
  await writeFile(callerSentinel, 'leave caller settings unchanged');
  // Exercise URL-significant characters as well as spaces in the import path.
  smokeTemporary = await mkdtemp(join(tmpdir(), 'dm-smoke-tmp #'));
}, 60_000);

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await rm(callerHome, { recursive: true, force: true });
  await rm(smokeTemporary, { recursive: true, force: true });
});

async function smoke(apiUrl?: string, apiKey?: string, preload?: string) {
  try {
    const result = await execute(
      process.execPath,
      [...(preload ? ['--import', pathToFileURL(preload).href] : []), 'scripts/smoke-live-coverage.mjs'],
      {
        env: {
          PATH: process.env.PATH, HOME: callerHome, USERPROFILE: callerHome,
          ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
          TMPDIR: smokeTemporary, TEMP: smokeTemporary, TMP: smokeTemporary,
          ...(apiUrl !== undefined && { DM_API_URL: apiUrl }),
          ...(apiKey !== undefined && { DM_API_KEY: apiKey }),
        },
        timeout: 15_000,
      }
    );
    return { ...result, code: 0 };
  } catch (error) {
    return error as { stdout: string; stderr: string; code: number };
  }
}

describe('live smoke helpers', () => {
  it('seeds isolated encrypted config, redacts secrets, enforces read-only allowlist, and checks response shapes', async () => {
    const seedHome = await mkdtemp(join(tmpdir(), 'dm-smoke-seed-'));
    try {
      seedIsolatedConfig(seedHome, 'dm_sk_test_example_key');
      const persisted = JSON.parse(fs.readFileSync(join(seedHome, '.dealmachine', 'config.json'), 'utf-8'));
      expect(persisted.credentialStore).toBe('encrypted-file');
      expect(persisted.apiKey).toBeUndefined();
      expect(fs.existsSync(persisted.credentialFile)).toBe(true);
    } finally { await rm(seedHome, { recursive: true, force: true }); }

    expect(redact('key abc12345 and abc12345 again', ['abc12345'])).toBe('key [redacted] and [redacted] again');
    expect(redact('unchanged', ['', undefined as unknown as string])).toBe('unchanged');

    expect(checkAllowedRequest('GET', '/account', undefined).allowed).toBe(true);
    expect(checkAllowedRequest('GET', '/filters?source_type=properties', undefined).allowed).toBe(true);
    expect(checkAllowedRequest('GET', '/fields?per_page=5', undefined).allowed).toBe(true);
    expect(checkAllowedRequest('POST', '/properties/search', { estimate_cost: true }).allowed).toBe(true);
    expect(checkAllowedRequest('POST', '/properties/search', {}).allowed).toBe(false);
    expect(checkAllowedRequest('POST', '/properties/search', { estimate_cost: 'true' }).allowed).toBe(false);
    expect(checkAllowedRequest('DELETE', '/account', undefined).allowed).toBe(false);
    expect(checkAllowedRequest('POST', '/lists', { name: 'x' }).allowed).toBe(false);

    const page = { page: 1, per_page: 5, total_results: 10, total_pages: 2 };
    expect(assertAccountShape({ data: { organization: { id: 1, name: 'Org' }, user: { id: null, authType: 'api_key' }, plan: { name: 'Plan' } } })).toContain('organization 1');
    expect(() => assertAccountShape({ data: { organization: { id: '1' } } })).toThrow('data.organization.id');
    expect(assertFiltersShape({ data: [{ filter_id: 'f1', name: 'Filter', allowed_operators: ['eq'] }], pagination: page })).toBe('1 of 10 returned');
    expect(() => assertFiltersShape({ data: [{ filter_id: 'f1', name: 'Filter' }], pagination: page })).toThrow('allowed_operators');
    expect(() => assertFieldsShape({ data: [], pagination: page })).toThrow('empty');
    const estimate = { totals: { properties: 12, people: 20 }, pagination: page, estimated_credits: { this_page: 3, total_all_pages: 40 } };
    expect(assertEstimateShape(estimate)).toContain('12 properties');
    expect(() => assertEstimateShape({ ...estimate, data: [], credits: { used: 1 } })).toThrow('charged credits');
  });
});

describe('built CLI live smoke', () => {
  it('exercises all 5 read-only Commands through the relay with isolated credentials and cleanup', async () => {
    requests.length = 0;
    const result = await smoke(target, syntheticKey);
    expect(result.code, result.stderr + result.stdout).toBe(0);
    expect(result.stdout).toContain('5 of 5 Commands');
    expect(result.stdout + result.stderr).not.toContain(syntheticKey);
    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual(['GET /v1/account', 'GET /v1/filters', 'GET /v1/fields', 'POST /v1/properties/search']);
    for (const req of requests) {
      expect(req.source).toBe('cli');
      expect(req.agent).toMatch(/^dm-cli\//);
      expect(req.authorization).toBe(`Bearer ${syntheticKey}`);
    }
    expect(requests.at(-1)?.body).toMatchObject({ estimate_cost: true });
    expect(await readFile(callerSentinel, 'utf8')).toBe('leave caller settings unchanged');
    expect(await readdir(join(callerHome, '.dealmachine'))).toEqual(['config.json']);
    expect(await readdir(smokeTemporary)).toEqual([]);
  });

  it('cleans up temporary credentials and closes the relay when config setup fails', async () => {
    const preload = join(callerHome, 'fail-config-write.mjs');
    await writeFile(preload, [
      "import fs from 'node:fs'; import { basename, dirname, join } from 'node:path'; import { syncBuiltinESMExports } from 'node:module';",
      'const write = fs.writeFileSync;',
      `fs.writeFileSync = (file, ...args) => { if (basename(String(file)) === 'config.json' && fs.existsSync(join(dirname(String(file)), 'api-key.enc'))) throw new Error('injected config setup failure ${syntheticKey}'); return write(file, ...args); };`,
      'syncBuiltinESMExports();',
    ].join('\n'));
    requests.length = 0;
    const result = await smoke(target, syntheticKey, preload);
    expect(result.code).toBe(1);
    expect(result.stderr).toContain('injected config setup failure');
    expect(await readdir(smokeTemporary)).toEqual([]);
    expect(result.stdout + result.stderr).not.toContain(syntheticKey);
    expect(await readFile(callerSentinel, 'utf8')).toBe('leave caller settings unchanged');
    expect(requests).toHaveLength(0);
  });

  it('rejects missing credentials and unsafe API URLs before starting Commands', async () => {
    requests.length = 0;
    const [noUrl, noKey] = await Promise.all([smoke(undefined, syntheticKey), smoke('http://127.0.0.1/v1', undefined)]);
    for (const [res, name] of [[noUrl, 'DM_API_URL'], [noKey, 'DM_API_KEY']] as const) {
      expect(res.code).toBe(1);
      expect(res.stderr).toContain(name);
      expect(res.stdout + res.stderr).not.toContain(syntheticKey);
    }

    const unsafeUrls = [target.replace('http://', 'http://user:password@'), `${target}?unsafe=1`, `${target}#fragment`, target.replace('/v1', '/other')];
    for (const res of await Promise.all(unsafeUrls.map((invalid) => smoke(invalid, syntheticKey)))) {
      expect(res.code).toBe(1);
      expect(res.stderr).toContain('DM_API_URL must be a plain HTTPS /v1 base URL');
      expect(res.stdout + res.stderr).not.toContain('user:password');
    }
    expect(requests).toHaveLength(0);
  });
});
