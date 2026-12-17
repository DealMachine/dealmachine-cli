import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  prospectsArchive,
  prospectsEndMail,
  prospectsGet,
  prospectsList,
  prospectsReactivate,
} from '../../src/commands/prospects.js';

vi.mock('../../src/lib/config.js', () => ({
  readConfig: () => ({ apiKey: 'fixture-only', apiEnvironment: 'staging' }),
}));

const { program } = await import('../../src/index.js');

type MutableCmd = { args: string[]; rawArgs: string[]; processedArgs: unknown[]; _optionValues: Record<string, unknown>; _optionValueSources: Record<string, string>; commands: MutableCmd[] };
const initialCmdState = new Map<MutableCmd, { values: Record<string, unknown>; sources: Record<string, string> }>();
const capture = (cmd: MutableCmd) => {
  initialCmdState.set(cmd, { values: structuredClone(cmd._optionValues), sources: structuredClone(cmd._optionValueSources) });
  cmd.commands.forEach(capture);
};
capture(program as unknown as MutableCmd);

async function runProgram(args: string[]) {
  for (const [cmd, init] of initialCmdState) {
    cmd.args = []; cmd.rawArgs = []; cmd.processedArgs = [];
    cmd._optionValues = structuredClone(init.values);
    cmd._optionValueSources = structuredClone(init.sources);
  }
  await program.parseAsync(['node', 'dm', ...args]);
}

class ExitSignal extends Error {
  constructor(public code: number) { super(`exit ${code}`); }
}

let fetchMock: ReturnType<typeof vi.fn>;
let log: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.stubEnv('DM_API_URL', 'https://api.test/v1');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process, 'exit').mockImplementation((code) => { throw new ExitSignal(Number(code ?? 0)); });
});

afterEach(() => {
  process.exitCode = undefined;
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const lastRequest = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  const parsed = new URL(url);
  return {
    url,
    path: parsed.pathname,
    query: Object.fromEntries(parsed.searchParams),
    method: init.method,
    body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
  };
};

describe('dm prospects lifecycle, mail stop, status, and list filters', () => {
  const bulkResult = {
    data: { lifecycle: 'archived', changed: 2, already_in_lifecycle: 1, not_prospects: 1, changed_record_ids: ['prop_1', 'prop_2'] },
  };

  it('archives single/bulk prospects, reactivates bulk prospects, and requires an id or --ids', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: { id: 'prospect_8812', lifecycle: 'archived' } }));
    await prospectsArchive('prospect_8812', { noCascade: true });
    expect(lastRequest()).toMatchObject({ path: '/v1/prospects/prospect_8812', method: 'PATCH', body: { lifecycle: 'archived', cascade: false } });

    log.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, bulkResult));
    await prospectsArchive(undefined, { ids: 'prop_1, prop_2,prop_3,prop_4', recordType: 'property' });
    expect(lastRequest()).toMatchObject({ path: '/v1/prospects', method: 'PATCH', body: { record_ids: ['prop_1', 'prop_2', 'prop_3', 'prop_4'], lifecycle: 'archived', record_type: 'property' } });
    const out = log.mock.calls.flat().join('\n');
    expect(out).toContain('Prospects Archived');
    expect(out).toMatch(/Archived\s+2/);
    expect(out).toMatch(/Already archived\s+1/);
    expect(out).toMatch(/Not prospects\s+1/);

    log.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, bulkResult));
    await prospectsArchive(undefined, { ids: 'prop_1', json: true, noCascade: true });
    expect(lastRequest().body).toEqual({ record_ids: ['prop_1'], lifecycle: 'archived', cascade: false });
    expect(log.mock.calls.flat().join('\n')).toContain('"changed_record_ids"');

    log.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: { lifecycle: 'active', changed: 1, already_in_lifecycle: 0, not_prospects: 0, changed_record_ids: ['person_9'] } }));
    await prospectsReactivate(undefined, { ids: 'person_9', recordType: 'person' });
    expect(lastRequest().body).toEqual({ record_ids: ['person_9'], lifecycle: 'active', record_type: 'person' });
    expect(log.mock.calls.flat().join('\n')).toContain('Prospects Restored');

    fetchMock.mockClear();
    await expect(prospectsArchive(undefined, {})).rejects.toThrow(ExitSignal);
    expect(error).toHaveBeenCalledWith(expect.stringContaining('pass a prospect ID, or --ids'));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ends prospect mail with --yes, reports counts/empty/repeat states, and refuses non-interactive runs without --yes', async () => {
    await prospectsEndMail('prospect_8812', { json: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
    expect(error.mock.calls.join(' ')).toContain('with --yes');
    process.exitCode = 0;

    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: { recipients_removed: 2, pieces_cancelled: 1, scheduled_sends_cancelled: 3, campaigns_ended: ['camp_9'] } }));
    await prospectsEndMail('prospect_8812', { yes: true });
    expect(lastRequest()).toMatchObject({ path: '/v1/prospects/prospect_8812/mail/end', method: 'POST' });
    expect(log.mock.calls.join(' ')).toContain('Removed from 2 campaign(s)');
    expect(log.mock.calls.join(' ')).toContain('Cancelled 1 unsent piece(s) and 3 scheduled send(s)');
    expect(log.mock.calls.join(' ')).toContain('1 campaign(s) ended');

    log.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: { recipients_removed: 0, pieces_cancelled: 0, scheduled_sends_cancelled: 0, campaigns_ended: [] } }));
    await prospectsEndMail('prospect_8812', { yes: true });
    expect(log.mock.calls.join(' ')).toContain('had no mail to end');

    log.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: { recipients_removed: 0, pieces_cancelled: 2, scheduled_sends_cancelled: 0, campaigns_ended: [] } }));
    await prospectsEndMail('prospect 88/12', { yes: true });
    expect(lastRequest().url).toMatch(/\/prospects\/prospect%2088%2F12\/mail\/end$/);
    expect(log.mock.calls.join(' ')).not.toContain('had no mail to end');
    expect(log.mock.calls.join(' ')).toContain('Cancelled 2 unsent piece(s)');
  });

  it('renders prospect statuses and maps attribution, mail, and tag filters to query params (APP-22808)', async () => {
    for (const [status, label] of [['do_not_contact', 'Do Not Contact'], ['follow_up', 'Follow up'], [null, 'None'], [undefined, 'None']] as const) {
      log.mockClear();
      fetchMock.mockResolvedValueOnce(jsonResponse(200, {
        data: { id: 'prospect_8812', record_type: 'property', record_id: 'prop_1', lifecycle: 'active', favorite: false, status, source: 'api', record: { address: '123 Main St' }, tags: [], created_at: '2026-10-13T00:00:00Z' },
      }));
      await prospectsGet('prospect_8812', {});
      expect(log.mock.calls.flat().join('\n')).toContain(label);
    }

    const emptyPage = () => jsonResponse(200, { data: [], pagination: { page: 1, per_page: 25, total: 0, has_more: false } });
    fetchMock.mockResolvedValueOnce(emptyPage());
    await runProgram(['prospects', 'list', '--source-group', 'd4d', '--added-by', '7,12', '--added-after', '2026-10-01', '--added-before', '2026-10-15T12:00:00Z', '--status', 'hot,none', '--json']);
    expect(lastRequest()).toMatchObject({ path: '/v1/prospects', query: { source_group: 'd4d', added_by: '7,12', added_after: '2026-10-01', added_before: '2026-10-15T12:00:00Z', status: 'hot,none' } });

    fetchMock.mockResolvedValueOnce(emptyPage());
    await runProgram(['prospects', 'list', '--mail-returned', '--mail-activity', 'idle', '--mailed-more-than', '0', '--mailed-fewer-than', '4', '--json']);
    expect(lastRequest().query).toEqual({ mail_returned: 'true', mail_activity: 'idle', mailed_more_than: '0', mailed_fewer_than: '4' });

    fetchMock.mockResolvedValueOnce(emptyPage());
    await runProgram(['prospects', 'list', '--mail-activity', 'never', '--json']);
    expect(lastRequest().query).toEqual({ mail_activity: 'never' });

    fetchMock.mockResolvedValueOnce(emptyPage());
    await prospectsList({ includeTags: 'tag_3,tag_4', excludeTags: 'tag_9', json: true });
    expect(lastRequest().query).toEqual({ include_tag_ids: 'tag_3,tag_4', exclude_tag_ids: 'tag_9' });

    fetchMock.mockResolvedValueOnce(emptyPage());
    await runProgram(['prospects', 'list', '--note-state', 'has', '--notes-more-than', '1', '--notes-fewer-than', '10', '--sort', 'most_notes', '--json']);
    expect(lastRequest().query).toEqual({ note_state: 'has', notes_more_than: '1', notes_fewer_than: '10', sort: 'most_notes' });
  });
});

