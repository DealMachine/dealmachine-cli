/**
 * Properties commands — search, get, history, ids, count, export
 */

import chalk from 'chalk';

import { apiRequest, type ApiError, type ApiErrorDescription } from '../lib/client.js';
import {
  parseRequestBody,
  printJson,
  printHeader,
  printTable,
  countWords,
  printPagination,
  resultsFewerThan,
  type FewerThan,
  printTotals,
  printCredits,
  printWarning,
  formatCurrency,
  truncate,
  createSpinner,
} from '../lib/output.js';
import {
  applySavedSearchSource,
  applySearchProtocolOptions,
  readCriteriaBody,
  requireSavedSearchUsed,
  type SavedSearchSourceCliOptions,
  type SearchProtocolCliOptions,
} from '../lib/searchProtocol.js';
import {
  applyExportColumnOptions,
  type ExportColumnCliOptions,
} from '../lib/exportColumnOptions.js';
import {
  applyCreditSafety,
  printAutomaticEstimateNotice,
  type CreditSafetyOptions,
} from '../lib/creditSafety.js';

// ============================================================================
// Types
// ============================================================================

interface SearchResponse {
  totals: { properties: number; people: number } & FewerThan;
  credits: { used: number; properties: number; people: number; deduplicated: number };
  data: Record<string, unknown>[];
  pagination: {
    page: number;
    per_page: number;
    total_results: number;
    total_pages: number;
    has_next_page: boolean;
    has_previous_page: boolean;
  };
  warning?: string;
}

interface SearchEstimateResponse {
  totals: { properties: number; people: number } & FewerThan;
  pagination: SearchResponse['pagination'];
  estimated_credits: {
    this_page: number;
    total_all_pages: number;
    breakdown: {
      properties: number;
      people: number;
      already_accessed: number;
      note: string;
    };
  };
}

type SearchApiResponse = SearchResponse | SearchEstimateResponse;

interface CountTotals extends FewerThan {
  total_properties: number;
  total_people: number;
  total_results: number;
}

interface CountResponse extends CountTotals {
  /** Each place counted on its own, when --each-location asked for it (APP-28438). */
  locations?: Array<CountTotals & { index: number; location: Record<string, unknown> }>;
}

/** A place as a person would name it, such as "zip_code 78704" or "city Austin, TX". */
function placeLabel(location: Record<string, unknown>): string {
  const name = location.name ?? location.code;
  const state = location.state && location.type !== 'state' ? `, ${String(location.state)}` : '';
  return name !== undefined ? `${String(location.type)} ${String(name)}${state}` : String(location.type);
}

interface GetPropertyResponse {
  data: Record<string, unknown>;
  credits: { used: number; properties: number; people: number; deduplicated: number };
}

interface BatchResponse {
  data: Record<string, unknown>[];
  totals: { submitted: number; found: number; not_found: number };
  credits: { used: number; properties: number; people: number; deduplicated: number };
  warning?: string;
}

interface ExportResponse {
  export_id: string;
  record_count: number;
  file_count: number;
  total_file_size: number;
  execution_time: number;
  download_urls: { filename: string; url: string; size: number }[];
  credits: { used: number; properties: number };
  usage?: {
    credits_used: number;
    credits_remaining: number;
    enrichment_credit_cap: number;
    billing_cycle_end: string;
  };
}

// ============================================================================
// Search
// ============================================================================

