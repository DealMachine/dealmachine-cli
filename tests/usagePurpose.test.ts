import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/config.js', async (original) => ({
  ...(await original<typeof import('../src/lib/config.js')>()),
  readConfig: () => ({ apiKey: 'dm_sk_test_123', apiEnvironment: 'staging' }),
}));

import { printWhatNext } from '../src/commands/login.js';
import { program } from '../src/index.js';

const GIVEN = ['--usage-purpose', 'Finding vacant houses in Tulsa', '--usage-industry', 'real_estate_investing'];
const ANSWERS = { usage_purpose: 'Finding vacant houses in Tulsa', usage_industry: 'real_estate_investing' };

describe('what records are used for (APP-32677)', () => {
  const fetchMock = vi.fn(async () => Response.json({ data: [], credits: {} }));
  const run = async (...args: string[]) => {
    await program.parseAsync(['node', 'dm', ...args]);
    const [url, init] = fetchMock.mock.calls.at(-1) as unknown as [string, RequestInit];
    return { url: new URL(url), body: init.body ? JSON.parse(String(init.body)) : undefined };
  };

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock);
    vi.stubEnv('DM_USAGE_PURPOSE', '');
    vi.stubEnv('DM_USAGE_INDUSTRY', '');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('goes with a search and a lookup, and never with a count', async () => {
    const search = await run('companies', 'search', '--query', 'roofing', '--json', '--yes', ...GIVEN);
    expect(search.body).toMatchObject(ANSWERS);
    const lookup = await run('properties', 'get', 'prop_1', '--json');
    expect(Object.fromEntries(lookup.url.searchParams)).toMatchObject(ANSWERS);
    const query = await run('query', 'sql', 'SELECT properties.dm_property_id FROM properties', '--json', '--yes');
    expect(query.body).toMatchObject(ANSWERS);
    const count = await run('properties', 'count', '--body', '{"filters":[]}', '--json');
    expect(count.body).not.toHaveProperty('usage_purpose');
    const usage = await run('usage', 'industries', '--json');
    expect(usage.url.pathname).toBe('/v1/usage');
    expect(usage.url.search).toBe('');
  });

  it('suggests a first command that free credits accept', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ data: { organization: { id: 1, name: 'Test' }, plan: { free_credits: { credits: 1000, remaining: 1000 } } } })
    );
    await printWhatNext('dm_sk_test_123');
    const printed = vi.mocked(console.log).mock.calls.join('\n');
    expect(printed).toMatch(/dm enrich address .*--usage-purpose ".+" --usage-industry personal/);
  });

  it('says how to answer when the API asks', async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: { code: 'usage_purpose_required', message: 'Say what you are using these records for.' } }, { status: 400 })
    );
    vi.spyOn(process, 'exit').mockImplementation((() => {
      throw new Error('exit');
    }) as never);
    await expect(run('properties', 'get', 'prop_1', '--json')).rejects.toThrow('exit');
    expect(vi.mocked(console.error).mock.calls.join('\n')).toContain('--usage-purpose');
  });
});
