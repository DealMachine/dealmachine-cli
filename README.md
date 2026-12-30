# DealMachine CLI

Maintainers: [agent instructions](AGENTS.md), [development](docs/development.md), [current Command reference](docs/commands.md), and [npm releases](docs/releases.md).

DealMachine CLI (`dm`) -- property intelligence from the command line.

**Try it free:** `npm install -g dealmachine`, then `dm signup`. Your browser opens, you sign up, and the terminal carries on connected. A workspace that has never had a plan gets 1,000 one-time credits for property and company records, with no card. People records, phones and emails need a plan.

A standalone Commander.js CLI that talks to the DealMachine REST API. Provides Commands for authentication, property and people research, enrichment, lists, prospects, tags, webhooks, mail and developer utilities. Compiles to ESM JavaScript via `tsc`.

This package has **zero** `@dealmachine/*` dependencies -- it is a self-contained binary that communicates exclusively through the public API.

---

## AI agent integrations

This repository is also the public distribution package for the DealMachine MCP server and DealMachine skill.

- Hosted MCP server: `https://mcp.dealmachine.com`
- API documentation: `https://api.docs.dealmachine.com`
- Account and API keys: `https://dealmachine.com/settings/developer`
- Privacy policy: `https://dealmachine.com/privacy-policy`
- Terms of service: `https://dealmachine.com/terms-of-service`
- Support: `support@dealmachine.com`

The MCP server supports OAuth 2.1 for ChatGPT, Claude, Cursor, Codex, and other compatible clients. It can also use a DealMachine API key in developer clients that support bearer-token configuration.

The plugin package includes:

