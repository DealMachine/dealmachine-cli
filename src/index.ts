#!/usr/bin/env node

import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Command } from 'commander';
import { addExportColumnOptions } from './lib/exportColumnOptions.js';
import { CLI_VERSION } from './version.js';
import { login } from './commands/login.js';
import { logout } from './commands/logout.js';
import { whoami } from './commands/whoami.js';
import { afterCommand, update } from './commands/update.js';
import { refreshInBackgroundWhenStale } from './lib/updates.js';
import { configGet, configSet, configPath } from './commands/config.js';
import { isApiEnvironment } from './lib/config.js';
import { account } from './commands/account.js';
import { usage, usageIndustries } from './commands/usage.js';
import {
  agentsGuide,
  agentsInstallClaudeCode,
  agentsPermissions,
  agentsPlaybook,
  agentsSkill,
} from './commands/agents.js';
import { checkout, plans, signup, trial } from './commands/onboarding.js';
import {
  propertiesSearch,
  propertiesCount,
  propertiesGet,
  propertiesIds,
  propertiesExport,
  propertiesMailingAddressSet,
  propertiesMailingAddressUseForMail,
  propertiesMailingAddressRemove,
} from './commands/properties.js';
import {
  peopleSearch,
  peopleCount,
  peopleGet,
  peopleIds,
  peopleExport,
} from './commands/people.js';
import {
  enrichAddress,
  enrichLatLng,
  enrichApn,
  enrichEmail,
  enrichPhone,
  enrichName,
} from './commands/enrich.js';
import { filters } from './commands/filters.js';
import { recipes } from './commands/recipes.js';
import { registerQueryCommands } from './commands/query.js';
import { registerCompanyCommands } from './commands/companies.js';
import { fields } from './commands/fields.js';
import { activitySearch, activityGet } from './commands/activity.js';
import { addressesValidate } from './commands/addresses.js';
import { licenseAdd, licenseList, licenseRemove } from './commands/dev.js';
import { comps } from './commands/comps.js';
import { mapPicture } from './commands/map.js';
import { mapAt, mapExport, mapLayer, mapLayers, mapShapes } from './commands/mapLayers.js';
import {
  addressesAutocomplete,
  locationsSearch,
  locationsAutocomplete,
  locationsGet,
} from './commands/locations.js';
import { phonesDnc } from './commands/phones.js';
import { exportsList, exportsGet } from './commands/exports.js';
import { subscriptionActivate, subscriptionStatus } from './commands/subscription.js';
import {
  listsList,
  listsCreate,
  listsGet,
  listsUpdate,
  listsDelete,
  listsBuild,
  listsImport,
  listsItems,
  listsAdd,
  listsRemove,
  listsExport,
} from './commands/lists.js';
import { tasksList, tasksGet, tasksCreate, tasksUpdate, tasksDelete } from './commands/tasks.js';
import { drivingList, drivingGet } from './commands/driving.js';
import {
  mailCampaignsList,
  mailCampaignsCreate,
  mailCampaignsGet,
  mailCampaignsUpdate,
  mailCampaignsDelete,
  mailCampaignsSend,
  mailCampaignsPause,
  mailCampaignsResume,
  mailCampaignsRecipients,
  mailCampaignsAnalytics,
  mailCampaignsCostEstimate,
  mailCampaignsAddProperties,
  mailCampaignsEstimateAdd,
  mailCampaignsEnd,
  mailCampaignsArchive,
  mailDesignsList,
  mailDesignsCreate,
  mailDesignsGet,
  mailDesignsUpdate,
  mailDesignsDelete,
  mailReturnAddressesList,
  mailReturnAddressesCreate,
  mailReturnAddressesGet,
  mailReturnAddressesUpdate,
  mailReturnAddressesDelete,
  mailReturnAddressesSetDefault,
  mailWalletBalance,
  mailWalletAddFunds,
  mailWalletTransactions,
  mailWalletPricing,
  mailSettingsGet,
  mailSettingsUpdate,
  mailAnalyticsSummary,
  mailAnalyticsTimeseries,
} from './commands/mail.js';
import {
  prospectsList,
  prospectsGet,
  prospectsGetByRecord,
  prospectsAdd,
  prospectsArchive,
  prospectsEndMail,
  prospectsRemove,
  prospectsReactivate,
  prospectsOpportunity,
  prospectsFavorite,
  prospectsCheck,
  prospectsCounts,
  prospectsActivity,
  prospectNotesList,
  prospectNotesGet,
  prospectNotesAdd,
  prospectNotesEdit,
  prospectNotesRemove,
  prospectFilesList,
  prospectFilesUpload,
  prospectFilesDownload,
  prospectFilesRemove,
  prospectPhotosList,
  prospectPhotosAdd,
  prospectPhotosRemove,
  prospectTagsList,
  prospectTagsSet,
  prospectTagsAdd,
  prospectTagsRemove,
} from './commands/prospects.js';
import {
  savedSearchesList,
  savedSearchesGet,
  savedSearchesRename,
  savedSearchesPin,
  savedSearchesUnpin,
  savedSearchesShare,
  savedSearchesUnshare,
  savedSearchesDuplicate,
  savedSearchesRemove,
} from './commands/savedSearches.js';
import { SAVED_SEARCH_OPTION_HELP } from './lib/searchProtocol.js';
import {
  tagsList,
  tagsGet,
  tagsCreate,
  tagsUpdate,
  tagsDelete,
  tagsReorder,
} from './commands/tags.js';
import {
  webhooksList,
  webhooksGet,
  webhooksCreate,
  webhooksUpdate,
  webhooksDelete,
  webhooksTest,
  webhooksRotateSecret,
  webhooksDeliveries,
  webhooksDeliveryGet,
  webhooksRedeliver,
  webhooksEvents,
} from './commands/webhooks.js';

export const program = new Command();

program
  .name('dm')
  .description('DealMachine CLI - Property intelligence from the command line')
  .version(CLI_VERSION)
  .option('--quiet', 'Suppress spinners and decorative output (agent-friendly, also DM_QUIET=1)')
  .option(
    '--env <environment>',
    'Use your sign-in for local, staging or production for this command (also DM_ENV)'
  )
  .option(
    '--usage-purpose <sentence>',
    'What you are using the records for, required on free credits (also DM_USAGE_PURPOSE)'
  )
  .option(
    '--usage-industry <id>',
    'Your industry, such as real_estate_investing, required on free credits (also DM_USAGE_INDUSTRY)'
  )
  .hook('preAction', (_program, action) => {
    // Every Command reads its environment from DM_ENV, so `--env` on any Command picks that
    // environment's saved sign-in and API (APP-22684).
    const env = action.opts().env ?? program.opts().env;
    if (env !== undefined) {
      if (!isApiEnvironment(env)) program.error('--env must be local, staging or production.');
      process.env.DM_ENV = env;
    }
    const { usagePurpose, usageIndustry } = program.opts();
    if (usagePurpose !== undefined) process.env.DM_USAGE_PURPOSE = usagePurpose;
    if (usageIndustry !== undefined) process.env.DM_USAGE_INDUSTRY = usageIndustry;
    if (!(action.name() === 'update' && action.parent === program)) refreshInBackgroundWhenStale();
  })
  .hook('postAction', async (_program, action) => {
    // Says once a day's check found a newer CLI, after the Command's own output.
    if (action.name() === 'update' && action.parent === program) return;
    await afterCommand({ json: action.opts().json === true });
  })
  .addHelpText(
    'after',
    `
Examples:
  dm login --key dm_sk_live_abc123       Login with an API key
  dm properties search -f query.json     Search properties from a file
  dm enrich address "123 Main St"        Enrich a single address
  dm lists search --json                 List all lists as JSON

Environments:
  dm login --env staging                 Sign in to staging too; other sign-ins are kept
  dm whoami --env staging                Run one command with your staging sign-in
  dm logout --env staging                Sign out of staging only (dm logout --all for every one)

Tip: Every subcommand supports --help with examples.
     Use --json on any command for machine-readable output.
     Pipe JSON via stdin: echo '{}' | dm properties search

Agents:
  dm agents guide                       Print concise agent usage guidance
  dm agents playbook                    Print the full DealMachine Playbook
  dm agents install claude-code         Install the Playbook as a Claude Code skill

Agent defaults: use --json and --quiet, fetch filters and fields before searches,
and count before credit-consuming commands.`
  );

// ============================================================================
// Agent commands
// ============================================================================

const agentsCmd = program
  .command('agents')
  .description('Agent bootstrap help and DealMachine Playbook contents')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm agents                              Print concise agent usage guidance
  dm agents guide --json                 Print agent guidance as JSON
  dm agents playbook                     Print the full DealMachine Playbook
  dm agents skill custom-query           Print the DealMachine Custom Query skill
  dm agents install claude-code          Install the Playbook and Custom Query skill for Claude Code
  dm agents permissions                  Print a safe Claude Code allowlist`
  )
  .action(async (options: { json?: boolean }) => {
    await agentsGuide({ ...options, json: options.json || agentsCmd.opts().json });
  });

agentsCmd
  .command('guide')
  .description('Print concise guidance for agents using the CLI')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm agents guide                        Print concise agent usage guidance
  dm agents guide --json                 Print agent guidance as JSON`
  )
  .action(async (options: { json?: boolean }) => {
    await agentsGuide({ ...options, json: options.json || agentsCmd.opts().json });
  });

agentsCmd
  .command('playbook')
  .description('Print the bundled DealMachine Playbook for agent workflows')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm agents playbook                     Print the full Playbook Markdown
  dm agents playbook --json              Print the Playbook as JSON`
  )
  .action(async (options: { json?: boolean }) => {
    await agentsPlaybook({ ...options, json: options.json || agentsCmd.opts().json });
  });

agentsCmd
  .command('skill [name]')
  .description('Print a bundled agent skill (default: dealmachine playbook; also: custom-query, list)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm agents skill                        Print the full DealMachine Playbook
  dm agents skill custom-query           Print the DealMachine Custom Query skill for MCP agents
  dm agents skill custom-query --json    Print the Custom Query skill as JSON
  dm agents skill list                   List bundled agent skills`
  )
  .action(async (name: string | undefined, options: { json?: boolean }) => {
    await agentsSkill(name, { ...options, json: options.json || agentsCmd.opts().json });
  });

agentsCmd
  .command('install <agent>')
  .description('Install the bundled Playbook for a supported coding agent')
  .option('--project', 'Install in the current project instead of the personal Claude config')
  .option('--force', 'Replace a different existing DealMachine skill')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Supported agents:
  claude-code

Examples:
  dm agents install claude-code
  dm agents install claude-code --project
  dm agents install claude-code --force --json`
  )
  .action(
    async (agent: string, options: { project?: boolean; force?: boolean; json?: boolean }) => {
      const normalizedOptions = { ...options, json: options.json || agentsCmd.opts().json };
      if (agent !== 'claude-code') {
        const message = `Unsupported agent "${agent}". Supported agents: claude-code`;
        if (normalizedOptions.json) console.log(JSON.stringify({ error: message }, null, 2));
        else console.error(message);
        process.exitCode = 1;
        return;
      }
      await agentsInstallClaudeCode(normalizedOptions);
    }
  );

agentsCmd
  .command('permissions')
  .description('Print the recommended Claude Code allowlist for free DealMachine commands')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm agents permissions
  dm agents permissions --json`
  )
  .action(async (options: { json?: boolean }) => {
    await agentsPermissions({ ...options, json: options.json || agentsCmd.opts().json });
  });

// ============================================================================
// Auth commands
// ============================================================================

program
  .command('login')
  .description('Authenticate with your DealMachine account')
  .option('--no-browser', 'Do not automatically open the browser')
  .option('--key <api-key>', 'Login directly with an API key (skips browser)')
  .option(
    '--env <environment>',
    'Sign in to local, staging, or production (default: production). Other sign-ins are kept'
  )
  .addHelpText(
    'after',
    `
Examples:
  dm login                               Interactive browser login
  dm login --key dm_sk_live_abc123       Login with an API key (non-interactive)
  dm login --env staging --no-browser    Login to staging without opening browser
  dm login --env local --no-browser      Login to local env without opening browser
  dm login --env production              Sign in to production too, or switch to it if signed in`
  )
  .action(async (options) => {
    // `dm login --env x` can land on the program's own --env; the preAction hook already checked it.
    const env = options.env ?? program.opts().env;
    if (env) {
      process.env.DM_ENV = env;
    }
    await login({ noBrowser: options.browser === false, key: options.key, env });
  });

