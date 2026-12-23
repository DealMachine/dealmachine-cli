/**
 * Company Commands: search, look up, contacts and export (APP-29686).
 */
import type { Command } from 'commander';
import { apiRequest } from '../lib/client.js';
import type { CreditSafetyOptions } from '../lib/creditSafety.js';
import { parseRequestBody, printJson } from '../lib/output.js';
import { sendWithCreditSafety, stopWith } from '../lib/quoteFirst.js';

type BodyOptions = CreditSafetyOptions & { body?: string; file?: string };

function commaList(value: unknown): string[] | undefined {
  if (typeof value !== 'string') return undefined;
  const items = value.split(',').map((item) => item.trim()).filter(Boolean);
  return items.length ? items : undefined;
}

export async function companySearchBody(
  options: BodyOptions & Record<string, unknown>
): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> =
    options.body || options.file ? await parseRequestBody(options) : {};
  const set = (key: string, value: unknown) => {
    if (value !== undefined) body[key] = value;
  };
  set('query', options.query);
  set('result_mode', options.mode);
  set('location_match_mode', options.locationMatchMode);
  if (options.countOnly) body.count_only = true;
  set('local_categories', commaList(options.localCategory));
  set('industry_categories', commaList(options.industry));
  set('industry_subcategories', commaList(options.subcategory));
  set('brand', options.brand);
  set('website_platforms', commaList(options.websitePlatform));
  set('keywords', commaList(options.keyword));
  set('exclude_keywords', commaList(options.excludeKeyword));
  set('software', commaList(options.software));
  set('exclude_software', commaList(options.excludeSoftware));
  set('domains', commaList(options.domain));
  set('exclude_domains', commaList(options.excludeDomain));
  set('incorporation_after', options.incorporationAfter);
  set('incorporation_before', options.incorporationBefore);
  if (options.hasWebsite) body.has_website = true;
  if (options.hasPhone) body.has_phone = true;
  if (options.hasEmail) body.has_email = true;
  if (options.hasSocial) body.has_social = true;
  if (options.hasPhysicalLocation) body.has_physical_location = true;
  if (options.hasOfficers) body.has_officers = true;
  if (options.activeOnly) body.active_only = true;
  if (options.hasBuildingMatch) body.has_building_match = true;
  if (options.minLocations !== undefined) body.min_locations = Number(options.minLocations);
  if (options.maxLocations !== undefined) body.max_locations = Number(options.maxLocations);
  if (options.page !== undefined) body.page = Number(options.page);
  if (options.perPage !== undefined) body.per_page = Number(options.perPage);
  if (!body.location) {
    if (options.zip) {
      body.location = { type: 'zip_code', code: String(options.zip) };
    } else if (options.city && options.state) {
      body.location = {
        type: 'city',
        code: String(options.state).toUpperCase(),
        city: String(options.city),
      };
    } else if (options.state) {
      body.location = { type: 'state', code: String(options.state).toUpperCase() };
    }
  }
  return body;
}

export async function companyEnrichBody(
  options: BodyOptions & Record<string, unknown>
): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> =
    options.body || options.file ? await parseRequestBody(options) : {};
  const set = (key: string, value: unknown) => {
    if (value !== undefined) body[key] = value;
  };
  set('domain', options.domain);
  set('website', options.website);
  set('social_url', options.socialUrl);
  set('phone', options.phone);
  set('name', options.name);
  set('city', options.city);
  set('state', options.state);
  set('zip', options.zip);
  if (options.locations === false) body.include_locations = false;
  if (options.locationLimit !== undefined) body.location_limit = Number(options.locationLimit);
  if (options.includeContacts) body.include_contacts = true;
  set('contacts_group', options.contactsGroup);
  if (options.contactsLimit !== undefined) body.contacts_limit = Number(options.contactsLimit);
  if (!body.domain && !body.website && !body.social_url && !body.phone && !body.name) {
    stopWith('Provide at least one of --domain, --website, --social-url, --phone, or --name.');
  }
  return body;
}

/**
 * The body of `dm companies export`: flags over any --body or --file JSON,
 * with exactly one source, a saved company search or company lists.
 */
