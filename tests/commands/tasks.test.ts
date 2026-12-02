import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/lib/config.js', () => ({
  readConfig: () => ({ apiKey: 'fixture-only', apiEnvironment: 'staging' }),
}));

class ExitSignal extends Error {
  constructor(public code: number) {
    super(`exit ${code}`);
  }
}

let fetchMock: ReturnType<typeof vi.fn>;
let log: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  // Config and transport are isolated from local credentials and live services.
  vi.stubEnv('DM_API_URL', 'https://api.test/v1');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new ExitSignal(Number(code ?? 0));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const DEAL = '8f3c2a10-5b7e-4d21-9c6a-2e4b1f0d7a93';

// A fresh program each run: Commander keeps parsed option values between runs.
async function run(args: string[]) {
  vi.resetModules();
  const { program } = await import('../../src/index.js');
  await program.parseAsync(['node', 'dm', 'tasks', 'list', ...args]);
}

function lastQuery() {
  const [url] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  const parsed = new URL(url);
  return { path: parsed.pathname, query: Object.fromEntries(parsed.searchParams) };
}

describe('dm tasks list --deal', () => {
  it("asks the API for one deal's tasks and lists only those", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, {
        data: [
          { id: 'task_1', title: 'Call seller', is_completed: false, due_date: null, opportunity_id: DEAL, property_id: null },
          { id: 'task_2', title: 'Send offer', is_completed: true, due_date: null, opportunity_id: DEAL, property_id: null },
        ],
        pagination: { page: 1, per_page: 25, total: 2, has_more: false },
      })
    );

    await run(['--deal', DEAL, '--status', 'all']);

    expect(lastQuery()).toEqual({
      path: '/v1/tasks',
      query: { opportunity_id: DEAL, status: 'all' },
    });
    const printed = log.mock.calls.flat().join('\n');
    expect(printed).toContain('task_1');
    expect(printed).toContain('task_2');
    expect(printed).toContain('2 total');
  });

  it('accepts a numeric deal id', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { data: [], pagination: { page: 1, per_page: 25, total: 0, has_more: false } })
    );

    await run(['--deal', '4821', '--json']);

    expect(lastQuery().query).toEqual({ opportunity_id: '4821' });
  });

  it('says not found and exits with an error when the deal is not visible, as for someone without Deals', async () => {
    fetchMock.mockResolvedValue(jsonResponse(404, { error: { code: 'not_found', message: 'Not found' } }));

    await expect(run(['--deal', DEAL])).rejects.toMatchObject({ code: 1 });

    expect(lastQuery().query).toEqual({ opportunity_id: DEAL });
    const printed = error.mock.calls.flat().join('\n');
    expect(printed).toContain('Error: Not found');
    expect(printed).toContain('Resource not found. Verify the ID is correct.');
    expect(log.mock.calls.flat().join('\n')).not.toContain('No tasks found');
  });

  it('refuses an empty deal id instead of listing every task', async () => {
    await expect(run(['--deal', ''])).rejects.toMatchObject({ code: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(error.mock.calls.flat().join('\n')).toContain('--deal needs a deal id');
  });
});