export async function propertiesSearch(
  options: {
    body?: string;
    file?: string;
    json?: boolean;
  } & SearchProtocolCliOptions &
    SavedSearchSourceCliOptions &
    CreditSafetyOptions
): Promise<void> {
  const requestBody = await readCriteriaBody(options);
  applySearchProtocolOptions(requestBody, options, 'properties');
  applySavedSearchSource(requestBody, options);
  const creditSafety = applyCreditSafety(requestBody, options);

  const spinner = createSpinner(
    creditSafety.isEstimate ? 'Estimating property search...' : 'Searching properties...'
  ).start();
  const data = await apiRequest<SearchApiResponse>('/properties/search', {
    method: 'POST',
    body: requestBody,
  });
  spinner.stop();
  requireSavedSearchUsed(
    requestBody,
    data,
    creditSafety.isEstimate
      ? []
      : ['This was not an estimate, so credits may have been spent. Check with: dm usage']
  );

  if (options.json) {
    printJson(data);
    if (creditSafety.wasAutomaticallyEstimated) {
      printAutomaticEstimateNotice('the same property search');
    }
    return;
  }

  if (isSearchEstimateResponse(data)) {
    printSearchEstimate(data);
    if (creditSafety.wasAutomaticallyEstimated) {
      printAutomaticEstimateNotice('the same property search');
    }
    return;
  }

  printHeader('Property Search Results');
  printTotals({ ...data.totals });
  if (data.warning) printWarning(data.warning);
  console.log();

  if (data.data.length > 0) {
    // Show compact property rows
    const rows = data.data.map((p) => ({
      id: p.dm_property_id || '',
      address: truncate(String(p.full_address || p.address || ''), 35),
      city: p.city || '',
      state: p.state || '',
      value: formatCurrency(p.estimated_value),
      contacts: Array.isArray(p.contacts) ? String(p.contacts.length) : '—',
    }));
    printTable(rows, ['id', 'address', 'city', 'state', 'value', 'contacts']);
  }

  printPagination(data.pagination, resultsFewerThan(data.totals));
  printCredits(data.credits);
  console.log();
}

function isSearchEstimateResponse(data: SearchApiResponse): data is SearchEstimateResponse {
  return 'estimated_credits' in data;
}

function printSearchEstimate(data: SearchEstimateResponse): void {
  printHeader('Property Search Estimate');
  printTotals({ ...data.totals });
  printPagination(data.pagination, resultsFewerThan(data.totals));
  console.log();
  console.log(
    chalk.dim(
      `  ${chalk.cyan('estimated credits')}: ${data.estimated_credits.this_page.toLocaleString()} this page | ${data.estimated_credits.total_all_pages.toLocaleString()} all pages`
    )
  );
  console.log(chalk.dim(`  ${data.estimated_credits.breakdown.note}`));
  console.log();
}

// ============================================================================
// Count
// ============================================================================

export async function propertiesCount(
  options: {
    body?: string;
    file?: string;
    json?: boolean;
    eachLocation?: boolean;
  } & SearchProtocolCliOptions &
    SavedSearchSourceCliOptions
): Promise<void> {
  const requestBody = await readCriteriaBody(options);
  applySearchProtocolOptions(requestBody, options, 'properties');
  applySavedSearchSource(requestBody, options);
  if (options.eachLocation) requestBody.count_each_location = true;

  const spinner = createSpinner('Counting properties...').start();
  const data = await apiRequest<CountResponse>('/properties/search/count', {
    method: 'POST',
    body: requestBody,
  });
  spinner.stop();
  requireSavedSearchUsed(requestBody, data);

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader('Property Count');
  console.log(`  ${chalk.cyan('Properties:')}  ${countWords(data.total_properties, data.properties_fewer_than)}`);
  console.log(`  ${chalk.cyan('People:')}      ${countWords(data.total_people, data.people_fewer_than)}`);
  console.log(`  ${chalk.cyan('Total:')}       ${countWords(data.total_results, resultsFewerThan(data))}`);
  if (data.locations?.length) {
    console.log();
    printTable(
      data.locations.map((place) => ({
        place: placeLabel(place.location),
        properties: countWords(place.total_properties, place.properties_fewer_than),
        people: countWords(place.total_people, place.people_fewer_than),
        total: countWords(place.total_results, resultsFewerThan(place)),
      })),
      ['place', 'properties', 'people', 'total']
    );
    console.log(chalk.dim('  A place inside another counts in both places and once in the total.'));
  }
  console.log();
}