program
  .command('logout')
  .description('Remove stored credentials for the current environment')
  .option('--env <environment>', 'Sign out of this environment: local, staging, or production')
  .option('--all', 'Sign out of every environment')
  .addHelpText(
    'after',
    `
Examples:
  dm logout                              Sign out of the environment commands use now
  dm logout --env staging                Sign out of staging and keep other sign-ins
  dm logout --all                        Remove every stored API key and the config`
  )
  .action(async (options: { all?: boolean }) => {
    await logout({ all: options.all });
  });

program
  .command('whoami')
  .description('Show current authentication status')
  .option('--verify', 'Verify credentials with the API')
  .addHelpText(
    'after',
    `
Examples:
  dm whoami                              Show stored credentials
  dm whoami --verify                     Verify credentials against the API`
  )
  .action(async (options) => {
    await whoami(options);
  });

program
  .command('update')
  .description('Check for a newer DealMachine CLI and install it')
  .option('--check', 'Only say whether a newer version is out')
  .option('--json', 'Output as JSON')
  .option('-y, --yes', 'Install without asking')
  .addHelpText(
    'after',
    `
Examples:
  dm update                              Ask, then install the newest version
  dm update --check                      Only say whether a newer version is out
  dm update --check --json               The same, for agents and scripts
  dm update --yes                        Install without asking

Once a day the CLI checks npm in the background and says when a newer version is out.
Turn that off with DM_NO_UPDATE_NOTIFIER=1.`
  )
  .action(async (options) => {
    await update(options);
  });

program
  .command('signup')
  .description('Create a DealMachine account in your browser and connect this terminal')
  .argument('[email]', 'Create the account from here instead, for this email address')
  .option('--first-name <name>', 'First name')
  .option('--last-name <name>', 'Last name')
  .option('--phone-number <phone-number>', 'Phone number in E.164 format, if required')
  .option('--no-browser', 'Print the sign-up link instead of opening it')
  .option('--login', 'With an email: store the returned API key for the CLI')
  .option('--json', 'Output as JSON')
  .option(
    '--env <environment>',
    'Sign in to local, staging, or production (default: production). Other sign-ins are kept'
  )
  .addHelpText(
    'after',
    `
Examples:
  dm signup                      Sign up in the browser and come back connected
  dm signup ada@example.com --first-name Ada --last-name Lovelace --phone-number +15551234567
  dm signup ada@example.com --login
  dm signup ada@example.com --env staging --json`
  )
  .action(async (email: string | undefined, options) => {
    await signup({ ...options, email });
  });

program
  .command('plans')
  .description('List public self-serve subscription plans')
  .option('--type <type>', 'Plan family filter. Currently: solo')
  .option('--json', 'Output as JSON')
  .option(
    '--env <environment>',
    'Sign in to local, staging, or production (default: production). Other sign-ins are kept'
  )
  .addHelpText(
    'after',
    `
Examples:
  dm plans
  dm plans --env staging
  dm plans --json`
  )
  .action(async (options) => {
    await plans(options);
  });

program
  .command('trial')
  .description('Start a $1 for 3 days DealMachine API trial (50 data credits)')
  .option('--open', 'Open the $1 trial checkout page in your browser')
  .option('--checkout', 'Create a Stripe trial checkout link via the API')
  .option('--price-id <price-id>', 'Monthly Stripe price ID (used with --checkout)')
  .option('--yes', 'Confirm creating the Stripe trial checkout link (used with --checkout)')
  .option('--env <environment>', 'API environment: local, staging, or production')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm trial
  dm trial --open
  dm trial --checkout --yes
  dm trial --json`
  )
  .action(async (options) => {
    await trial(options);
  });

program
  .command('checkout')
  .description('Review a plan and create a Stripe checkout link after approval')
  .requiredOption('--price-id <price-id>', 'Stripe price ID from dm plans')
  .option('--trial', 'Start the $1 for 3 days trial (50 data credits, monthly plans only)')
  .option('--yes', 'The customer approved this plan, recurring price, interval and quantity')
  .option('--quantity <quantity>', 'Seat quantity', '1')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm checkout --price-id price_xxx_monthly
  dm checkout --price-id price_xxx_monthly --quantity 2 --yes --json`
  )
  .action(async (options) => {
    await checkout(options);
  });

// ============================================================================
// Config commands
// ============================================================================

const configCmd = program.command('config').description('View and modify configuration');

configCmd
  .command('get [key]')
  .description('Get a configuration value (or all values)')
  .addHelpText(
    'after',
    `
Examples:
  dm config get                          Show all config values
  dm config get apiEnvironment           Show a specific config value`
  )
  .action(async (key?: string) => {
    await configGet(key);
  });

configCmd
  .command('set <key> <value>')
  .description('Set a configuration value')
  .addHelpText(
    'after',
    `
Examples:
  dm config set apiEnvironment production   Switch to production API
  dm config set apiEnvironment staging      Switch to staging API
  dm config set apiEnvironment local        Switch to local API`
  )
  .action(async (key: string, value: string) => {
    await configSet(key, value);
  });

configCmd
  .command('path')
  .description('Show config file path')
  .addHelpText(
    'after',
    `
Examples:
  dm config path                         Print path to ~/.dealmachine/config.json`
  )
  .action(async () => {
    await configPath();
  });

// ============================================================================
// Account commands
// ============================================================================

program
  .command('account')
  .description('Show account information')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm account                             Show account details
  dm account --json                      Show account details as JSON`
  )
  .action(async (options) => {
    await account(options);
  });

const usageCmd = program
  .command('usage')
  .description('Show credit usage for current billing cycle')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm usage                               Show credit usage summary
  dm usage --json                        Show credit usage as JSON`
  )
  .action(async (options) => {
    await usage(options);
  });

usageCmd
  .command('industries')
  .description('List the industries for --usage-industry')
  .option('--json', 'Output as JSON')
  .action(async (_options, command) => {
    await usageIndustries(command.optsWithGlobals());
  });

// ============================================================================
// Subscription commands
// ============================================================================

const subscriptionCmd = program
  .command('subscription')
  .alias('sub')
  .description('View subscription status and manage trial');

subscriptionCmd
  .command('status')
  .description('Show current subscription status, plan, trial, and credit caps')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm subscription status
  dm subscription status --json
  dm sub status --json`
  )
  .action(async (options) => {
    await subscriptionStatus(options);
  });

subscriptionCmd
  .command('activate')
  .description('End an active trial now and unlock full monthly credits immediately')
  .option('--yes', 'Confirm charging the saved payment method on file immediately')
  .option('--open', 'Open the one-click activation page in your browser')
  .option('--price-id <price-id>', 'Optional same-plan price ID to switch billing interval')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm subscription activate
  dm subscription activate --yes
  dm subscription activate --open
  dm sub activate --yes --json`
  )
  .action(async (options) => {
    await subscriptionActivate(options);
  });

// ============================================================================
// Locations commands
// ============================================================================

const locationsCmd = program
  .command('locations')
  .alias('loc')
  .description('Search and look up US locations (states, counties, cities, zip codes)');

locationsCmd
  .command('search')
  .alias('ls')
  .description('Search locations by name, code, or state')
  .requiredOption('-q, --query <text>', 'Search query (e.g., "Harris", "Austin", "MO", "78704")')
  .option('--type <type>', 'Filter by type: state, county, city, zip_code')
  .option('--state <code>', 'Filter by state (two-letter abbreviation, e.g., TX)')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page (max 100)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm locations search -q "Harris" --json
  dm locations search -q "787" --type zip_code --state TX
  dm locations search -q "saint louis" --type city --state MO --json
  dm locations search -q "MO" --type state --json
  dm loc search -q "California" --type state --json`
  )
  .action(async (options) => {
    await locationsSearch(options);
  });

locationsCmd
  .command('autocomplete <query>')
  .alias('complete')
  .description('Deprecated alias for dm addresses autocomplete')
  .option('--scope <scope>', 'Suggestion scope: all, address, location', 'all')
  .option('--state <code>', 'Prefer a state (two-letter abbreviation, e.g., TX)')
  .option('--limit <n>', 'Maximum suggestions (default 5, max 10)', '5')
  .option('--latitude <number>', 'Latitude for nearby address ranking')
  .option('--longitude <number>', 'Longitude for nearby address ranking')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm locations autocomplete "1200 Barton Springs" --state TX
  dm loc autocomplete "46 Joyce St" --limit 5 --json`
  )
  .action(async (query, options) => {
    await locationsAutocomplete({ query, ...options });
  });

locationsCmd
  .command('get <locationId>')
  .description('Get a location by ID (e.g., loc_county_48201, loc_city_7333)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm locations get loc_county_48201 --json
  dm locations get loc_city_7333 --json
  dm locations get loc_state_TX
  dm loc get loc_zip_code_78704 --json`
  )
  .action(async (locationId, options) => {
    await locationsGet(locationId, options);
  });

// ============================================================================
// Phones commands
// ============================================================================

const phonesCmd = program.command('phones').description('Phone number utilities (DNC check)');

phonesCmd
  .command('dnc [phoneNumber]')
  .description('Check Do Not Call registry status for phone numbers')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm phones dnc "5125551234" --json
  dm phones dnc --body '{"phones":[{"number":"5125551234"},{"number":"5125559876"}]}'
  dm phones dnc -f phones.json --json`
  )
  .action(async (phoneNumber, options) => {
    await phonesDnc(phoneNumber, options);
  });

// ============================================================================
// Exports commands
// ============================================================================

const exportsCmd = program.command('exports').description('View past exports and download files');

exportsCmd
  .command('list')
  .alias('ls')
  .description('List past exports')
  .option('--limit <n>', 'Number of exports to return (1-100, default 25)')
  .option('--offset <n>', 'Number to skip (default 0)')
  .option('--status <status>', 'Filter by status: pending, processing, completed, failed')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm exports list --json
  dm exports list --status completed --limit 10
  dm exports ls --status processing`
  )
  .action(async (options) => {
    await exportsList(options);
  });

exportsCmd
  .command('get <exportId>')
  .description('Get export details and download URLs')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm exports get abc-123 --json`
  )
  .action(async (exportId, options) => {
    await exportsGet(exportId, options);
  });

// ============================================================================
// Properties commands
// ============================================================================

const internationalOwnerHelp = `
International Owner: use international_owner in --body filters.
  true: foreign mailing addresses (Canada and other countries).
  false: only addresses without a foreign indicator. Omit for Any.
  Source: MailingForeignAddressInd; US territories are excluded.

Out of County Owner: use has_out_of_county_owners in --body filters.
  true: none of the counties the owner's mailing ZIP covers is the
  property's county.
  false: the same county, or a mailing ZIP that cannot be placed in a
  county (blank, foreign or unknown). Omit for Any. Available when
  dm filters --source-type properties lists it for your workspace.`;

const activeLienHelp = `
Has Active Lien: use has_active_lien in --body filters.
  true: only properties with an active lien.
  false: leave out properties with an active lien. Released or satisfied liens do not count.
  Omit for Any.`;

const propertiesCmd = program
  .command('properties')
  .alias('prop')
  .description('Search and look up properties');

propertiesCmd
  .command('search')
  .description('Search properties with filters and locations')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--include-lists <ids>', 'Comma-separated list IDs to include')
  .option('--exclude-lists <ids>', 'Comma-separated list IDs to exclude')
  .option('--exclude-previously-exported', 'Exclude records already exported by this organization')
  .option('--saved-search <id>', SAVED_SEARCH_OPTION_HELP)
  .option(
    '--bigquery-data-environment <n>',
    'Query Builder data environment: 1 production, 2 staging, 3 development'
  )
  .option('--estimate-cost', 'Return counts and estimated credits without consuming credits')
  .option('--yes', 'Confirm the estimated credit spend for non-interactive execution')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm properties search --body '{"locations":[{"type":"zip_code","code":"78704"}]}'
  dm properties search --body '{"filters":[{"filter_id":"international_owner","value":true}]}' --estimate-cost
  dm properties search -f search-query.json --estimate-cost
  dm properties search -f query.json --json             Estimate automatically
  dm properties search -f query.json --json --yes       Run after approval
  cat query.json | dm properties search --json
  dm properties search --saved-search <id> --estimate-cost      Run a saved search`
  )
  .addHelpText('after', internationalOwnerHelp)
  .addHelpText('after', activeLienHelp)
  .action(async (options) => {
    await propertiesSearch(options);
  });

propertiesCmd
  .command('count')
  .description('Count properties matching filters (no credits consumed)')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--include-lists <ids>', 'Comma-separated list IDs to include')
  .option('--exclude-lists <ids>', 'Comma-separated list IDs to exclude')
  .option('--exclude-previously-exported', 'Exclude records already exported by this organization')
  .option('--saved-search <id>', SAVED_SEARCH_OPTION_HELP)
  .option(
    '--each-location',
    'Also count each place in locations on its own, in the same request (up to 15 places)'
  )
  .option(
    '--bigquery-data-environment <n>',
    'Query Builder data environment: 1 production, 2 staging, 3 development'
  )
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm properties count --body '{"locations":[{"type":"zip_code","code":"78704"}]}'
  dm properties count -f query.json --json
  dm properties count --body '{"filters":[{"filter_id":"international_owner","value":true}]}'
  dm properties count --saved-search <id>                Count a saved search
  dm properties count -f query.json --each-location      One count for each place and the total

Use --each-location for a number in each place instead of one count per place.`
  )
  .addHelpText('after', internationalOwnerHelp)
  .addHelpText('after', activeLienHelp)
  .action(async (options) => {
    await propertiesCount(options);
  });

