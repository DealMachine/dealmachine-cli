/**
 * Requests that can spend data credits quote first, for Custom Query and company Commands.
 */
import chalk from 'chalk';
import { apiRequest } from './client.js';
import { applyCreditSafety, type CreditSafetyOptions } from './creditSafety.js';
import { printJson } from './output.js';

/** Stop on input the Command cannot send, in plain words and with no stack trace. */
export function stopWith(message: string): never {
  console.error(chalk.red(`Error: ${message}`));
  process.exit(1);
}

/** Endpoints that quote before they spend, at a terminal as well as in a script. */
const QUOTES_FIRST = new Set([
  '/query',
  '/query/sql',
  '/companies/search',
  '/companies/enrich',
  '/companies/export',
]);

/**
 * Endpoints whose real run starts an export even when it costs nothing (a file, an entry in the
 * workspace's exports, the one-export-at-a-time lock), so a free quote is never run for them.
 */
const NEVER_RUN_FREE_QUOTE = new Set(['/companies/export']);

/**
 * Send a metered request with credit safety: a scripted call is turned into
 * an estimate first. A zero estimate (a count, a summary) has nothing to
 * authorize, so it runs for real straight away instead of stopping on a
 * quote that carries no rows.
 */
export async function sendWithCreditSafety(
  path: string,
  body: Record<string, unknown>,
  options: CreditSafetyOptions,
  estimate: boolean
) {
  let safety = estimate ? applyCreditSafety(body, options) : undefined;
  // A query or a company request quotes first wherever it runs: typed at a terminal too, it
  // spends nothing until --yes. A free count still runs straight away below. Other metered Commands keep the
  // CLI's shared rule.
  if (QUOTES_FIRST.has(path) && !options.yes && body.estimate_cost !== true) {
    body.estimate_cost = true;
    safety = { isEstimate: true, wasAutomaticallyEstimated: true };
  }
  let result = (await apiRequest(path, { method: 'POST', body })) as {
    credits?: { estimated?: number };
  };
  if (
    safety?.wasAutomaticallyEstimated &&
    result?.credits?.estimated === 0 &&
    !NEVER_RUN_FREE_QUOTE.has(path)
  ) {
    result = await apiRequest(path, { method: 'POST', body: { ...body, estimate_cost: false } });
    printJson(result);
    return;
  }
  printJson(result);
  if (safety?.wasAutomaticallyEstimated) {
    console.error(
      'No credits spent. Review credits.estimated. Rerun with --yes when the credit spend is authorized.'
    );
  }
}

/**
 * Read company records that spend credits. The first call always asks for the quote; only --yes
 * reads the records.
 */
export async function readWithQuoteFirst(
  path: string,
  query: Record<string, string | undefined>,
  options: CreditSafetyOptions
) {
  const quoteOnly = options.estimateCost === true || !options.yes;
  printJson(
    await apiRequest(path, { query: { ...query, estimate_cost: quoteOnly ? 'true' : undefined } })
  );
  if (quoteOnly && !options.estimateCost) {
    console.error(
      'No credits spent. Review credits.estimated. Rerun with --yes when the credit spend is authorized.'
    );
  }
}