// ============================================================================
// Get by ID
// ============================================================================

export async function propertiesGet(
  id: string,
  options: { contactAudience?: string; fields?: string; json?: boolean }
): Promise<void> {
  const query: Record<string, string> = {};
  if (options.contactAudience) query.contact_audience = options.contactAudience;
  if (options.fields) query.fields = options.fields;

  const spinner = createSpinner('Fetching property...').start();
  const data = await apiRequest<GetPropertyResponse>(`/properties/${id}`, { query });
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader(`Property ${id}`);
  const p = data.data;

  const fields: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(p)) {
    if (key === 'contacts') continue;
    fields[key] = val;
  }
  for (const [key, val] of Object.entries(fields)) {
    console.log(`  ${chalk.cyan(key.padEnd(30))} ${formatVal(val)}`);
  }

  // Show contacts if present
  const contacts = p.contacts as Record<string, unknown>[] | undefined;
  if (contacts && contacts.length > 0) {
    console.log();
    console.log(chalk.bold(`  Contacts (${contacts.length})`));
    console.log(chalk.dim('  ' + '─'.repeat(48)));
    for (const ct of contacts) {
      const name = ct.full_name || [ct.first_name, ct.last_name].filter(Boolean).join(' ') || '—';
      console.log(`  ${chalk.cyan(String(ct.dm_person_id || '').padEnd(18))} ${name}`);
    }
  }

  printCredits(data.credits);
  console.log();
}

// ============================================================================
// Recorded sales and loans
// ============================================================================

interface PropertyTransaction {
  id: string;
  type: 'sale' | 'transfer' | 'loan';
  recording_date: string | null;
  sale_date: string | null;
  document_type: string | null;
  document_number: string | null;
  price: number | null;
  price_is_estimated: boolean;
  buyers: string[];
  sellers: string[];
  loans: {
    amount: number | null;
    lender: string | null;
    loan_type: string | null;
    due_date: string | null;
    is_open: boolean;
  }[];
}

interface PropertyHistoryResponse {
  data: { dm_property_id: string; transactions: PropertyTransaction[]; total: number };
  credits: { used: number; properties: number; deduplicated: number; licensed: number };
}

export async function propertiesHistory(id: string, options: { json?: boolean }): Promise<void> {
  const spinner = createSpinner('Fetching sales and loans...').start();
  const data = await apiRequest<PropertyHistoryResponse>(
    `/properties/${encodeURIComponent(id)}/transactions`
  );
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader(`Sales and loans of ${id}`);
  const { transactions } = data.data;
  if (transactions.length === 0) {
    console.log('  No recorded sales or loans.');
  }
  for (const entry of transactions) {
    const price =
      entry.type === 'loan'
        ? ''
        : entry.price === null
          ? 'No price recorded'
          : `${formatCurrency(entry.price)}${entry.price_is_estimated ? ' (estimated)' : ''}`;
    const heading = [
      entry.recording_date ?? entry.sale_date ?? 'No date',
      entry.document_type ?? entry.type,
      price,
    ];
    console.log(`  ${chalk.cyan(heading.filter(Boolean).join('  '))}`);
    if (entry.buyers.length > 0) {
      console.log(`    ${entry.type === 'loan' ? 'Borrower' : 'Buyer'}: ${entry.buyers.join(', ')}`);
    }
    if (entry.sellers.length > 0) console.log(`    Seller: ${entry.sellers.join(', ')}`);
    for (const loan of entry.loans) {
      const amount = loan.amount === null ? 'amount not recorded' : formatCurrency(loan.amount);
      const from = loan.lender ? ` from ${loan.lender}` : '';
      const details = [
        loan.loan_type,
        loan.due_date ? `due ${loan.due_date}` : null,
        loan.is_open ? 'still open' : null,
      ].filter(Boolean);
      console.log(
        `    Loan: ${amount}${from}${details.length > 0 ? ` (${details.join(', ')})` : ''}`
      );
    }
  }

  printCredits(data.credits);
  console.log();
}