- A hosted MCP connection for property, people, enrichment, comparable-sales, and account tools
- A credit-aware skill that discovers filters and fields, counts first, and confirms large paid operations
- A portable [Agent Plugins](https://agent-plugins.org/) package for compatible clients
- Manifests for OpenAI, Claude, Cursor, GitHub Copilot, and Gemini
- Official MCP Registry metadata in `server.json`, published on its own when its version changes ([MCP registry listing](docs/releases.md#mcp-registry-listing))

The portable package follows Agent Plugins 1.0.0:

```text
dealmachine-cli/
├── plugin.json
├── mcp.json
└── skills/
    └── dealmachine/
        ├── SKILL.md
        ├── REFERENCE.md
        └── SETUP.md
```

Compatible clients discover the DealMachine skill from `skills/dealmachine/` and connect to the
hosted Streamable HTTP MCP server declared in `mcp.json`. Client-specific manifests remain in the
repository for compatibility, marketplace metadata, and richer presentation.

Example requests:

- "Find high-equity absentee-owned properties in Austin and estimate the credit cost first."
- "Look up the owner of this property and find available contact data."
- "Find comparable sales for this property."
- "Research people who match these criteria for a targeted prospecting list."

Direct skill installation:

```bash
npx skills add DealMachine/dealmachine-cli
```

---

## Table of Contents

- [AI agent integrations](#ai-agent-integrations)
- [Installation](#installation)
- [Authentication](#authentication)
- [Configuration](#configuration)
- [Commands](#commands)
  - [Agents](#agents-commands) -- `agents`, `agents guide`, `agents playbook`, `agents install`, `agents permissions`
  - [Auth](#auth-commands) -- `login`, `logout`, `whoami`
  - [Config](#config-commands) -- `config get`, `config set`, `config path`
  - [Account](#account-commands) -- `account`
  - [Usage](#usage-commands) -- `usage`
  - [Properties](#properties-commands) -- `search`, `count`, `get`, `ids`, `export`
  - [People](#people-commands) -- `search`, `count`, `get`, `ids`, `export`
  - [Enrich](#enrich-commands) -- `address`, `latlng`, `apn`, `email`, `phone`, `name`
  - [Comps](#comps-commands) -- comparable property analysis
  - [Saved Searches](#saved-searches-commands) -- `list`, `get`, `rename`, `pin`, `unpin`, `share`, `unshare`, `duplicate`, `remove`, and `--saved-search` on search, count, export and list builds
  - [Lists](#lists-commands) -- `search`, `create`, `get`, `update`, `delete`, `build`, `import`, `items`, `add`, `remove`, `export`
  - [Query](#query-commands) -- `reference`, `validate`, `sql`, `schema`, `run`
  - [Companies](#companies-commands) -- `search`, `enrich`, `get`, `contacts`, `export`, `filters`, `fields`, `saved-searches`
  - [Filters](#filters-commands) -- list available search filters
  - [Fields](#fields-commands) -- list available data fields
  - [Activity](#activity-commands) -- `search`, `get`
  - [Addresses](#addresses-commands) -- `autocomplete`, `validate`
  - [Dev](#dev-commands) -- `license add`, `license list`, `license remove`
- [Global Options](#global-options)
- [Input Methods](#input-methods)
- [Project Structure](#project-structure)
- [Building](#building)
- [Adding New Commands](#adding-new-commands)
- [Dependencies](#dependencies)

---

## Installation

### From npm (global)

```bash
npm install -g dealmachine
dm login
```

The canonical implementation package is `@dealmachine/cli`. The `dealmachine` package is the short install alias and provides the same `dm` command.

### From source

```bash
cd dealmachine-cli
npm run build
node dist/index.js whoami
```

### Link for local development

```bash
cd dealmachine-cli
npm link
dm --version
```

The binary entry is `dist/index.js`, declared in `package.json` under `bin.dm`. Requires Node.js >= 18.

---

## Authentication

The CLI supports two authentication methods.

### Device Auth Flow (RFC 8628)

The default `dm login` command uses the OAuth 2.0 Device Authorization Grant (RFC 8628). This is the recommended flow for interactive use:

```bash
dm login
```

1. The CLI requests a device code from `POST /v1/auth/device/code` with client ID `dealmachine-next-cli` and your machine's hostname.
2. A verification URL and user code are displayed. The browser opens automatically (unless `--no-browser`).
3. You authorize the device in the browser by entering the user code.
4. The CLI polls `POST /v1/auth/device/token` at the server-specified interval.
5. On success, the API key, key ID, and organization details are stored to `~/.dealmachine/config.json`.

The polling handles all RFC 8628 responses: `authorization_pending`, `slow_down` (backs off by 5s), `access_denied`, and `expired_token`.

```bash
# Skip auto-opening the browser
dm login --no-browser

# Target a specific environment
dm login --env local
dm login --env staging
```

### Direct API Key Login

For CI pipelines, scripts, or local development, pass an API key directly:

```bash
dm login --key dm_sk_live_abc123...
```

The key is verified against `GET /v1/account` before being stored. If verification fails, the CLI exits with a non-zero code.

A key passed with `--key` replaces the saved sign-in for that environment, so you do not need `dm logout` first. Without `--key`, `dm login` checks the saved key and starts a new sign-in when the API no longer accepts it (expired or revoked).

If you do not have an API key yet, use `dm signup <email> --login` or `dm login`. Free accounts can count matches and estimate costs before paying. Public plan checkout only accepts self-serve Basic and Pro prices from the shared plan catalog and is capped at 60,000 monthly data credits.

### Signing In to Several Environments

The CLI keeps one sign-in per environment. Signing in to one keeps the others:

```bash
dm login --env staging      # Sign in to https://api-staging.v2.dealmachine.com/v1
dm login --env production   # Sign in to https://api.v2.dealmachine.com/v1, staging stays signed in
dm whoami --env staging     # Any Command can use one environment's sign-in with --env or DM_ENV
```

Without `--env`, Commands use the environment you signed in to or chose most recently, or your only sign-in. See the [Command reference](docs/commands.md#signing-in-to-several-environments).

### Logout

```bash
dm logout                   # Sign out of the environment Commands use now
dm logout --env staging     # Sign out of staging only
dm logout --all             # Sign out of every environment
```

---

## Configuration

Credentials are stored at `~/.dealmachine/config.json` with file permissions `0600` (owner read/write only). The config directory `~/.dealmachine/` is created with mode `0700`.

### Config File Schema

```json
{
  "apiKey": "dm_sk_live_...",
  "keyId": "key_abc123",
  "organizationId": 42,
  "organizationName": "Acme Corp",
  "organizationSlug": "acme-corp",
  "apiEnvironment": "production"
}
```

### Environment Variables

The CLI checks these environment variables for API URL resolution (in priority order):

| Variable                             | Purpose             | Example                             |
| ------------------------------------ | ------------------- | ----------------------------------- |
| `DM_API_URL` / `DEALMACHINE_API_URL` | Direct URL override | `http://localhost:3001/v1`          |
| `DM_ENV` / `DEALMACHINE_ENVIRONMENT` | Environment name    | `local`, `staging`, or `production` |

If none are set, the CLI falls back to the `apiEnvironment` field in the config file, then defaults to `production`.

The answers free credits need for commands that return records. A command's own `--usage-purpose` and `--usage-industry` come first.

| Variable            | Purpose                                     | Example                              |
| ------------------- | ------------------------------------------- | ------------------------------------ |
| `DM_USAGE_PURPOSE`  | What the records are for, in one sentence   | `Finding vacant houses in Tulsa`     |
| `DM_USAGE_INDUSTRY` | Your industry, from `dm usage industries`   | `real_estate_investing`              |

### API Environments

| Environment  | URL                                         |
| ------------ | ------------------------------------------- |
| `local`      | `http://localhost:3001/v1`                  |
| `staging`    | `https://api-staging.v2.dealmachine.com/v1` |
| `production` | `https://api.v2.dealmachine.com/v1`         |

---

## Commands

### Agents Commands

#### `dm agents`

Print concise guidance for agents using the CLI. This is the recommended first command when an agent has access to `dm` but has not loaded the DealMachine Playbook yet.

```bash
dm agents
dm agents --json
```

The guide tells agents to use `--json` and `--quiet`, verify auth, fetch live filters and fields before searches, count before credit-consuming work, and confirm expected credit usage before fetching records or exporting.

#### `dm agents guide`

Print the same concise agent guidance explicitly.

```bash
dm agents guide
dm agents guide --json
```

#### `dm agents playbook`

Print the bundled DealMachine Playbook Markdown. Agents should load this before translating natural language property, people, contact, enrichment, list, export, comps, or credit-usage requests into CLI commands.

```bash
dm agents playbook
dm agents playbook --json
dm agents skill        # alias
```

The public CLI source keeps its bundled Playbook at `playbook/PLAYBOOK.md`. The build writes the selected source to `dist/agents/dealmachine-playbook.md`, so the command works from a published CLI package as well as a local source checkout.

#### `dm agents install claude-code`

Install the Playbook as a native Claude Code skill. Personal scope is the default. Project scope
installs under the current repository.

```bash
dm agents install claude-code
dm agents install claude-code --project
```

#### `dm agents permissions`

Print the narrow Claude Code allowlist for free discovery and count commands. Paid and mutating
commands are not pre-approved.

```bash
dm agents permissions
dm agents permissions --json
```

---

### Auth Commands

#### `dm signup`

Create an account. With no email, it opens your browser, you sign up there and the terminal comes back connected. With an email, it returns an API key that turns on once you open the link we email you. With `--login`, the credential is saved locally and omitted from output (including JSON); use this form from an agent:

```bash
dm signup
dm signup developer@example.com --first-name Ada --last-name Lovelace --phone-number +15551234567
dm signup developer@example.com --login
```

#### `dm plans`

List live self-serve plans, included credits, features and free API access. Connected customers receive their workspace prices:

```bash
dm plans
dm plans --json
```

#### `dm trial`

Show the attributed $1 for 3 days API trial guide (50 data credits; Apple Pay, Google Pay, Stripe Link, or card) or open it in the browser:

```bash
dm trial
dm trial --open
dm trial --checkout --json         # Preview monthly trial terms (falls back to browser link on free API keys)
dm trial --checkout --yes --json   # Only after explicit approval
```

#### `dm checkout`

Preview the recurring terms using a current price ID from `dm plans`. Pass `--trial` on a monthly 1-seat plan for the $1 for 3 days trial (50 data credits). After the customer approves the exact price, billing interval and quantity, add `--yes` to create the Stripe checkout link:

```bash
dm checkout --price-id price_xxx_monthly --quantity 1 --json
dm checkout --price-id price_xxx_monthly --trial --json
# Only after approval:
dm checkout --price-id price_xxx_monthly --quantity 1 --yes --json
dm checkout --price-id price_xxx_monthly --trial --yes --json
```

#### `dm subscription activate`

End an active $1 trial early and charge the saved payment method to unlock full monthly credits immediately. Without `--yes`, previews the plan, price, billing interval, and browser activation link without charging:

```bash
dm subscription activate --json
dm subscription activate --price-id price_xxx_annual --json
# Only after explicit approval:
dm subscription activate --yes --json
dm subscription activate --open
```

Payment is completed on Stripe. Creating checkout does not activate a plan; check `dm account --json` and `dm usage` after payment before retrying enrichment. Counts do not award credits. Free operations still require authentication and obey permissions and rate limits.

#### `dm login`

Authenticate with your DealMachine account.

```bash
dm login                            # Device auth flow (opens browser)
dm login --no-browser               # Device auth, manual code entry
dm login --key dm_sk_live_abc123    # Direct API key
dm login --env local                # Target local API
```

| Option                | Description                                          |
| --------------------- | ---------------------------------------------------- |
| `--no-browser`        | Do not automatically open the browser                |
| `--key <api-key>`     | Login directly with an API key (skips browser)       |
| `--env <environment>` | API environment: `local`, `staging`, or `production` |

#### `dm logout`

Remove stored credentials.

```bash
dm logout
```

#### `dm whoami`

Show current authentication status.

```bash
dm whoami               # Show stored credentials
dm whoami --verify      # Verify credentials against the API
```

| Option     | Description                     |
| ---------- | ------------------------------- |
| `--verify` | Verify credentials with the API |

---

#### `dm update`

Check for a newer DealMachine CLI and install it with the package manager that installed `dm` (npm, pnpm, yarn, bun or Volta). Once a day the CLI also checks npm in the background, then asks at the end of a Command whether to update (once per new version) or prints one line on stderr. `DM_NO_UPDATE_NOTIFIER=1` turns that off; it is always off in CI, with `--quiet` and with `--json`.

```bash
dm update               # Ask, then install the newest version
dm update --check       # Only say whether a newer version is out
dm update --check --json
dm update --yes         # Install without asking
```

| Option        | Description                               |
| ------------- | ----------------------------------------- |
| `--check`     | Only say whether a newer version is out   |
| `--json`      | Output as JSON                            |
| `-y, --yes`   | Install without asking                    |

---

### Config Commands

#### `dm config get [key]`

Get a configuration value, or display all values when no key is given.

```bash
dm config get                   # Show all config values
dm config get apiEnvironment    # Show specific value
dm config get apiKey            # Shows truncated key (first 20 chars)
```

Available keys: `organizationName`, `organizationSlug`, `organizationId`, `apiEnvironment`, `keyId`, `apiKey`.

#### `dm config set <key> <value>`

Set a configuration value. Only `apiEnvironment` is editable.

```bash
dm config set apiEnvironment local
dm config set apiEnvironment staging
dm config set apiEnvironment production
```

#### `dm config path`

Print the absolute path to the config file.

```bash
dm config path
# /Users/you/.dealmachine/config.json
```

---

### Account Commands

#### `dm account`

Display account information including organization name, ID, creation date, and auth type.

```bash
dm account
```

Output:

```
Account
────────────────────────────────────────
Organization:  Acme Corp
Org ID:        42
Created:       Jan 15, 2025
Auth Type:     api_key
```

---

### Usage Commands

#### `dm usage`

Show credit usage for the current billing cycle.

```bash
dm usage           # Human-readable table
dm usage --json    # Machine-readable JSON
dm usage industries # Options for --usage-industry
```

Output:

```
Credit Usage
──────────────────────────────────────────────────
  Plan:         Pro
  Cycle:        Mar 1, 2026 : Mar 31, 2026

  Credits:      4,200 / 10,000 (42%)
  Remaining:    5,800

  Breakdown:
    Properties: 3,100
    People:     1,100
```

---

### Properties Commands

#### `dm properties search`

Search properties with filters and locations.

```bash
# Inline JSON body
dm properties search --body '{
  "locations": [{"type": "zip_code", "code": "78704"}],
  "filters": [{"filter_id": "property_type", "operator": "is_any_of", "value": ["single_family"]}]
}'

# From a file
dm properties search -f search.json

# Pipe from stdin
cat search.json | dm properties search

# Machine-readable output
dm properties search -f search.json --json              # Free estimate for scripts and agents
dm properties search -f search.json --json --yes        # Run after approval

# Explicit free estimate
dm properties search -f search.json --estimate-cost

# Query Builder protocol filters
dm properties search --include-lists 123,456 --exclude-previously-exported --body '{"locations":[]}'
```

| Option                            | Description                                                                   |
| --------------------------------- | ----------------------------------------------------------------------------- |
| `--body <json>`                   | Request body as JSON string                                                   |
| `-f, --file <path>`               | Read request body from a JSON file                                            |
| `--include-lists <ids>`           | Comma-separated list IDs to include                                           |
| `--exclude-lists <ids>`           | Comma-separated list IDs to exclude                                           |
| `--exclude-previously-exported`   | Exclude records already exported by your organization                         |
| `--saved-search <id>`             | Run a saved search in place of filters and locations                          |
| `--bigquery-data-environment <n>` | Query Builder data environment (`1` production, `2` staging, `3` development) |
| `--estimate-cost`                  | Preview counts and credit cost without consuming credits                     |
| `--yes`                            | Confirm approved credit spend for non-interactive execution                  |
| `--json`                          | Output as JSON                                                                |

#### `dm properties count`

Count properties matching filters without consuming credits.

```bash
dm properties count --body '{"locations": [{"type": "state", "code": "TX"}]}'
dm properties count -f filters.json --json
dm properties count --saved-search <id>
```

#### `dm properties get <id>`

Get a single property by its DealMachine ID.

```bash
dm properties get prop_12345
dm properties get prop_12345 --contact-audience owners_and_family
dm properties get prop_12345 --contact-audience none
dm properties get prop_12345 --fields estimated_value,equity
dm properties get prop_12345 --json
```

| Option                          | Description                                                  |
| ------------------------------- | ------------------------------------------------------------ |
| `--contact-audience <audience>` | `owners`, `owners_and_family`, `renters`, `residents`, `all`, `none` |
| `--fields <csv>`                | Comma-separated property field IDs from `dm fields`          |
| `--json`                        | Output as JSON                                               |

Property lookup defaults to `owners`. If you only need property data, use `--contact-audience none`. This omits contacts and avoids people credits.

#### `dm properties ids [ids...]`

Get multiple properties by their IDs in a single batch request.

```bash
# Positional arguments
dm properties ids prop_111 prop_222 prop_333

# Via JSON body
dm properties ids --body '{"ids": ["prop_111", "prop_222"]}'

# From file
dm properties ids -f ids.json --contact-audience owners
dm properties ids -f ids.json --contact-audience none
```

| Option                          | Description                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------ |
| `--body <json>`                 | Request body as JSON string                                                    |
| `-f, --file <path>`             | Read request body from a JSON file                                             |
| `--contact-audience <audience>` | Include contacts: `owners`, `owners_and_family`, `renters`, `residents`, `all`, `none` |
| `--json`                        | Output as JSON                                                                 |

#### `dm properties export`

Export properties as CSV (up to 1,000,000 records). Returns signed download URLs.

```bash
dm properties export -f search.json
dm properties export -f search.json --require-phone --scrub-dnc
dm properties export --body '{"locations": [...]}' --mobile-only --json
```

| Option              | Description                                                 |
| ------------------- | ----------------------------------------------------------- |
| `--body <json>`     | Request body as JSON string                                 |
| `-f, --file <path>` | Read request body from a JSON file                          |
| `--saved-search <id>` | Export a saved search in place of filters and locations |
| `--require-phone`   | Only include records where the contact has a phone number   |
| `--require-email`   | Only include records where the contact has an email address |
| `--mobile-only`     | Only include wireless phone numbers                         |
| `--landline-only`   | Only include landline phone numbers                         |
| `--scrub-dnc`       | Exclude contacts on the Do Not Call registry                |
| `--json`            | Output as JSON                                              |

---

### People Commands

#### `dm people search`

Search people with filters and locations.

```bash
dm people search --body '{
  "locations": [{"type": "zip_code", "code": "78704"}],
  "filters": [{"filter_id": "person_age", "operator": "range", "value": {"min": 30, "max": 50}}]
}'
dm people search -f people-search.json --json
dm people search -f people-search.json --estimate-cost
dm people search -f people-search.json --json --yes
dm people search --include-lists 123 --exclude-lists 456 --exclude-previously-exported --body '{"locations":[]}'
```

Non-interactive People Search returns a free estimate unless `--yes` is supplied. A specific person
by name uses `dm enrich name`. To combine a name with age or other filters, use `person_given_name`
and `person_surname` here, in capital letters.

#### `dm people count`

Count people matching filters without consuming credits.

```bash
dm people count -f filters.json
dm people count --saved-search <id>
```

`dm people search`, `count` and `export` take `--saved-search <id>` for a saved people search. See [Run a saved search](#run-a-saved-search).

#### `dm people get <id>`

Get a single person by their DealMachine ID.

```bash
dm people get per_12345
dm people get per_12345 --include-properties --property-limit 20
dm people get per_12345 --fields estimated_household_income,estimated_value
dm people get per_12345 --json
```

| Option                 | Description                                                |
| ---------------------- | ---------------------------------------------------------- |
| `--include-properties` | Include associated properties                              |
| `--property-limit <n>` | Maximum associated properties to return, from 1 through 100 |
| `--fields <csv>`       | Comma-separated field IDs from `dm fields`                 |
| `--json`               | Output as JSON                                             |

#### `dm people ids [ids...]`

Get multiple people by their IDs in a single batch request.

```bash
dm people ids per_111 per_222 per_333
dm people ids --body '{"ids": ["per_111", "per_222"]}' --include-properties --property-limit 20
dm people ids per_111 per_222 --fields estimated_household_income,estimated_value
```

| Option                 | Description                                                    |
| ---------------------- | -------------------------------------------------------------- |
| `--include-properties` | Include associated properties                                  |
| `--property-limit <n>` | Maximum associated properties to return per person, up to 100 |
| `--fields <csv>`       | Comma-separated field IDs from `dm fields`                     |

#### `dm people export`

Export people as CSV (up to 1,000,000 records). Returns signed download URLs.

```bash
dm people export -f search.json --require-email
dm people export -f search.json --mobile-only --scrub-dnc --json
```

Contact filter options are the same as `dm properties export`.

---

### Enrich Commands

All enrichment commands support three input modes: a positional argument for single-item lookup, `--body`/`-f` for JSON payloads, and `-f` with a `.csv` file for batch enrichment from CSV. Batches larger than 250 items are automatically chunked. Every enrichment command accepts `--fields <csv>` and sends the selected field IDs to the API. Email, phone, and name matches also include a free `property_count`; use `--include-properties` when you need the property records themselves.

#### `dm enrich address [address]`

Look up a property by street address.

```bash
# Single address
dm enrich address "123 Main St, Austin, TX 78704"
dm enrich address "123 Main St, Austin, TX 78704" --contact-audience none
dm enrich address "123 Main St, Austin, TX 78704" --fields estimated_value,equity

# Batch from JSON
dm enrich address --body '{"data": [{"full_address": "123 Main St, Austin, TX"}]}'

# Batch from CSV (auto-detected by .csv extension)
dm enrich address -f addresses.csv --contact-audience owners

# CSV columns: full_address (or street, city, state, zip)
```

| Option                          | Description                                           |
| ------------------------------- | ----------------------------------------------------- |
| `--body <json>`                 | Request body as JSON string                           |
| `-f, --file <path>`             | Read from JSON or CSV file                            |
| `--contact-audience <audience>` | `owners`, `owners_and_family`, `renters`, `residents`, `none` |
| `--anchor <anchor>`             | `properties` (default) or `people`, which returns the owners and charges no property credit unless `--fields` asks for paid property data |
| `--require-phone`               | With `--anchor people`, leave out owners without a phone; they are not charged |
| `--fields <csv>`                | Comma-separated field IDs from `dm fields`            |
| `--json`                        | Output as JSON                                        |

Use `--contact-audience none` whenever you only need the property. The response omits contacts and consumes zero people credits.

To get a known property's owners without paying for the property, use `--anchor people`. Each returned owner costs 1 people credit, and the property comes back with its ID, address and location for free. Add `--require-phone` to leave out owners without a phone.

#### `dm enrich latlng [coords]`

Look up a property by latitude/longitude coordinates.

```bash
dm enrich latlng 30.25,-97.75
dm enrich latlng -f coordinates.csv --fields estimated_value,equity --contact-audience none
dm enrich latlng 30.25,-97.75 --anchor people --require-phone
# CSV columns: latitude, longitude (or lat, lng/lon/long)
```

Takes the same `--contact-audience`, `--anchor`, `--require-phone` and `--fields` options as `dm enrich address`.

#### `dm enrich apn [apn]`

Look up a property by Assessor's Parcel Number. Narrow results with `--state` or `--zip`.

```bash
dm enrich apn "0123-456-789" --state TX
dm enrich apn -f parcels.csv --zip 78704 --fields estimated_value,equity
# CSV columns: apn (or parcel_id, parcel_number)
```

| Option                          | Description                                           |
| ------------------------------- | ----------------------------------------------------- |
| `--state <code>`                | Narrow by state (e.g., TX)                            |
| `--zip <code>`                  | Narrow by ZIP code                                    |
| `--contact-audience <audience>` | `owners`, `owners_and_family`, `renters`, `residents`, `none` |
| `--anchor <anchor>`             | `properties` (default) or `people`, which returns the owners and charges no property credit unless `--fields` asks for paid property data |
| `--require-phone`               | With `--anchor people`, leave out owners without a phone; they are not charged |
| `--fields <csv>`                | Comma-separated field IDs from `dm fields`            |

#### `dm enrich email [email]`

Look up a person by email address.

```bash
dm enrich email jane@example.com
dm enrich email jane@example.com --include-properties
dm enrich email -f emails.csv --fields estimated_household_income,estimated_value --json
# CSV columns: email (or email_address)
```

| Option                 | Description                                    |
| ---------------------- | ---------------------------------------------- |
| `--include-properties` | Include associated properties                  |
| `--fields <csv>`       | Comma-separated field IDs from `dm fields`     |

#### `dm enrich phone [phone]`

Look up a person by phone number.

```bash
dm enrich phone 5125551234
dm enrich phone -f phones.csv --include-properties --fields estimated_value
# CSV columns: phone (or phone_number)
```

| Option                 | Description                                |
| ---------------------- | ------------------------------------------ |
| `--include-properties` | Include associated properties              |
| `--fields <csv>`       | Comma-separated field IDs from `dm fields` |

#### `dm enrich name [name]`

Look up people by name. Supports "First Last" or just "Last" format.

```bash
dm enrich name "Jane Doe" --state TX --estimate-cost
dm enrich name "Jane Doe" --state TX --json --yes
dm enrich name "Doe" --state TX --page 2
dm enrich name "Jane Doe" --zip 78704 --include-properties
dm enrich name "Jane Doe" --fields estimated_household_income,estimated_value
```

| Option                 | Description                   |
| ---------------------- | ----------------------------- |
| `--state <code>`       | Narrow by state               |
| `--zip <code>`         | Narrow by ZIP code            |
| `--include-properties` | Include associated properties |
| `--fields <csv>`       | Field IDs from `dm fields`     |
| `--estimate-cost`      | Preview the most it can cost  |
| `--yes`                | Confirm approved credit spend |
| `--page <n>`           | Page number                   |
| `--per-page <n>`       | Results per page              |

---

### Comps Commands

#### `dm comps [property_ids...]`

Find comparable properties (sales comps) for one or more properties.

```bash
# Single property with defaults
dm comps prop_12345

# Multiple properties with options
dm comps prop_12345 prop_67890 --radius 2 --timeframe 12months --limit 50

# Full control via JSON body
dm comps --body '{
  "property_ids": ["prop_12345"],
  "location": {"type": "radius", "radius_miles": 1.5},
  "criteria": {"timeframe": "6months", "sort_by": "match", "limit": 25}
}'
```

| Option                   | Description                                                |
| ------------------------ | ---------------------------------------------------------- |
| `--body <json>`          | Request body as JSON string                                |
| `-f, --file <path>`      | Read request body from a JSON file                         |
| `--radius <miles>`       | Search radius in miles (default: 1)                        |
| `--timeframe <period>`   | `3months`, `6months`, `12months`, `all` (default: 6months) |
| `--limit <n>`            | Max comps per property (default: 25, max: 100)             |
| `--sort-by <field>`      | `distance`, `price`, `date`, `match` (default: match)      |
| `--sort-direction <dir>` | `asc`, `desc` (default: desc)                              |
| `--include-foreclosures` | Include foreclosure sales                                  |
| `--json`                 | Output as JSON                                             |

Output includes subject property details, value estimation with confidence interval, summary statistics (average/median price, price per sqft), and a table of comparable properties.

---

### Map Commands

#### `dm map picture [property_ids...]`

Draw a map and save it as a PNG, an interactive HTML page or both: properties, a property list or
the matches of a search as dots, pins with labels, a distance circle, or counties, ZIP codes or
school districts colored by DealMachine data or your own numbers, flat or in 3D. It reads where
things are and spends no credits. Use
it to show someone a map when they are chatting with an agent and not looking at the app; an agent
that can read images can open the saved PNG.

Colored regions come back with their numbers: the highest and lowest regions, or how many regions
each category leads, printed under the map and in `--json`. The page (`--html`) is one file that
opens in any browser: zoom and drag the map, hover or tap a region for its numbers, and sort or
search a table of every region. It needs no sign-in, so share it like any file.

```bash
# The properties on a list, opened once saved
dm map picture --list <listId> --title "Absentee owners with high equity" --open

# A few properties
dm map picture prop_12345 prop_67890 --out comps.png

# ZIP codes in Florida colored by home value, around Tampa
dm map picture --color-by home_value --regions zip --state FL --center 27.95,-82.46 --zoom 10

# Every county in the country colored by absentee owners
dm map picture --color-by absentee

# A saved search's matches as an interactive page, opened in the browser
dm map picture --saved-search <id> --html --open

# A search written out, the same JSON dm properties count takes, as a PNG and a page
dm map picture --search '{"locations":[{"type":"zip_code","code":"33606"}],"filters":[{"filter_id":"has_absentee_owners","value":true}]}' --html --png --out south-tampa

# Pins and a three mile circle on satellite
dm map picture --pin 27.9506,-82.4572,"Downtown" --circle 27.9506,-82.4572,3 --style satellite

# Map layers around a place
dm map picture --layer flood-zones --layer hospitals --center 27.95,-82.46 --zoom 13

# The country in 3D, as a page you turn by hand
dm map picture --color-by home_value --3d --html --open

# One address among the real buildings around it
dm map picture prop_12345 --buildings --html --open

# Your own numbers by state, on a blank background
dm map picture --values signups-by-state.csv --style blank

# Your own numbers at places, as columns
dm map picture --values deals.csv --label "Deal profit" --format money --3d

# For an agent: the saved file, what was drawn and the numbers
dm map picture --list <listId> --json
```

| Option                           | Description                                                                 |
| -------------------------------- | --------------------------------------------------------------------------- |
| `--list <id>`                    | Draw the properties on a property list (up to 5,000)                        |
| `--search <json>`                | Draw the properties a search matches (up to 5,000); the JSON `dm properties count --body` takes |
| `--search-file <path>`           | Read that search from a JSON file                                           |
| `--saved-search <id>`            | Draw the properties a saved search matches                                  |
| `--color-by <measure>`           | `party`, `lean`, `absentee`, `vacant`, `high_equity` or `home_value`        |
| `--regions <kind>`               | `county` (default), `zip` or `school`; `state` and `city` too with `--values` |
| `--state <state>`                | The state to color, such as `FL`. Needed for `zip` and `school`             |
| `--values <file>`                | Map your own numbers from a CSV or JSON file, by place or by region         |
| `--label <text>`                 | What those numbers are, for the key (default: the column's name)            |
| `--format <kind>`                | How they are written: `number`, `percent` or `money` (default: as the file has them) |
| `--3d`                           | Tilt the map and stand the data up                                          |
| `--buildings`                    | Stand the real buildings up in 3D, for an area up to about a mile across    |
| `--tilt <degrees>`, `--turn <degrees>` | In 3D: tilt from 0 (straight down) to 75, default 52; turn from -180 to 180, default -18 |
| `--layer <id>`                   | Draw a map layer by its id from `dm map layers`; repeat for more (up to 5) |
| `--pin <lat,lng[,label]>`        | Add a pin; repeat for more (up to 25, 8 show their labels)                  |
| `--circle <lat,lng,miles>`       | Draw a distance circle                                                      |
| `--center <lat,lng>`             | Center the map here instead of fitting what is drawn (with `--zoom`)        |
| `--zoom <n>`                     | From 0 (the world) to 17 (a street), with `--center`                        |
| `--bounds <west,south,east,north>` | Show this area instead of fitting what is drawn                           |
| `--title <text>`                 | Title for the card in the top left (defaults to the colored regions' name)  |
| `--width <px>`, `--height <px>`  | From 320 to 1280 (default: 1024 by 640)                                     |
| `--scale <1\|2>`                 | Pixel density; 2 (the default) is sharp on a high-resolution screen         |
| `--style <style>`                | `streets` (default), `satellite`, `land` (only the country or state, with no water or roads) or `blank` (only the data) |
| `--html`                         | Save the interactive page in place of the PNG                               |
| `--png`                          | With `--html`, save the PNG too, under the same name                        |
| `-o, --out <path>`               | Where to save it (default: `map.png` or `map.html`, then `map-2` and on when taken) |
| `--open`                         | Open what was saved, the page when there is one                             |
| `--body <json>`, `-f <path>`     | Send a request body as written instead of the flags                         |
| `--json`                         | Output as JSON, with the saved `file` and `files` paths in place of the picture and page |

A `--values` file has a header row and one number a row. Say where each row is with a column named
`state`, `county`, `city`, `zip` or `school`, or with `latitude` and `longitude` (and a `name`, if
they have one). The number goes in a column named `value`, or in the only other column. A `state`
column beside counties or cities says which state each is in. Words in place of numbers color
regions by category. Up to 5,000 regions or 2,000 places; rows that match no region are listed.

In 3D, one thing stands up: your own places, else properties gathered into columns, else the
colored regions, as tall as their values. Everything else lies flat on the map, so a map layer is
hidden under regions that stand on it. A 3D map of a state or more is drawn on its land alone
unless `--style` says otherwise.

`--buildings` stands the real buildings up at their own heights, with the ones that hold a
property, a pin or a place from `--values` in color. Use it for one address, a few near each
other, a `--circle` of a quarter of a mile or less, or a `--zoom` of 15 or more. The outlines come from USA
Structures (FEMA and Oak Ridge National Laboratory, CC BY 4.0); the credit is printed on the map,
so keep it there when you publish one.

A search draws up to 5,000 of its matches and says how many it matched in all. `party` and
`lean` come from people data and need premium filters. Map pictures are being
released with Map layers; an account without them is told they are not on yet.

#### `dm map layers [words...]`

Find a map layer by plain words, or list every one: public layers such as flood zones, wetlands,
schools, hospitals, power lines and transit, and DealMachine's own such as home value. Each has an
id, one sentence on what it shows, who publishes it and what can be done with it. Reading layers
spends no credits.

```bash
dm map layers flooding
dm map layers --kind Transport
dm map layer flood-zones
```

| Option           | Description                                                    |
| ---------------- | -------------------------------------------------------------- |
| `--kind <kind>`  | Only one kind, such as `Hazards`; the answer lists them all    |
| `--page <n>`     | Page number (default: 1)                                       |
| `--per-page <n>` | Layers a page, up to 100 (default: 25)                         |
| `--json`         | Output as JSON                                                 |

`dm map layer <layer_id>` shows one layer in full: how fresh it is, whether it is sensitive, and the
Commands that use it.

#### `dm map shapes <layer_id>`

Read a layer's shapes with their names and facts, near a place (nearest first) or in an area. The
answer comes from the layer's publisher at that moment, so a slow publisher can take several seconds.

```bash
dm map shapes hospitals --near 27.95,-82.46 --miles 3
dm map shapes storms --near 32.78,-96.80 --miles 5 --from 2026-01-01

# One shape, with the locations that search properties inside it or near it
dm map shapes hospitals --shape <id> --within 1 --json
```

| Option                              | Description                                                         |
| ----------------------------------- | ------------------------------------------------------------------- |
| `--near <lat,lng>`                  | Look around this place                                              |
| `--miles <n>`                       | How far around it (default: 1); 0 finds the areas the place is inside |
| `--bounds <west,south,east,north>`  | Look in this area instead                                           |
| `--name <words>`                    | Only shapes whose name holds these words                            |
| `--from <date>`, `--to <date>`      | For a layer with dates, as `YYYY-MM-DD`                             |
| `--limit <n>`                       | How many, up to 100 (default: 25)                                   |
| `--geometry`                        | Add each shape's GeoJSON, with `--json`                             |
| `--shape <id>`                      | Read one shape; its `data.locations` go in a search as `locations`  |
| `--within <miles>`                  | With `--shape`: ground to add around it, up to 5 miles              |
| `--json`                            | Output as JSON                                                      |

#### `dm map export <layer_id>`

Save a layer for a map of your own: Mapbox, MapLibre, Google Maps or Leaflet. It is GeoJSON, each
shape with the colors to draw it in, or with `--image` a see-through PNG of exactly that area. Every
layer has an image; `dm map layer <layer_id>` says whether it has GeoJSON.

```bash
dm map export hospitals --bounds -82.6,27.8,-82.3,28.1
dm map export dealmachine-home-value --bounds -87.6,24.4,-80,31 --state FL -o florida.geojson
dm map export terrain --bounds -106.6,39,-105,40 --image --sharp
```

| Option                              | Description                                                         |
| ----------------------------------- | ------------------------------------------------------------------- |
| `--bounds <west,south,east,north>`  | The area your map shows                                             |
| `--image`                           | A see-through PNG instead of GeoJSON                                |
| `--width <pixels>`                  | How wide your map shows the area (default: 1024, up to 2560)        |
| `--sharp`                           | With `--image`: twice the pixels                                    |
| `--from <date>`, `--to <date>`      | For a layer with dates, as `YYYY-MM-DD`                             |
| `--regions <kind>`                  | For DealMachine's own layers: `county`, `zip` or `school`           |
| `--state <state>`                   | For DealMachine's own layers; ZIP codes and school districts need it |
| `-o, --out <path>`                  | Where to save it (default: named after the layer)                   |
| `--json`                            | Output as JSON                                                      |

A website asks the API itself as its map moves, with `GET /v1/map/layers/{layer_id}/geojson` or
`/image`, from its own server so the API key is never in a web page.

#### `dm map at <lat,lng>`

Read what up to 10 layers say at a place: the areas it is inside, the value there, or the points and
lines near it, nearest first. A publisher that does not answer is named and the rest still answer.

```bash
dm map at 27.95,-82.46 --layers flood-zones,school-districts,hospitals
```

| Option           | Description                                                          |
| ---------------- | -------------------------------------------------------------------- |
| `--layers <ids>` | Layer ids separated by commas, up to 10                              |
| `--miles <n>`    | How far around the place, up to 5 (default: what suits each layer)   |
| `--json`         | Output as JSON                                                       |

A layer marked sensitive says something about who lives in or near it, such as income, health care or
tribal land. Do not use one to choose or leave out people for housing or credit.

---

### Saved Searches Commands

A saved search is a search someone saved in the app: its filters, locations and lists under a name. These Commands find and manage the ones you can see, which are your own and the ones shared with your team. To run one, pass its ID with `--saved-search <id>` to a Command that takes filters (see [Run a saved search](#run-a-saved-search)).

Only the person who saved a search can rename, pin, share, duplicate or remove it. That person or a workspace admin can stop sharing it. An API key that is not tied to a person reads the searches shared with the team and cannot change any. A search you cannot see is reported as not found.

#### `dm saved-searches list`

List your saved searches and the ones shared with your team, most recently changed first. Alias: `ls`.

```bash
dm saved-searches list
dm saved-searches list --search "austin" --kind properties
dm saved-searches list --pinned --json
dm saved-searches list --shared --page 2 --per-page 50
dm saved-searches list --include-filters --json
```

| Option              | Description                                                             |
| ------------------- | ----------------------------------------------------------------------- |
| `--search <term>`   | Search saved searches by name                                           |
| `--kind <kind>`     | `properties`, `people` or `companies`                                   |
| `--pinned`          | Only searches you pinned                                                |
| `--no-pinned`       | Only searches you have not pinned                                       |
| `--shared`          | Only searches shared with your team                                     |
| `--no-shared`       | Only your own searches that are not shared                              |
| `--include-filters` | Include each search's filters and locations (one more read per search)  |
| `-p, --page <n>`    | Page number                                                             |
| `--per-page <n>`    | Results per page (default 25, max 100)                                  |
| `--json`            | Output as JSON                                                          |

With `--json` each search has `saved_search_id`, `name`, `kind`, `pinned`, `shared`, `is_owner`, `shared_by`, `result_count`, `created_at`, `updated_at` and `app_path`, and the response has `pagination` with `page`, `per_page`, `total` and `has_more`.

#### `dm saved-searches get <id>`

Show one saved search with what it holds.

```bash
dm saved-searches get <id>
dm saved-searches get <id> --json
```

With `--json` the search also has `filters`, `filter_groups`, `locations`, `include_lists`, `exclude_lists` and `exclude_previously_exported`, in the shape `dm properties search` takes, so you can change them and send them yourself. A part of the search the API cannot run is listed under `unsupported` with a reason, and `complete` is then `false`: that search cannot be used with `--saved-search` until it is changed in the app.

#### `dm saved-searches rename <id> <name>`

Rename a saved search. The name is 1 to 255 characters.

```bash
dm saved-searches rename <id> "Austin absentee owners"
```

#### `dm saved-searches pin <id>` and `unpin <id>`

Pin a saved search in your history, or unpin it.

```bash
dm saved-searches pin <id>
dm saved-searches unpin <id>
```

#### `dm saved-searches share <id>` and `unshare <id>`

Share a saved search with your team, or stop sharing it.

```bash
dm saved-searches share <id>
dm saved-searches unshare <id>
```

#### `dm saved-searches duplicate <id>`

Copy a saved search into a new private, unpinned one named `<name> (copy)`.

```bash
dm saved-searches duplicate <id>
```

#### `dm saved-searches remove <id>`

Remove a saved search from your history. Nothing is deleted: the search still opens by its link, and one shared with your team stays shared until you run `dm saved-searches unshare <id>`.

```bash
dm saved-searches remove <id>
dm saved-searches remove <id> --dry-run
```

#### Run a saved search

`--saved-search <id>` runs a saved search in place of filters and locations. It works on eight Commands:

```bash
dm properties count --saved-search <id>
dm properties search --saved-search <id> --estimate-cost
dm properties export --saved-search <id> --require-phone
dm people count --saved-search <id>
dm people search --saved-search <id> --estimate-cost
dm people export --saved-search <id>
dm lists create --name "Absentee owners" --saved-search <id>
dm lists build <listId> --saved-search <id>
```

- No `--body` or `-f` is needed. You may still pass one for output options such as `fields` or `pagination`.
- Use a saved search or your own criteria, not both. `--saved-search` with filters, filter groups, locations, record IDs, `--include-lists`, `--exclude-lists` or `--exclude-previously-exported` is refused before any request. So is anything piped to the Command: without `--saved-search` piped JSON is the request, so with it the CLI refuses piped input instead of dropping it. To change what a saved search finds, read it with `dm saved-searches get <id> --json` and send its filters and locations yourself.
- The search has to be of the Command's kind: a people search runs on `dm people` Commands and a property search on `dm properties` Commands. A list made with `dm lists create --saved-search` takes the search's kind, so `--source-type` is not needed.
- Credits, estimates and export limits are the same as for the same filters and locations sent directly.
- A list build takes a saved search made of filters and locations. One that also uses filter groups, lists or an export history rule is refused with what it uses named.
- The API says in its answer which saved search it used. If an answer does not, the API is one from before saved searches: the Command exits with an error and does not show that answer as a result. For `dm lists create` it also names the empty list that API made and how to delete it.

### Lists Commands

#### `dm lists search`

Search and list all saved lists.

```bash
dm lists search
dm lists search --search "Austin" --source-type properties --sort newest
dm lists search --page 2 --per-page 50 --json
```

| Option                 | Description                         |
| ---------------------- | ----------------------------------- |
| `--search <term>`      | Search lists by name                |
| `--source-type <type>` | `properties` or `people`            |
| `--sort <order>`       | `newest`, `oldest`, `name`, `count` |
| `-p, --page <n>`       | Page number                         |
| `--per-page <n>`       | Results per page                    |

#### `dm lists create`

Create a new list.

```bash
# Empty list
dm lists create --name "Austin Leads"

# Pre-populated with record IDs (max 250)
dm lists create --name "Hot Leads" --source-type properties --ids 123,456,789

# With search filters for a list build
dm lists create --name "TX SFR" -f search-filters.json

# Filled from a saved search
dm lists create --name "Absentee owners" --saved-search <id>
```

| Option                 | Description                                          |
| ---------------------- | ---------------------------------------------------- |
| `--name <name>`        | List name (required)                                 |
| `--source-type <type>` | `properties` or `people`                             |
| `--ids <csv>`          | Comma-separated record IDs to pre-populate (max 250) |
| `--body <json>`        | Request body as JSON (filters/locations)             |
| `-f, --file <path>`    | Read request body from a JSON file                   |
| `--saved-search <id>`  | Fill the list from a saved search                    |

#### `dm lists get <id>`

Get details of a specific list including status, progress, and error state.

```bash
dm lists get list_abc123
```

#### `dm lists update <id>`

Rename a list.

```bash
dm lists update list_abc123 --name "New Name"
```

#### `dm lists delete <id>`

Delete a list and all its items.

```bash
dm lists delete list_abc123
```

#### `dm lists build <id>`

Build a list from search filters. This is an asynchronous operation -- poll with `dm lists get` for status.

```bash
dm lists build list_abc123 -f search-filters.json
dm lists build list_abc123 --saved-search <id>
```

`--saved-search <id>` builds from a saved search in place of filters and locations. See [Run a saved search](#run-a-saved-search).

#### `dm lists import <id>`

Import record IDs into an existing list.

```bash
dm lists import list_abc123 --ids 111,222,333 --source-type properties
dm lists import list_abc123 -f import-payload.json
```

#### `dm lists items <id>`

List items in a list with pagination.

```bash
dm lists items list_abc123
dm lists items list_abc123 --page 2 --per-page 100 --json
```

#### `dm lists add <id>`

Add items to a list by ID.

```bash
dm lists add list_abc123 --ids 111,222,333
dm lists add list_abc123 --ids 111,222 --id-type internal_property_id
```

| Option             | Description                                    |
| ------------------ | ---------------------------------------------- |
| `--ids <csv>`      | Comma-separated list of IDs to add (required)  |
| `--id-type <type>` | `internal_property_id` or `internal_person_id` |

#### `dm lists remove <id>`

Remove items from a list by ID.

```bash
dm lists remove list_abc123 --ids 111,222,333
```

#### `dm lists export <id>`

Export list items. Credits are charged per record.

```bash
dm lists export list_abc123
dm lists export list_abc123 --fields "full_address,estimated_value,owner_name" --anchor property
```

| Option            | Description                              |
| ----------------- | ---------------------------------------- |
| `--fields <csv>`  | Comma-separated list of fields to export |
| `--anchor <type>` | `property` or `person`                   |

---

### Query Commands

Ask questions of property, people and company data in one line of text. Running a query needs a plan with custom agent access, and no standard plan includes it today: [book a call with sales](https://book.dealmachine.com/sales/call). Add `--access-reason "..."` to tell the team what you want it for. `reference`, `schema` and `validate` work without it, for workspaces on DealMachine's newer property data. Counts and grouped counts are free. A query that returns records, or adds up a value, is quoted until you pass `--yes`.

```bash
dm query reference --dataset properties --search equity
dm query reference --field property_type --value-search duplex
dm query validate "SELECT COUNT(*) AS homes FROM properties WITHIN ZIP 78702 WHERE is_vacant_home = true"
dm query sql "SELECT COUNT(*) AS homes FROM properties WITHIN ZIP 78702 WHERE is_vacant_home = true" --json
dm query sql -f query.sql --estimate-cost
dm query sql -f query.sql --yes --json
```

| Command | What it does |
| --- | --- |
| `dm query reference` | The language, its rules, examples, fields and field values. Free |
| `dm query validate [text]` | Check a query without running it. Free |
| `dm query sql [text]` | Run a query written as text |
| `dm query schema` | Fields and relationships for a structured query. Free |
| `dm query run` | Run a structured query from `--body` or `-f` |

---

### Companies Commands

Search and look up companies and the people behind them. For paid workspaces on DealMachine's newer property data; `dm account --json` shows `features.companies`. A company is 1 people data credit and each contact is 1 more. Commands that spend credits are quoted until you pass `--yes`.

```bash
dm companies filters --search revenue
dm companies search --local-category hair_salon --city Austin --state TX --count-only
dm companies search --local-category hair_salon --city Austin --state TX --yes --json
dm companies enrich --domain example.com --yes
dm companies get co_123 --yes
dm companies contacts co_123 --yes
```

| Command | What it does |
| --- | --- |
| `dm companies filters`, `dm companies fields` | What a search can use and return. Free |
| `dm companies search` | Find companies. `--count-only` is free |
| `dm companies enrich` | Find one company by domain, website, social profile, phone, or name and place |
| `dm companies get <id>` | One company |
| `dm companies contacts <id>` | The people who own, run or work at it |
| `dm companies export` | Export contacts from a saved company search (`--saved-search`) or company lists (`--lists`) |
| `dm companies saved-searches` | Saved company searches. Free |

---

### Filters Commands

#### `dm filters`

List available search filters with their types, operators, and groupings.

```bash
dm filters
dm filters --source-type properties --search "bed"
dm filters --group-id building_information --json
```

| Option                 | Description              |
| ---------------------- | ------------------------ |
| `--source-type <type>` | `properties` or `people` |
| `--group-id <id>`      | Filter by group ID       |
| `--search <term>`      | Search filters by name   |
| `--page <n>`           | Page number              |
| `--per-page <n>`       | Results per page         |

---

### Fields Commands

#### `dm fields`

List available data fields with filterable/sortable flags.

```bash
dm fields
dm fields --source-type people --search "phone"
dm fields --group-id contact_info --json
```

| Option                 | Description              |
| ---------------------- | ------------------------ |
| `--source-type <type>` | `properties` or `people` |
| `--group-id <id>`      | Filter by group ID       |
| `--search <term>`      | Search fields by name    |
| `--page <n>`           | Page number              |
| `--per-page <n>`       | Results per page         |

---

### Locations Commands

Search and retrieve DealMachine locations.

```bash
dm locations search -q "Harris" --type county --state TX --json
dm locations get loc_city_48106 --json
```

`dm locations autocomplete` remains available as a deprecated alias for `dm addresses autocomplete`.

---

### Activity Commands

#### `dm activity search`

Search past API activity with type filters and free-text search.

```bash
dm activity search -t search_properties enrich_address
dm activity search -q "Austin" --page 2
dm activity search --body '{"types": ["search_properties"], "page": 1}'
```

| Option                   | Description                                |
| ------------------------ | ------------------------------------------ |
| `--body <json>`          | Request body as JSON string                |
| `-f, --file <path>`      | Read request body from a JSON file         |
| `-t, --types <types...>` | Filter by activity types (space-separated) |
| `-q, --query <text>`     | Free-text search across activity           |
| `--page <n>`             | Page number                                |
| `--per-page <n>`         | Results per page                           |

#### `dm activity get <id>`

Get full details of a specific activity record, including the original request, result summary, and entity IDs (people and properties).

```bash
dm activity get act_abc123
dm activity get act_abc123 --json
```

---

### Addresses Commands

#### `dm addresses autocomplete <query>`

Return free, bounded address and normalized location suggestions.

```bash
dm addresses autocomplete "1200 Barton Springs" --state TX
dm addresses autocomplete "saint louis 63101" --scope location --limit 5 --json
```

| Option                 | Description                                      |
| ---------------------- | ------------------------------------------------ |
| `--scope <scope>`      | `all`, `address`, or `location`, default `all`   |
| `--state <code>`       | Prefer a two-letter state abbreviation           |
| `--limit <n>`          | Maximum suggestions, default 5 and max 10        |
| `--latitude <number>`  | Latitude for nearby ranking, requires longitude  |
| `--longitude <number>` | Longitude for nearby ranking, requires latitude  |
| `--json`               | Output raw JSON response                          |

Autocomplete does not request fields, perform enrichment, or consume data credits.

#### `dm addresses validate [address]`

Validate and standardize addresses via USPS.

```bash
# Single address
dm addresses validate "123 Main St, Austin, TX 78704"

# Batch via JSON
dm addresses validate --body '{"data": [{"full_address": "123 Main St, Austin TX"}]}'

# From file
dm addresses validate -f addresses.json --json
```

Output shows each address as valid, corrected (with corrections listed), or invalid (with reason).

---

### Dev Commands

Local development utilities that operate directly against the Docker MySQL container (`dealmachine-next-mysql`). These require the local database to be running (`npm run db:start` from the repo root).

#### `dm dev license add <key_id>`

Add a license to an API key in the local database.

```bash
dm dev license add key_abc123 --type state --code TX
dm dev license add key_abc123 --type zip_code --code 78704
dm dev license add key_abc123 --type unlimited
dm dev license add key_abc123 --type county --code 48453 --expires 2026-12-31
```

| Option             | Description                                              |
| ------------------ | -------------------------------------------------------- |
| `--type <type>`    | `state`, `county`, `zip_code`, or `unlimited` (required) |
| `--code <code>`    | Location code: state abbreviation, FIPS code, or ZIP     |
| `--expires <date>` | Expiration date in ISO format                            |

#### `dm dev license list [key_id]`

List all licenses, optionally filtered by key ID.

```bash
dm dev license list
dm dev license list key_abc123
```

#### `dm dev license remove <license_id>`

Remove a license by its numeric ID.

```bash
dm dev license remove 42
```

---

## Global Options

Every command supports these flags:

| Flag        | Description                                                |
| ----------- | ---------------------------------------------------------- |
| `--json`    | Output as machine-readable JSON (for scripting and piping) |
| `--quiet`   | Suppress spinners and decorative output for agents/scripts |
| `--help`    | Show usage information for any command                     |
| `--version` | Show the CLI version                                       |

---

## Input Methods

Commands that accept a request body support three input methods, checked in this order:

1. **`--body <json>`** -- Inline JSON string.
2. **`-f, --file <path>`** -- Read from a JSON file. Enrichment commands also accept `.csv` files for batch processing.
3. **Stdin pipe** -- Read JSON from piped input (detected when stdin is not a TTY).

```bash
# Inline
dm properties search --body '{"locations": [...]}'

# File
dm properties search -f query.json

# Pipe
cat query.json | dm properties search

# CSV enrichment (enrich commands only)
dm enrich address -f addresses.csv
```

### CSV Batch Enrichment

The `enrich` commands detect `.csv` files by extension and auto-parse them. Expected column names per command:

| Command          | Required Columns        | Alternative Column Names             |
| ---------------- | ----------------------- | ------------------------------------ |
| `enrich address` | `full_address`          | or `street` + `city`, `state`, `zip` |
| `enrich latlng`  | `latitude`, `longitude` | `lat`, `lng`/`lon`/`long`            |
| `enrich apn`     | `apn`                   | `parcel_id`, `parcel_number`         |
| `enrich email`   | `email`                 | `email_address`                      |
| `enrich phone`   | `phone`                 | `phone_number`                       |

Batches larger than 250 items are automatically chunked with progress spinners. If an export limit is reached mid-batch, the CLI stops and returns results collected so far.

---

## Project Structure

```
dealmachine-cli/
  scripts/
    copy-agent-assets.mjs      # Bundles the Playbook Markdown into dist/agents
  src/
    index.ts                  # Program entrypoint -- registers all 17 command groups
    lib/
      config.ts               # Read/write ~/.dealmachine/config.json (mode 0600)
      client.ts               # HTTP client wrapper (apiRequest, formatDate, getApiKey)
      api.ts                  # Device auth flow client (requestDeviceCode, pollForToken, verifyCredentials)
      output.ts               # Formatting helpers (printTable, printJson, printKeyValue, parseRequestBody)
    commands/
      agents.ts               # dm agents    -- agent guide and Playbook output
      login.ts                # dm login     -- device auth + API key login
      logout.ts               # dm logout    -- remove credentials
      whoami.ts               # dm whoami    -- show/verify auth status
      config.ts               # dm config    -- get, set, path
      account.ts              # dm account   -- show account info
      usage.ts                # dm usage     -- credit usage
      properties.ts           # dm properties -- search, count, get, ids, export
      people.ts               # dm people    -- search, count, get, ids, export
      enrich.ts               # dm enrich    -- address, latlng, apn, email, phone, name
      comps.ts                # dm comps     -- comparable properties
      map.ts                  # dm map       -- picture
      lists.ts                # dm lists     -- full CRUD + build, import, export
      savedSearches.ts        # dm saved-searches -- list, get, rename, pin, share, duplicate, remove
      filters.ts              # dm filters   -- list available filters
      fields.ts               # dm fields    -- list available fields
      activity.ts             # dm activity  -- search, get
      addresses.ts            # dm addresses -- validate
      dev.ts                  # dm dev       -- local license management
  dist/                       # Compiled output (ESM)
  package.json
  tsconfig.json
```

### Key Modules

| Module          | Responsibility                                                                                                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lib/config.ts` | Manages `~/.dealmachine/config.json`. Enforces `0600` file permissions and `0700` directory permissions. Provides typed read/write/delete helpers.                                                                                                      |
| `lib/client.ts` | Central HTTP client. Resolves the API base URL from env vars, config, or defaults. Attaches the `Authorization: Bearer` header and versioned `User-Agent`. Exits with a non-zero code on HTTP errors.                                                        |
| `lib/api.ts`    | Device authorization flow implementation. Handles `POST /v1/auth/device/code` and `POST /v1/auth/device/token` with RFC 8628-compliant polling and error mapping. Also provides `verifyCredentials` for key validation.                                 |
| `lib/output.ts` | All output formatting: `printTable` (auto-width columns), `printJson`, `printKeyValue`, `printPagination`, `printCredits`, `printTotals`, `printWarning`, `printHeader`. Also exports `parseRequestBody` which handles `--body`, `-f`, and stdin input. |

---

## Building

```bash
npm run build      # Compile TypeScript and bundle agent Playbook assets to dist/
npm run dev        # Watch mode (tsc --watch)
npm run eval:cold-start:local      # Verify a clean local install and routing contract
npm run eval:cold-start:published  # Verify the latest public npm artifact
npm run eval:cold-start:deployed   # Verify deployed documentation and skill assets
```

The published and deployed checks are release gates. They are expected to fail before a release is
published or the documentation deployment reaches production. The scenario catalog is stored in
`evals/claude-code-name-lookup.json` so the same prompt variants remain visible and reviewable.

### Testing

```bash
npm test           # Unit and behavioral tests with a mocked API (no credentials)
npm run check      # Typecheck, build, tests and the public artifact guard
DM_API_URL=https://api-staging.v2.dealmachine.com/v1 DM_API_KEY=<key> npm run smoke:live:coverage
```

`npm test` never calls an API. `smoke:live:coverage` builds the CLI and runs the real `dm` binary against
the API named by `DM_API_URL`, authenticated with `DM_API_KEY`. Both are required; the key is never
printed. Each Command runs with a temporary home directory, so the smoke never reads or changes
your own `dm login` credentials. It runs only read-only, credit-free Commands:

| Command                                                     | Checks                                                     |
| ----------------------------------------------------------- | ---------------------------------------------------------- |
| `dm --version`                                              | Prints the package version without a network request       |
| `dm account --json`                                         | Organization, user auth type and plan are present          |
| `dm filters --source-type properties --per-page 5 --json`   | Filters have IDs, names, operators and pagination          |
| `dm fields --source-type properties --per-page 5 --json`    | Fields have IDs, names and pagination                      |
| `dm properties search --body <ZIP 78704> --estimate-cost --json` | Returns an estimate with no records and no charged credits |

Requests pass through a local relay that refuses anything outside those read-only Endpoints
(property search must carry `estimate_cost: true`) and confirms each request sends
`X-DealMachine-Source: cli` and the CLI `User-Agent`. The smoke prints one `PASS` or `FAIL` line per
Command and exits 0 only when every Command passes.

### Standalone Binary

The compiled `dist/index.js` includes a `#!/usr/bin/env node` shebang and is declared in `package.json` under `bin.dm`. When installed globally via npm, it becomes available as `dm` on the PATH.

For distribution as a standalone binary without npm:

```bash
# Build
cd dealmachine-cli
npm run build

# The entire dist/ directory is the distributable artifact
# dist/index.js is the entrypoint (requires Node.js >= 18 on the target machine)
```

The `files` array in `package.json` ensures only `dist/` is included in the published package.

### TypeScript Configuration

- Target: ES2022
- Module: NodeNext (ESM)
- Strict mode enabled
- Outputs declarations, declaration maps, and source maps
- No project references (standalone compilation)

---

## Adding New Commands

### Step 1: Create the command file

Create `src/commands/mycommand.ts`:

```typescript
/**
 * MyCommand -- description of what this command does
 */

import chalk from 'chalk';
import ora from 'ora';
import { apiRequest } from '../lib/client.js';
import { printJson, printHeader, printKeyValue } from '../lib/output.js';

interface MyResponse {
  data: { id: string; name: string };
}

export async function myCommand(options: { json?: boolean }): Promise<void> {
  const spinner = ora('Doing something...').start();
  const data = await apiRequest<MyResponse>('/my-endpoint');
  spinner.stop();

  if (options.json) {
    printJson(data);
    return;
  }

  printHeader('My Command');
  printKeyValue({
    ID: data.data.id,
    Name: data.data.name,
  });
  console.log();
}
```

### Step 2: Register in index.ts

Import and wire up the command in `src/index.ts`:

```typescript
import { myCommand } from './commands/mycommand.js';

// Top-level command
program
  .command('mycommand')
  .description('Description shown in --help')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    await myCommand(options);
  });

// Or as a subcommand group
const myGroup = program.command('mygroup').description('Group description');

myGroup
  .command('sub1')
  .description('Subcommand description')
  .action(async (options) => {
    await mySub1(options);
  });
```

### Step 3: Build and test

```bash
npm run build
node dist/index.js mycommand --json
```

### Conventions

- One file per command group in `src/commands/`.
- Always support `--json` for machine-readable output.
- Use `ora` for spinners during API calls.
- Use `chalk` for colored terminal output.
- Use `apiRequest<T>` from `lib/client.ts` for all API calls -- it handles auth, errors, and exits.
- Use `parseRequestBody` from `lib/output.ts` when the command accepts `--body`, `-f`, or stdin input.
- Use `printHeader`, `printTable`, `printKeyValue`, `printCredits`, `printPagination` for consistent output formatting.
- All imports must use the `.js` extension (ESM requirement with NodeNext resolution).

---

## Dependencies

### Runtime

| Package     | Version | Purpose                                                                |
| ----------- | ------- | ---------------------------------------------------------------------- |
| `commander` | ^12.1.0 | CLI framework -- command registration, option parsing, help generation |
| `chalk`     | ^5.3.0  | Terminal string styling (colors, bold, dim)                            |
| `ora`       | ^8.1.0  | Spinner animations for async operations                                |
| `open`      | ^10.1.0 | Opens the browser for the device auth flow                             |

### Dev

| Package       | Version | Purpose                  |
| ------------- | ------- | ------------------------ |
| `typescript`  | ^5.6.3  | TypeScript compiler      |
| `@types/node` | ^22.0.0 | Node.js type definitions |

### Internal Package Dependencies

**None.** This package is a fully standalone binary with zero `@dealmachine/*` dependencies. It communicates exclusively through the public REST API.

### Used By

The **Playbook** at `packages/playbooks/playbook/` uses `dm` commands to execute property intelligence workflows. The CLI is the primary interface through which the Playbook interacts with DealMachine data. Agents can load the bundled Playbook directly with `dm agents playbook`.

## Factory staging work tracking

The `factory-release-intake.yml` workflow is maintained on master and reads merged PRs from staging. It reports source and, where registered, the exact staging deployment to Factory Releases, reusing Linear links or creating one configurable pilot tracking issue. Scheduled reconciliation retries missed events without duplicate issues. It does not deploy this repository, run QA or approve production.

The collector is generated from Factory. See [automatic staging intake](https://github.com/DealMachine/dealmachine-factory/blob/master/guides/staging-intake.md) for configuration, source ownership, regeneration and recovery. Staging remains the branch being checked even though the reporting workflow lives on master.