propertiesCmd
  .command('get <id>')
  .description('Get a property by ID (e.g., prop_12345)')
  .option(
    '--contact-audience <audience>',
    'Include contacts: owners, owners_and_family, renters, residents, all, none'
  )
  .option('--fields <csv>', 'Comma-separated property field IDs from dm fields')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm properties get prop_12345
  dm properties get prop_12345 --contact-audience none --json
  dm properties get prop_12345 --contact-audience owners --json`
  )
  .action(async (id, options) => {
    await propertiesGet(id, options);
  });

propertiesCmd
  .command('ids [ids...]')
  .description('Get multiple properties by IDs')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option(
    '--contact-audience <audience>',
    'Include contacts: owners, owners_and_family, renters, residents, all, none'
  )
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm properties ids prop_111 prop_222 prop_333 --json
  dm properties ids --body '{"ids":["prop_111","prop_222"]}'`
  )
  .action(async (ids, options) => {
    await propertiesIds({ ...options, ids: ids.length > 0 ? ids : undefined });
  });

const propertiesMailingAddressCmd = propertiesCmd
  .command('mailing-address')
  .description("Your team's own owner mailing address for a property");

propertiesMailingAddressCmd
  .command('set <property_id>')
  .description('Save the owner mailing address your team uses for a property')
  .option('--address-line-1 <text>', 'Street address')
  .option('--address-line-2 <text>', 'Unit, suite or apartment')
  .option('--city <city>', 'City')
  .option('--state <code>', 'Two-letter state code')
  .option('--zip <zip>', 'Five-digit ZIP code, or ZIP+4 such as 12345-6789')
  .option('--save-unvalidated', 'Save the address as entered when USPS cannot confirm it')
  .option('--use-for-mail', 'Use this address for mail and exports in place of the DealMachine one')
  .option('--no-use-for-mail', 'Save it but keep mail and exports on the DealMachine address')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--dry-run', 'Preview the address that would be saved without making changes')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm properties mailing-address set prop_12345 --address-line-1 "500 Oak Ave" --city Dallas --state TX --zip 75201
  dm properties mailing-address set prop_12345 --body '{"address_line_1":"500 Oak Ave","city":"Dallas","state":"TX","zip":"75201"}'
  echo '{"address_line_1":"500 Oak Ave","city":"Dallas","state":"TX","zip":"75201"}' | dm properties mailing-address set prop_12345

The address is checked with USPS and saved as USPS standardizes it. If USPS cannot confirm it
or cannot be reached, nothing is saved; run the same Command again with --save-unvalidated to
keep it as entered. Flags override fields from --body or -f.`
  )
  .action(async (propertyId, options) => {
    await propertiesMailingAddressSet(propertyId, options);
  });

propertiesMailingAddressCmd
  .command('remove <property_id>')
  .description("Remove your team's owner mailing address for a property")
  .option('--dry-run', 'Preview what would be removed without making changes')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm properties mailing-address remove prop_12345
  dm properties mailing-address remove prop_12345 --dry-run

Mail and exports go back to the DealMachine owner mailing address.`
  )
  .action(async (propertyId, options) => {
    await propertiesMailingAddressRemove(propertyId, options);
  });

propertiesMailingAddressCmd
  .command('use-for-mail <property_id> <setting>')
  .description('Switch the saved owner mailing address on or off for mail and exports (on|off)')
  .option('--dry-run', 'Preview the change without making it')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm properties mailing-address use-for-mail prop_12345 on
  dm properties mailing-address use-for-mail prop_12345 off

Only the switch changes. The address is not checked with USPS again and is not re-saved.
Needs an address already added for the property.`
  )
  .action(async (propertyId, setting, options) => {
    await propertiesMailingAddressUseForMail(propertyId, setting, options);
  });

const propertiesExportCommand = propertiesCmd
  .command('export')
  .description('Export property-owner contacts as CSV by default (up to 1,000,000 records)')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--include-lists <ids>', 'Comma-separated list IDs to include')
  .option('--exclude-lists <ids>', 'Comma-separated list IDs to exclude')
  .option('--exclude-previously-exported', 'Exclude records already exported by this organization')
  .option('--saved-search <id>', SAVED_SEARCH_OPTION_HELP)
  .option(
    '--contact-audience <audience>',
    'Contact audience: owners (default), owners_and_family, renters, residents, none'
  )
  .option(
    '--anchor <type>',
    'Row anchor: person (default owner contacts), phone, email, or property'
  )
  .option(
    '--bigquery-data-environment <n>',
    'Query Builder data environment: 1 production, 2 staging, 3 development'
  )
  .option('--require-phone', 'Only include records where the contact has a phone number')
  .option('--require-email', 'Only include records where the contact has an email address')
  .option('--mobile-only', 'Only include wireless phone numbers')
  .option('--landline-only', 'Only include landline phone numbers')
  .option('--scrub-dnc', 'Exclude contacts on the Do Not Call registry')
  .option(
    '--active-phones-only',
    'Only include phone numbers with active reported phone activity (inactive/unknown excluded)'
  )
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm properties export -f query.json --json
  dm properties export -f query.json --require-phone --scrub-dnc
  dm properties export --body '{"locations":[{"type":"state","code":"TX"}]}' --mobile-only
  dm properties export -f query.json --anchor property --contact-audience none
  dm properties export -f query.json --address-format parsed --person-address parsed --phone-match-confidence
  dm properties export --body '{"filters":[{"filter_id":"international_owner","value":false}]}'
  dm properties export --saved-search <id> --require-phone      Export a saved search`
  )
  .addHelpText('after', internationalOwnerHelp)
  .addHelpText('after', activeLienHelp)
  .action(async (options) => {
    await propertiesExport(options);
  });
addExportColumnOptions(propertiesExportCommand, 'properties');

// ============================================================================
// Comps commands
// ============================================================================

program
  .command('comps [property_ids...]')
  .description('Find comparable properties (sales comps) for one or more properties')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--radius <miles>', 'Search radius in miles (default: 1)')
  .option('--timeframe <period>', 'Timeframe: 3months, 6months, 12months, all (default: 6months)')
  .option('--limit <n>', 'Max comps per property (default: 25, max: 100)')
  .option('--sort-by <field>', 'Sort by: distance, price, date, match (default: match)')
  .option('--sort-direction <dir>', 'Sort direction: asc, desc (default: desc)')
  .option('--include-foreclosures', 'Include foreclosure sales')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm comps prop_12345 --json
  dm comps prop_111 prop_222 --radius 0.5 --timeframe 3months
  dm comps prop_12345 --sort-by price --sort-direction asc --limit 10
  dm comps --body '{"property_ids":["prop_12345"]}' --include-foreclosures`
  )
  .action(async (propertyIds, options) => {
    await comps(propertyIds || [], options);
  });

// ============================================================================
// Map commands
// ============================================================================

const mapCmd = program
  .command('map')
  .description('Draw maps as pictures or interactive pages, and find and read map layers such as flood zones and schools');

mapCmd
  .command('picture [property_ids...]')
  .description('Save a map as a PNG, an interactive HTML page or both, with properties, a list, a search, your own numbers, map layers, pins, a circle or colored regions, flat or in 3D')
  .option('--list <id>', 'Draw the properties on a property list (up to 5,000)')
  .option('--search <json>', 'Draw the properties a search matches (up to 5,000), the JSON dm properties count --body takes')
  .option('--search-file <path>', 'Read that search from a JSON file')
  .option('--saved-search <id>', 'Draw the properties a saved search matches (see dm saved-searches list)')
  .option('--color-by <measure>', 'Color regions by party, lean, absentee, vacant, high_equity or home_value')
  .option('--regions <kind>', 'Which regions to color: county, zip or school (default: county); state and city too with --values')
  .option('--state <state>', 'The state to color, such as FL. Needed for zip and school')
  .option('--values <file>', 'Map your own numbers from a CSV or JSON file, by place or by region')
  .option('--label <text>', 'What the numbers in --values are, for the key (default: the column name)')
  .option('--format <kind>', 'How the numbers in --values are written: number, percent or money (default: as the file has them)')
  .option('--3d', 'Tilt the map and stand the data up')
  .option('--buildings', 'Stand the real buildings up in 3D, for an area up to about a mile across')
  .option('--tilt <degrees>', 'In 3D, from 0 (straight down) to 75 (nearly level); default 52')
  .option('--turn <degrees>', 'In 3D, from -180 to 180; default -18')
  .option('--layer <id>', 'Draw a map layer, by its id from dm map layers; repeat for more (up to 5)', (value: string, all: string[] = []) => [...all, value])
  .option('--pin <lat,lng[,label]>', 'Add a pin; repeat for more (up to 25)', (value: string, all: string[] = []) => [...all, value])
  .option('--circle <lat,lng,miles>', 'Draw a distance circle')
  .option('--center <lat,lng>', 'Center the map here instead of fitting what is drawn (with --zoom)')
  .option('--zoom <n>', 'Zoom from 0 (the world) to 17 (a street), with --center')
  .option('--bounds <west,south,east,north>', 'Show this area instead of fitting what is drawn')
  .option('--title <text>', 'Title for the card in the top left')
  .option('--width <px>', 'Width from 320 to 1280 (default: 1024)')
  .option('--height <px>', 'Height from 320 to 1280 (default: 640)')
  .option('--scale <1|2>', 'Pixel density; 2 (the default) is sharp on a high-resolution screen')
  .option('--style <style>', 'streets (default), satellite, land (only the country or state, no water or roads) or blank (only the data)')
  .option('--html', 'Save an interactive page you open in a browser: zoom, hover a region for its numbers, and a table of every region')
  .option('--png', 'Save the PNG too when --html is given')
  .option('-o, --out <path>', 'Where to save it (default: map.png or map.html, then map-2 and on if taken)')
  .option('--open', 'Open what was saved; the page when there is one')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON, with the saved file paths in place of the picture and page')
  .addHelpText(
    'after',
    `
It reads where things are and spends no credits. Party and lean need premium filters.
Colored regions come back with their numbers: the highest and lowest, or how many each
category leads. --json has the ten highest and lowest; the page has every region.

--values reads a header row and one number a row. Say where each row is with a column named
state, county, city, zip or school, or with latitude and longitude. The number goes in a
column named value, or in the only other column, whose name becomes the label.

--3d stands up your own places, else properties gathered into columns, else the colored
regions. A 3D map of a state or more is drawn on its land alone unless --style says otherwise.

--buildings stands the real buildings up at their own heights around one address or a few near
each other, with the ones that hold a property, a pin or a place from --values in color.

Examples:
  dm map picture --list <listId> --title "Absentee, high equity" --open
  dm map picture prop_12345 prop_67890 --out comps.png
  dm map picture --saved-search <id> --html --open          A saved search's matches, as a page
  dm map picture --search '{"locations":[{"type":"zip_code","code":"33606"}],"filters":[{"filter_id":"has_absentee_owners","value":true}]}'
  dm map picture --color-by home_value --regions zip --state FL --center 27.95,-82.46 --zoom 10
  dm map picture --color-by absentee                       Every county in the country
  dm map picture --color-by vacant --regions school --state OH --html --png
  dm map picture --pin 27.9506,-82.4572,"Downtown" --circle 27.9506,-82.4572,3 --style satellite
  dm map picture --layer flood-zones --layer hospitals --center 27.95,-82.46 --zoom 13
  dm map picture --color-by home_value --3d --html --open   The country in 3D, to turn by hand
  dm map picture prop_12345 --buildings --html --open       One address among its real buildings
  dm map picture --values signups-by-state.csv --style blank
  dm map picture --values deals.csv --label "Deal profit" --format money --3d
  dm map picture --list <listId> --json                     Saved file path, what was drawn and the numbers`
  )
  .action(async (propertyIds, options) => {
    await mapPicture(propertyIds || [], options);
  });

mapCmd
  .command('layers [words...]')
  .description('Find map layers by plain words, or list them all: flood zones, schools, wetlands, power lines and more')
  .option('--kind <kind>', 'Only one kind, such as Hazards or Transport')
  .option('--page <n>', 'Page number (default: 1)')
  .option('--per-page <n>', 'Layers a page, up to 100 (default: 25)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm map layers flooding
  dm map layers --kind Transport
  dm map layers schools --json`
  )
  .action(async (words, options) => {
    await mapLayers(words || [], options);
  });