// ============================================================================
// Batch IDs
// ============================================================================

export async function propertiesIds(options: {
  ids?: string[];
  body?: string;
  file?: string;
  contactAudience?: string;
  json?: boolean;
}): Promise<void> {
  let requestBody: Record<string, unknown>;

  if (options.ids && options.ids.length > 0) {
    requestBody = { ids: options.ids };
    if (options.contactAudience) requestBody.contact_audience = options.contactAudience;
  } else {
    requestBody = await parseRequestBody(options);
  }

  const spinner = createSpinner('Fetching properties...').start();
  const data = await apiRequest<BatchResponse>('/properties/ids', {
    method: 'POST',
    body: requestBody,
  });
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader('Batch Property Lookup');
  printTotals({
    submitted: data.totals.submitted,
    found: data.totals.found,
    not_found: data.totals.not_found,
  });
  if (data.warning) printWarning(data.warning);
  console.log();

  const rows = data.data.map((p) => ({
    id: p.dm_property_id || '',
    found: (p as any).found ? chalk.green('yes') : chalk.dim('no'),
    address: truncate(String(p.full_address || p.address || ''), 35),
    value: formatCurrency(p.estimated_value),
  }));
  printTable(rows, ['id', 'found', 'address', 'value']);

  printCredits(data.credits);
  console.log();
}

// ============================================================================
// Export
// ============================================================================

export async function propertiesExport(
  options: {
    body?: string;
    file?: string;
    json?: boolean;
    requirePhone?: boolean;
    requireEmail?: boolean;
    mobileOnly?: boolean;
    landlineOnly?: boolean;
    scrubDnc?: boolean;
    activePhonesOnly?: boolean;
    contactAudience?: string;
    anchor?: string;
  } & SearchProtocolCliOptions &
    SavedSearchSourceCliOptions &
    ExportColumnCliOptions
): Promise<void> {
  const requestBody = await readCriteriaBody(options);
  applySearchProtocolOptions(requestBody, options, 'properties');
  applySavedSearchSource(requestBody, options);

  if (options.contactAudience) requestBody.contact_audience = options.contactAudience;
  if (options.anchor) requestBody.anchor = options.anchor;
  if (requestBody.contact_audience === undefined) requestBody.contact_audience = 'owners';
  if (requestBody.anchor === undefined) {
    requestBody.anchor = requestBody.contact_audience === 'none' ? 'property' : 'person';
  }

  // Merge CLI contact filter flags into the request body
  if (options.requirePhone) requestBody.require_phone = true;
  if (options.requireEmail) requestBody.require_email = true;
  if (options.mobileOnly) requestBody.mobile_only = true;
  if (options.landlineOnly) requestBody.landline_only = true;
  if (options.scrubDnc) requestBody.scrub_dnc = true;
  if (options.activePhonesOnly) requestBody.active_phones_only = true;
  applyExportColumnOptions(requestBody, options);

  const spinner = createSpinner('Exporting properties (this may take 30-60 seconds)...').start();
  const data = await apiRequest<ExportResponse>('/properties/export', {
    method: 'POST',
    body: requestBody,
  });
  spinner.stop();
  requireSavedSearchUsed(requestBody, data, [
    `An export was made (${data.export_id}) and may have spent credits. It was not made from the saved search.`,
    `See it with: dm exports get ${data.export_id}`,
  ]);

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader('Property Export');
  console.log(`  ${chalk.cyan('Export ID:')}       ${data.export_id}`);
  console.log(`  ${chalk.cyan('Records:')}         ${data.record_count.toLocaleString()}`);
  console.log(`  ${chalk.cyan('Files:')}           ${data.file_count}`);
  console.log(`  ${chalk.cyan('Total size:')}      ${formatBytes(data.total_file_size)}`);
  console.log(`  ${chalk.cyan('Execution time:')}  ${data.execution_time.toFixed(1)}s`);
  console.log();

  console.log(chalk.bold('  Download URLs:'));
  console.log(chalk.dim('  ' + '─'.repeat(60)));
  for (const file of data.download_urls) {
    console.log(`  ${chalk.cyan(file.filename)} ${chalk.dim(`(${formatBytes(file.size)})`)}`);
    console.log(`    ${file.url}`);
  }
  console.log();

  printCredits(data.credits);
  console.log();
}

