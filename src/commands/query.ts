/**
 * Custom Query Commands: read the reference, check a query and run it (APP-29686).
 */
import { readFileSync } from 'node:fs';
import type { Command } from 'commander';
import { apiRequest } from '../lib/client.js';
import type { CreditSafetyOptions } from '../lib/creditSafety.js';
import { parseRequestBody, printJson } from '../lib/output.js';
import { sendWithCreditSafety, stopWith } from '../lib/quoteFirst.js';

type ReasonOption = { accessReason?: string };
type BodyOptions = CreditSafetyOptions & ReasonOption & { body?: string; file?: string };
type TextOptions = CreditSafetyOptions & ReasonOption & { file?: string };

const ACCESS_REASON_FLAG = '--access-reason <text>';
const ACCESS_REASON_HELP =
  'What you want Custom Query for, sent to the DealMachine team when your plan does not have it';

/** Query-language text from the argument, a file (`-` for stdin), or piped stdin. */
export async function readQueryText(text: string | undefined, options: { file?: string }) {
  if (text?.trim()) return text.trim();
  if (options.file) {
    const source = options.file === '-' ? '/dev/stdin' : options.file;
    return readFileSync(source, 'utf8').trim();
  }
  if (!process.stdin.isTTY) {
    const chunks: Buffer[] = [];
    for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
    const piped = Buffer.concat(chunks).toString('utf8').trim();
    if (piped) return piped;
  }
  stopWith(
    'No query text. Pass it as an argument, with -f query.sql, or pipe it on stdin. Run `dm query reference` for the grammar.'
  );
}

/** Run or validate query-language text with the same credit safety as JSON queries. */
export async function runQueryText(
  path: '/query/sql' | '/query/sql/validate',
  text: string | undefined,
  options: TextOptions
) {
  const body: Record<string, unknown> = { query: await readQueryText(text, options) };
  if (options.accessReason) body.access_reason = options.accessReason;
  await sendWithCreditSafety(path, body, options, path === '/query/sql');
}

export function registerQueryCommands(program: Command) {
  const query = program
    .command('query')
    .description('Answer data questions across properties, people and companies with one query')
    .addHelpText(
      'after',
      `
Use a query for a count, a breakdown by place, a ranking, or a question that joins properties,
people and companies. Counts and breakdowns spend no data credits. Rows of records cost one
data credit for each property, person or company delivered, and are quoted until you add --yes.
Running a query needs a plan with custom agent access, and no standard plan includes it today.
To ask for it, book a call with sales: https://book.dealmachine.com/sales/call
reference, schema and validate work without it.

Examples:
  dm query reference --search "acres"
  dm query reference --field property_type
  dm query sql "SELECT county, COUNT(*) AS properties FROM properties WITHIN STATE TX WHERE lot_size_acres >= 50 GROUP BY county ORDER BY properties DESC LIMIT 25" --json
  dm agents skill custom-query                       How to write a query that is right`
    );
  query
    .command('schema')
    .description('Discover aliases, relationships, limits, and billing rules (free)')
    .option('--json', 'Output as JSON')
    .option('--dataset <dataset>', 'properties, people, or companies')
    .option('--search <text>', 'Find aliases by name')
    .option('--page <number>', 'Catalog page')
    .option('--per-page <number>', 'Fields per page (max 100)')
    .action(async (options) =>
      printJson(
        await apiRequest('/query/schema', {
          query: {
            dataset: options.dataset,
            search: options.search,
            page: options.page,
            per_page: options.perPage,
          },
        })
      )
    );
  query
    .command('run')
    .description('Run a bounded JSON query. Needs a plan with custom agent access. Scripted calls default to cost estimates.')
    .option('--body <json>', 'Structured query JSON')
    .option('-f, --file <path>', 'Read query JSON from a file or - for stdin')
    .option('--estimate-cost', 'Estimate credits without returning records')
    .option('--yes', 'Execute the authorized query, including any data credits')
    .option('--json', 'Output as JSON')
    .option(ACCESS_REASON_FLAG, ACCESS_REASON_HELP)
    .action(async (options: BodyOptions) => {
      const body = await parseRequestBody(options);
      if (options.accessReason) body.access_reason = options.accessReason;
      await sendWithCreditSafety('/query', body, options, true);
    });
  query
    .command('sql [text]')
    .description(
      'Run query-language text (SELECT ... FROM properties|people|companies [WITHIN ...] ...). Needs a plan with custom agent access. Records are quoted until --yes.'
    )
    .option('-f, --file <path>', 'Read the query text from a file or - for stdin')
    .option('--estimate-cost', 'Estimate credits without returning records')
    .option('--yes', 'Execute the authorized query, including any data credits')
    .option('--json', 'Output as JSON')
    .option(ACCESS_REASON_FLAG, ACCESS_REASON_HELP)
    .addHelpText(
      'after',
      '\nExample: dm query sql "SELECT zip, COUNT(*) AS homes FROM properties WITHIN COUNTY 48453 WHERE is_vacant_home = true GROUP BY zip ORDER BY homes DESC LIMIT 25" --json'
    )
    .action((text: string | undefined, options) => runQueryText('/query/sql', text, options));
  query
    .command('validate [text]')
    .description('Check query-language text against the catalog without running it (free)')
    .option('-f, --file <path>', 'Read the query text from a file or - for stdin')
    .option('--json', 'Output as JSON')
    .action((text: string | undefined, options) => runQueryText('/query/sql/validate', text, options));
  query
    .command('reference')
    .description('Print the query language grammar, rules, examples, and field catalog (free)')
    .option('--dataset <dataset>', 'Only list fields of properties, people, or companies')
    .option('--search <text>', 'Only list fields whose name, title, or values contain this text')
    .option('--field <alias>', 'List every value of one fixed-list field, such as property_type')
    .option('--value-search <text>', 'With --field: only values matching this text')
    .option('--json', 'Output as JSON')
    .action(async (options) => {
      const result = await apiRequest('/query/sql/reference', {
        query: {
          dataset: options.dataset,
          search: options.search,
          field: options.field,
          value_search: options.valueSearch,
        },
      });
      if (options.json) return printJson(result);
      const data = (result as { data?: Record<string, any> }).data ?? {};
      // --field is a lookup: print the values, not the whole grammar again.
      if (data.values) {
        console.log(`${data.values.field}${data.values.title ? ` (${data.values.title})` : ''}: ${data.values.labels.length} of ${data.values.total} values`);
        for (const label of data.values.labels) console.log(`  '${String(label).replace(/'/g, "''")}'`);
        console.log('');
        console.log(data.values.usage);
        return;
      }
      console.log(data.language ?? '');
      console.log('');
      console.log(`JOINS: ${(data.joins ?? []).map((join: any) => `${join.from} -> ${join.to} [${join.relationships.join(', ')}]`).join('; ')}`);
      console.log('');
      console.log(data.catalog ?? '');
    });
}