mapCmd
  .command('layer <layer_id>')
  .description('Show one map layer: what it shows, who publishes it, how fresh it is and what you can do with it')
  .option('--json', 'Output as JSON')
  .action(async (layerId, options) => {
    await mapLayer(layerId, options);
  });

mapCmd
  .command('shapes <layer_id>')
  .description("Read a map layer's shapes near a place or in an area, or one shape to search properties with")
  .option('--near <lat,lng>', 'Look around this place, nearest first')
  .option('--miles <n>', 'How far around --near (default: 1); 0 finds the areas the place is inside')
  .option('--bounds <west,south,east,north>', 'Look in this area instead')
  .option('--name <words>', 'Only shapes whose name holds these words')
  .option('--from <date>', 'For a layer with dates: from this day on, as YYYY-MM-DD')
  .option('--to <date>', 'For a layer with dates: up to and including this day')
  .option('--limit <n>', 'How many, up to 100 (default: 25)')
  .option('--geometry', "Add each shape's GeoJSON, with --json")
  .option('--shape <id>', 'Read one shape, with the locations a property search takes')
  .option('--within <miles>', 'With --shape: ground to add around it, up to 5 miles')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm map shapes hospitals --near 27.95,-82.46 --miles 3
  dm map shapes storms --near 32.78,-96.80 --miles 5 --from 2026-01-01
  dm map shapes hospitals --shape 1234 --within 1 --json`
  )
  .action(async (layerId, options) => {
    await mapShapes(layerId, options);
  });

mapCmd
  .command('export <layer_id>')
  .description('Save a map layer for a map of your own, as GeoJSON with its colors or as a see-through image')
  .option('--bounds <west,south,east,north>', 'The area your map shows')
  .option('--image', 'A see-through PNG of exactly that area instead of GeoJSON; every layer has one')
  .option('--width <pixels>', 'How wide your map shows the area, which decides the detail (default: 1024, up to 2560)')
  .option('--sharp', 'With --image: twice the pixels, for a sharp screen')
  .option('--from <date>', 'For a layer with dates: from this day on, as YYYY-MM-DD')
  .option('--to <date>', 'For a layer with dates: up to and including this day')
  .option('--regions <kind>', "For DealMachine's own layers: county, zip or school (default: county)")
  .option('--state <state>', "For DealMachine's own layers: a state; ZIP codes and school districts need one")
  .option('-o, --out <path>', 'Where to save it (default: named after the layer)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm map export hospitals --bounds -82.6,27.8,-82.3,28.1
  dm map export dealmachine-home-value --bounds -87.6,24.4,-80,31 --state FL -o florida.geojson
  dm map export terrain --bounds -106.6,39,-105,40 --image --sharp`
  )
  .action(async (layerId, options) => {
    await mapExport(layerId, options);
  });

mapCmd
  .command('at <lat,lng>')
  .description('Read what map layers say at a place: the areas it is in, the value there, or what is near it')
  .option('--layers <ids>', 'Layer ids separated by commas, up to 10')
  .option('--miles <n>', 'How far around the place to look, up to 5 (default: what suits each layer)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Example:
  dm map at 27.95,-82.46 --layers flood-zones,school-districts,hospitals`
  )
  .action(async (place, options) => {
    await mapAt(place, options);
  });

// ============================================================================
// Saved searches commands
// ============================================================================

const savedSearchesCmd = program
  .command('saved-searches')
  .description('Find and manage saved searches, yours and the ones shared with your team')
  .addHelpText(
    'after',
    `
Run a saved search by passing its ID to a Command that takes filters:
  dm properties count --saved-search <id>
  dm properties search --saved-search <id> --estimate-cost
  dm properties export --saved-search <id>
  dm people count|search|export --saved-search <id>
  dm lists create --name "From my search" --saved-search <id>
  dm lists build <listId> --saved-search <id>

Only the person who saved a search can rename, pin, share, duplicate or remove it.
That person or a workspace admin can stop sharing it. An API key that is not tied to a
person reads the searches shared with the team and cannot change any.`
  );

savedSearchesCmd
  .command('list')
  .alias('ls')
  .description('List your saved searches and the ones shared with your team')
  .option('--search <term>', 'Search saved searches by name')
  .option('--kind <kind>', 'Filter by kind: properties, people or companies')
  .option('--pinned', 'Only searches you pinned')
  .option('--no-pinned', 'Only searches you have not pinned')
  .option('--shared', 'Only searches shared with your team')
  .option('--no-shared', 'Only your own searches that are not shared')
  .option('--include-filters', 'Include each search\'s filters and locations (one more read per search)')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page (max 100)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm saved-searches list                          Most recently changed first
  dm saved-searches list --search "austin" --kind properties
  dm saved-searches list --pinned --json
  dm saved-searches list --shared --per-page 50
  dm saved-searches list --include-filters --json   With each search's criteria`
  )
  .action(async (options) => {
    await savedSearchesList(options);
  });

savedSearchesCmd
  .command('get <id>')
  .description('Show one saved search with its filters and locations')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm saved-searches get <id>
  dm saved-searches get <id> --json     The full filters and locations, ready to send again

The filters and locations come back in the shape dm properties search takes. A part the
API cannot run is listed under "unsupported", and "complete" is then false.`
  )
  .action(async (id, options) => {
    await savedSearchesGet(id, options);
  });

savedSearchesCmd
  .command('rename <id> <name>')
  .description('Rename a saved search (owner only)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm saved-searches rename <id> "Austin absentee owners"`
  )
  .action(async (id, name, options) => {
    await savedSearchesRename(id, name, options);
  });

savedSearchesCmd
  .command('pin <id>')
  .description('Pin a saved search in your history (owner only)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await savedSearchesPin(id, options);
  });

savedSearchesCmd
  .command('unpin <id>')
  .description('Unpin a saved search (owner only)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await savedSearchesUnpin(id, options);
  });

savedSearchesCmd
  .command('share <id>')
  .description('Share a saved search with your team (owner only)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await savedSearchesShare(id, options);
  });

savedSearchesCmd
  .command('unshare <id>')
  .description('Stop sharing a saved search with your team (owner or workspace admin)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await savedSearchesUnshare(id, options);
  });

savedSearchesCmd
  .command('duplicate <id>')
  .description('Copy a saved search into a new private one named "<name> (copy)" (owner only)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await savedSearchesDuplicate(id, options);
  });

savedSearchesCmd
  .command('remove <id>')
  .description('Remove a saved search from your history (owner only; nothing is deleted)')
  .option('--dry-run', 'Preview what would be removed without making changes')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm saved-searches remove <id>
  dm saved-searches remove <id> --dry-run   Preview removal

The search leaves your history. It still opens by its link, and one shared with your team
stays shared until you run dm saved-searches unshare <id>.`
  )
  .action(async (id, options) => {
    if (options.dryRun) {
      console.log(`Would remove saved search ${id} from your history.`);
      console.log('No changes made (--dry-run).');
      return;
    }
    await savedSearchesRemove(id, options);
  });

// ============================================================================
// Lists commands
// ============================================================================

const listsCmd = program.command('lists').description('Manage saved lists');

listsCmd
  .command('search')
  .alias('ls')
  .description('Search and list all saved lists')
  .option('--search <term>', 'Search lists by name')
  .option('--source-type <type>', 'Filter by source type: properties or people')
  .option('--sort <order>', 'Sort order: newest, oldest, name, count')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm lists search                        List all lists
  dm lists search --source-type properties --sort newest --json
  dm lists search --search "Austin" --per-page 50`
  )
  .action(async (options) => {
    await listsList(options);
  });

listsCmd
  .command('create')
  .description('Create a new list')
  .requiredOption('--name <name>', 'List name')
  .option('--source-type <type>', 'Source type: properties or people')
  .option('--ids <csv>', 'Comma-separated record IDs to pre-populate (max 250)')
  .option('--body <json>', 'Request body as JSON (filters/locations)')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--saved-search <id>', 'Fill the list from a saved search, in place of filters, locations or IDs')
  .option('--no-prospects', 'File the records without adding them as prospects (default adds them)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm lists create --name "Austin Leads"
  dm lists create --name "TX Owners" --source-type properties --json
  dm lists create --name "Import" --ids 100,200,300
  dm lists create --name "Mailing only" --ids 100,200 --no-prospects
  dm lists create --name "Absentee owners" --saved-search <id>`
  )
  .action(async (options) => {
    await listsCreate(options);
  });

listsCmd
  .command('get <id>')
  .description('Get details of a specific list')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm lists get list_abc123
  dm lists get list_abc123 --json`
  )
  .action(async (id, options) => {
    await listsGet(id, options);
  });

listsCmd
  .command('update <id>')
  .description('Update a list')
  .option('--name <name>', 'New list name')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm lists update list_abc123 --name "Renamed List"`
  )
  .action(async (id, options) => {
    await listsUpdate(id, options);
  });

listsCmd
  .command('delete <id>')
  .description('Delete a list and all its items')
  .option('--dry-run', 'Preview what would be deleted without making changes')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm lists delete list_abc123
  dm lists delete list_abc123 --dry-run   Preview deletion
  dm lists delete list_abc123 --json`
  )
  .action(async (id, options) => {
    if (options.dryRun) {
      console.log(`Would delete list ${id} and all its items.`);
      console.log('No changes made (--dry-run).');
      return;
    }
    await listsDelete(id, options);
  });

listsCmd
  .command('build <id>')
  .description('Build a list from search filters or a saved search')
  .option('--body <json>', 'Request body as JSON (filters/locations)')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--saved-search <id>', 'Build from a saved search, in place of filters and locations')
  .option('--no-prospects', 'File the records without adding them as prospects (default adds them)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm lists build list_abc123 -f filters.json
  dm lists build list_abc123 --body '{"locations":[{"type":"zip_code","code":"78704"}]}'
  dm lists build list_abc123 --saved-search <id>

Note: Building is async. Poll status with: dm lists get list_abc123`
  )
  .addHelpText('after', activeLienHelp)
  .action(async (id, options) => {
    await listsBuild(id, options);
  });

listsCmd
  .command('import <id>')
  .description('Import IDs into a list')
  .option('--ids <csv>', 'Comma-separated list of IDs')
  .option('--source-type <type>', 'Source type: properties or people')
  .option('--body <json>', 'Request body as JSON')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--no-prospects', 'File the records without adding them as prospects (default adds them)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm lists import list_abc123 --ids 100,200,300 --source-type properties
  dm lists import list_abc123 -f import.json

Note: Import is async. Poll status with: dm lists get list_abc123`
  )
  .action(async (id, options) => {
    await listsImport(id, options);
  });

listsCmd
  .command('items <id>')
  .description('List items in a list')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm lists items list_abc123
  dm lists items list_abc123 --page 2 --per-page 100 --json`
  )
  .action(async (id, options) => {
    await listsItems(id, options);
  });

listsCmd
  .command('add <id>')
  .description('Add items to a list')
  .requiredOption('--ids <csv>', 'Comma-separated list of IDs to add')
  .option('--id-type <type>', 'ID type: internal_property_id or internal_person_id')
  .option('--no-prospects', 'File the records without adding them as prospects (default adds them)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm lists add list_abc123 --ids 100,200,300
  dm lists add list_abc123 --ids 100,200 --id-type internal_property_id --json`
  )
  .action(async (id, options) => {
    await listsAdd(id, options);
  });