// ============================================================================
// Owner mailing address (APP-7831)
// ============================================================================

export interface MailingAddressSetOptions {
  body?: string;
  file?: string;
  addressLine1?: string;
  addressLine2?: string;
  city?: string;
  state?: string;
  zip?: string;
  saveUnvalidated?: boolean;
  /** true for --use-for-mail, false for --no-use-for-mail, undefined to keep the setting. */
  useForMail?: boolean;
  dryRun?: boolean;
  json?: boolean;
}

interface OwnerMailingAddress {
  address_line_1: string;
  address_line_2: string | null;
  city: string;
  state: string;
  zip: string;
  zip_plus_4: string | null;
  is_usps_validated: boolean;
  is_preferred_for_mail: boolean;
}

const SAVE_UNVALIDATED_HINT =
  'USPS could not confirm this address. To keep it as entered, run the same Command again with --save-unvalidated.';

const UNAVAILABLE_HINT =
  'The address could not be checked right now. You can try again, or save it as entered by running the same Command again with --save-unvalidated.';

function mailingAddressPath(id: string): string {
  return `/properties/${encodeURIComponent(id)}/owner-mailing-address`;
}

function describeMailingAddressError(
  status: number,
  error: ApiError
): ApiErrorDescription | undefined {
  const details = error.error?.details as
    | { can_save_anyway?: unknown; field?: unknown; detail?: unknown }
    | undefined;
  if ((status !== 422 && status !== 503) || details?.can_save_anyway !== true) return undefined;
  const message = error.error?.message || `Request failed with status ${status}`;
  if (status === 503) return { message, hints: [UNAVAILABLE_HINT] };
  const hints = [
    ...(typeof details.field === 'string' ? [`Could not confirm: ${details.field}`] : []),
    ...(typeof details.detail === 'string' ? [details.detail] : []),
    SAVE_UNVALIDATED_HINT,
  ];
  return { message, hints };
}

/** The use-for-mail 404 says in the API's own words that no address was added; the usual ID hint would mislead. */
function describeNoAddressAdded(status: number, error: ApiError): ApiErrorDescription | undefined {
  if (status !== 404) return undefined;
  return { message: error.error?.message || 'Request failed with status 404' };
}

function mailingAddressFlagFields(options: MailingAddressSetOptions): Record<string, unknown> {
  return {
    ...(options.addressLine1 !== undefined && { address_line_1: options.addressLine1 }),
    ...(options.addressLine2 !== undefined && { address_line_2: options.addressLine2 }),
    ...(options.city !== undefined && { city: options.city }),
    ...(options.state !== undefined && { state: options.state }),
    ...(options.zip !== undefined && { zip: options.zip }),
    ...(options.saveUnvalidated && { save_unvalidated: true }),
    ...(options.useForMail !== undefined && { is_preferred_for_mail: options.useForMail }),
  };
}

async function buildMailingAddressBody(
  options: MailingAddressSetOptions
): Promise<Record<string, unknown>> {
  const fromFlags = mailingAddressFlagFields(options);
  // Flags alone never wait on stdin; --body, -f or piped JSON supply the base the flags then override.
  const hasBase = options.body !== undefined || options.file !== undefined;
  if (!hasBase && Object.keys(fromFlags).length > 0) return fromFlags;
  const base = await parseRequestBody(options);
  return { ...base, ...fromFlags };
}

