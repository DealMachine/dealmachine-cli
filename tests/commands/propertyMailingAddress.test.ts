import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  propertiesMailingAddressRemove,
  propertiesMailingAddressUseForMail,
  propertiesMailingAddressSet,
} from '../../src/commands/properties.js';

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
const realStdin = Object.getOwnPropertyDescriptor(process, 'stdin')!;

beforeEach(() => {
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
  Object.defineProperty(process, 'stdin', realStdin);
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

function lastRequest() {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit];
  return {
    url,
    method: init.method,
    body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
  };
}

function pipeStdin(text: string) {
  const stream = Readable.from([Buffer.from(text)]) as Readable & { isTTY?: boolean };
  stream.isTTY = false;
  Object.defineProperty(process, 'stdin', { value: stream, configurable: true });
}

function printed(spy: ReturnType<typeof vi.spyOn>): string {
  return spy.mock.calls.map((call) => String(call[0])).join('\n');
}

const saved = {
  data: {
    dm_property_id: 'prop_123',
    address_line_1: '500 OAK AVE',
    address_line_2: null,
    city: 'DALLAS',
    state: 'TX',
    zip: '75201',
    zip_plus_4: '1234',
    is_usps_validated: true,
    is_preferred_for_mail: true,
    source: 'user',
    created_at: '2026-12-01T00:00:00Z',
    updated_at: '2026-12-01T00:00:00Z',
  },
};

const flags = {
  addressLine1: '500 Oak Ave',
  city: 'Dallas',
  state: 'TX',
  zip: '75201',
};

const flagBody = {
  address_line_1: '500 Oak Ave',
  city: 'Dallas',
  state: 'TX',
  zip: '75201',
};

describe('dm properties mailing-address set', () => {
  it('puts the address built from flags to the property path', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressSet('prop_123', flags);

    const request = lastRequest();
    expect(request.url).toBe('https://api.test/v1/properties/prop_123/owner-mailing-address');
    expect(request.method).toBe('PUT');
    expect(request.body).toEqual(flagBody);
  });

  it('adds the second line when given', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressSet('prop_123', { ...flags, addressLine2: 'Suite 4' });

    expect(lastRequest().body).toEqual({ ...flagBody, address_line_2: 'Suite 4' });
  });

  it('maps --save-unvalidated to save_unvalidated', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressSet('prop_123', { ...flags, saveUnvalidated: true });

    expect(lastRequest().body).toEqual({ ...flagBody, save_unvalidated: true });
  });

  it('maps --use-for-mail to is_preferred_for_mail true', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressSet('prop_123', { ...flags, useForMail: true });

    expect(lastRequest().body).toEqual({ ...flagBody, is_preferred_for_mail: true });
  });

  it('maps --no-use-for-mail to is_preferred_for_mail false', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressSet('prop_123', { ...flags, useForMail: false });

    expect(lastRequest().body).toEqual({ ...flagBody, is_preferred_for_mail: false });
  });

  it('leaves the optional fields out when their flags are not given', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressSet('prop_123', flags);

    expect(lastRequest().body).not.toHaveProperty('is_preferred_for_mail');
    expect(lastRequest().body).not.toHaveProperty('save_unvalidated');
  });

  it('sends the --body JSON as given', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressSet('prop_123', {
      body: JSON.stringify({ ...flagBody, save_unvalidated: true }),
    });

    const request = lastRequest();
    expect(request.method).toBe('PUT');
    expect(request.body).toEqual({ ...flagBody, save_unvalidated: true });
  });

  it('reads the body from piped stdin when no flags or --body are given', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));
    pipeStdin(JSON.stringify(flagBody));

    await propertiesMailingAddressSet('prop_123', {});

    expect(lastRequest().body).toEqual(flagBody);
  });

  it('lets flags override fields from --body', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressSet('prop_123', {
      body: JSON.stringify(flagBody),
      zip: '75202',
    });

    expect(lastRequest().body).toEqual({ ...flagBody, zip: '75202' });
  });

  it('does not read stdin when flags are given', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));
    pipeStdin('not json');

    await propertiesMailingAddressSet('prop_123', flags);

    expect(lastRequest().body).toEqual(flagBody);
  });

  it('prints the saved address as a summary', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressSet('prop_123', flags);

    const out = printed(log);
    expect(out).toContain('500 OAK AVE');
    expect(out).toContain('DALLAS');
  });

  it('prints the raw response with --json', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressSet('prop_123', { ...flags, json: true });

    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(saved);
  });

  it('sends nothing with --dry-run', async () => {
    await propertiesMailingAddressSet('prop_123', { ...flags, dryRun: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(printed(log)).toContain('No changes made (--dry-run).');
  });

  it('prints each rejected field and exits 1 on a 400', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, {
        error: {
          code: 'validation_error',
          message: 'Validation failed',
          details: {
            issues: [{ path: 'zip', message: 'Enter a 5-digit ZIP code, or ZIP+4 such as 12345-6789' }],
          },
        },
      })
    );

    await expect(
      propertiesMailingAddressSet('prop_123', { ...flags, zip: '123' })
    ).rejects.toMatchObject({ code: 1 });

    expect(printed(error)).toContain('zip: Enter a 5-digit ZIP code');
  });

  it('prints the API message and a --save-unvalidated hint on a 422', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(422, {
        error: {
          code: 'address_undeliverable',
          message: 'Address not found in USPS database',
          details: { usps_code: 'ADDRESS_NOT_FOUND', can_save_anyway: true },
        },
      })
    );

    await expect(propertiesMailingAddressSet('prop_123', flags)).rejects.toMatchObject({ code: 1 });

    const err = printed(error);
    expect(err).toContain('Address not found in USPS database');
    expect(err).toContain('--save-unvalidated');
  });

  it('prints the same hint on a 503 that allows saving anyway', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(503, {
        error: {
          code: 'service_unavailable',
          message: "We couldn't check this address with USPS right now.",
          details: { can_save_anyway: true },
        },
      })
    );

    await expect(propertiesMailingAddressSet('prop_123', flags)).rejects.toMatchObject({ code: 1 });

    const err = printed(error);
    expect(err).toContain("couldn't check this address");
    expect(err).toContain('--save-unvalidated');
  });

  it('names the field and the detail USPS gave on a 422, before the hint', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(422, {
        error: {
          code: 'address_undeliverable',
          message: 'Address not found in USPS database',
          details: {
            field: 'zip',
            detail: 'The ZIP code does not match the city',
            can_save_anyway: true,
          },
        },
      })
    );

    await expect(propertiesMailingAddressSet('prop_123', flags)).rejects.toMatchObject({ code: 1 });

    const err = printed(error);
    expect(err).toContain('zip');
    expect(err).toContain('The ZIP code does not match the city');
    expect(err.indexOf('The ZIP code does not match the city')).toBeLessThan(
      err.indexOf('--save-unvalidated')
    );
  });

  it('says the address could not be checked right now on a 503, not that USPS could not confirm it', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(503, {
        error: {
          code: 'service_unavailable',
          message: "We couldn't check this address right now.",
          details: { can_save_anyway: true },
        },
      })
    );

    await expect(propertiesMailingAddressSet('prop_123', flags)).rejects.toMatchObject({ code: 1 });

    const err = printed(error);
    expect(err).toContain('could not be checked right now');
    expect(err).toContain('try again');
    expect(err).toContain('--save-unvalidated');
    expect(err).not.toContain('USPS could not confirm');
  });

  it('gives no save-anyway hint on a 403', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(403, { error: { code: 'permission_denied', message: "You don't have access to Mail." } })
    );

    await expect(propertiesMailingAddressSet('prop_123', flags)).rejects.toMatchObject({ code: 1 });

    const err = printed(error);
    expect(err).toContain("You don't have access to Mail.");
    expect(err).not.toContain('--save-unvalidated');
  });
});