listsCmd
  .command('remove <id>')
  .description('Remove items from a list')
  .requiredOption('--ids <csv>', 'Comma-separated list of IDs to remove')
  .option('--id-type <type>', 'ID type: internal_property_id or internal_person_id')
  .option('--dry-run', 'Preview what would be removed without making changes')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm lists remove list_abc123 --ids 100,200,300
  dm lists remove list_abc123 --ids 100 --dry-run   Preview removal`
  )
  .action(async (id, options) => {
    if (options.dryRun) {
      const ids = options.ids.split(',').map((s: string) => s.trim());
      console.log(`Would remove ${ids.length} item(s) from list ${id}.`);
      console.log('No changes made (--dry-run).');
      return;
    }
    await listsRemove(id, options);
  });

listsCmd
  .command('export <id>')
  .description('Export items from a completed list')
  .option('--require-phone', 'Only export people with a phone number')
  .option('--fields <csv>', 'Comma-separated list of fields to export')
  .option('--anchor <type>', 'Anchor type: property or person')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm lists export list_abc123 --json
  dm lists export list_abc123 --fields name,address,phone --anchor property`
  )
  .action(async (id, options) => {
    await listsExport(id, options);
  });

// ============================================================================
// People commands
// ============================================================================

const peopleCmd = program
  .command('people')
  .description('Search and look up people')
  .addHelpText(
    'after',
    `
Looking up one specific person by name, email, or phone?
  Use dm enrich name, dm enrich email, or dm enrich phone.
  To combine a name with age or other filters, use dm people search with
  person_given_name and person_surname, in capital letters.`
  );

peopleCmd
  .command('search')
  .description('Search people with filters and locations')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--include-lists <ids>', 'Comma-separated list IDs to include')
  .option('--exclude-lists <ids>', 'Comma-separated list IDs to exclude')
  .option('--exclude-previously-exported', 'Exclude records already exported by this organization')
  .option('--saved-search <id>', SAVED_SEARCH_OPTION_HELP)
  .option(
    '--bigquery-data-environment <n>',
    'Query Builder data environment: 1 production, 2 staging, 3 development'
  )
  .option('--estimate-cost', 'Return counts and estimated credits without consuming credits')
  .option('--yes', 'Confirm the estimated credit spend for non-interactive execution')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm people search -f people-query.json --estimate-cost
  dm people search -f people-query.json --json            Estimate automatically
  dm people search -f people-query.json --json --yes      Run after approval
  dm people search --saved-search <id> --estimate-cost    Run a saved people search

Specific person by name:
  dm enrich name "Jane Smith" --state TX --estimate-cost`
  )
  .action(async (options) => {
    await peopleSearch(options);
  });

peopleCmd
  .command('count')
  .description('Count people matching filters (no credits consumed)')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--include-lists <ids>', 'Comma-separated list IDs to include')
  .option('--exclude-lists <ids>', 'Comma-separated list IDs to exclude')
  .option('--exclude-previously-exported', 'Exclude records already exported by this organization')
  .option('--saved-search <id>', SAVED_SEARCH_OPTION_HELP)
  .option(
    '--bigquery-data-environment <n>',
    'Query Builder data environment: 1 production, 2 staging, 3 development'
  )
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm people count -f query.json --json
  dm people count --body '{"locations":[{"type":"state","code":"TX"}]}'
  dm people count --saved-search <id>                     Count a saved people search`
  )
  .action(async (options) => {
    await peopleCount(options);
  });

peopleCmd
  .command('get <id>')
  .description('Get a person by ID (e.g., per_12345)')
  .option('--include-properties', 'Include associated properties')
  .option('--property-limit <n>', 'Maximum associated properties to return when included')
  .option('--fields <csv>', 'Comma-separated field IDs from dm fields')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm people get per_12345
  dm people get per_12345 --fields estimated_household_income,estimated_value --json
  dm people get per_12345 --include-properties --json`
  )
  .action(async (id, options) => {
    await peopleGet(id, options);
  });

peopleCmd
  .command('ids [ids...]')
  .description('Get multiple people by IDs')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--include-properties', 'Include associated properties')
  .option('--property-limit <n>', 'Maximum associated properties to return per person')
  .option('--fields <csv>', 'Comma-separated field IDs from dm fields')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm people ids per_111 per_222 per_333 --json
  dm people ids per_111 per_222 --fields estimated_household_income,estimated_value
  dm people ids --body '{"ids":["per_111","per_222"]}' --include-properties`
  )
  .action(async (ids, options) => {
    await peopleIds({ ...options, ids: ids.length > 0 ? ids : undefined });
  });

const peopleExportCommand = peopleCmd
  .command('export')
  .description('Export people as CSV (up to 1,000,000 records)')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--include-lists <ids>', 'Comma-separated list IDs to include')
  .option('--exclude-lists <ids>', 'Comma-separated list IDs to exclude')
  .option('--exclude-previously-exported', 'Exclude records already exported by this organization')
  .option('--saved-search <id>', SAVED_SEARCH_OPTION_HELP)
  .option(
    '--bigquery-data-environment <n>',
    'Query Builder data environment: 1 production, 2 staging, 3 development'
  )
  .option('--require-phone', 'Only include records where the contact has a phone number')
  .option('--require-email', 'Only include records where the contact has an email address')
  .option('--mobile-only', 'Only include wireless phone numbers')
  .option('--landline-only', 'Only include landline phone numbers')
  .option('--scrub-dnc', 'Exclude contacts on the Do Not Call registry')
  .option(
    '--active-phones-only',
    'Only include phone numbers with active reported phone activity (inactive/unknown excluded)'
  )
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm people export -f query.json --json
  dm people export -f query.json --require-phone --scrub-dnc`
  )
  .action(async (options) => {
    await peopleExport(options);
  });
addExportColumnOptions(peopleExportCommand, 'people');

// ============================================================================
// Enrichment commands
// ============================================================================

const enrichCmd = program
  .command('enrich')
  .description('Enrich data by address, coordinates, email, phone, or name');

enrichCmd
  .command('address [address]')
  .description('Look up a property by street address')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file (JSON or CSV)')
  .option(
    '--contact-audience <audience>',
    'Include contacts: owners, owners_and_family, renters, residents, none'
  )
  .option(
    '--anchor <anchor>',
    'properties (default) or people: return owners, no property credit unless a paid field is requested'
  )
  .option(
    '--require-phone',
    'With --anchor people, leave out (and do not charge) owners without a phone'
  )
  .option('--fields <csv>', 'Comma-separated field IDs from dm fields')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm enrich address "123 Main St, Austin, TX 78704" --json
  dm enrich address "123 Main St, Austin, TX" --contact-audience none --json
  dm enrich address "123 Main St, Austin, TX" --contact-audience owners
  dm enrich address "123 Main St, Austin, TX" --anchor people --require-phone
  dm enrich address -f addresses.csv --json          Batch enrich from CSV
  dm enrich address --body '{"addresses":[{"full_address":"123 Main St, Austin, TX"}]}'`
  )
  .action(async (address, options) => {
    await enrichAddress(address, options);
  });

enrichCmd
  .command('latlng [coords]')
  .description('Look up a property by lat,lng coordinates')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file (JSON or CSV)')
  .option(
    '--contact-audience <audience>',
    'Include contacts: owners, owners_and_family, renters, residents, none'
  )
  .option(
    '--anchor <anchor>',
    'properties (default) or people: return owners, no property credit unless a paid field is requested'
  )
  .option(
    '--require-phone',
    'With --anchor people, leave out (and do not charge) owners without a phone'
  )
  .option('--fields <csv>', 'Comma-separated field IDs from dm fields')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm enrich latlng "30.2672,-97.7431" --json
  dm enrich latlng -f coordinates.csv --contact-audience owners
  dm enrich latlng "30.2672,-97.7431" --anchor people --require-phone --json`
  )
  .action(async (coords, options) => {
    await enrichLatLng(coords, options);
  });

enrichCmd
  .command('apn [apn]')
  .description("Look up a property by Assessor's Parcel Number")
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file (JSON or CSV)')
  .option('--state <code>', 'Narrow by state (e.g., TX)')
  .option('--zip <code>', 'Narrow by ZIP code')
  .option(
    '--contact-audience <audience>',
    'Include contacts: owners, owners_and_family, renters, residents, none'
  )
  .option(
    '--anchor <anchor>',
    'properties (default) or people: return owners, no property credit unless a paid field is requested'
  )
  .option(
    '--require-phone',
    'With --anchor people, leave out (and do not charge) owners without a phone'
  )
  .option('--fields <csv>', 'Comma-separated field IDs from dm fields')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm enrich apn "01-2345-0067" --state TX --json
  dm enrich apn -f parcels.csv --state TX
  dm enrich apn "01-2345-0067" --state TX --anchor people --require-phone --json`
  )
  .action(async (apn, options) => {
    await enrichApn(apn, options);
  });

enrichCmd
  .command('email [email]')
  .description('Look up a person by email address')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file (JSON or CSV)')
  .option('--include-properties', 'Include associated properties')
  .option('--state <code>', 'Narrow by state')
  .option('--zip <code>', 'Narrow by ZIP code')
  .option('--county <fips>', 'Narrow by county FIPS')
  .option('--city <place-id>', 'Narrow by city place ID from dm locations search')
  .option('--fields <csv>', 'Comma-separated field IDs from dm fields')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm enrich email "john@example.com" --json
  dm enrich email "john@example.com" --city 53584 --include-properties
  dm enrich email -f emails.csv --json               Batch enrich from CSV`
  )
  .action(async (email, options) => {
    await enrichEmail(email, options);
  });

enrichCmd
  .command('phone [phone]')
  .description('Look up a person by phone number')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file (JSON or CSV)')
  .option('--include-properties', 'Include associated properties')
  .option('--state <code>', 'Narrow by state')
  .option('--zip <code>', 'Narrow by ZIP code')
  .option('--county <fips>', 'Narrow by county FIPS')
  .option('--city <place-id>', 'Narrow by city place ID from dm locations search')
  .option('--fields <csv>', 'Comma-separated field IDs from dm fields')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm enrich phone "5125551234" --city 53584 --json
  dm enrich phone -f phones.csv --include-properties`
  )
  .action(async (phone, options) => {
    await enrichPhone(phone, options);
  });

enrichCmd
  .command('name [name]')
  .description('Look up people by name (e.g., "David Oster")')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file (JSON or CSV)')
  .option('--state <code>', 'Narrow by state (e.g., TX)')
  .option('--zip <code>', 'Narrow by ZIP code')
  .option('--county <fips>', 'Narrow by county FIPS')
  .option('--city <place-id>', 'Narrow by city place ID from dm locations search')
  .option('--include-properties', 'Include associated properties')
  .option('--estimate-cost', 'Return match count and estimated credits without consuming credits')
  .option('--yes', 'Confirm the estimated credit spend for non-interactive execution')
  .option('--page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--fields <csv>', 'Comma-separated field IDs from dm fields')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm enrich name "David Oster" --city 53584 --json         Estimate automatically
  dm enrich name "David Oster" --state TX --estimate-cost
  dm enrich name "Jane Smith" --zip 78704 --json --yes      Run after approval
  dm enrich name "Jane Smith" --zip 78704 --include-properties --yes
  dm enrich name -f names.csv --state TX`
  )
  .action(async (name, options) => {
    await enrichName(name, options);
  });

// ============================================================================
// Filters & Fields
// ============================================================================

program
  .command('filters')
  .description('List available filters for search queries')
  .option('--source-type <type>', 'Filter by source: properties or people')
  .option('--group-id <id>', 'Filter by group ID')
  .option('--search <term>', 'Search filters by name')
  .option('--page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm filters --json                                  List all filters
  dm filters --source-type properties --search "owner"
  dm filters --source-type people --per-page 100 --json`
  )
  .action(async (options) => {
    await filters(options);
  });

program
  .command('recipes')
  .description('List ready-made searches (the app\'s quick filters) with their exact filters')
  .option('--source-type <type>', 'properties or people')
  .option('--search <words>', 'Words from the request, such as "tired landlords"; closest first')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Recipes are the searches the app offers as quick filters, such as Absentee Owners,
Tired Landlords, Vacant Homes and Real Estate Agents. Copy a recipe's filters into
dm properties count, search or export as they are, then add other filters beside them.
Listing recipes spends no credits.

Examples:
  dm recipes --source-type properties --json
  dm recipes --source-type properties --search "tired landlords" --json
  dm recipes --source-type people --search "agents"`
  )
  .action(async (options) => {
    await recipes(options);
  });

program
  .command('fields')
  .description('List available data fields')
  .option('--source-type <type>', 'Filter by source: properties or people')
  .option('--group-id <id>', 'Filter by group ID')
  .option('--search <term>', 'Search fields by name')
  .option('--page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm fields --json                                   List all fields
  dm fields --source-type properties --search "value"
  dm fields --source-type people --per-page 100 --json`
  )
  .action(async (options) => {
    await fields(options);
  });

