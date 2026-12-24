/**
 * People commands — search, get, ids, count, export
 */

import chalk from 'chalk';

import { apiRequest } from '../lib/client.js';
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
  totals: { people: number; properties: number } & FewerThan;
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
  totals: { people: number; properties: number } & FewerThan;
  pagination: SearchResponse['pagination'];
  estimated_credits: {
    this_page: number;
    total_all_pages: number;
    breakdown: {
      people: number;
      properties: number;
      already_accessed: number;
      note: string;
    };
  };
}

type SearchApiResponse = SearchResponse | SearchEstimateResponse;

interface CountResponse extends FewerThan {
  total_people: number;
  total_properties: number;
  total_results: number;
}

interface GetPersonResponse {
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
  credits: { used: number; people: number };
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

export async function peopleSearch(
  options: {
    body?: string;
    file?: string;
    json?: boolean;
  } & SearchProtocolCliOptions &
    SavedSearchSourceCliOptions &
    CreditSafetyOptions
): Promise<void> {
  const requestBody = await readCriteriaBody(options);
  applySearchProtocolOptions(requestBody, options, 'people');
  applySavedSearchSource(requestBody, options);
  const creditSafety = applyCreditSafety(requestBody, options);

  const spinner = createSpinner(
    creditSafety.isEstimate ? 'Estimating people search...' : 'Searching people...'
  ).start();
  const data = await apiRequest<SearchApiResponse>('/people/search', {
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
      printAutomaticEstimateNotice('the same people search');
    }
    return;
  }

  if (isSearchEstimateResponse(data)) {
    printSearchEstimate(data);
    if (creditSafety.wasAutomaticallyEstimated) {
      printAutomaticEstimateNotice('the same people search');
    }
    return;
  }

  printHeader('People Search Results');
  printTotals({ ...data.totals });
  if (data.warning) printWarning(data.warning);
  console.log();

  if (data.data.length > 0) {
    const rows = data.data.map((p) => ({
      id: p.dm_person_id || '',
      name: truncate(String(p.full_name || ''), 25),
      phones: Array.isArray(p.phones) ? String(p.phones.length) : '—',
      emails: Array.isArray(p.emails) ? String(p.emails.length) : '—',
    }));
    printTable(rows, ['id', 'name', 'phones', 'emails']);
  }

  printPagination(data.pagination, resultsFewerThan(data.totals));
  printCredits(data.credits);
  console.log();
}

function isSearchEstimateResponse(data: SearchApiResponse): data is SearchEstimateResponse {
  return 'estimated_credits' in data;
}

function printSearchEstimate(data: SearchEstimateResponse): void {
  printHeader('People Search Estimate');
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

export async function peopleCount(
  options: {
    body?: string;
    file?: string;
    json?: boolean;
  } & SearchProtocolCliOptions &
    SavedSearchSourceCliOptions
): Promise<void> {
  const requestBody = await readCriteriaBody(options);
  applySearchProtocolOptions(requestBody, options, 'people');
  applySavedSearchSource(requestBody, options);

  const spinner = createSpinner('Counting people...').start();
  const data = await apiRequest<CountResponse>('/people/search/count', {
    method: 'POST',
    body: requestBody,
  });
  spinner.stop();
  requireSavedSearchUsed(requestBody, data);

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader('People Count');
  console.log(`  ${chalk.cyan('People:')}      ${countWords(data.total_people, data.people_fewer_than)}`);
  console.log(`  ${chalk.cyan('Properties:')}  ${countWords(data.total_properties, data.properties_fewer_than)}`);
  console.log(`  ${chalk.cyan('Total:')}       ${countWords(data.total_results, resultsFewerThan(data))}`);
  console.log();
}

// ============================================================================
// Get by ID
// ============================================================================

export async function peopleGet(
  id: string,
  options: { includeProperties?: boolean; propertyLimit?: string; fields?: string; json?: boolean }
): Promise<void> {
  const query: Record<string, string> = {};
  if (options.includeProperties) query.include_properties = 'true';
  if (options.propertyLimit) query.property_limit = options.propertyLimit;
  if (options.fields) query.fields = options.fields;

  const spinner = createSpinner('Fetching person...').start();
  const data = await apiRequest<GetPersonResponse>(`/people/${id}`, { query });
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader(`Person ${id}`);
  const p = data.data;

  for (const [key, val] of Object.entries(p)) {
    if (key === 'properties' || key === 'phones' || key === 'emails') continue;
    console.log(`  ${chalk.cyan(key.padEnd(25))} ${formatVal(val)}`);
  }

  // Show phones
  const phones = p.phones as Record<string, unknown>[] | undefined;
  if (phones && phones.length > 0) {
    console.log();
    console.log(chalk.bold(`  Phones (${phones.length})`));
    for (const ph of phones) {
      console.log(
        `    ${ph.number || ph.phone || '—'}${ph.type ? chalk.dim(` (${ph.type})`) : ''}`
      );
    }
  }

  // Show emails
  const emails = p.emails as Record<string, unknown>[] | undefined;
  if (emails && emails.length > 0) {
    console.log();
    console.log(chalk.bold(`  Emails (${emails.length})`));
    for (const em of emails) {
      console.log(`    ${em.address || em.email || '—'}`);
    }
  }

  // Show properties
  const properties = p.properties as Record<string, unknown>[] | undefined;
  if (properties && properties.length > 0) {
    console.log();
    console.log(chalk.bold(`  Properties (${properties.length})`));
    console.log(chalk.dim('  ' + '─'.repeat(48)));
    for (const prop of properties) {
      const addr = prop.full_address || prop.address || '—';
      console.log(`  ${chalk.cyan(String(prop.dm_property_id || '').padEnd(18))} ${addr}`);
    }
  }

  printCredits(data.credits);
  console.log();
}

// ============================================================================
// Batch IDs
// ============================================================================

export async function peopleIds(options: {
  ids?: string[];
  body?: string;
  file?: string;
  includeProperties?: boolean;
  propertyLimit?: string;
  fields?: string;
  json?: boolean;
}): Promise<void> {
  let requestBody: Record<string, unknown>;

  if (options.ids && options.ids.length > 0) {
    requestBody = { ids: options.ids };
    if (options.includeProperties) requestBody.include_properties = true;
  } else {
    requestBody = await parseRequestBody(options);
  }
  if (options.includeProperties) requestBody.include_properties = true;
  if (options.propertyLimit) requestBody.property_limit = parseInt(options.propertyLimit, 10);
  if (options.fields) {
    requestBody.fields = options.fields
      .split(',')
      .map((field) => field.trim())
      .filter(Boolean);
  }

  const spinner = createSpinner('Fetching people...').start();
  const data = await apiRequest<BatchResponse>('/people/ids', {
    method: 'POST',
    body: requestBody,
  });
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader('Batch People Lookup');
  printTotals({
    submitted: data.totals.submitted,
    found: data.totals.found,
    not_found: data.totals.not_found,
  });
  if (data.warning) printWarning(data.warning);
  console.log();

  const rows = data.data.map((p) => ({
    id: p.dm_person_id || '',
    found: (p as any).found ? chalk.green('yes') : chalk.dim('no'),
    name: truncate(String(p.full_name || ''), 25),
  }));
  printTable(rows, ['id', 'found', 'name']);

  printCredits(data.credits);
  console.log();
}

// ============================================================================
// Export
// ============================================================================

export async function peopleExport(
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
  } & SearchProtocolCliOptions &
    SavedSearchSourceCliOptions &
    ExportColumnCliOptions
): Promise<void> {
  const requestBody = await readCriteriaBody(options);
  applySearchProtocolOptions(requestBody, options, 'people');
  applySavedSearchSource(requestBody, options);

  // Merge CLI contact filter flags into the request body
  if (options.requirePhone) requestBody.require_phone = true;
  if (options.requireEmail) requestBody.require_email = true;
  if (options.mobileOnly) requestBody.mobile_only = true;
  if (options.landlineOnly) requestBody.landline_only = true;
  if (options.scrubDnc) requestBody.scrub_dnc = true;
  if (options.activePhonesOnly) requestBody.active_phones_only = true;
  applyExportColumnOptions(requestBody, options);

  const spinner = createSpinner('Exporting people (this may take 30-60 seconds)...').start();
  const data = await apiRequest<ExportResponse>('/people/export', {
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

  printHeader('People Export');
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