describe('dm tasks list --deal', () => {
  const DEAL = '8f3c2a10-5b7e-4d21-9c6a-2e4b1f0d7a93';

  it('queries one deal by UUID or numeric ID, reports 404 errors, and rejects empty --deal', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, {
      data: [
        { id: 'task_1', title: 'Call seller', is_completed: false, due_date: null, opportunity_id: DEAL, property_id: null },
        { id: 'task_2', title: 'Send offer', is_completed: true, due_date: null, opportunity_id: DEAL, property_id: null },
      ],
      pagination: { page: 1, per_page: 25, total: 2, has_more: false },
    }));
    await runProgram(['tasks', 'list', '--deal', DEAL, '--status', 'all']);
    expect(lastRequest()).toMatchObject({ path: '/v1/tasks', query: { opportunity_id: DEAL, status: 'all' } });
    expect(log.mock.calls.flat().join('\n')).toMatch(/task_1[\s\S]*task_2[\s\S]*2 total/);

    fetchMock.mockResolvedValueOnce(jsonResponse(200, { data: [], pagination: { page: 1, per_page: 25, total: 0, has_more: false } }));
    await runProgram(['tasks', 'list', '--deal', '4821', '--json']);
    expect(lastRequest().query).toEqual({ opportunity_id: '4821' });

    log.mockClear(); error.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse(404, { error: { code: 'not_found', message: 'Not found' } }));
    await expect(runProgram(['tasks', 'list', '--deal', DEAL])).rejects.toMatchObject({ code: 1 });
    expect(error.mock.calls.flat().join('\n')).toContain('Error: Not found');
    expect(error.mock.calls.flat().join('\n')).toContain('Resource not found. Verify the ID is correct.');
    expect(log.mock.calls.flat().join('\n')).not.toContain('No tasks found');

    fetchMock.mockClear(); error.mockClear();
    await expect(runProgram(['tasks', 'list', '--deal', ''])).rejects.toMatchObject({ code: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(error.mock.calls.flat().join('\n')).toContain('--deal needs a deal id');
  });
});