describe('dm properties mailing-address remove', () => {
  const removed = { data: { dm_property_id: 'prop_123', deleted: true } };

  it('sends DELETE to the property path with no body and no prompt', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, removed));

    await propertiesMailingAddressRemove('prop_123', {});

    const request = lastRequest();
    expect(request.url).toBe('https://api.test/v1/properties/prop_123/owner-mailing-address');
    expect(request.method).toBe('DELETE');
    expect(request.body).toBeUndefined();
  });

  it('says plainly that nothing was removed when the API answers deleted: false', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(200, { data: { dm_property_id: 'prop_123', deleted: false } })
    );

    await propertiesMailingAddressRemove('prop_123', {});

    const out = printed(log);
    expect(out).not.toContain('Removed');
    expect(out).toContain('had no added mailing address to remove');
  });

  it('prints deleted: false unchanged with --json', async () => {
    const none = { data: { dm_property_id: 'prop_123', deleted: false } };
    fetchMock.mockResolvedValue(jsonResponse(200, none));

    await propertiesMailingAddressRemove('prop_123', { json: true });

    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(none);
  });

  it('prints the raw response with --json', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, removed));

    await propertiesMailingAddressRemove('prop_123', { json: true });

    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(removed);
  });

  it('sends nothing with --dry-run', async () => {
    await propertiesMailingAddressRemove('prop_123', { dryRun: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(printed(log)).toContain('No changes made (--dry-run).');
  });

  it('exits 1 when the feature is off (404)', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(404, { error: { code: 'not_found', message: 'Not found' } })
    );

    await expect(propertiesMailingAddressRemove('prop_123', {})).rejects.toMatchObject({ code: 1 });
  });
});