// ============================================================================
// Custom Query and companies
// ============================================================================

registerQueryCommands(program);
registerCompanyCommands(program);

// ============================================================================
// Activity commands
// ============================================================================

const activityCmd = program.command('activity').description('View API activity history');

activityCmd
  .command('search')
  .description('Search past API activity')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option(
    '-t, --types <types...>',
    'Filter by activity types (e.g., search_properties enrich_address)'
  )
  .option('-q, --query <text>', 'Free-text search across activity')
  .option('--page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm activity search --json
  dm activity search --types search_properties enrich_address
  dm activity search --query "Austin" --page 2 --json`
  )
  .action(async (options) => {
    await activitySearch(options);
  });

activityCmd
  .command('get <id>')
  .description('Get details of a specific activity record')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm activity get act_abc123 --json`
  )
  .action(async (id, options) => {
    await activityGet(id, options);
  });

// ============================================================================
// Address validation
// ============================================================================

const addressesCmd = program
  .command('addresses')
  .description('Autocomplete, validate, and standardize addresses');

addressesCmd
  .command('autocomplete <query>')
  .alias('complete')
  .description('Suggest street addresses and normalized DealMachine locations')
  .option('--scope <scope>', 'Suggestion scope: all, address, location', 'all')
  .option('--state <code>', 'Prefer a state (two-letter abbreviation, e.g., TX)')
  .option('--limit <n>', 'Maximum suggestions (default 5, max 10)', '5')
  .option('--latitude <number>', 'Latitude for nearby address ranking')
  .option('--longitude <number>', 'Longitude for nearby address ranking')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm addresses autocomplete "1200 Barton Springs" --state TX
  dm addresses autocomplete "46 Joyce St" --limit 5 --json`
  )
  .action(async (query, options) => {
    await addressesAutocomplete({ query, ...options });
  });

addressesCmd
  .command('validate [address]')
  .description('Validate addresses via USPS')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm addresses validate "123 Main St, Austin, TX 78704" --json
  dm addresses validate -f addresses.json`
  )
  .action(async (address, options) => {
    await addressesValidate(address, options);
  });

// ============================================================================
// Tasks commands
// ============================================================================

const tasksCmd = program
  .command('tasks')
  .description('Manage tasks (create, list, update, complete, delete)');

tasksCmd
  .command('list')
  .alias('ls')
  .description('List tasks')
  .option('--status <status>', 'Filter by status: open, completed, all')
  .option('--search <term>', 'Search tasks by title')
  .option('--assigned-to <userId>', 'Filter by assigned user ID')
  .option('--deal <id>', "Only this deal's tasks (deal UUID or numeric id). Needs Deals; otherwise not found")
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm tasks list --json
  dm tasks list --status open --assigned-to 123
  dm tasks list --search "follow up" --per-page 50
  dm tasks list --deal 8f3c2a10-5b7e-4d21-9c6a-2e4b1f0d7a93 --status open`
  )
  .action(async (options) => {
    await tasksList({
      status: options.status,
      search: options.search,
      assignedToUserId: options.assignedTo,
      dealId: options.deal,
      page: options.page,
      perPage: options.perPage,
      json: options.json,
    });
  });

tasksCmd
  .command('get <id>')
  .description('Get task details')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm tasks get task_abc123 --json`
  )
  .action(async (id, options) => {
    await tasksGet(id, options);
  });

tasksCmd
  .command('create')
  .description('Create a task')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm tasks create --body '{"title":"Call owner","due_date":"2025-01-15"}' --json
  dm tasks create -f task.json`
  )
  .action(async (options) => {
    await tasksCreate(options);
  });

tasksCmd
  .command('update <id>')
  .description('Update a task')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm tasks update task_abc123 --body '{"is_completed":true}' --json`
  )
  .action(async (id, options) => {
    await tasksUpdate(id, options);
  });

tasksCmd
  .command('delete <id>')
  .description('Delete a task')
  .option('--dry-run', 'Preview what would be deleted without making changes')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm tasks delete task_abc123
  dm tasks delete task_abc123 --dry-run   Preview deletion`
  )
  .action(async (id, options) => {
    if (options.dryRun) {
      console.log(`Would delete task ${id}.`);
      console.log('No changes made (--dry-run).');
      return;
    }
    await tasksDelete(id, options);
  });

// ============================================================================
// Driving commands
// ============================================================================

const drivingCmd = program.command('driving').description('Read recorded drive history');

drivingCmd
  .command('list')
  .alias('ls')
  .description('List recorded drives')
  .option('--driver-user-id <id>', 'Only drives by this user')
  .option('--mode <mode>', 'free_drive, route_plan, or area_drive')
  .option('--started-after <date>', 'Inclusive start date or timestamp')
  .option('--started-before <date>', 'Inclusive end date or timestamp')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page (max 100)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm driving list
  dm driving list --mode free_drive --started-after 2026-08-01 --json`
  )
  .action(async (options) => {
    await drivingList(options);
  });

drivingCmd
  .command('get <id>')
  .description('Show a drive with visits, events, and prospects added')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm driving get drive_session_501
  dm driving get drive_route_7 --json`
  )
  .action(async (id, options) => {
    await drivingGet(id, options);
  });

// ============================================================================
// Prospects commands
// ============================================================================

const prospectsCmd = program
  .command('prospects')
  .description('Work prospects: add, list, archive, notes, files, photos, tags, activity');

prospectsCmd
  .command('list')
  .alias('ls')
  .description('List prospects')
  .option('--record-type <type>', 'property (default) or person')
  .option('--lifecycle <lifecycle>', 'active (default), opportunity, or archived')
  .option('--source <source>', 'Filter by source, e.g. driving, import, api, cli, or mcp')
  .option('--source-group <group>', 'd4d (added while driving) or map (added any other way)')
  .option('--added-by <ids>', 'Comma-separated user IDs who added the prospect, e.g. 7,12')
  .option('--added-after <date>', 'Added on or after this date or ISO date-time (dates are UTC)')
  .option('--added-before <date>', 'Added before this date or ISO date-time (dates are UTC)')
  .option('--status <statuses>', 'Comma-separated: hot, warm, cold, follow_up, do_not_contact, none')
  .option('--mail-returned', 'Only prospects that had a postcard returned to sender')
  .option(
    '--mail-activity <state>',
    'never (no postcard ever went out), active (being mailed now), or idle (nothing scheduled)'
  )
  .option('--mailed-more-than <n>', 'Only prospects mailed more than this many times (0 to 999)')
  .option('--mailed-fewer-than <n>', 'Only prospects mailed fewer than this many times (1 to 999)')
  .option('--note-state <state>', 'has (at least one note) or none (0 notes)')
  .option('--notes-more-than <n>', 'Only prospects with more than this many notes (0 to 9999)')
  .option('--notes-fewer-than <n>', 'Only prospects with fewer than this many notes (1 to 9999)')
  .option('--favorites', 'Only starred prospects')
  .option('--list <listId>', 'Only members of this list')
  .option('--tag <tagId>', 'Only prospects with this tag, e.g. tag_31')
  .option('--include-tags <ids>', 'Match any of these comma-separated tag IDs')
  .option('--exclude-tags <ids>', 'Exclude any of these comma-separated tag IDs at the same time')
  .option('--search <term>', 'Address words for properties; name or city for people')
  .option(
    '--sort <order>',
    'newest (default), oldest, most_lists, fewest_lists, most_notes, or fewest_notes'
  )
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page (max 100)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm prospects list
  dm prospects list --source driving
  dm prospects list --source-group d4d --added-after 2026-10-01 --status hot,warm
  dm prospects list --mail-activity never
  dm prospects list --mail-returned --mailed-more-than 2
  dm prospects list --note-state has --sort most_notes
  dm prospects list --lifecycle opportunity --tag tag_31
  dm prospects list --record-type person --search "austin" --json`
  )
  .action(async (options) => {
    await prospectsList(options);
  });

prospectsCmd
  .command('get <id>')
  .description('Show one prospect')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectsGet(id, options);
  });

prospectsCmd
  .command('get-by-record <recordId>')
  .description('Find a prospect by its property, person, or company record ID')
  .option('--record-type <type>', 'property (default), person, or company')
  .option('--json', 'Output as JSON')
  .action(async (recordId, options) => {
    await prospectsGetByRecord({ ...options, recordId });
  });

prospectsCmd
  .command('add')
  .description('Track records as prospects (up to 1,000)')
  .option('--ids <csv>', 'Comma-separated record IDs, e.g. prop_123,prop_456')
  .option('--record-type <type>', 'property (default), person, or company')
  .option('--favorite', 'Also star them')
  .option('--body <json>', 'Request body as JSON')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm prospects add --ids prop_12345,prop_67890
  dm prospects add --ids person_777 --record-type person --favorite`
  )
  .action(async (options) => {
    await prospectsAdd(options);
  });

prospectsCmd
  .command('archive [id]')
  .description(
    'Archive a prospect, or the prospects for up to 1,000 records with --ids (ends their mail and keeps their lists)'
  )
  .option('--ids <csv>', 'Comma-separated record IDs to archive in bulk, e.g. prop_123,prop_456')
  .option('--record-type <type>', 'With --ids: property (default), person, or company')
  .option('--no-cascade', 'Skip optional archive cleanup; mail always ends and deals stay open')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm prospects archive prospect_8812
  dm prospects archive --ids prop_12345,prop_67890
  dm prospects archive --ids person_777,person_778 --record-type person`
  )
  .action(async (id, options) => {
    await prospectsArchive(id, {
      json: options.json,
      noCascade: options.cascade === false,
      ids: options.ids,
      recordType: options.recordType,
    });
  });

prospectsCmd
  .command('remove <id>')
  .alias('rm')
  .description('Archive a prospect through the remove endpoint')
  .option('--no-cascade', 'Skip optional archive cleanup; mail always ends and deals stay open')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectsRemove(id, { json: options.json, noCascade: options.cascade === false });
  });