export async function companyExportBody(
  options: BodyOptions & Record<string, unknown>
): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> =
    options.body || options.file ? await parseRequestBody(options) : {};
  const set = (key: string, value: unknown) => {
    if (value !== undefined) body[key] = value;
  };
  set('saved_search_id', options.savedSearch);
  set('list_ids', commaList(options.lists));
  set('audience', options.audience);
  set('format', options.format);
  set('fields', commaList(options.fields));
  if (options.requirePhone) body.require_phone = true;
  if (options.requireEmail) body.require_email = true;
  if (options.scrubDnc) body.scrub_dnc = true;
  set('phone_type', options.phoneType);
  if (options.limit !== undefined) {
    const limit = Number(options.limit);
    if (!Number.isInteger(limit) || limit < 1) stopWith('--limit must be a whole number above 0.');
    body.limit = limit;
  }
  set('name', options.name);
  const sources = Number(body.saved_search_id !== undefined) + Number(body.list_ids !== undefined);
  if (sources !== 1) stopWith('Give exactly one of --saved-search or --lists.');
  return body;
}

export function registerCompanyCommands(program: Command) {
  const companies = program
    .command('companies')
    .description('Search companies, look one up, and list the people who work there')
    .addHelpText(
      'after',
      `
A count and the filters are free. A company, a contact and an owned property each cost one data
credit, once in a billing cycle. Needs the current data engine: "dm account --json" says so under
features.companies.

Examples:
  dm companies search --local-category roofing_contractor --state TX --city Austin --count-only
  dm companies search --query "acme homes" --state TX --estimate-cost --json
  dm companies enrich --domain example.com --estimate-cost --json
  dm companies contacts co_123 --group decision_makers --has-phone --estimate-cost --json`
    );
  companies
    .command('filters')
    .description('List available company filters (local categories, digital presence, scale, firmographics) (free)')
    .option('--search <text>', 'Fuzzy search across filter names and options')
    .option('--group-id <id>', 'Filter by group id')
    .option('--page <n>', 'Page number')
    .option('--per-page <n>', 'Results per page')
    .option('--json', 'Output as JSON')
    .action(async (options) => {
      printJson(
        await apiRequest('/companies/filters', {
          query: {
            search: options.search,
            group_id: options.groupId,
            page: options.page,
            per_page: options.perPage,
          },
        })
      );
    });
  companies
    .command('fields')
    .description('List available company fields (free)')
    .option('--search <text>', 'Fuzzy search across field names and descriptions')
    .option('--group-id <id>', 'Filter by group id')
    .option('--page <n>', 'Page number')
    .option('--per-page <n>', 'Results per page')
    .option('--json', 'Output as JSON')
    .action(async (options) => {
      printJson(
        await apiRequest('/companies/fields', {
          query: {
            search: options.search,
            group_id: options.groupId,
            page: options.page,
            per_page: options.perPage,
          },
        })
      );
    });
  companies
    .command('search')
    .description(
      'Search companies (brands) or physical storefronts by local category, location, digital/contact presence, scale, or investor activity. Scripted calls default to estimates unless --count-only.'
    )
    .option('--query <text>', 'Name, brand, or keyword query')
    .option('--local-category <slugs>', 'Comma-separated local business categories (e.g. hair_salon,coffee_shop)')
    .option('--industry <names>', 'Comma-separated industry categories')
    .option('--subcategory <names>', 'Comma-separated industry subcategories')
    .option('--brand <name>', 'Brand or chain name')
    .option('--state <code>', 'Two-letter state code')
    .option('--city <name>', 'City name (pair with --state)')
    .option('--zip <zip>', 'Five-digit ZIP code')
    .option('--location-match-mode <mode>', 'operating_or_hq (default), operating_only, or hq_only')
    .option('--mode <mode>', 'companies (default) or locations (individual storefronts)')
    .option('--count-only', 'Return only the matching count (free)')
    .option('--has-website', 'Only companies with a website')
    .option('--has-phone', 'Only companies with a business phone')
    .option('--has-email', 'Only companies with a business email')
    .option('--has-social', 'Only companies with a social profile')
    .option('--has-physical-location', 'Only companies with a physical storefront')
    .option('--has-officers', 'Only companies with listed registry officers')
    .option('--active-only', 'Only active companies')
    .option('--has-building-match', 'Only companies matched to a commercial building parcel')
    .option('--min-locations <n>', 'Minimum open physical locations')
    .option('--max-locations <n>', 'Maximum open physical locations')
    .option('--website-platform <names>', 'Comma-separated website platforms (e.g. WordPress,Shopify)')
    .option('--keyword <words>', "Comma-separated words or phrases on the company's website (e.g. botox,dental implants)")
    .option('--exclude-keyword <words>', 'Comma-separated website words or phrases to leave out')
    .option('--software <names>', "Comma-separated software the company's website uses (e.g. Toast,ServiceTitan)")
    .option('--exclude-software <names>', 'Comma-separated software to leave out')
    .option('--domain <domains>', 'Comma-separated website domains to include')
    .option('--exclude-domain <domains>', 'Comma-separated website domains to exclude')
    .option('--incorporation-after <date>', 'Minimum incorporation date (YYYY-MM-DD)')
    .option('--incorporation-before <date>', 'Maximum incorporation date (YYYY-MM-DD)')
    .option('--page <n>', 'Page number')
    .option('--per-page <n>', 'Results per page (max 50)')
    .option('--body <json>', 'Full search JSON')
    .option('-f, --file <path>', 'Read search JSON from file or stdin')
    .option('--estimate-cost', 'Estimate credits without returning companies')
    .option('--yes', 'Execute the authorized company search')
    .option('--json', 'Output as JSON')
    .action(async (options) => {
      const body = await companySearchBody(options);
      if (body.count_only === true) {
        printJson(await apiRequest('/companies/search', { method: 'POST', body }));
        return;
      }
      await sendWithCreditSafety('/companies/search', body, options, true);
    });
  companies
    .command('enrich')
    .description(
      'Enrich a company by website domain, URL, social profile, phone, or name + location. Misses are free.'
    )
    .option('--domain <domain>', 'Company domain (e.g. glowsalonsf.com)')
    .option('--website <url>', 'Website URL')
    .option('--social-url <url>', 'LinkedIn, Facebook, Instagram, or X URL')
    .option('--phone <phone>', 'Business phone number')
    .option('--name <name>', 'Company name')
    .option('--city <city>', 'City name')
    .option('--state <code>', 'Two-letter state code')
    .option('--zip <zip>', 'Five-digit ZIP code')
    .option('--no-locations', 'Skip matched physical locations')
    .option('--location-limit <n>', 'Locations to include (default 10, max 25)')
    .option('--include-contacts', 'Also return leadership contacts (1 people credit each)')
    .option('--contacts-group <group>', 'all, owners, decision_makers, leadership (default), employees, registry')
    .option('--contacts-limit <n>', 'Contacts to include (default 10, max 25)')
    .option('--body <json>', 'Full enrich JSON')
    .option('-f, --file <path>', 'Read enrich JSON from file or stdin')
    .option('--estimate-cost', 'Quote without returning records')
    .option('--yes', 'Execute the authorized enrichment')
    .option('--json', 'Output as JSON')
    .action(async (options) => {
      const body = await companyEnrichBody(options);
      await sendWithCreditSafety('/companies/enrich', body, options, true);
    });
  companies
    .command('contacts <id>')
    .description(
      'List merged decision makers, owners, officers, and work-email contacts for a company'
    )
    .option('--group <group>', 'all (default), owners, decision_makers, leadership, employees, registry')
    .option('--title <text>', 'Filter by title keyword (e.g. CEO, Founder)')
    .option('--query <text>', 'Filter by name or title keyword')
    .option('--department <name>', 'Filter by department')
    .option('--seniority <level>', 'Filter by seniority')
    .option('--job-function <fn>', 'Filter by job function')
    .option('--has-phone', 'Only contacts with a phone number')
    .option('--has-email', 'Only contacts with an email address')
    .option('--has-work-email', 'Only contacts with a work email')
    .option('--sort <order>', 'rank (default), name, or contacts')
    .option('--limit <n>', 'Contacts per page (default 25, max 50)')
    .option('--offset <n>', 'Page offset')
    .option('--estimate-cost', 'Quote contacts and credits without delivering records')
    .option('--json', 'Output as JSON')
    .action(async (id: string, options) => {
      if (!/^co_[1-9]\d*$/.test(id)) stopWith('Expected a company ID such as co_123.');
      printJson(
        await apiRequest(`/companies/${id}/contacts`, {
          query: {
            group: options.group,
            title: options.title,
            query: options.query,
            department: options.department,
            seniority: options.seniority,
            job_function: options.jobFunction,
            has_phone: options.hasPhone ? 'true' : undefined,
            has_email: options.hasEmail ? 'true' : undefined,
            has_work_email: options.hasWorkEmail ? 'true' : undefined,
            sort: options.sort,
            limit: options.limit,
            offset: options.offset,
            estimate_cost: options.estimateCost ? 'true' : undefined,
          },
        })
      );
    });
  companies
    .command('saved-searches')
    .description('List saved company searches, to export with `dm companies export --saved-search <id>`')
    .option('--search <text>', 'Filter by name')
    .option('--page <n>', 'Page number')
    .option('--per-page <n>', 'Results per page')
    .option('--json', 'Output as JSON')
    .action(async (options) => {
      printJson(
        await apiRequest('/saved-searches', {
          query: { kind: 'companies', search: options.search, page: options.page, per_page: options.perPage },
        })
      );
    });
  companies
    .command('export')
    .description(
      'Export people from a saved company search or company lists, with the app\'s choices. Scripted calls are quoted until --yes.'
    )
    .option('--saved-search <id>', 'Saved company search id (see `dm companies saved-searches`)')
    .option('--lists <ids>', 'Comma-separated company list ids (up to 20), instead of --saved-search')
    .option('--audience <who>', 'all, owners, leaders, employees, or agents (default all)')
    .option('--format <rows>', 'company, person, phone, or email: one row per each (default person)')
    .option('--fields <ids>', 'Comma-separated column ids (default: the app\'s default columns)')
    .option('--require-phone', 'Only people with a phone number')
    .option('--require-email', 'Only people with an email address')
    .option('--scrub-dnc', 'Leave out Do Not Call phone numbers')
    .option('--phone-type <type>', 'all, mobile, or landline (default all)')
    .option('--limit <n>', 'Most records to export')
    .option('--name <name>', 'Export name (default: the saved search name)')
    .option('--body <json>', 'Full request JSON instead of flags')
    .option('-f, --file <path>', 'Read request JSON from file or stdin')
    .option('--estimate-cost', 'Quote contacts and credits without exporting')
    .option('--yes', 'Start the authorized export')
    .option('--json', 'Output as JSON')
    .action(async (options) => {
      const body = await companyExportBody(options);
      await sendWithCreditSafety('/companies/export', body, options, true);
    });
  companies
    .command('get <id>')
    .description('Retrieve a company profile with locations, socials, digital presence, and optional metered people or owned properties')
    .option('--no-locations', 'Skip matched physical locations')
    .option('--location-limit <n>', 'Locations per page (default 10, max 25)')
    .option('--location-offset <n>', 'Locations page offset')
    .option('--include-people', 'Include related people (default off)')
    .option('--include-properties', 'Include owned properties (default off)')
    .option('--people-limit <n>', 'People per page (default 10, max 25)')
    .option('--property-limit <n>', 'Properties per page (default 10, max 25)')
    .option('--people-offset <n>', 'People page offset')
    .option('--property-offset <n>', 'Property page offset')
    .option('--people-group <group>', 'Filter people by group (owners, decision_makers, leadership, employees)')
    .option('--people-title <text>', 'Filter people by title keyword')
    .option('--people-department <name>', 'Filter people by department')
    .option('--people-seniority <level>', 'Filter people by seniority')
    .option('--people-has-phone', 'Only people with a phone')
    .option('--people-has-email', 'Only people with an email')
    .option('--people-has-work-email', 'Only people with a work email')
    .option('--estimate-cost', 'Quote the company and related page without delivering records')
    .option('--json', 'Output as JSON')
    .action(async (id: string, options) => {
      if (!/^co_[1-9]\d*$/.test(id)) stopWith('Expected a company ID such as co_123.');
      printJson(
        await apiRequest(`/companies/${id}`, {
          query: {
            include_locations: options.locations === false ? 'false' : undefined,
            location_limit: options.locationLimit,
            location_offset: options.locationOffset,
            include_people: options.includePeople ? 'true' : undefined,
            include_properties: options.includeProperties ? 'true' : undefined,
            people_limit: options.peopleLimit,
            property_limit: options.propertyLimit,
            people_offset: options.peopleOffset,
            property_offset: options.propertyOffset,
            people_group: options.peopleGroup,
            people_title: options.peopleTitle,
            people_department: options.peopleDepartment,
            people_seniority: options.peopleSeniority,
            people_has_phone: options.peopleHasPhone ? 'true' : undefined,
            people_has_email: options.peopleHasEmail ? 'true' : undefined,
            people_has_work_email: options.peopleHasWorkEmail ? 'true' : undefined,
            estimate_cost: options.estimateCost ? 'true' : undefined,
          },
        })
      );
    });
}
