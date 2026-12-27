import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mockApiRequest, mockParseRequestBody, mockPrintWarning } = vi.hoisted(() => ({
  mockApiRequest: vi.fn(),
  mockParseRequestBody: vi.fn(),
  mockPrintWarning: vi.fn(),
}));

vi.mock('../../src/lib/client.js', () => ({ apiRequest: mockApiRequest, formatDate: () => 'Sep 24, 2026' }));
vi.mock('../../src/lib/output.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/output.js')>()),
  isQuiet: vi.fn(() => false),
  parseRequestBody: mockParseRequestBody,
  printJson: vi.fn(), printHeader: vi.fn(), printKeyValue: vi.fn(), printTable: vi.fn(),
  printPagination: vi.fn(), printTotals: vi.fn(), printCredits: vi.fn(), printWarning: mockPrintWarning,
  truncate: vi.fn((value: string) => value),
  formatCurrency: vi.fn((value: unknown) => String(value)),
  createSpinner: vi.fn(() => ({ start() { return this; }, stop: vi.fn(), warn: vi.fn(), succeed: vi.fn(), text: '' })),
}));

import { createSpinner, printHeader, printJson, printKeyValue, printPagination, printTable, printTotals } from '../../src/lib/output.js';
import { comps } from '../../src/commands/comps.js';
import { drivingGet, drivingList } from '../../src/commands/driving.js';
import { enrichAddress, enrichApn, enrichEmail, enrichLatLng, enrichName, enrichPhone } from '../../src/commands/enrich.js';
import { filters } from '../../src/commands/filters.js';
import { listsAdd, listsExport, listsItems, listsRemove } from '../../src/commands/lists.js';
import { addressesAutocomplete, locationsAutocomplete } from '../../src/commands/locations.js';
import { peopleExport, peopleGet, peopleIds, peopleSearch } from '../../src/commands/people.js';
import { phonesDnc } from '../../src/commands/phones.js';
import { propertiesCount, propertiesExport, propertiesGet, propertiesHistory, propertiesIds, propertiesSearch } from '../../src/commands/properties.js';
import { prospectsList } from '../../src/commands/prospects.js';
import { recipes } from '../../src/commands/recipes.js';
import { usage } from '../../src/commands/usage.js';