prospectsCmd
  .command('end-mail <id>')
  .description('End mail for one prospect without archiving it')
  .option('--yes', 'Skip the confirmation (required for agents, scripts and --json)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm prospects end-mail prospect_8812
  dm prospects end-mail prospect_8812 --yes --json

Unsent mail for the prospect is cancelled and it leaves every campaign it is in.
Those campaigns carry on for their other prospects. Mail already printed still delivers.
The prospect keeps its lifecycle, status and tags.`
  )
  .action(async (id, options) => {
    await prospectsEndMail(id, { yes: options.yes, json: options.json });
  });

prospectsCmd
  .command('reactivate [id]')
  .description('Return an archived prospect to active, or many by record ID with --ids')
  .option('--ids <csv>', 'Comma-separated record IDs to restore in bulk, e.g. prop_123,prop_456')
  .option('--record-type <type>', 'With --ids: property (default), person, or company')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectsReactivate(id, {
      json: options.json,
      ids: options.ids,
      recordType: options.recordType,
    });
  });

prospectsCmd
  .command('opportunity <id>')
  .description('Mark a prospect as an opportunity')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectsOpportunity(id, options);
  });

prospectsCmd
  .command('favorite <id>')
  .description('Star a prospect (or --off to unstar)')
  .option('--off', 'Remove the star')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectsFavorite(id, options);
  });

prospectsCmd
  .command('check')
  .description('See which records are prospects')
  .requiredOption('--ids <csv>', 'Comma-separated record IDs (max 500)')
  .option('--record-type <type>', 'property (default), person, or company')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    await prospectsCheck(options);
  });

prospectsCmd
  .command('counts')
  .description('Prospect counts by lifecycle and record type')
  .option('--list <listId>', 'Count only members of this list')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    await prospectsCounts(options);
  });

prospectsCmd
  .command('activity <id>')
  .description('Show the prospect activity feed')
  .option(
    '--category <category>',
    'record, note, tag, list, communication, crm, driving, enrichment'
  )
  .option('--since <iso>', 'Only activity after this ISO 8601 time')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page (max 100)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectsActivity(id, options);
  });

const prospectNotesCmd = prospectsCmd.command('notes').description('Notes on a prospect');
prospectNotesCmd
  .command('list <id>')
  .description('List notes')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectNotesList(id, options);
  });
prospectNotesCmd
  .command('get <id> <noteId>')
  .description('Show one note')
  .option('--json', 'Output as JSON')
  .action(async (id, noteId, options) => {
    await prospectNotesGet(id, noteId, options);
  });
prospectNotesCmd
  .command('add <id> [text]')
  .description('Add a note')
  .option('--body <json>', 'Request body as JSON ({"body": "..."})')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `\nExamples:\n  dm prospects notes add prospect_8812 "Owner wants an offer by Friday"`
  )
  .action(async (id, text, options) => {
    await prospectNotesAdd(id, text, options);
  });
prospectNotesCmd
  .command('edit <id> <noteId> <text>')
  .description('Edit a note')
  .option('--json', 'Output as JSON')
  .action(async (id, noteId, text, options) => {
    await prospectNotesEdit(id, noteId, text, options);
  });
prospectNotesCmd
  .command('remove <id> <noteId>')
  .alias('rm')
  .description('Delete a note')
  .option('--json', 'Output as JSON')
  .action(async (id, noteId, options) => {
    await prospectNotesRemove(id, noteId, options);
  });

const prospectFilesCmd = prospectsCmd.command('files').description('Files on a prospect');
prospectFilesCmd
  .command('list <id>')
  .description('List files')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectFilesList(id, options);
  });
prospectFilesCmd
  .command('upload <id> <path>')
  .description('Attach a local file (up to 25 MB)')
  .option('--content-type <mime>', 'MIME type, e.g. application/pdf')
  .option('--name <fileName>', 'Name to show instead of the local file name')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `\nExamples:\n  dm prospects files upload prospect_8812 ./inspection.pdf --content-type application/pdf`
  )
  .action(async (id, path, options) => {
    await prospectFilesUpload(id, path, options);
  });
prospectFilesCmd
  .command('download <id> <fileId>')
  .description('Download a file')
  .option('-o, --out <path>', 'Where to save it')
  .option('--json', 'Print the signed URL instead of downloading')
  .action(async (id, fileId, options) => {
    await prospectFilesDownload(id, fileId, options);
  });
prospectFilesCmd
  .command('remove <id> <fileId>')
  .alias('rm')
  .description('Delete a file')
  .option('--json', 'Output as JSON')
  .action(async (id, fileId, options) => {
    await prospectFilesRemove(id, fileId, options);
  });

const prospectPhotosCmd = prospectsCmd
  .command('photos')
  .description('Property photos on a prospect');
prospectPhotosCmd
  .command('list <id>')
  .description('List photos')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectPhotosList(id, options);
  });
prospectPhotosCmd
  .command('add <id>')
  .description('Add a photo from a local file (under 700 KB) or a public https URL')
  .option('--file <path>', 'Local JPEG, PNG, or WebP')
  .option('--url <url>', 'Public https image URL (up to 10 MB)')
  .option(
    '--type <type>',
    'street_view, property_front, property_side, property_back, condition, damage, other'
  )
  .option('--caption <text>', 'Caption')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectPhotosAdd(id, options);
  });
prospectPhotosCmd
  .command('remove <id> <photoId>')
  .alias('rm')
  .description('Delete a photo')
  .option('--json', 'Output as JSON')
  .action(async (id, photoId, options) => {
    await prospectPhotosRemove(id, photoId, options);
  });

const prospectTagsCmd = prospectsCmd.command('tags').description('Tags on a prospect');
prospectTagsCmd
  .command('list <id>')
  .description('Show the catalog with what is assigned')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectTagsList(id, options);
  });
prospectTagsCmd
  .command('set <id>')
  .description('Replace the prospect tags with exactly these')
  .requiredOption('--ids <csv>', 'Comma-separated tag IDs (empty string clears)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await prospectTagsSet(id, options);
  });
prospectTagsCmd
  .command('add <id> <tagId>')
  .description('Add one tag')
  .option('--json', 'Output as JSON')
  .action(async (id, tagId, options) => {
    await prospectTagsAdd(id, tagId, options);
  });
prospectTagsCmd
  .command('remove <id> <tagId>')
  .alias('rm')
  .description('Remove one tag')
  .option('--json', 'Output as JSON')
  .action(async (id, tagId, options) => {
    await prospectTagsRemove(id, tagId, options);
  });

// ============================================================================
// Tags commands (catalog)
// ============================================================================

const tagsCmd = program.command('tags').description('Manage the prospect tag catalog');

tagsCmd
  .command('list')
  .alias('ls')
  .description('List built-in and workspace tags')
  .option('--include-inactive', 'Show archived tags too')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    await tagsList(options);
  });

tagsCmd
  .command('get <id>')
  .description('Show one tag')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await tagsGet(id, options);
  });

tagsCmd
  .command('create')
  .description('Create a workspace tag')
  .requiredOption('--name <name>', 'Tag name (unique in the workspace)')
  .option('--description <text>', 'What the tag means')
  .option('--color <variant>', 'default, secondary, info, warning, or destructive')
  .option('--order <n>', 'Sort order (lower first)')
  .option('--json', 'Output as JSON')
  .addHelpText('after', `\nExamples:\n  dm tags create --name Probate --color info`)
  .action(async (options) => {
    await tagsCreate(options);
  });

tagsCmd
  .command('update <id>')
  .description('Change a workspace tag')
  .option('--name <name>', 'New name')
  .option('--description <text>', 'New description')
  .option('--color <variant>', 'default, secondary, info, warning, or destructive')
  .option('--order <n>', 'Sort order')
  .option('--archive', 'Hide the tag without removing it from prospects')
  .option('--restore', 'Show an archived tag again')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await tagsUpdate(id, options);
  });

tagsCmd
  .command('delete <id>')
  .description('Delete a workspace tag')
  .option('--force', 'Remove it from every prospect first')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await tagsDelete(id, options);
  });

tagsCmd
  .command('reorder')
  .description('Set the display order of workspace tags')
  .requiredOption('--ids <csv>', 'Comma-separated tag IDs in the order you want')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    await tagsReorder(options);
  });

// ============================================================================
// Webhooks commands
// ============================================================================

const webhooksCmd = program
  .command('webhooks')
  .description('Receive prospect and list events at your own URLs');

webhooksCmd
  .command('list')
  .alias('ls')
  .description('List webhooks with their health')
  .option('--include-zapier', 'Also show subscriptions the Zapier app created')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    await webhooksList(options);
  });

webhooksCmd
  .command('get <id>')
  .description('Show one webhook')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await webhooksGet(id, options);
  });

webhooksCmd
  .command('create')
  .description('Register a URL (the signing secret is shown once)')
  .requiredOption('--url <url>', 'Public https URL that accepts POST requests')
  .requiredOption(
    '--events <csv>',
    'Event types, e.g. prospect.added,prospect.tags_changed (or prospect.* or *)'
  )
  .option('--description <text>', 'What this webhook is for')
  .option('--batch-max <n>', 'Most events per request (1 to 100, default 50)')
  .option('--include-contacts', 'Include phone numbers and emails on person prospects')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm webhooks create --url https://example.com/hooks/dm --events prospect.added
  dm webhooks create --url https://example.com/hooks/dm --events "prospect.*" --batch-max 10`
  )
  .action(async (options) => {
    await webhooksCreate(options);
  });

webhooksCmd
  .command('update <id>')
  .description('Change a webhook or turn it on or off')
  .option('--url <url>', 'New URL')
  .option('--events <csv>', 'New event types')
  .option('--description <text>', 'New description')
  .option('--batch-max <n>', 'Most events per request')
  .option('--include-contacts', 'Include contact data')
  .option('--no-include-contacts', 'Stop including contact data')
  .option('--enable', 'Turn on (also clears a failure lockout)')
  .option('--disable', 'Turn off')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await webhooksUpdate(id, {
      ...options,
      includeContacts: options.includeContacts === true ? true : undefined,
      noIncludeContacts: options.includeContacts === false ? true : undefined,
    });
  });

webhooksCmd
  .command('delete <id>')
  .description('Delete a webhook and its delivery log')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await webhooksDelete(id, options);
  });

webhooksCmd
  .command('test <id>')
  .description('Send a signed ping event now and show the response')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await webhooksTest(id, options);
  });

webhooksCmd
  .command('rotate-secret <id>')
  .description('Issue a new signing secret (the old one works for 24 hours)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await webhooksRotateSecret(id, options);
  });

webhooksCmd
  .command('deliveries <id>')
  .description('Show the delivery log')
  .option('--status <status>', 'pending, processing, delivered, failed, abandoned, or skipped')
  .option('--event-type <type>', 'Only this event type')
  .option('--since <iso>', 'Only deliveries after this ISO 8601 time')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page (max 100)')
  .option('--json', 'Output as JSON')
  .action(async (id, options) => {
    await webhooksDeliveries(id, options);
  });

webhooksCmd
  .command('delivery <id> <deliveryId>')
  .description('Show one delivery attempt')
  .option('--json', 'Output as JSON')
  .action(async (id, deliveryId, options) => {
    await webhooksDeliveryGet(id, deliveryId, options);
  });

webhooksCmd
  .command('redeliver <id> [deliveryId]')
  .description('Send a delivery again, or every delivery since a time')
  .option('--since <iso>', 'Resend everything created after this ISO 8601 time')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm webhooks redeliver whk_12 dlv_9001
  dm webhooks redeliver whk_12 --since 2026-08-26T00:00:00Z`
  )
  .action(async (id, deliveryId, options) => {
    await webhooksRedeliver(id, deliveryId, options);
  });

webhooksCmd
  .command('events')
  .description('List event types, or print an example body')
  .option('--example <type>', 'Print the full example request body for one event type')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    await webhooksEvents(options);
  });

// ============================================================================
// Mail commands
// ============================================================================

const mailCmd = program
  .command('mail')
  .description('Manage direct mail campaigns, designs, return addresses, and wallet');

// ── Campaigns ──

const mailCampaignsCmd = mailCmd
  .command('campaigns')
  .alias('camp')
  .description('Manage mail campaigns');

mailCampaignsCmd
  .command('list')
  .alias('ls')
  .description('List mail campaigns')
  .option(
    '--status <status>',
    'Filter by status: draft, ready, active, paused, ended, archived (completed and cancelled still work)'
  )
  .option('--accepting-properties', 'Only campaigns that properties can be added to now')
  .option('--search <term>', 'Search by campaign name')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns list --json
  dm mail camp ls --status active
  dm mail campaigns list --accepting-properties --json
  dm mail campaigns list --search "Austin" --per-page 50

Statuses: draft, ready, active, paused, ended. Completed and Cancelled campaigns show as ended.`
  )
  .action(async (options) => {
    await mailCampaignsList(options);
  });

mailCampaignsCmd
  .command('create')
  .description('Create a mail campaign')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns create -f campaign.json --json
  dm mail campaigns create --body '{"name":"Austin Owners","property_ids":[123],"address_to":"owner","steps":[{"design_prompt":"Professional postcard"}]}'

Note: Set "launch": true in body to send immediately, or leave as draft.
Set "accepts_properties": true to keep adding properties after the campaign starts.
Leave out property_ids, contact_ids and list_ids to save a Ready campaign with no properties
and no charge; it always accepts properties. Add properties later with:
dm mail campaigns add-properties <id>`
  )
  .action(async (options) => {
    await mailCampaignsCreate(options);
  });

mailCampaignsCmd
  .command('get <id>')
  .description('Get campaign details')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns get camp_abc123 --json`
  )
  .action(async (id, options) => {
    await mailCampaignsGet(id, options);
  });

mailCampaignsCmd
  .command('update <id>')
  .description('Update a draft campaign')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns update camp_abc123 --body '{"name":"Updated Name"}' --json

Note: Only draft campaigns can be updated.`
  )
  .action(async (id, options) => {
    await mailCampaignsUpdate(id, options);
  });

mailCampaignsCmd
  .command('delete <id>')
  .description('Cancel a campaign (same as end, without the confirmation)')
  .option('--dry-run', 'Preview what would be cancelled without making changes')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns delete camp_abc123
  dm mail campaigns delete camp_abc123 --dry-run

Note: Active campaigns will stop sending. Already-submitted mail cannot be recalled.`
  )
  .action(async (id, options) => {
    if (options.dryRun) {
      console.log(`Would cancel campaign ${id}. Already-submitted mail cannot be recalled.`);
      console.log('No changes made (--dry-run).');
      return;
    }
    await mailCampaignsDelete(id, options);
  });

mailCampaignsCmd
  .command('send <id>')
  .description('Launch a draft campaign')
  .option('--dry-run', 'Check cost estimate without launching')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns send camp_abc123 --json
  dm mail campaigns send camp_abc123 --dry-run   Check cost before sending

Note: Verify wallet balance first with: dm mail wallet balance`
  )
  .action(async (id, options) => {
    if (options.dryRun) {
      await mailCampaignsCostEstimate(id, options);
      return;
    }
    await mailCampaignsSend(id, options);
  });

mailCampaignsCmd
  .command('pause <id>')
  .description('Pause an active or ready campaign')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns pause camp_abc123`
  )
  .action(async (id, options) => {
    await mailCampaignsPause(id, options);
  });