export async function propertiesMailingAddressSet(
  id: string,
  options: MailingAddressSetOptions
): Promise<void> {
  const body = await buildMailingAddressBody(options);

  if (options.dryRun) {
    console.log(`Would save this owner mailing address for ${id}:`);
    console.log(JSON.stringify(body, null, 2));
    console.log('No changes made (--dry-run).');
    return;
  }

  const spinner = createSpinner('Saving owner mailing address...').start();
  const data = await apiRequest<{ data: OwnerMailingAddress }>(mailingAddressPath(id), {
    method: 'PUT',
    body,
    describeError: describeMailingAddressError,
  });
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }

  const a = data.data;
  const zip = a.zip_plus_4 ? `${a.zip}-${a.zip_plus_4}` : a.zip;
  printHeader(`Owner mailing address for ${id}`);
  console.log(`  ${[a.address_line_1, a.address_line_2].filter(Boolean).join(', ')}`);
  console.log(`  ${a.city}, ${a.state} ${zip}`);
  console.log(chalk.dim(`  ${a.is_usps_validated ? 'Confirmed with USPS' : 'Saved as entered, not confirmed with USPS'}`));
  console.log(chalk.dim(`  ${a.is_preferred_for_mail ? 'Mail and exports use this address' : 'Saved, but mail and exports do not use it'}`));
  console.log();
}

export async function propertiesMailingAddressRemove(
  id: string,
  options: { dryRun?: boolean; json?: boolean }
): Promise<void> {
  if (options.dryRun) {
    console.log(`Would remove your team's owner mailing address for ${id}.`);
    console.log('No changes made (--dry-run).');
    return;
  }

  const spinner = createSpinner('Removing owner mailing address...').start();
  const data = await apiRequest<{ data: { dm_property_id: string; deleted: boolean } }>(
    mailingAddressPath(id),
    { method: 'DELETE' }
  );
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }
  if (!data.data.deleted) {
    console.log(`${data.data.dm_property_id} had no added mailing address to remove.`);
    console.log();
    return;
  }
  console.log(chalk.green(`✓ Removed the owner mailing address for ${data.data.dm_property_id}`));
  console.log();
}

export async function propertiesMailingAddressUseForMail(
  id: string,
  setting: string,
  options: { dryRun?: boolean; json?: boolean }
): Promise<void> {
  if (setting !== 'on' && setting !== 'off') {
    console.error(chalk.red(`Error: Say on or off, not "${setting}".`));
    console.error(chalk.dim('Usage: dm properties mailing-address use-for-mail <property_id> on|off'));
    process.exit(1);
  }
  const body = { is_preferred_for_mail: setting === 'on' };

  if (options.dryRun) {
    console.log(`Would switch the owner mailing address for ${id} ${setting} for mail and exports:`);
    console.log(JSON.stringify(body, null, 2));
    console.log('No changes made (--dry-run).');
    return;
  }

  const spinner = createSpinner('Updating owner mailing address...').start();
  const data = await apiRequest<{ data: OwnerMailingAddress }>(mailingAddressPath(id), {
    method: 'PATCH',
    body,
    describeError: describeNoAddressAdded,
  });
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }
  console.log(
    chalk.green(
      data.data.is_preferred_for_mail
        ? `✓ Mail and exports use this address for ${id}`
        : `✓ Mail and exports no longer use this address for ${id}`
    )
  );
  console.log();
}

// ============================================================================
// Helpers
// ============================================================================

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  return `${value.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function formatVal(val: unknown): string {
  if (val === null || val === undefined) return chalk.dim('—');
  if (typeof val === 'boolean') return val ? 'yes' : 'no';
  if (typeof val === 'number') return val.toLocaleString();
  if (Array.isArray(val)) return `[${val.length} items]`;
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}