beforeEach(() => {
  vi.clearAllMocks();
  mockParseRequestBody.mockImplementation(async () => ({}));
  mockApiRequest.mockResolvedValue({
    data: [],
    totals: { submitted: 0, matched: 0, unmatched: 0, found: 0, not_found: 0 },
    pagination: { page: 1, per_page: 25, total: 0, total_results: 0, total_pages: 1, has_more: false },
    credits: { used: 0, properties: 0, people: 0, deduplicated: 0 },
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  process.exitCode = undefined;
});

const captureLog = () => {
  const spy = vi.spyOn(console, 'log').mockImplementation(() => {});
  return () => { const out = spy.mock.calls.map((c) => c.join(' ')).join('\n'); spy.mockRestore(); return out; };
};

describe('search, enrichment, comps, driving, and autocomplete', () => {
  it('forwards comps criteria, driving history queries, and driving prospects', async () => {
    const compsReq = { property_ids: ['prop_123'], criteria: { min_year_built: 1980, max_year_built: 2000 } };
    for (const input of [{ body: '{}' }, { file: 'comps.json' }]) {
      mockParseRequestBody.mockResolvedValueOnce(compsReq);
      await comps([], { ...input, json: true });
      expect(mockParseRequestBody).toHaveBeenCalledWith(expect.objectContaining(input));
      expect(mockApiRequest).toHaveBeenLastCalledWith('/comps', { method: 'POST', body: compsReq });
    }

    await drivingList({ mode: 'free_drive', page: '2', perPage: '10', json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/driving/drives', {
      query: { driver_user_id: undefined, mode: 'free_drive', started_after: undefined, started_before: undefined, page: 2, per_page: 10 },
    });
    await drivingGet('drive_session_501', { json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/driving/drives/drive_session_501');
    await prospectsList({ source: 'driving', json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/prospects', expect.objectContaining({ query: expect.objectContaining({ source: 'driving' }) }));
  });

  it("prints a property's sales and loans, and passes the answer through with --json (APP-30014)", async () => {
    const answer = {
      data: { dm_property_id: 'prop_123', total: 2, transactions: [
        { id: '2', type: 'loan', recording_date: '2024-02-02', sale_date: null, document_type: 'Mortgage', document_number: null, price: null, price_is_estimated: false, buyers: ['ANA RIVERA'], sellers: [], loans: [{ amount: 150000, lender: 'FIRST RIVER BANK', loan_type: 'FHA', due_date: '2054-03-01', is_open: true }] },
        { id: '1', type: 'sale', recording_date: '2020-09-14', sale_date: null, document_type: 'Warranty Deed', document_number: '1', price: 200000, price_is_estimated: true, buyers: ['ANA RIVERA'], sellers: ['LEE OAKS'], loans: [] },
      ] },
      credits: { used: 1, properties: 1, deduplicated: 0, licensed: 0 },
    };
    mockApiRequest.mockResolvedValue(answer);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await propertiesHistory('prop_123', {});
    expect(mockApiRequest).toHaveBeenLastCalledWith('/properties/prop_123/transactions');
    const text = log.mock.calls.flat().join('\n');
    log.mockRestore();
    expect(text).toContain('Borrower: ANA RIVERA');
    expect(text).toMatch(/Loan: .*150000 from FIRST RIVER BANK \(FHA, due 2054-03-01, still open\)/);
    expect(text).toMatch(/200000 \(estimated\)/);
    expect(text).toContain('Seller: LEE OAKS');
  });

  it('passes contact_audience, anchor, require_phone, and boolean filters on property lookups and counts', async () => {
    mockApiRequest.mockResolvedValue({ data: { dm_property_id: 'prop_123' }, credits: { used: 1, properties: 1, people: 0, deduplicated: 0 } });
    await propertiesGet('prop_123', { contactAudience: 'none', json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/properties/prop_123', { query: { contact_audience: 'none' } });
    await propertiesIds({ ids: ['prop_123'], contactAudience: 'none', json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/properties/ids', { method: 'POST', body: { ids: ['prop_123'], contact_audience: 'none' } });

    const owners = { contactAudience: 'owners', anchor: 'people', requirePhone: true, json: true };
    const ownersBody = { contact_audience: 'owners', anchor: 'people', require_phone: true };
    for (const [cmd, input, path, row] of [
      [enrichAddress, '123 Main St, Austin, TX 78704', '/enrichment/address', { full_address: '123 Main St, Austin, TX 78704' }],
      [enrichLatLng, '30.25,-97.75', '/enrichment/reverse-geocode', { latitude: 30.25, longitude: -97.75 }],
      [enrichApn, '1234567890', '/enrichment/apn', { apn: '1234567890' }],
    ] as const) {
      await cmd(input, { contactAudience: 'none', json: true });
      expect(mockApiRequest).toHaveBeenLastCalledWith(path, { method: 'POST', body: { data: [row], contact_audience: 'none' } });
      await cmd(input, owners);
      expect(mockApiRequest).toHaveBeenLastCalledWith(path, { method: 'POST', body: { data: [row], ...ownersBody } });
    }

    for (const value of [true, false]) {
      const f = [{ filter_id: 'international_owner', value }];
      mockParseRequestBody.mockResolvedValueOnce({ filters: f });
      await propertiesCount({ body: JSON.stringify({ filters: f }), json: true });
      expect(mockApiRequest).toHaveBeenLastCalledWith('/properties/search/count', expect.objectContaining({ method: 'POST', body: expect.objectContaining({ filters: f }) }));
    }
  });

  it('passes fields and city place IDs on people lookups and renders free property counts in enrichment', async () => {
    await peopleGet('per_123', { fields: 'estimated_household_income,estimated_value', json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/people/per_123', { query: { fields: 'estimated_household_income,estimated_value' } });
    await peopleIds({ ids: ['per_123', 'per_456'], fields: 'estimated_household_income, estimated_value', json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/people/ids', { method: 'POST', body: { ids: ['per_123', 'per_456'], fields: ['estimated_household_income', 'estimated_value'] } });

    for (const [cmd, input, path, extra] of [
      [enrichEmail, 'jane@example.com', '/enrichment/email', {}],
      [enrichPhone, '5125551234', '/enrichment/phone', {}],
      [enrichName, 'Jane Owner', '/enrichment/name', { yes: true }],
    ] as const) {
      await cmd(input, { city: '53584', json: true, ...extra });
      expect(mockApiRequest).toHaveBeenLastCalledWith(path, expect.objectContaining({ method: 'POST', body: expect.objectContaining({ location: { type: 'city', code: '53584' } }) }));
    }

    mockApiRequest.mockResolvedValueOnce({
      data: [
        { dm_person_id: 'per_123', full_name: 'Jane Owner', property_count: 7, properties: [{}, {}] },
        { dm_person_id: 'per_124', full_name: 'Zero Owner', property_count: 0 },
        { dm_person_id: 'per_125', full_name: 'Legacy Owner', properties: [{}] },
      ],
      pagination: { page: 1, per_page: 25, total: 3, total_pages: 1 },
      credits: { used: 3, properties: 0, people: 3, deduplicated: 0 },
    });
    await enrichName('Jane Owner', { yes: true });
    expect(printTable).toHaveBeenCalledWith(
      [expect.objectContaining({ properties: '7' }), expect.objectContaining({ properties: '0' }), expect.objectContaining({ properties: '1' })],
      ['id', 'name', 'phones', 'emails', 'properties']
    );

    for (const [cmd, value] of [[enrichEmail, 'jane@example.com'], [enrichPhone, '5125551234']] as const) {
      mockApiRequest.mockResolvedValueOnce({
        data: [{ matched: true, input: { value }, contacts: [{ dm_person_id: 'per_123', full_name: 'Jane Owner', property_count: 7 }] }],
        totals: { submitted: 1, matched: 1, unmatched: 0 }, credits: { used: 1, properties: 0, people: 1, deduplicated: 0 },
      });
      const finish = captureLog();
      await cmd(value, {});
      expect(finish()).toContain('properties: 7');
    }
  });

  it('auto-estimates non-interactive searches and name enrichment, spending credits only with --yes', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const estimatePayload = {
      totals: { properties: 10, people: 10 },
      pagination: { page: 1, per_page: 25, total_results: 10, total_pages: 1, has_next_page: false, has_previous_page: false },
      estimated_credits: { this_page: 10, total_all_pages: 10, breakdown: { properties: 10, people: 0, already_accessed: 0, note: 'Estimate only' } },
    };

    for (const [command, endpoint] of [[propertiesSearch, '/properties/search'], [peopleSearch, '/people/search']] as const) {
      error.mockClear();
      mockApiRequest.mockResolvedValue(estimatePayload);
      await command({ body: '{}', json: true });
      expect(mockApiRequest).toHaveBeenLastCalledWith(endpoint, { method: 'POST', body: { estimate_cost: true } });
      expect(error).toHaveBeenCalledWith(expect.stringContaining('No credits were spent'));
      await command({ body: '{}', json: true, yes: true });
      expect(mockApiRequest).toHaveBeenLastCalledWith(endpoint, { method: 'POST', body: {} });
    }

    error.mockClear();
    mockApiRequest.mockResolvedValue(estimatePayload);
    await enrichName('Jane Owner', { state: 'TX', json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/enrichment/name', {
      method: 'POST',
      body: { data: [{ first_name: 'Jane', last_name: 'Owner' }], location: { type: 'state', code: 'TX' }, estimate_cost: true },
    });
    expect(error).toHaveBeenCalledWith(expect.stringContaining('No credits were spent'));
    await enrichName('Jane Owner', { state: 'TX', json: true, yes: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/enrichment/name', {
      method: 'POST',
      body: { data: [{ first_name: 'Jane', last_name: 'Owner' }], location: { type: 'state', code: 'TX' } },
    });
  });

  it('forwards autocomplete params, preserves locations alias, and toggles property_id columns', async () => {
    mockApiRequest.mockResolvedValue({ data: [], meta: { query: '1200 Barton', limit: 5, returned: 0, partial_results: false } });
    await addressesAutocomplete({ query: '1200 Barton', scope: 'all', state: 'TX', limit: '5', latitude: '30.26', longitude: '-97.76', json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/addresses/autocomplete', { query: { q: '1200 Barton', scope: 'all', state: 'TX', limit: '5', latitude: '30.26', longitude: '-97.76' } });

    await locationsAutocomplete({ query: 'Austin', scope: 'location', json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/addresses/autocomplete', { query: { q: 'Austin', scope: 'location' } });

    mockApiRequest.mockResolvedValueOnce({
      data: [
        { suggestion_id: 'loc_1', kind: 'location', label: 'Austin, TX', location: { location_id: 'loc_city_1', state: 'TX' } },
        { suggestion_id: 'addr_1', kind: 'address', label: '123 Main St', property_id: 'prop_123', address: { city: 'Austin', state: 'TX', zip: '78701' } },
      ],
      meta: { query: 'Austin', scope: 'all', partial_results: false },
    });
    await addressesAutocomplete({ query: 'Austin', scope: 'all' });
    expect(printTable).toHaveBeenLastCalledWith(
      [expect.objectContaining({ kind: 'location', location_id: 'loc_city_1', state: 'TX' }), expect.objectContaining({ kind: 'address', property_id: 'prop_123', city: 'Austin', zip: '78701' })],
      expect.arrayContaining(['kind', 'location_id', 'property_id'])
    );

    mockApiRequest.mockResolvedValueOnce({
      data: [{ suggestion_id: 'addr_1', kind: 'address', label: '123 Main St', address: { city: 'Austin', state: 'TX' } }],
      meta: { query: '123 Main', scope: 'address', partial_results: false },
    });
    await addressesAutocomplete({ query: '123 Main', scope: 'address' });
    expect(printTable).toHaveBeenLastCalledWith(
      [{ kind: 'address', label: '123 Main St', location_id: '-', city: 'Austin', state: 'TX', zip: '-' }],
      ['kind', 'label', 'location_id', 'city', 'state', 'zip']
    );
  });
});

describe('lists, exports, filters, usage, and phone display', () => {
  it('handles list exports, person/company item columns, and prefixed ID parsing/refusals (APP-24378)', async () => {
    mockApiRequest.mockResolvedValueOnce({ export_id: 'export-1', status: 'completed', record_count: 2 });
    await listsExport('list_1', { requirePhone: true });
    expect(printKeyValue).toHaveBeenCalledWith({ 'Export ID': 'export-1', Status: 'completed', 'Record Count': 2 });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/lists/list_1/export', { method: 'POST', body: { require_phone: true } });

    mockApiRequest.mockResolvedValueOnce({
      data: [
        { list_item_id: 'item_1', internal_property_id: null, internal_person_id: 123, dm_person_id: 'per_123' },
        { list_item_id: 'item_2', internal_property_id: null, internal_person_id: null, dm_person_id: 'per_9007199254740993' },
      ],
      pagination: { page: 1, total: 2, has_more: false },
    });
    await listsItems('list_1', {});
    expect(printTable).toHaveBeenLastCalledWith(
      [expect.objectContaining({ person_id: 123 }), expect.objectContaining({ person_id: 'per_9007199254740993' })],
      ['item_id', 'property_id', 'person_id', 'added']
    );

    mockApiRequest.mockResolvedValueOnce({
      data: [{ list_item_id: '77', internal_property_id: null, internal_person_id: null, dm_person_id: null, internal_company_id: 51234, created_at: '2026-11-01T00:00:00.000Z' }],
      pagination: { page: 1, total: 1, has_more: false },
    });
    await listsItems('list_co', {});
    expect(printTable).toHaveBeenLastCalledWith([expect.objectContaining({ company_id: 51234 })], ['item_id', 'property_id', 'person_id', 'company_id', 'added']);

    mockApiRequest.mockResolvedValue({ data: { added: 2, removed: 1 } });
    await listsAdd('list_co', { ids: 'co_42,43', idType: 'internal_company_id' });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/lists/list_co/items', { method: 'POST', body: { ids: [42, 43], id_type: 'internal_company_id' } });
    await listsRemove('list_co', { ids: 'co_42', idType: 'internal_company_id' });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/lists/list_co/items', { method: 'DELETE', body: { ids: [42], id_type: 'internal_company_id' } });
    await listsAdd('list_co', { ids: 'co_42' });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/lists/list_co/items', { method: 'POST', body: { ids: [42], id_type: 'internal_company_id' } });
    await listsRemove('list_pe', { ids: 'per_7,8' });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/lists/list_pe/items', { method: 'DELETE', body: { ids: [7, 8], id_type: 'internal_person_id' } });

    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(process, 'exit').mockImplementation(() => { throw new Error('exit'); });
    mockApiRequest.mockClear();
    for (const [ids, idType, message] of [
      ['co_42', 'internal_property_id', 'co_ ids are internal_company_id ids'],
      ['per_42', 'internal_company_id', 'per_ ids are internal_person_id ids'],
      ['co_42,per_43', undefined, 'mixes co_ and per_ ids'],
    ] as const) {
      error.mockClear();
      for (const command of [listsAdd, listsRemove]) await expect(command('list_abc', { ids, idType })).rejects.toThrow('exit');
      expect(error).toHaveBeenCalledWith(expect.stringContaining(message));
    }
    expect(mockApiRequest).not.toHaveBeenCalled();
  });

  it('forwards active-phone and column export flags and rejects invalid --address-format (WORK-21135)', async () => {
    for (const [source, exportRecords] of [['people', peopleExport], ['properties', propertiesExport]] as const) {
      const audience = source === 'properties' ? { anchor: 'person', contact_audience: 'owners' } : {};
      for (const activePhonesOnly of [true, undefined]) {
        mockParseRequestBody.mockResolvedValueOnce({ fields: ['phone_1'] });
        await exportRecords({ activePhonesOnly, json: true });
        expect(mockApiRequest).toHaveBeenLastCalledWith(`/${source}/export`, {
          method: 'POST',
          body: { fields: ['phone_1'], ...audience, ...(activePhonesOnly ? { active_phones_only: true } : {}) },
        });
      }

      await exportRecords({
        addressFormat: 'parsed', ...(source === 'properties' ? { personAddress: 'parsed' } : {}),
        phoneActivity: true, phoneMatchConfidence: true, emailMatchConfidence: true, emailVerificationStatus: true, json: true,
      });
      expect(mockApiRequest).toHaveBeenLastCalledWith(`/${source}/export`, {
        method: 'POST',
        body: {
          ...audience, address_format: 'parsed', ...(source === 'properties' ? { person_address: 'parsed' } : {}),
          include_phone_activity: true, include_phone_match_confidence: true, include_email_match_confidence: true, include_email_verification_status: true,
        },
      });

      mockApiRequest.mockClear();
      await expect(exportRecords({ addressFormat: 'split', json: true })).rejects.toThrow('--address-format must be full or parsed');
      expect(mockApiRequest).not.toHaveBeenCalled();
    }
  });

  it('prints the quote of an email or phone lookup, and the warning of a name page the credits cut short (APP-29686)', async () => {
    const quote = {
      totals: { submitted: 1 },
      estimated_credits: { this_page: 4, total_all_pages: 4, breakdown: { people: 4, properties: 0, already_accessed: 0, note: 'This is a maximum.' } },
    };
    for (const [command, title, row] of [
      [enrichEmail, 'Email Enrichment Estimate', { email: 'jane@example.com' }],
      [enrichPhone, 'Phone Enrichment Estimate', { phone: '5125550131' }],
    ] as const) {
      mockApiRequest.mockResolvedValue(quote);
      const finish = captureLog();
      await command(undefined, { body: JSON.stringify({ data: [row], estimate_cost: true }) });
      const out = finish();
      expect(printHeader).toHaveBeenLastCalledWith(title);
      expect(printTotals).not.toHaveBeenCalled();
      expect(out).toContain('up to 4');
      expect(out).toContain('This is a maximum.');
      expect(printPagination).not.toHaveBeenCalled();
    }

    mockApiRequest.mockResolvedValue({
      data: [{ dm_person_id: 'per_1', full_name: 'JANE DOE', property_count: 2 }],
      pagination: { page: 1, per_page: 25, total: 9, total_pages: 1, people_fewer_than: 10 },
      credits: { used: 1, properties: 0, people: 1, deduplicated: 0 },
      warning: 'Data credit limit reached. Only the people and properties your credits cover are on this page.',
    });
    const finish = captureLog();
    await enrichName('Jane Doe', { yes: true });
    finish();
    expect(mockPrintWarning).toHaveBeenCalledWith(
      expect.stringContaining('Only the people and properties your credits cover')
    );
    expect(printPagination).toHaveBeenLastCalledWith(expect.objectContaining({ total_results: 9 }), 10);
  });

  it('lists addresses skipped for credits apart from no-matches so they can be retried (APP-15478)', async () => {
    mockApiRequest.mockResolvedValue({
      data: [
        { input: { full_address: '1 Main St, Austin, TX' }, matched: true, dm_property_id: 'prop_1' },
        { input: { full_address: '2 Oak Ave, Austin, TX' }, matched: false, match_failure: { code: 'export_limit_reached' } },
        { input: { street: '3 Pine Rd', city: 'Dallas', state: 'TX' }, matched: false, match_failure: { code: 'api_key_daily_credit_limit' } },
        { input: { full_address: '4 Nowhere Ln' }, matched: false, match_failure: { code: 'no_match' } },
      ],
      totals: { submitted: 4, matched: 1, unmatched: 3 },
      credits: { used: 1, properties: 1, people: 0, deduplicated: 0 },
      warning: 'Some addresses were skipped because they did not fit your remaining credits.',
    });
    const finish = captureLog();
    await enrichAddress('1 Main St, Austin, TX', {});
    const out = finish();
    expect(out).toContain('2 inputs skipped for credits');
    expect(out).toContain('2 Oak Ave, Austin, TX');
    expect(out).toContain('3 Pine Rd, Dallas, TX');
    expect(out).not.toContain('4 Nowhere Ln');
  });

  it('lists email inputs skipped for credits and inputs never sent, and keeps no-match as no match (APP-15478)', async () => {
    mockApiRequest.mockResolvedValue({
      data: [
        { input: { email: 'ok@example.com' }, matched: true, contacts: [{ dm_person_id: 'per_1', full_name: 'JANE DOE' }] },
        { input: { email: 'skipped@example.com' }, matched: false, match_failure: { code: 'export_limit_reached' } },
        { input: { email: 'nobody@example.com' }, matched: false, match_failure: { code: 'no_match' } },
      ],
      totals: { submitted: 3, matched: 1, unmatched: 2 },
      credits: { used: 1, properties: 0, people: 1, deduplicated: 0 },
      not_sent: [{ email: 'unsent1@example.com' }, { email: 'unsent2@example.com' }],
    });
    const finish = captureLog();
    await enrichEmail('ok@example.com', {});
    const out = finish();
    expect(out).toContain('1 input skipped for credits');
    expect(out).toContain('skipped@example.com');
    expect(out).toContain('Not sent: 2 inputs');
    expect(out).toContain('unsent1@example.com');
    expect(out).toContain('unsent2@example.com');
    expect(out).toMatch(/nobody@example\.com — .*no match/);
    expect(out).not.toMatch(/skipped@example\.com — .*no match/);
  });

  it('words the credit-skipped retry line generically for property lookups too (APP-15478)', async () => {
    mockApiRequest.mockResolvedValue({
      data: [{ input: { apn: '123' }, matched: false, match_failure: { code: 'export_limit_reached' } }],
      totals: { submitted: 1, matched: 0, unmatched: 1 },
      credits: { used: 0, properties: 0, people: 0, deduplicated: 0 },
    });
    const finish = captureLog();
    await enrichApn('123', { state: 'TX' });
    expect(finish()).toContain('1 input skipped for credits');
  });

  describe('batched address enrichment under a credit limit (APP-15478)', () => {
    const makeAddresses = (count: number) =>
      Array.from({ length: count }, (_, i) => ({ full_address: `${i + 1} Batch St, Austin, TX` }));
    const okTotals = { submitted: 250, matched: 249, unmatched: 1 };
    const credits = { used: 249, properties: 249, people: 0, deduplicated: 0 };

    it('stops sending batches when the API key daily limit skips an item, and lists skipped and unsent addresses', async () => {
      mockParseRequestBody.mockResolvedValue({ data: makeAddresses(300) });
      mockApiRequest.mockResolvedValueOnce({
        data: [
          { input: { full_address: '1 Batch St, Austin, TX' }, matched: true, dm_property_id: 'prop_1' },
          {
            input: { full_address: '250 Batch St, Austin, TX' },
            matched: false,
            match_failure: { code: 'api_key_daily_credit_limit', reason: 'Daily limit reached' },
          },
        ],
        totals: okTotals,
        credits,
        warning: 'This API key reached its daily limit of 500 data credits. The limit resets at midnight UTC.',
      });
      const finish = captureLog();
      await enrichAddress(undefined, { body: '{}' });
      const out = finish();
      expect(mockApiRequest).toHaveBeenCalledTimes(1);
      expect(out).toContain('1 input skipped for credits');
      expect(out).toContain('250 Batch St, Austin, TX');
      expect(out).toContain('Not sent: 50 inputs');
      expect(out).toContain('251 Batch St, Austin, TX');
      expect(out).toContain('300 Batch St, Austin, TX');
    });

    it('exits non-zero when a later batch of a 200 run skipped an item for credits (APP-15478)', async () => {
      mockParseRequestBody.mockResolvedValue({ data: makeAddresses(300) });
      mockApiRequest
        .mockResolvedValueOnce({ data: [], totals: okTotals, credits })
        .mockResolvedValueOnce({
          data: [{ input: { full_address: '300 Batch St, Austin, TX' }, matched: false, match_failure: { code: 'export_limit_reached' } }],
          totals: { submitted: 50, matched: 49, unmatched: 1 },
          credits,
        });
      captureLog();
      await enrichAddress(undefined, { body: '{}', json: true });
      expect(process.exitCode).toBe(1);
    });

    it('exits non-zero when a single-request lookup skipped an item for credits (APP-15478)', async () => {
      mockApiRequest.mockResolvedValueOnce({
        data: [{ input: { email: 'a@example.com' }, matched: false, match_failure: { code: 'api_key_daily_credit_limit' } }],
        totals: { submitted: 1, matched: 0, unmatched: 1 },
        credits,
      });
      captureLog();
      await enrichEmail('a@example.com', { json: true });
      expect(process.exitCode).toBe(1);
    });

    it('exits non-zero when a single-request lookup reports unsent inputs (APP-15478)', async () => {
      mockApiRequest.mockResolvedValueOnce({
        data: [], totals: { submitted: 0, matched: 0, unmatched: 0 }, credits,
        not_sent: [{ phone: '5125551234' }],
      });
      captureLog();
      await enrichPhone('5125551234', { json: true });
      expect(process.exitCode).toBe(1);
    });

    it('exits non-zero when batches were left unsent after a 200 (APP-15478)', async () => {
      mockParseRequestBody.mockResolvedValue({ data: makeAddresses(300) });
      mockApiRequest.mockResolvedValueOnce({
        data: [{ input: { full_address: '1 Batch St, Austin, TX' }, matched: true, dm_property_id: 'prop_1' }],
        totals: okTotals,
        credits,
        warning: 'Data credit limit reached',
      });
      captureLog();
      await enrichAddress(undefined, { body: '{}', json: true });
      expect(process.exitCode).toBe(1);
    });

    it('leaves the exit code alone when every item was looked up or is a plain no match (APP-15478)', async () => {
      mockParseRequestBody.mockResolvedValue({ data: makeAddresses(2) });
      mockApiRequest.mockResolvedValueOnce({
        data: [{ input: { full_address: '2 Batch St, Austin, TX' }, matched: false, match_failure: { code: 'no_match' } }],
        totals: { submitted: 2, matched: 1, unmatched: 1 },
        credits,
      });
      captureLog();
      await enrichAddress(undefined, { body: '{}', json: true });
      expect(process.exitCode).toBeUndefined();
    });

    const refuseSecondBatch = async (error: Error) => {
      mockParseRequestBody.mockResolvedValue({ data: makeAddresses(300) });
      mockApiRequest
        .mockResolvedValueOnce({ data: [], totals: okTotals, credits })
        .mockRejectedValueOnce(error);
      vi.mocked(createSpinner).mockClear();
      captureLog();
      await enrichAddress(undefined, { body: '{}', json: true });
      const spinner = vi.mocked(createSpinner).mock.results[0].value as { warn: ReturnType<typeof vi.fn> };
      return spinner.warn.mock.calls.flat().join('\n');
    };

    it('says refused for credits only when the 402 is a credit refusal (APP-15478)', async () => {
      const warned = await refuseSecondBatch(
        Object.assign(new Error('Export limit exceeded'), { status: 402, code: 'export_limit_exceeded' })
      );
      expect(warned).toContain('refused for credits');
    });

    it('shows the 402 message itself when the refusal is not about credits (APP-15478)', async () => {
      const warned = await refuseSecondBatch(
        Object.assign(new Error('Your saved payment method was declined'), { status: 402, code: 'payment_failed' })
      );
      expect(warned).not.toContain('refused for credits');
      expect(warned).toContain('Your saved payment method was declined');
    });

    it('ends the refusal line with one period when the 402 message already ends with one (APP-15478)', async () => {
      const warned = await refuseSecondBatch(
        Object.assign(new Error('Your card was declined.'), { status: 402, code: 'payment_failed' })
      );
      expect(warned).toContain('Your card was declined. Keeping earlier results.');
      expect(warned).not.toContain('..');
    });

    it('treats a 402 export_limit_reached as a credit refusal (APP-15478)', async () => {
      const warned = await refuseSecondBatch(
        Object.assign(new Error('Export limit reached'), { status: 402, code: 'export_limit_reached' })
      );
      expect(warned).toContain('refused for credits');
    });

    const firstBatchWarning = async (skipCode: string) => {
      mockParseRequestBody.mockResolvedValue({ data: makeAddresses(300) });
      mockApiRequest.mockResolvedValueOnce({
        data: [{ input: { full_address: '250 Batch St, Austin, TX' }, matched: false, match_failure: { code: skipCode } }],
        totals: okTotals,
        credits,
      });
      vi.mocked(createSpinner).mockClear();
      captureLog();
      await enrichAddress(undefined, { body: '{}', json: true });
      const spinner = vi.mocked(createSpinner).mock.results[0].value as { warn: ReturnType<typeof vi.fn> };
      return spinner.warn.mock.calls.flat().join('\n');
    };

    it("names the API key's daily limit in the progress line when items were skipped for it (APP-15478)", async () => {
      const warned = await firstBatchWarning('api_key_daily_credit_limit');
      expect(warned).toContain("API key's daily data credit limit reached at batch 1/2");
      expect(warned).not.toContain('Data credit limit reached');
    });

    it('keeps the data credit wording in the progress line when items were skipped for the balance (APP-15478)', async () => {
      const warned = await firstBatchWarning('export_limit_reached');
      expect(warned).toContain('Data credit limit reached at batch 1/2');
    });

    it('keeps the results already received and exits non-zero when a later batch is refused with a 402', async () => {
      mockParseRequestBody.mockResolvedValue({ data: makeAddresses(300) });
      const firstBatch = {
        data: [{ input: { full_address: '1 Batch St, Austin, TX' }, matched: true, dm_property_id: 'prop_1' }],
        totals: okTotals,
        credits,
      };
      mockApiRequest
        .mockResolvedValueOnce(firstBatch)
        .mockRejectedValueOnce(Object.assign(new Error('Export limit exceeded'), { status: 402 }));
      captureLog();
      await enrichAddress(undefined, { body: '{}', json: true });
      expect(mockApiRequest).toHaveBeenCalledTimes(2);
      const printed = vi.mocked(printJson).mock.calls[0][0] as { data: unknown[]; not_sent?: unknown[] };
      expect(printed.data).toEqual(firstBatch.data);
      expect(printed.not_sent).toHaveLength(50);
      expect(process.exitCode).toBe(1);
    });
  });

  it('preserves phone carrier in JSON, keeps human phone/DNC text clean, and never marks unknown DNC as OK (DEA-2144)', async () => {
    const phones = [
      { number: '5125551234', type: 'wireless', do_not_call: false, carrier: 'AT&T Mobility' },
      { number: '5125559876', type: 'landline', do_not_call: true, carrier: null },
    ];
    const personResp = { data: { dm_person_id: 'per_123', full_name: 'JANE DOE', phones, emails: [] }, credits: { used: 1, properties: 0, people: 1, deduplicated: 0 } };
    const enrichResp = { data: [{ input: { phone: '5125551234' }, matched: true, contacts: [{ dm_person_id: 'per_123', full_name: 'JANE DOE', phones, emails: [] }] }], totals: { submitted: 1, matched: 1, unmatched: 0 }, credits: { used: 1, properties: 0, people: 1, deduplicated: 0 } };
    const dncResp = { data: [{ input: { number: '5125551234' }, matched: true, do_not_call: false, phone_type: 'wireless', carrier: 'AT&T Mobility' }], totals: { submitted: 1, matched: 1, unmatched: 0 }, credits: { used: 1 } };

    mockApiRequest.mockResolvedValue(personResp);
    await peopleGet('per_123', { json: true });
    expect(printJson).toHaveBeenLastCalledWith(personResp);
    let finish = captureLog();
    await peopleGet('per_123', {});
    let out = finish();
    expect(out).toContain('5125551234 (wireless)');
    expect(out).toContain('5125559876 (landline)');
    expect(out).not.toContain('AT&T Mobility');
    expect(out).not.toContain('null');

    mockApiRequest.mockResolvedValue(enrichResp);
    await enrichPhone('5125551234', { json: true });
    expect(printJson).toHaveBeenLastCalledWith(enrichResp);
    finish = captureLog();
    await enrichPhone('5125551234', {});
    out = finish();
    expect(out).toContain('phone: 5125551234');
    expect(out).toContain('phone: 5125559876');
    expect(out).not.toContain('wireless');
    expect(out).not.toContain('AT&T Mobility');

    mockApiRequest.mockResolvedValue(dncResp);
    await phonesDnc('5125551234', { json: true });
    expect(printJson).toHaveBeenLastCalledWith(dncResp);
    finish = captureLog();
    await phonesDnc('5125551234', {});
    out = finish();
    expect(out).toContain('5125551234  OK (wireless)');
    expect(out).not.toContain('AT&T Mobility');

    mockApiRequest.mockResolvedValue({ data: [{ input: { number: '5125551234' }, matched: true }], totals: { submitted: 1, matched: 1, unmatched: 0 }, credits: { used: 0, people: 0, deduplicated: 0 } });
    finish = captureLog();
    await phonesDnc('5125551234', {});
    out = finish();
    expect(out).toContain('UNKNOWN');
    expect(out).not.toContain('  OK');
  });

  it('routes empty people name-filter lookups to dm enrich name and renders combined usage balances', async () => {
    await filters({ sourceType: 'people', search: 'full name', json: true });
    expect(printJson).toHaveBeenLastCalledWith(expect.objectContaining({ suggestion: expect.stringContaining('dm enrich name') }));
    const finishFilters = captureLog();
    await filters({ sourceType: 'people', search: 'last_name' });
    finishFilters();
    expect(mockPrintWarning).toHaveBeenCalledWith(expect.stringContaining('dm enrich name'));
    await filters({ sourceType: 'people', search: 'household income', json: true });
    expect(printJson).toHaveBeenLastCalledWith(expect.not.objectContaining({ suggestion: expect.anything() }));

    mockApiRequest.mockResolvedValueOnce({
      plan: { name: 'Pro', is_paid: true },
      billing_cycle: { start: '2026-07-01T00:00:00.000Z', end: '2026-08-01T00:00:00.000Z' },
      credits: { included: 1000, total_cap: 2000, total_available: 500, monthly_remaining: 200, additional_remaining: 300, used: 1500, remaining: 0, overage: 0, breakdown: { properties: 900, people: 600, companies: 0 } },
    });
    const finishUsage = captureLog();
    await usage({});
    const rendered = finishUsage();
    expect(rendered).toContain('1,500 / 2,000 (75%)');
    expect(rendered).toContain('Remaining:    500');
    expect(rendered).toContain('Monthly left: 200');
    expect(rendered).toContain('Extra left:   300');
  });
});

describe('recipes and one count for many places (APP-28438)', () => {
  it('lists recipes for one search, closest to the words first, as the API answers them', async () => {
    const answer = {
      data: [
        {
          recipe_id: 'tired_landlord',
          name: 'Tired Landlords',
          description: 'Rental properties held 15+ years.',
          source_type: 'properties',
          section: 'Owner',
          premium: false,
          filters: [{ filter_id: 'has_tired_landlords', operator: 'is_boolean', value: true }],
        },
      ],
    };
    mockApiRequest.mockResolvedValueOnce(answer);
    await recipes({ sourceType: 'properties', search: 'tired landlords', json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/filters/recipes', {
      query: { source_type: 'properties', search: 'tired landlords' },
    });
    expect(printJson).toHaveBeenLastCalledWith(answer);

    mockApiRequest.mockResolvedValueOnce(answer);
    const finish = captureLog();
    await recipes({});
    finish();
    expect(mockApiRequest).toHaveBeenLastCalledWith('/filters/recipes', { query: {} });
    expect(printTable).toHaveBeenLastCalledWith(
      [expect.objectContaining({ recipe_id: 'tired_landlord', filters: 'has_tired_landlords is_boolean true' })],
      ['recipe_id', 'name', 'source', 'premium', 'filters']
    );
  });

  it('asks for each place counted on its own with --each-location, and prints a row for each place', async () => {
    const zips = ['63101', '63102'].map((code) => ({ type: 'zip_code', code }));
    mockParseRequestBody.mockResolvedValueOnce({ locations: zips });
    mockApiRequest.mockResolvedValueOnce({
      total_properties: 900,
      total_people: 0,
      total_results: 900,
      locations: zips.map((location, index) => ({
        index,
        location,
        total_properties: 400 + index * 100,
        total_people: 0,
        total_results: 400 + index * 100,
      })),
    });
    const finish = captureLog();
    await propertiesCount({ file: 'zips.json', eachLocation: true });
    finish();
    expect(mockApiRequest).toHaveBeenLastCalledWith('/properties/search/count', {
      method: 'POST',
      body: { locations: zips, count_each_location: true },
    });
    expect(printTable).toHaveBeenLastCalledWith(
      [
        { place: 'zip_code 63101', properties: '400', people: '0', total: '400' },
        { place: 'zip_code 63102', properties: '500', people: '0', total: '500' },
      ],
      ['place', 'properties', 'people', 'total']
    );

    // The API gives 9 for any few people and says so: the row reads "fewer than 10" (APP-29686).
    mockParseRequestBody.mockResolvedValueOnce({ locations: zips.slice(0, 1) });
    const few = { total_properties: 4, total_people: 9, total_results: 4, people_fewer_than: 10 };
    mockApiRequest.mockResolvedValueOnce({
      ...few,
      locations: [{ index: 0, location: zips[0], ...few }],
    });
    const finishFew = captureLog();
    await propertiesCount({ file: 'zips.json', eachLocation: true });
    expect(finishFew()).toMatch(/People:\S*\s+fewer than 10/);
    expect(printTable).toHaveBeenLastCalledWith(
      [{ place: 'zip_code 63101', properties: '4', people: 'fewer than 10', total: '4' }],
      ['place', 'properties', 'people', 'total']
    );

    mockParseRequestBody.mockResolvedValueOnce({ locations: zips });
    mockApiRequest.mockResolvedValueOnce({ total_properties: 900, total_people: 0, total_results: 900 });
    await propertiesCount({ file: 'zips.json', json: true });
    expect(mockApiRequest).toHaveBeenLastCalledWith('/properties/search/count', {
      method: 'POST',
      body: { locations: zips },
    });
  });
});