mailCampaignsCmd
  .command('resume <id>')
  .description('Resume a paused campaign')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns resume camp_abc123`
  )
  .action(async (id, options) => {
    await mailCampaignsResume(id, options);
  });

mailCampaignsCmd
  .command('recipients <id>')
  .description('List campaign recipients')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns recipients camp_abc123 --json
  dm mail campaigns recipients camp_abc123 --per-page 100`
  )
  .action(async (id, options) => {
    await mailCampaignsRecipients(id, options);
  });

mailCampaignsCmd
  .command('analytics <id>')
  .description('Get campaign delivery and response analytics')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns analytics camp_abc123 --json`
  )
  .action(async (id, options) => {
    await mailCampaignsAnalytics(id, options);
  });

mailCampaignsCmd
  .command('cost-estimate <id>')
  .description('Estimate campaign cost before sending')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns cost-estimate camp_abc123 --json`
  )
  .action(async (id, options) => {
    await mailCampaignsCostEstimate(id, options);
  });

mailCampaignsCmd
  .command('add-properties <id>')
  .description('Add properties to a Ready, Active or Paused campaign; each starts at step 1')
  .requiredOption(
    '--property-ids <ids...>',
    'Property IDs, space or comma separated (up to 5,000)'
  )
  .requiredOption('--recipient <recipient>', 'Who receives the mail: owner or resident')
  .option('--yes', 'Skip the confirmation (required for agents, scripts and --json)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns add-properties camp_abc123 --property-ids 101 102 --recipient owner
  dm mail campaigns add-properties camp_abc123 --property-ids 101,102 --recipient resident --yes --json

Shows the charge due today and later, then asks before adding. Without --yes, agents and
scripts get the estimate only and nothing is added. Pieces going out today are charged now;
later pieces are charged as they go out. Skipped properties are listed with a reason.`
  )
  .action(async (id, options) => {
    await mailCampaignsAddProperties(id, options);
  });

mailCampaignsCmd
  .command('estimate-add <id>')
  .description('Estimate the cost of adding properties to a campaign')
  .requiredOption('--count <n>', 'Number of properties to add (1 to 5,000)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns estimate-add camp_abc123 --count 25 --json`
  )
  .action(async (id, options) => {
    await mailCampaignsEstimateAdd(id, options);
  });

mailCampaignsCmd
  .command('end <id>')
  .description('End a campaign permanently')
  .option('--yes', 'Skip the confirmation (required for agents, scripts and --json)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns end camp_abc123
  dm mail campaigns end camp_abc123 --yes --json

Ending is permanent. Unsent mail stops and the campaign cannot be paused, resumed or added to.
Mail already printed still delivers. To reuse its steps, create a new campaign.`
  )
  .action(async (id, options) => {
    await mailCampaignsEnd(id, options);
  });

mailCampaignsCmd
  .command('archive <id>')
  .description('Archive an ended campaign and cancel its unsent mail')
  .option('--yes', 'Skip the confirmation (required for agents, scripts and --json)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail campaigns archive camp_abc123
  dm mail campaigns archive camp_abc123 --yes --json

Archiving preserves history and stops reminders. Unsent mail stops and the campaign cannot be paused, resumed or added to.
Mail already printed still delivers. To reuse its steps, create a new campaign.`
  )
  .action(async (id, options) => {
    await mailCampaignsArchive(id, options);
  });

// ── Designs ──

const mailDesignsCmd = mailCmd.command('designs').description('Manage postcard designs');

mailDesignsCmd
  .command('list')
  .alias('ls')
  .description('List designs')
  .option('--status <status>', 'Filter by status: draft, active, archived')
  .option('--size <size>', 'Filter by size: 4x6, 6x9, 6x11')
  .option('--search <term>', 'Search by name')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail designs list --json
  dm mail designs list --status active --size 4x6
  dm mail designs list --search "professional"`
  )
  .action(async (options) => {
    await mailDesignsList(options);
  });

mailDesignsCmd
  .command('create')
  .description('Create a postcard design')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail designs create --body '{"name":"My Card","prompt":"Professional real estate postcard","size":"4x6"}' --json
  dm mail designs create -f design.json

Note: Provide either "prompt" (AI-generated) or "html_front" (custom HTML).`
  )
  .action(async (options) => {
    await mailDesignsCreate(options);
  });

mailDesignsCmd
  .command('get <id>')
  .description('Get design details')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail designs get des_abc123 --json`
  )
  .action(async (id, options) => {
    await mailDesignsGet(id, options);
  });

mailDesignsCmd
  .command('update <id>')
  .description('Update a design')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail designs update des_abc123 --body '{"name":"Updated Name","publish":true}' --json

Note: Set "publish": true to promote draft HTML to active.`
  )
  .action(async (id, options) => {
    await mailDesignsUpdate(id, options);
  });

mailDesignsCmd
  .command('delete <id>')
  .description('Delete a design')
  .option('--dry-run', 'Preview what would be deleted without making changes')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail designs delete des_abc123
  dm mail designs delete des_abc123 --dry-run

Note: Designs used in active campaigns cannot be deleted.`
  )
  .action(async (id, options) => {
    if (options.dryRun) {
      console.log(`Would delete design ${id}.`);
      console.log('No changes made (--dry-run).');
      return;
    }
    await mailDesignsDelete(id, options);
  });

// ── Return Addresses ──

const mailAddressesCmd = mailCmd
  .command('return-addresses')
  .alias('addr')
  .description('Manage return addresses for mail campaigns');

mailAddressesCmd
  .command('list')
  .alias('ls')
  .description('List return addresses')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail return-addresses list --json
  dm mail addr ls --json`
  )
  .action(async (options) => {
    await mailReturnAddressesList(options);
  });

mailAddressesCmd
  .command('create')
  .description('Create a return address (USPS-validated)')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail addr create --body '{"name":"DealMachine","address_1":"123 Main St","city":"Austin","state":"TX","zip":"78704"}' --json
  dm mail addr create --body '{"name":"Office","label":"HQ","address_1":"456 Oak","city":"Dallas","state":"TX","zip":"75201","set_as_default":true}'`
  )
  .action(async (options) => {
    await mailReturnAddressesCreate(options);
  });

mailAddressesCmd
  .command('get <id>')
  .description('Get return address details')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail addr get addr_abc123 --json`
  )
  .action(async (id, options) => {
    await mailReturnAddressesGet(id, options);
  });

mailAddressesCmd
  .command('update <id>')
  .description('Update a return address (re-validated by USPS)')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail addr update addr_abc123 --body '{"name":"New Name"}' --json`
  )
  .action(async (id, options) => {
    await mailReturnAddressesUpdate(id, options);
  });

mailAddressesCmd
  .command('delete <id>')
  .description('Delete a return address')
  .option('--dry-run', 'Preview what would be deleted without making changes')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail addr delete addr_abc123
  dm mail addr delete addr_abc123 --dry-run

Note: Cannot delete the default address. Set another as default first.`
  )
  .action(async (id, options) => {
    if (options.dryRun) {
      console.log(`Would delete return address ${id}.`);
      console.log('No changes made (--dry-run).');
      return;
    }
    await mailReturnAddressesDelete(id, options);
  });

mailAddressesCmd
  .command('set-default <id>')
  .description('Set a return address as the default')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail addr set-default addr_abc123`
  )
  .action(async (id, options) => {
    await mailReturnAddressesSetDefault(id, options);
  });

// ── Wallet ──

const mailWalletCmd = mailCmd
  .command('wallet')
  .description('Manage mail wallet balance and transactions');

mailWalletCmd
  .command('balance')
  .description('Get wallet balance')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail wallet balance --json`
  )
  .action(async (options) => {
    await mailWalletBalance(options);
  });

mailWalletCmd
  .command('add-funds')
  .description('Add credits to your mail wallet ($50–$10,000)')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail wallet add-funds --body '{"amount_cents":5000}' --json                      Add $50
  dm mail wallet add-funds --body '{"amount_cents":10000,"payment_method_id":"pm_..."}' --json`
  )
  .action(async (options) => {
    await mailWalletAddFunds(options);
  });

mailWalletCmd
  .command('transactions')
  .alias('txns')
  .description('List wallet transactions')
  .option('--type <type>', 'Filter by type: purchase, spend, refund')
  .option('--reference-type <type>', 'Filter by reference type: campaign, stripe_payment')
  .option('--campaign-id <id>', 'Filter by campaign ID')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail wallet transactions --json
  dm mail wallet txns --type spend --campaign-id camp_abc123
  dm mail wallet transactions --type purchase --per-page 50`
  )
  .action(async (options) => {
    await mailWalletTransactions(options);
  });

mailWalletCmd
  .command('pricing')
  .description('Get postcard pricing for your plan')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail wallet pricing --json`
  )
  .action(async (options) => {
    await mailWalletPricing(options);
  });

// ── Settings ──

const mailSettingsCmd = mailCmd
  .command('settings')
  .description('View and update organization-level mail defaults');

mailSettingsCmd
  .command('get')
  .description('Get organization mail settings')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail settings get --json`
  )
  .action(async (options) => {
    await mailSettingsGet(options);
  });

mailSettingsCmd
  .command('update')
  .description('Update organization mail settings (partial; pass null to clear a field)')
  .option('--body <json>', 'Request body as JSON string')
  .option('-f, --file <path>', 'Read request body from a JSON file')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail settings update --body '{"default_postcard_size":"6x9","default_sender_name":"DealMachine"}' --json
  dm mail settings update --body '{"default_qr_code_url":null}'`
  )
  .action(async (options) => {
    await mailSettingsUpdate(options);
  });

// ── Analytics (account-wide) ──

const mailAnalyticsCmd = mailCmd
  .command('analytics')
  .description('View account-wide mail analytics');

mailAnalyticsCmd
  .command('summary')
  .description('Account-wide totals plus per-campaign engagement')
  .option('--start-date <date>', 'Start of date range (ISO, by campaign launch date)')
  .option('--end-date <date>', 'End of date range (ISO)')
  .option('--launched-only', 'Only include launched campaigns')
  .option('-p, --page <n>', 'Page number')
  .option('--per-page <n>', 'Results per page')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail analytics summary --json
  dm mail analytics summary --launched-only --per-page 50`
  )
  .action(async (options) => {
    await mailAnalyticsSummary(options);
  });

mailAnalyticsCmd
  .command('timeseries')
  .description('Time series for a single metric, bucketed by day or week')
  .option('--metric <metric>', 'Metric: sent, delivered, scans, open_rate (default sent)')
  .option('--group-by <bucket>', 'Bucket size: day or week (default day)')
  .option('--days <n>', 'Days back from today when no date range given (1-365, default 30)')
  .option('--start-date <date>', 'Start of date range (ISO; overrides --days)')
  .option('--end-date <date>', 'End of date range (ISO, defaults to now)')
  .option('--json', 'Output as JSON')
  .addHelpText(
    'after',
    `
Examples:
  dm mail analytics timeseries --json
  dm mail analytics timeseries --metric open_rate --group-by week --days 90`
  )
  .action(async (options) => {
    await mailAnalyticsTimeseries(options);
  });

// ============================================================================
// Dev commands (local DB operations)
// ============================================================================

const devCmd = program
  .command('dev')
  .description('Local development utilities (requires Docker MySQL)');

const devLicenseCmd = devCmd.command('license').description('Manage API key licenses');

devLicenseCmd
  .command('add <key_id>')
  .description('Add a license to an API key')
  .requiredOption('--type <type>', 'License type: state, county, zip_code, or unlimited')
  .option('--code <code>', 'Location code (state abbrev, FIPS, or ZIP)')
  .option('--expires <date>', 'Expiration date (ISO format)')
  .action(async (keyId, options) => {
    await licenseAdd(keyId, options);
  });

devLicenseCmd
  .command('list [key_id]')
  .description('List licenses (optionally filter by key_id)')
  .action(async (keyId) => {
    await licenseList(keyId);
  });

devLicenseCmd
  .command('remove <license_id>')
  .description('Remove a license by ID')
  .action(async (licenseId) => {
    await licenseRemove(licenseId);
  });

// ============================================================================
// Parse and execute
// ============================================================================

function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    // Importing the program must not depend on the caller's entry file existing.
    return false;
  }
}

if (isMainModule()) {
  program.parse();
}
