import { Command } from 'commander';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApiRequest } = vi.hoisted(() => ({ mockApiRequest: vi.fn() }));
vi.mock('../../src/lib/client.js', () => ({ apiRequest: mockApiRequest }));

import { registerCompanyCommands } from '../../src/commands/companies.js';
import { registerQueryCommands } from '../../src/commands/query.js';

const run = async (...args: string[]) => {
  const program = new Command().exitOverride();
  registerQueryCommands(program);
  registerCompanyCommands(program);
  await program.parseAsync(['node', 'dm', ...args]);
};
/** What each request asked for: a quote, or the records themselves. */
const asked = () =>
  mockApiRequest.mock.calls.map(([path, { body, query }]) => {
    const quote = body ? body.estimate_cost === true : query?.estimate_cost === 'true';
    return `${path} ${quote ? 'quote' : 'records'}`;
  });
const COUNT = 'SELECT COUNT(*) AS homes FROM properties WITHIN ZIP 78702';
const ROWS = 'SELECT dm_property_id, full_address FROM properties WITHIN ZIP 78702 LIMIT 5';

beforeEach(() => {
  vi.restoreAllMocks();
  mockApiRequest.mockReset().mockResolvedValue({ data: [], credits: { estimated: 5 } });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('Custom Query and company Commands', () => {
  it('shows what records cost until --yes', async () => {
    await run('query', 'sql', ROWS);
    await run('companies', 'get', 'co_123', '--include-people');
    await run('companies', 'contacts', 'co_123', '--group', 'owners');
    expect(asked()).toEqual([
      '/query/sql quote',
      '/companies/co_123 quote',
      '/companies/co_123/contacts quote',
    ]);

    mockApiRequest.mockClear();
    await run('query', 'sql', ROWS, '--yes');
    await run('companies', 'get', 'co_123', '--yes');
    await run('companies', 'contacts', 'co_123', '--yes');
    expect(asked()).toEqual([
      '/query/sql records',
      '/companies/co_123 records',
      '/companies/co_123/contacts records',
    ]);
  });

  it('quotes a company request typed at a terminal too, until --yes', async () => {
    const terminal = [process.stdin, process.stdout].map(
      (stream) => [stream, Object.getOwnPropertyDescriptor(stream, 'isTTY')] as const
    );
    const { CI, DM_AGENT } = process.env;
    delete process.env.CI;
    delete process.env.DM_AGENT;
    for (const [stream] of terminal)
      Object.defineProperty(stream, 'isTTY', { value: true, configurable: true });
    const asks = [
      ['companies', 'search', '--query', 'Glow', '--state', 'TX'],
      ['companies', 'enrich', '--domain', 'example.com'],
      ['companies', 'export', '--saved-search', 'b81b3a49-56a2-4f0e-9d0b-6c2f1a7e4d10'],
    ];
    try {
      for (const ask of asks) await run(...ask);
      for (const ask of asks) await run(...ask, '--yes');
    } finally {
      for (const [stream, was] of terminal) {
        if (was) Object.defineProperty(stream, 'isTTY', was);
        else delete (stream as { isTTY?: boolean }).isTTY;
      }
      if (CI !== undefined) process.env.CI = CI;
      if (DM_AGENT !== undefined) process.env.DM_AGENT = DM_AGENT;
    }
    expect(asked()).toEqual([
      '/companies/search quote',
      '/companies/enrich quote',
      '/companies/export quote',
      '/companies/search records',
      '/companies/enrich records',
      '/companies/export records',
    ]);
  });

  it('answers a free count without --yes', async () => {
    mockApiRequest.mockResolvedValue({ data: [{ homes: 1200 }], credits: { estimated: 0 } });
    await run('query', 'sql', COUNT);
    expect(asked()).toEqual(['/query/sql quote', '/query/sql records']);
  });

  it('sends why the person wants Custom Query, and only when they say', async () => {
    await run('query', 'sql', COUNT, '--access-reason', 'Rank ZIPs by tired landlords');
    await run('query', 'run', '--body', '{"from":"properties"}', '--access-reason', 'Rank ZIPs');
    await run('query', 'sql', COUNT);
    expect(mockApiRequest.mock.calls.map(([, { body }]) => body.access_reason)).toEqual([
      'Rank ZIPs by tired landlords',
      'Rank ZIPs',
      undefined,
    ]);
  });

  it('keeps --estimate-cost a quote even beside --yes', async () => {
    await run('companies', 'contacts', 'co_123', '--estimate-cost', '--yes');
    expect(asked()).toEqual(['/companies/co_123/contacts quote']);
  });
});
