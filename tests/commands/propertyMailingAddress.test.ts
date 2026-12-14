import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  propertiesMailingAddressRemove,
  propertiesMailingAddressSet,
  propertiesMailingAddressUseForMail,
} from '../../src/commands/properties.js';

vi.mock('../../src/lib/config.js', () => ({
  readConfig: () => ({ apiKey: 'fixture-only', apiEnvironment: 'staging' }),
}));

class ExitSignal extends Error {
  constructor(public code: number) { super(`exit ${code}`); }
}

let fetchMock: ReturnType<typeof vi.fn>;
let log: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;
const realStdin = Object.getOwnPropertyDescriptor(process, 'stdin')!;

beforeEach(() => {
  vi.stubEnv('DM_API_URL', 'https://api.test/v1');
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(process, 'exit').mockImplementation((code) => { throw new ExitSignal(Number(code ?? 0)); });
});

afterEach(() => {
  Object.defineProperty(process, 'stdin', realStdin);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const lastRequest = () => {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return { url, method: init.method, body: init.body === undefined ? undefined : JSON.parse(String(init.body)) };
};

const pipeStdin = (text: string) => {
  const stream = Object.assign(Readable.from([Buffer.from(text)]), { isTTY: false });
  Object.defineProperty(process, 'stdin', { value: stream, configurable: true });
};

const printed = (spy: ReturnType<typeof vi.spyOn>) => spy.mock.calls.map((c) => String(c[0])).join('\n');

const ENDPOINT = 'https://api.test/v1/properties/prop_123/owner-mailing-address';
const saved = {
  data: {
    dm_property_id: 'prop_123', address_line_1: '500 OAK AVE', address_line_2: null, city: 'DALLAS',
    state: 'TX', zip: '75201', zip_plus_4: '1234', is_usps_validated: true, is_preferred_for_mail: true,
    source: 'user', created_at: '2026-12-01T00:00:00Z', updated_at: '2026-12-01T00:00:00Z',
  },
};
const flags = { addressLine1: '500 Oak Ave', city: 'Dallas', state: 'TX', zip: '75201' };
const flagBody = { address_line_1: '500 Oak Ave', city: 'Dallas', state: 'TX', zip: '75201' };

describe('dm properties mailing-address', () => {
  it('set builds PUT payloads from flags, optional toggles, --body overrides, piped stdin, --json, and --dry-run', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(jsonResponse(200, saved)));

    await propertiesMailingAddressSet('prop_123', flags);
    expect(lastRequest()).toEqual({ url: ENDPOINT, method: 'PUT', body: flagBody });
    expect(lastRequest().body).not.toHaveProperty('is_preferred_for_mail');
    expect(lastRequest().body).not.toHaveProperty('save_unvalidated');
    expect(printed(log)).toContain('500 OAK AVE');
    expect(printed(log)).toContain('DALLAS');

    for (const [opts, expected] of [
      [{ ...flags, addressLine2: 'Suite 4' }, { ...flagBody, address_line_2: 'Suite 4' }],
      [{ ...flags, saveUnvalidated: true }, { ...flagBody, save_unvalidated: true }],
      [{ ...flags, useForMail: true }, { ...flagBody, is_preferred_for_mail: true }],
      [{ ...flags, useForMail: false }, { ...flagBody, is_preferred_for_mail: false }],
      [{ body: JSON.stringify({ ...flagBody, save_unvalidated: true }) }, { ...flagBody, save_unvalidated: true }],
      [{ body: JSON.stringify(flagBody), zip: '75202' }, { ...flagBody, zip: '75202' }],
    ] as const) {
      await propertiesMailingAddressSet('prop_123', opts);
      expect(lastRequest()).toEqual({ url: ENDPOINT, method: 'PUT', body: expected });
    }

    pipeStdin(JSON.stringify(flagBody));
    await propertiesMailingAddressSet('prop_123', {});
    expect(lastRequest().body).toEqual(flagBody);

    pipeStdin('not json');
    await propertiesMailingAddressSet('prop_123', flags);
    expect(lastRequest().body).toEqual(flagBody);

    log.mockClear();
    await propertiesMailingAddressSet('prop_123', { ...flags, json: true });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(saved);

    fetchMock.mockClear(); log.mockClear();
    await propertiesMailingAddressSet('prop_123', { ...flags, dryRun: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(printed(log)).toContain('No changes made (--dry-run).');
  });

  it('set surfaces 400, 422, 503, and 403 errors with accurate save-unvalidated hints', async () => {
    const cases = [
      [400, { error: { code: 'validation_error', message: 'Validation failed', details: { issues: [{ path: 'zip', message: 'Enter a 5-digit ZIP code' }] } } }, ['zip: Enter a 5-digit ZIP code'], [], undefined],
      [422, { error: { code: 'address_undeliverable', message: 'Address not found in USPS database', details: { usps_code: 'ADDRESS_NOT_FOUND', can_save_anyway: true } } }, ['Address not found in USPS database', '--save-unvalidated'], [], undefined],
      [422, { error: { code: 'address_undeliverable', message: 'Address not found in USPS database', details: { field: 'zip', detail: 'The ZIP code does not match the city', can_save_anyway: true } } }, ['zip', 'The ZIP code does not match the city', '--save-unvalidated'], [], ['The ZIP code does not match the city', '--save-unvalidated']],
      [503, { error: { code: 'service_unavailable', message: "We couldn't check this address right now.", details: { can_save_anyway: true } } }, ['could not be checked right now', 'try again', '--save-unvalidated'], ['USPS could not confirm'], undefined],
      [403, { error: { code: 'permission_denied', message: "You don't have access to Mail." } }, ["You don't have access to Mail."], ['--save-unvalidated'], undefined],
    ] as const;

    for (const [status, body, include, exclude, ordered] of cases) {
      error.mockClear();
      fetchMock.mockResolvedValueOnce(jsonResponse(status, body));
      await expect(propertiesMailingAddressSet('prop_123', flags)).rejects.toMatchObject({ code: 1 });
      const errText = printed(error);
      for (const expected of include) expect(errText).toContain(expected);
      for (const forbidden of exclude) expect(errText).not.toContain(forbidden);
      if (ordered) expect(errText.indexOf(ordered[0])).toBeLessThan(errText.indexOf(ordered[1]));
    }
  });

  it('remove sends DELETE, handles deleted vs absent states, --json, --dry-run, and 404', async () => {
    const removed = { data: { dm_property_id: 'prop_123', deleted: true } };
    const none = { data: { dm_property_id: 'prop_123', deleted: false } };

    fetchMock.mockResolvedValueOnce(jsonResponse(200, removed));
    await propertiesMailingAddressRemove('prop_123', {});
    expect(lastRequest()).toEqual({ url: ENDPOINT, method: 'DELETE', body: undefined });

    log.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, none));
    await propertiesMailingAddressRemove('prop_123', {});
    expect(printed(log)).not.toContain('Removed');
    expect(printed(log)).toContain('had no added mailing address to remove');

    for (const payload of [removed, none]) {
      log.mockClear();
      fetchMock.mockResolvedValueOnce(jsonResponse(200, payload));
      await propertiesMailingAddressRemove('prop_123', { json: true });
      expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(payload);
    }

    fetchMock.mockClear(); log.mockClear();
    await propertiesMailingAddressRemove('prop_123', { dryRun: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(printed(log)).toContain('No changes made (--dry-run).');

    fetchMock.mockResolvedValueOnce(jsonResponse(404, { error: { code: 'not_found', message: 'Not found' } }));
    await expect(propertiesMailingAddressRemove('prop_123', {})).rejects.toMatchObject({ code: 1 });
  });

  it('use-for-mail sends PATCH for on/off, rejects invalid inputs, and formats 404/400 errors', async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse(200, saved));
    await propertiesMailingAddressUseForMail('prop_123', 'on', {});
    expect(lastRequest()).toEqual({ url: ENDPOINT, method: 'PATCH', body: { is_preferred_for_mail: true } });
    expect(printed(log)).toContain('Mail and exports use this address');

    fetchMock.mockResolvedValueOnce(jsonResponse(200, saved));
    await propertiesMailingAddressUseForMail('prop_123', 'off', {});
    expect(lastRequest().body).toEqual({ is_preferred_for_mail: false });

    log.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, saved));
    await propertiesMailingAddressUseForMail('prop_123', 'on', { json: true });
    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(saved);

    fetchMock.mockClear(); log.mockClear();
    await propertiesMailingAddressUseForMail('prop_123', 'off', { dryRun: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(printed(log)).toContain('"is_preferred_for_mail": false');
    expect(printed(log)).toContain('No changes made (--dry-run).');

    for (const value of ['yes', 'true', 'ON', '', 'maybe']) {
      error.mockClear();
      await expect(propertiesMailingAddressUseForMail('prop_123', value, {})).rejects.toMatchObject({ code: 1 });
      expect(printed(error)).toContain('on or off');
    }
    expect(fetchMock).not.toHaveBeenCalled();

    error.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse(404, { error: { code: 'not_found', message: 'This property has no added mailing address' } }));
    await expect(propertiesMailingAddressUseForMail('prop_123', 'on', {})).rejects.toMatchObject({ code: 1 });
    expect(printed(error)).toContain('This property has no added mailing address');
    expect(printed(error)).not.toContain('Verify the ID');

    error.mockClear();
    fetchMock.mockResolvedValueOnce(jsonResponse(400, { error: { code: 'validation_error', message: 'Validation failed', details: { issues: [{ path: 'is_preferred_for_mail', message: 'Expected boolean' }] } } }));
    await expect(propertiesMailingAddressUseForMail('prop_123', 'on', {})).rejects.toMatchObject({ code: 1 });
    expect(printed(error)).toContain('is_preferred_for_mail: Expected boolean');
  });
});