describe('dm properties mailing-address use-for-mail', () => {
  const path = 'https://api.test/v1/properties/prop_123/owner-mailing-address';

  it('sends PATCH with is_preferred_for_mail true for on', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressUseForMail('prop_123', 'on', {});

    const request = lastRequest();
    expect(request.url).toBe(path);
    expect(request.method).toBe('PATCH');
    expect(request.body).toEqual({ is_preferred_for_mail: true });
  });

  it('sends PATCH with is_preferred_for_mail false for off', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressUseForMail('prop_123', 'off', {});

    expect(lastRequest().method).toBe('PATCH');
    expect(lastRequest().body).toEqual({ is_preferred_for_mail: false });
  });

  it.each(['yes', 'true', 'ON', '', 'maybe'])(
    'is a usage error with no request for %j',
    async (value) => {
      await expect(propertiesMailingAddressUseForMail('prop_123', value, {})).rejects.toMatchObject({
        code: 1,
      });

      expect(fetchMock).not.toHaveBeenCalled();
      expect(printed(error)).toContain('on or off');
    }
  );

  it('prints the API message and exits 1 on a 404', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(404, {
        error: { code: 'not_found', message: 'This property has no added mailing address' },
      })
    );

    await expect(propertiesMailingAddressUseForMail('prop_123', 'on', {})).rejects.toMatchObject({
      code: 1,
    });

    expect(printed(error)).toContain('This property has no added mailing address');
  });

  it('does not add the general check-the-ID hint to its 404', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(404, {
        error: { code: 'not_found', message: 'This property has no added mailing address' },
      })
    );

    await expect(propertiesMailingAddressUseForMail('prop_123', 'on', {})).rejects.toMatchObject({
      code: 1,
    });

    expect(printed(error)).not.toContain('Verify the ID');
  });

  it('prints the rejected field on a 400', async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(400, {
        error: {
          code: 'validation_error',
          message: 'Validation failed',
          details: {
            issues: [{ path: 'is_preferred_for_mail', message: 'Expected boolean' }],
          },
        },
      })
    );

    await expect(propertiesMailingAddressUseForMail('prop_123', 'on', {})).rejects.toMatchObject({
      code: 1,
    });

    expect(printed(error)).toContain('is_preferred_for_mail: Expected boolean');
  });

  it('prints the raw response with --json', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressUseForMail('prop_123', 'on', { json: true });

    expect(JSON.parse(String(log.mock.calls[0][0]))).toEqual(saved);
  });

  it('sends nothing with --dry-run and prints the body', async () => {
    await propertiesMailingAddressUseForMail('prop_123', 'off', { dryRun: true });

    expect(fetchMock).not.toHaveBeenCalled();
    const out = printed(log);
    expect(out).toContain('"is_preferred_for_mail": false');
    expect(out).toContain('No changes made (--dry-run).');
  });

  it('prints a plain summary of the new setting', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, saved));

    await propertiesMailingAddressUseForMail('prop_123', 'on', {});

    expect(printed(log)).toContain('Mail and exports use this address');
  });
});
