# DealMachine CLI

DealMachine CLI (`dm`) -- property intelligence from the command line.

A standalone Commander.js CLI that talks to the DealMachine REST API. It covers agent guidance, authentication, property search, people lookup, enrichment, comps, drive history, Prospect management, mail, and developer utilities. Compiles to a single ESM bundle via `tsc`.

This package has **zero** `@dealmachine/*` dependencies -- it is a self-contained binary that communicates exclusively through the public API.

---

## Table of Contents

- [Installation](#installation)
- [Authentication](#authentication)
- [Configuration](#configuration)
- [Commands](#commands)
  - [Agents](#agents-commands) -- `agents`, `agents guide`, `agents playbook`
  - [Auth](#auth-commands) -- `login`, `logout`, `whoami`
  - [Config](#config-commands) -- `config get`, `config set`, `config path`
  - [Account](#account-commands) -- `account`
  - [Usage](#usage-commands) -- `usage`
  - [Properties](#properties-commands) -- `search`, `count`, `get`, `ids`, `export`, `mailing-address set`, `mailing-address use-for-mail`, `mailing-address remove`
  - [People](#people-commands) -- `search`, `count`, `get`, `ids`, `export`
  - [Enrich](#enrich-commands) -- `address`, `latlng`, `apn`, `email`, `phone`, `name`
  - [Comps](#comps-commands) -- comparable property analysis
  - [Map](#map-commands) -- `picture`, a map saved as a PNG
  - [Saved Searches](#saved-searches-commands) -- `list`, `get`, `rename`, `pin`, `unpin`, `share`, `unshare`, `duplicate`, `remove`, and `--saved-search` on search, count, export and list builds
  - [Lists](#lists-commands) -- `search`, `create`, `get`, `update`, `delete`, `build`, `import`, `items`, `add`, `remove`, `export`
  - [Driving](#driving-commands) -- `list`, `get`
  - [Mail campaigns](#mail-campaign-commands) -- `list`, `create`, `get`, `add-properties`, `estimate-add`, `pause`, `resume`, `end`
  - [Tasks](#tasks-commands) -- `list`, `get`, `create`, `update`, `delete`
  - [Query](#query-commands) -- `reference`, `validate`, `sql`, `schema`, `run`
  - [Companies](#companies-commands) -- `search`, `enrich`, `get`, `contacts`, `export`, `filters`, `fields`, `saved-searches`
  - [Filters](#filters-commands) -- list available search filters
  - [Recipes](#recipes-commands) -- ready-made searches with their exact filters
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

If you do not have an API key yet, use `dm signup <email> --login` or `dm login`. Counts and estimates work before payment. Public plan checkout only accepts self-serve Basic and Pro prices from the shared plan catalog and is capped at 60,000 monthly data credits.

### Signing In to Several Environments

The CLI keeps one sign-in per environment. Signing in to one environment keeps your sign-ins to the others:

```bash
dm login --env staging      # Sign in to https://api-staging.v2.dealmachine.com/v1
dm login --env production   # Sign in to https://api.v2.dealmachine.com/v1, staging stays signed in
dm login --env staging      # Already signed in: make staging the one commands use
```

Any Command can choose its environment for one run with `--env` or `DM_ENV`. Without either, Commands use the environment you signed in to or chose most recently. If you only have one sign-in, Commands always use it, so you never need `--env`.

```bash
dm whoami --env staging     # Uses your staging sign-in
dm account --env production # Uses your production sign-in
```

A Command for an environment you have not signed in to stops before calling the API and tells you to run `dm login --env <environment>`.

### Logout

```bash
dm logout                   # Sign out of the environment Commands use now
dm logout --env staging     # Sign out of staging, keep the others
dm logout --all             # Sign out of every environment
```

When you sign out and exactly one sign-in is left, Commands use it.

---

## Configuration

Credentials are stored at `~/.dealmachine/config.json` with file permissions `0600` (owner read/write only). The config directory `~/.dealmachine/` is created with mode `0700`.

### Config File Schema

Each environment's API key is kept in the macOS keychain, Windows DPAPI or an encrypted file next to the config, never in the config file itself. The file names where each environment's key is stored. The current environment's sign-in is also kept at the top level, so older CLI versions keep working with it:

```json
{
  "configVersion": 3,
  "keyId": "key_abc123",
  "organizationId": 42,
  "organizationName": "Acme Corp",
  "organizationSlug": "acme-corp",
  "apiEnvironment": "production",
  "currentEnvironment": "production",
  "credentialStore": "macos-keychain",
  "profiles": {
    "production": { "keyId": "key_abc123", "organizationId": 42, "credentialStore": "macos-keychain" },
    "staging": { "keyId": "key_def456", "organizationId": 42, "credentialStore": "macos-keychain" }
  }
}
```

A config file from an earlier version is read as one sign-in for its saved `apiEnvironment`, or production when it has none. Nobody signs in again after updating.

### Environment Variables

The CLI checks these environment variables for API URL resolution (in priority order):

| Variable                             | Purpose             | Example                             |
| ------------------------------------ | ------------------- | ----------------------------------- |
| `DM_API_URL` / `DEALMACHINE_API_URL` | Direct URL override | `http://localhost:3001/v1`          |
| `DM_ENV` / `DEALMACHINE_ENVIRONMENT` | Environment name    | `local`, `staging`, or `production` |

`--env` on a Command sets `DM_ENV` for that run. `DM_ENV` also chooses which saved sign-in a Command uses. If neither is set, the CLI uses the environment you signed in to or chose most recently, then your only sign-in, then `production`.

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

The Playbook is copied from `packages/playbooks/playbook/SKILL.md` into `dist/agents/dealmachine-playbook.md` during `npm run build`, so the command works from a published CLI package as well as a local source checkout.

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

Sign up in the browser and come back to the terminal connected. This is the form for a person at a terminal:

```bash
dm signup
dm signup --no-browser   # Print the link to open somewhere else
```

The browser opens on the sign-up form, shows the code the terminal printed, and hands the key back when the person approves it. A workspace that has never had a plan gets 1,000 one-time free credits for property and company records, with no card, and the terminal says so. They do not renew, and people data needs a plan (`people_plan_required`).

With an email address, the account is created from the terminal and receives an API key. With `--login`, someone at a terminal waits there until they open the emailed link, and the credential is saved locally and omitted from output (including JSON); use this form from an agent:

```bash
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
dm login --env local                # Sign in to the local API, keeping other sign-ins
```

| Option                | Description                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| `--no-browser`        | Do not automatically open the browser                                                             |
| `--key <api-key>`     | Login directly with an API key (skips browser)                                                    |
| `--env <environment>` | Sign in to `local`, `staging`, or `production`. If already signed in there, Commands switch to it |

#### `dm logout`

Remove stored credentials for one environment, or all of them.

```bash
dm logout                   # The environment Commands use now
dm logout --env staging     # Staging only
dm logout --all             # Every environment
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

Set a configuration value. Only `apiEnvironment` is editable. Setting it chooses which saved sign-in Commands use; it never moves a key between environments.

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
dm properties search -f search.json --json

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
| `--json`                          | Output as JSON                                                                |

#### `dm properties count`

Count properties matching filters without consuming credits.

```bash
dm properties count --body '{"locations": [{"type": "state", "code": "TX"}]}'
dm properties count -f filters.json --json
dm properties count --saved-search <id>
dm properties count -f zips.json --each-location --json
```

`--each-location` also counts each place in `locations` on its own, in the same request, for up to 15 places. The answer adds a `locations` list with each place's counts in the order sent, beside the totals for the whole area. A place inside another counts in both places and once in the totals. Use it instead of one count for each place.

#### `dm properties get <id>`

Get a single property by its DealMachine ID.

```bash
dm properties get prop_12345
dm properties get prop_12345 --contact-audience owners_and_family
dm properties get prop_12345 --contact-audience none
dm properties get prop_12345 --fields estimated_value,year_built
dm properties get prop_12345 --json
```

| Option                          | Description                                                          |
| ------------------------------- | -------------------------------------------------------------------- |
| `--contact-audience <audience>` | `owners`, `owners_and_family`, `renters`, `residents`, `all`, `none` |
| `--fields <csv>`                | Comma-separated property field IDs from `dm fields`                  |
| `--json`                        | Output as JSON                                                       |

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

| Option                          | Description                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------------- |
| `--body <json>`                 | Request body as JSON string                                                            |
| `-f, --file <path>`             | Read request body from a JSON file                                                     |
| `--contact-audience <audience>` | Include contacts: `owners`, `owners_and_family`, `renters`, `residents`, `all`, `none` |
| `--json`                        | Output as JSON                                                                         |

#### `dm properties mailing-address set <property_id>`

Save the owner mailing address your team uses for a property. Mail and exports use it in place of the DealMachine owner mailing address while it is switched on and the owner has not changed. The address is checked with USPS and saved as USPS standardizes it. Adds no credits. Accounts without added owner mailing addresses get a not found error.

```bash
dm properties mailing-address set prop_12345 --address-line-1 "500 Oak Ave" --city Dallas --state TX --zip 75201
dm properties mailing-address set prop_12345 --body '{"address_line_1": "500 Oak Ave", "city": "Dallas", "state": "TX", "zip": "75201"}'
echo '{"address_line_1": "500 Oak Ave", "city": "Dallas", "state": "TX", "zip": "75201"}' | dm properties mailing-address set prop_12345
dm properties mailing-address set prop_12345 --address-line-1 "500 Oak Ave" --city Dallas --state TX --zip 75201 --save-unvalidated
```

| Option                    | Description                                                                 |
| ------------------------- | --------------------------------------------------------------------------- |
| `--address-line-1 <text>` | Street address                                                              |
| `--address-line-2 <text>` | Unit, suite or apartment                                                    |
| `--city <city>`           | City                                                                        |
| `--state <code>`          | Two-letter state code                                                       |
| `--zip <zip>`             | Five-digit ZIP code, or ZIP+4 such as 12345-6789                            |
| `--save-unvalidated`      | Save the address as entered when USPS cannot confirm it                     |
| `--use-for-mail`          | Use this address for mail and exports in place of the DealMachine one       |
| `--no-use-for-mail`       | Save it but keep mail and exports on the DealMachine address                |
| `--body <json>`           | Request body as JSON string. Flags override its fields                      |
| `-f, --file <path>`       | Read request body from a JSON file                                          |
| `--dry-run`               | Print the address that would be saved and change nothing                    |
| `--json`                  | Print the API response as JSON                                              |

With flags and no `--body` or `-f`, the Command does not read stdin. Leave out both mail switches to keep the current setting.

If a field is rejected (400), each one is listed as `field: reason`. If USPS cannot confirm the address (422) or cannot be reached (503), nothing is saved and the Command exits 1 with a hint: run the same Command again with `--save-unvalidated` to keep it as entered.

Access: The CLI signs in with an API key, so the partner app permission (`prospects:write`) does not apply. A 403 means the workspace has no active plan or your member lacks the permissions to use research and mail (`research.use` and `mail.use`). Access is checked for the person behind the API key (its creator): a person without access, or an API key with no creator, gets 404. This covers saving, switching and removing an owner mailing address (PUT, PATCH and DELETE on `/v1/properties/{id}/owner-mailing-address`).

#### `dm properties mailing-address use-for-mail <property_id> on|off`

Switch your team's saved owner mailing address on or off for mail and exports, the same as the switch in the app. Only the switch changes: the address is not checked with USPS again and is not saved again. Adds no credits.

```bash
dm properties mailing-address use-for-mail prop_12345 on
dm properties mailing-address use-for-mail prop_12345 off
dm properties mailing-address use-for-mail prop_12345 off --dry-run
```

| Option      | Description                                                    |
| ----------- | -------------------------------------------------------------- |
| `--dry-run` | Print the request body that would be sent and change nothing   |
| `--json`    | Print the API response (the saved address) as JSON             |

Anything other than `on` or `off` is a usage error and sends no request. The CLI signs in with an API key, so the partner app permission (`prospects:write`) does not apply. A 403 means the workspace has no active plan or your member lacks the permissions to use research and mail (`research.use` and `mail.use`). Access is checked for the person behind the API key (its creator): a person without access, or an API key with no creator, gets 404. A 404 also means the property has no added mailing address.

#### `dm properties mailing-address remove <property_id>`

Remove your team's owner mailing address for a property. Mail and exports go back to the DealMachine owner mailing address. There is no confirmation prompt. If the property had no added address, the Command says so and exits 0.

```bash
dm properties mailing-address remove prop_12345
dm properties mailing-address remove prop_12345 --dry-run
```

| Option      | Description                                      |
| ----------- | ------------------------------------------------ |
| `--dry-run` | Say what would be removed and change nothing     |
| `--json`    | Print the API response as JSON                   |

The CLI signs in with an API key, so the partner app permission (`prospects:write`) does not apply. A 403 means the workspace has no active plan or your member lacks the permissions to use research and mail (`research.use` and `mail.use`) and to manage research (`research.manage`). Access is checked for the person behind the API key (its creator): a person without access, or an API key with no creator, gets 404.

#### `dm properties export`

Export properties as CSV (up to 1,000,000 records). Returns signed download URLs.

```bash
dm properties export -f search.json
dm properties export -f search.json --require-phone --scrub-dnc
dm properties export --body '{"locations": [...]}' --mobile-only --json
dm properties export --body '{"locations": [...], "fields": ["estimated_value", "tags"]}'
dm properties export -f search.json --address-format parsed --person-address parsed --phone-match-confidence
```

Add `tags` to `fields` for a column listing every tag your team applied to each row's property, joined with `; ` (blank when untagged, no credits). To search by tag, use the `tags` filter: `{"filter_id": "tags", "operator": "contains_any", "value": ["Vacant"]}`.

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
| `--active-phones-only` | Exclude phone numbers with inactive or unknown reported activity |
| `--address-format <full\|parsed>` | Property address as one column (default) or as street, city, state, ZIP and county columns |
| `--person-address <full\|parsed>` | Add each contact's home address as one column or in parts |
| `--phone-activity` | Add is_phone_1_active to is_phone_3_active (Yes or No) |
| `--phone-match-confidence` | Add each phone's match confidence, 0 to 100 (contact rows) |
| `--email-match-confidence` | Add each email's match confidence, 0 to 100 (contact rows) |
| `--email-verification-status` | Add each email's verification status (contact rows) |
| `--json`            | Output as JSON                                              |

---

### People Commands

#### `dm people search`

Search people with filters and locations.

```bash
dm people search --body '{
  "locations": [{"type": "zip_code", "code": "78704"}],
  "filters": [{"filter_id": "age", "operator": "between", "value": [30, 50]}]
}'
dm people search -f people-search.json --json
dm people search --include-lists 123 --exclude-lists 456 --exclude-previously-exported --body '{"locations":[]}'
```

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

| Option                 | Description                                        |
| ---------------------- | -------------------------------------------------- |
| `--include-properties` | Include associated properties                      |
| `--property-limit <n>` | Maximum associated properties, default 20, max 100 |
| `--fields <csv>`       | Comma-separated people or property field IDs       |
| `--json`               | Output as JSON                                     |

#### `dm people ids [ids...]`

Get multiple people by their IDs in a single batch request.

```bash
dm people ids per_111 per_222 per_333
dm people ids --body '{"ids": ["per_111", "per_222"]}' --include-properties --property-limit 20
dm people ids per_111 per_222 --fields estimated_household_income,estimated_value
```

`dm people ids` supports the same `--include-properties`, `--property-limit`, and `--fields`
options as `dm people get`.

#### `dm people export`

Export people as CSV (up to 1,000,000 records). Returns signed download URLs.

```bash
dm people export -f search.json --require-email
dm people export -f search.json --mobile-only --scrub-dnc --json
```

Contact filter and column options are the same as `dm properties export`, except `--person-address`: on a people export, `--address-format parsed` already splits the person address.

---

### Enrich Commands

All enrichment commands support three input modes: a positional argument for single-item lookup, `--body`/`-f` for JSON payloads, and `-f` with a `.csv` file for batch enrichment from CSV. Batches larger than 250 items are automatically chunked.

#### `dm enrich address [address]`

Look up a property by street address.

```bash
# Single address
dm enrich address "123 Main St, Austin, TX 78704"
dm enrich address "123 Main St, Austin, TX 78704" --contact-audience none
dm enrich address "123 Main St, Austin, TX 78704" --fields estimated_value,year_built

# Batch from JSON
dm enrich address --body '{"data": [{"full_address": "123 Main St, Austin, TX"}]}'

# Batch from CSV (auto-detected by .csv extension)
dm enrich address -f addresses.csv --contact-audience owners

# CSV columns: full_address (or street, city, state, zip)
```

| Option                          | Description                                                   |
| ------------------------------- | ------------------------------------------------------------- |
| `--body <json>`                 | Request body as JSON string                                   |
| `-f, --file <path>`             | Read from JSON or CSV file                                    |
| `--contact-audience <audience>` | `owners`, `owners_and_family`, `renters`, `residents`, `none` |
| `--anchor <anchor>`             | `properties` (default) or `people`, which returns the owners and charges no property credit unless `--fields` asks for paid property data |
| `--require-phone`               | With `--anchor people`, leave out owners without a phone; they are not charged |
| `--fields <csv>`                | Comma-separated property or people field IDs                  |
| `--json`                        | Output as JSON                                                |

Use `--contact-audience none` whenever you only need the property. The response omits contacts and consumes zero people credits.

To get a known property's owners without paying for the property, use `--anchor people`. Each returned owner costs 1 people credit, and the property comes back with its ID, address and location for free. Add `--require-phone` to leave out owners without a phone.

#### `dm enrich latlng [coords]`

Look up a property by latitude/longitude coordinates.

```bash
dm enrich latlng 30.25,-97.75
dm enrich latlng -f coordinates.csv --contact-audience none --fields estimated_value
dm enrich latlng 30.25,-97.75 --anchor people --require-phone
# CSV columns: latitude, longitude (or lat, lng/lon/long)
```

Takes the same `--contact-audience`, `--anchor`, `--require-phone` and `--fields` options as `dm enrich address`.

#### `dm enrich apn [apn]`

Look up a property by Assessor's Parcel Number. Narrow results with `--state` or `--zip`.

```bash
dm enrich apn "0123-456-789" --state TX
dm enrich apn -f parcels.csv --zip 78704 --fields estimated_value
# CSV columns: apn (or parcel_id, parcel_number)
```

| Option                          | Description                                                   |
| ------------------------------- | ------------------------------------------------------------- |
| `--state <code>`                | Narrow by state (e.g., TX)                                    |
| `--zip <code>`                  | Narrow by ZIP code                                            |
| `--contact-audience <audience>` | `owners`, `owners_and_family`, `renters`, `residents`, `none` |
| `--anchor <anchor>`             | `properties` (default) or `people`, which returns the owners and charges no property credit unless `--fields` asks for paid property data |
| `--require-phone`               | With `--anchor people`, leave out owners without a phone; they are not charged |
| `--fields <csv>`                | Comma-separated property or people field IDs                  |

#### `dm enrich email [email]`

Look up a person by email address.

```bash
dm enrich email jane@example.com
dm enrich email jane@example.com --include-properties
dm enrich email jane@example.com --fields full_name,phones,estimated_value
dm enrich email -f emails.csv --json
# CSV columns: email (or email_address)
```

| Option                 | Description                                  |
| ---------------------- | -------------------------------------------- |
| `--include-properties` | Include associated properties                |
| `--fields <csv>`       | Comma-separated people or property field IDs |

#### `dm enrich phone [phone]`

Look up a person by phone number.

```bash
dm enrich phone 5125551234
dm enrich phone -f phones.csv --include-properties --fields full_name,emails,estimated_value
# CSV columns: phone (or phone_number)
```

#### `dm enrich name [name]`

Look up people by name. Supports "First Last" or just "Last" format.

```bash
dm enrich name "Jane Doe"
dm enrich name "Jane Doe" --state TX --estimate-cost
dm enrich name "Doe" --state TX --page 2
dm enrich name "Jane Doe" --zip 78704 --include-properties --fields full_name,phones,estimated_value
dm locations search -q "Austin" --type city --state TX --json
dm enrich name "Jane Doe" --city 7333 --estimate-cost
```

| Option                 | Description                                    |
| ---------------------- | ---------------------------------------------- |
| `--state <code>`       | Narrow by state                                |
| `--zip <code>`         | Narrow by ZIP code                             |
| `--county <fips>`      | Narrow by county FIPS                          |
| `--city <place-id>`    | Narrow by city place ID                        |
| `--include-properties` | Include associated properties                  |
| `--fields <csv>`       | Comma-separated people or property field IDs   |
| `--estimate-cost`      | Preview people and property counts and credits |
| `--page <n>`           | Page number                                    |
| `--per-page <n>`       | Results per page                               |

Email, phone, and name enrichment return a free `property_count` for every matched person. Phone
types in JSON output are normalized to `wireless`, `landline`, `voip`, or `unknown`.
For name enrichment, combine `--estimate-cost` with `--include-properties` to include associated
property totals and page-aware property credits in the free estimate.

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

Use `criteria.min_year_built` and `criteria.max_year_built` in a JSON body or file to limit comps by year built:

```bash
dm comps --body '{"property_ids":["prop_12345"],"criteria":{"min_year_built":1980,"max_year_built":2000}}' --json
```

Both bounds are inclusive whole years from 1 through 9999. Either bound can stand alone; the minimum must not exceed the maximum. Omit both for no year filter. A specified bound excludes comps with an unknown year built.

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

Export items from a completed list. A person-anchored export uses credits for distinct people your organization has not already unlocked this cycle.

```bash
dm lists export list_abc123 --require-phone
dm lists export list_abc123 --fields "full_address,estimated_value,owner_name" --anchor property
```

| Option            | Description                              |
| ----------------- | ---------------------------------------- |
| `--fields <csv>`  | Comma-separated list of fields to export |
| `--anchor <type>` | `property` or `person` (default)         |
| `--require-phone` | Only export people with a phone number   |

---

### Driving Commands

Read recorded drives and the Prospects added during them.

```bash
dm driving list
dm driving list --mode free_drive --started-after 2026-08-01 --json
dm driving get drive_session_501
dm prospects list --source driving
dm prospects list --source-group d4d --added-by 7 --added-after 2026-10-01
```

Drive history is read-only. Use `dm prospects` for lifecycle, notes, and tags on linked Prospects.

`dm prospects list` also filters by how and when a Prospect was added, its status and its mail:

| Option | Description |
| --- | --- |
| `--source-group <group>` | `d4d` (added while driving) or `map` (added any other way) |
| `--added-by <ids>` | Comma-separated user IDs who added the Prospect, e.g. `7,12` |
| `--added-after <date>` | Added on or after this ISO date or date-time. A date means midnight UTC |
| `--added-before <date>` | Added before this ISO date or date-time (not inclusive) |
| `--status <statuses>` | Comma-separated: `hot`, `warm`, `cold`, `follow_up`, `do_not_contact`, `none` |
| `--mail-returned` | Only Prospects that had a postcard returned to sender |
| `--mail-activity <state>` | `never` (no postcard ever went out), `active` (being mailed now: in a running campaign with a postcard on its way or scheduled; paused campaigns and failed postcards do not count) or `idle` (nothing scheduled, including Prospects mailed before) |
| `--mailed-more-than <n>` | Only Prospects mailed more than this many times, 0 to 999. A postcard counts once it went out: sent, in transit, delivered or returned |
| `--mailed-fewer-than <n>` | Only Prospects mailed fewer than this many times, 1 to 999. Never mailed counts as 0 |

These match the Mail filter on the Prospects page in the app:

```bash
dm prospects list --mail-activity never
dm prospects list --mail-returned --mailed-more-than 2 --mailed-fewer-than 6
```

Property and person records from `dm properties` and `dm people` include `is_prospect`, `prospect_source`, `prospect_added_by` and `prospect_added_at`.

### Mail Campaign Commands

A mail campaign is a sequence of mail steps. Campaigns built in the app's campaign creator, campaigns saved as Ready, and campaigns created with `"accepts_properties": true` keep accepting properties while they are Ready, Active or Paused. Other campaigns created with an audience work as before and end when their mail is done. Each added property starts at step 1 on its own schedule; properties already in the campaign are not changed.

Statuses are `draft`, `ready`, `active`, `paused` and `ended`. Ready means nothing is queued to mail. Completed and Cancelled campaigns from before this change show as `ended`; `--status completed` and `--status cancelled` still work as filters.

```bash
dm mail campaigns list --accepting-properties          # Campaigns you can add properties to now
dm mail campaigns list --status ended --json
dm mail campaigns create --body '{"name":"Seller follow-up","steps":[{"design_id":"des_123"}]}'   # No audience: saved as Ready, no charge
dm mail campaigns estimate-add camp_abc123 --count 25
dm mail campaigns add-properties camp_abc123 --property-ids 101 102 --recipient owner
dm mail campaigns add-properties camp_abc123 --property-ids 101,102 --recipient resident --yes --json
dm mail campaigns pause camp_abc123
dm mail campaigns end camp_abc123
```

| Command | What it does |
| --- | --- |
| `add-properties <id> --property-ids <ids...> --recipient owner\|resident` | Shows the charge due today and later, asks for confirmation, then adds up to 5,000 properties. Prints the added count and each skipped property with its reason (already in the campaign, Do Not Contact, no mailing address, duplicate mailing address, archived prospect, not found). |
| `estimate-add <id> --count <n>` | Shows what adding `n` properties costs: charged today, charged later, pieces per property and whether your wallet covers it. For a paused campaign nothing is charged today; each piece is charged as it goes out after you resume it. Nothing is added. |
| `end <id>` | Ends the campaign permanently after a confirmation. Unsent mail stops; the campaign cannot be paused, resumed or added to. Mail already printed still delivers. |
| `list --accepting-properties` | Lists only campaigns that properties can be added to now. |

`--recipient owner` mails the owner's mailing address; `--recipient resident` mails the current resident at the property address. Pieces going out today are charged when added; later pieces are charged as they go out. Auto-reload must be on when the campaign has more than one step, a step that repeats, or any delay.

`add-properties` and `end` need `--yes` when run by an agent, a script, with `--json`, or without a terminal. Without it, `add-properties` prints the estimate (with `"confirmation_required": true` in `--json` output), adds nothing and exits with code 1; `end` stops with an error and exits with code 1. `end` refuses a draft, which has not started; cancel a draft with `delete <id>`. `delete <id>` cancels a campaign without a confirmation, gives the same result as `end` for a started campaign, and succeeds without changes for a campaign that has already ended.

### Tasks Commands

List, read, create, update and delete your team's tasks.

```bash
dm tasks list --status open --assigned-to 7
dm tasks list --deal 8f3c2a10-5b7e-4d21-9c6a-2e4b1f0d7a93 --json
dm tasks get task_abc123
dm tasks create --body '{"title":"Call owner","opportunity_id":"8f3c2a10-5b7e-4d21-9c6a-2e4b1f0d7a93"}'
dm tasks update task_abc123 --body '{"is_completed":true}'
dm tasks delete task_abc123
```

`dm tasks list` options:

| Option | Description |
| --- | --- |
| `--status <status>` | `open`, `completed` or `all` |
| `--search <term>` | Tasks whose title contains this text |
| `--assigned-to <userId>` | Tasks assigned to this user ID |
| `--deal <id>` | Only this deal's tasks, by the deal's UUID or numeric id. Sent as `opportunity_id` |
| `-p, --page <n>` | Page number |
| `--per-page <n>` | Results per page |

Tasks on deals need Deals. Without it, `dm tasks list` leaves deal tasks out, and `dm tasks list --deal <id>` prints `Error: Not found` and exits with code 1, the same answer as for a deal that does not exist.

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

### Recipes Commands

#### `dm recipes`

List the searches the app offers as quick filters, such as Absentee Owners, Tired Landlords, Vacant Homes and Real Estate Agents, each with the exact filters it applies. Copy a recipe's `filters` into `dm properties count`, `search` or `export` as they are, then add other filters beside them. Listing recipes spends no credits.

```bash
dm recipes --source-type properties --json
dm recipes --source-type properties --search "tired landlords" --json
dm recipes --source-type people --search "agents"
```

| Option                 | Description                                                                 |
| ---------------------- | --------------------------------------------------------------------------- |
| `--source-type <type>` | `properties` or `people`                                                    |
| `--search <words>`     | Words from the request; the closest recipes come first                      |
| `--json`               | Output as JSON                                                              |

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

Return free, bounded DealMachine property-address suggestions with property IDs.

```bash
dm addresses autocomplete "1200 Barton Springs" --state TX
dm addresses autocomplete "46 Joyce St" --limit 5 --json
```

| Option                 | Description                                     |
| ---------------------- | ----------------------------------------------- |
| `--scope <scope>`      | Legacy scope: all (default), address, location; available types depend on the server |
| `--state <code>`       | Narrow to a two-letter state abbreviation       |
| `--limit <n>`          | Maximum suggestions, default 5 and max 10       |
| `--latitude <number>`  | Latitude for nearby ranking, requires longitude |
| `--longitude <number>` | Longitude for nearby ranking, requires latitude |
| `--json`               | Output raw JSON response                        |

Current address suggestions include a DealMachine `property_id`. The CLI also accepts legacy normalized-location responses and preserves the `--scope` option on both autocomplete entrypoints. Autocomplete does not request fields, perform enrichment, or consume data credits.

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

Batches larger than 250 items are automatically chunked with progress spinners. If your data credits or the API key's daily credit limit run out mid-batch, the CLI stops sending batches and keeps the results collected so far:

- Items the API left out for credits come back with `matched: false` and a `match_failure.code` of `export_limit_reached` or `api_key_daily_credit_limit`. The CLI lists them as skipped for credits, apart from plain no-matches, so you can retry them.
- Inputs in batches that were never sent are listed as not sent. With `--json`, they are in a top-level `not_sent` array of the original inputs. The array is added only when something was left unsent, so existing scripts that read the response keep working.
- A run that skipped items for credits or left inputs unsent exits with code 1, even though the results it did get are printed. A run where every item was looked up, including plain no-matches, exits with code 0.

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
| `lib/client.ts` | Central HTTP client. Resolves the API base URL from env vars, config, or defaults. Attaches the `Authorization: Bearer` header and versioned `User-Agent`. Exits with a non-zero code on HTTP errors.                                                   |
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

Both `dm properties export` and `dm people export` accept `--active-phones-only`. It combines with existing phone-type and Do Not Call controls.

## End mail for one prospect

Stop every campaign from mailing one prospect, without archiving it:

```bash
dm prospects end-mail prospect_8812
dm prospects end-mail prospect_8812 --yes --json
```

Uses `POST /v1/prospects/{id}/mail/end`. Unsent pieces and scheduled sends for
the prospect are cancelled and it is removed from each campaign it is in; those
campaigns carry on for their other prospects. Mail already printed still
delivers. The prospect keeps its lifecycle, status and tags. The summary counts
the campaigns it left and the pieces and scheduled sends cancelled. A prospect
with no mail answers with zeros, so the Command is safe to repeat. Agents,
scripts and `--json` need `--yes`.

## Bulk prospect lifecycle

Archive or restore prospects by their underlying record IDs:

```bash
dm prospects archive --ids prop_12345,prop_67890 --json
dm prospects reactivate --ids prop_12345,prop_67890 --json
dm prospects archive --ids person_777,person_778 --record-type person --no-cascade
```

Each call accepts up to 1,000 record IDs and uses `PATCH /v1/prospects`.
The summary counts changed prospects, prospects already in that lifecycle, and
records that are not prospects. Bulk archive ends mail and keeps list membership;
it closes open opportunities unless `--no-cascade` is supplied. A positional
`prospect_...` ID continues to use the single-prospect operation.

### Repeat forever

Campaign step JSON accepts `repeat_forever: true` on the final step with `interval_days` of 21, 30, 45, 60, 90, 180, or 365. Earlier steps finish first. Read the cost estimate and enable auto-reload before sending; later pieces are charged when they go out. The CLI shows Forever for recurring steps; their bounded `repeat_count` is not a stopping limit.

Use `dm mail settings update --body` with all three fields `default_single_send_interval_days`, `default_single_send_repeat_count`, and `default_single_send_repeat_forever` to save the workspace default for single postcards on web and mobile. This does not send mail or change existing campaigns.

### International Owner

Property search, count and export accept `international_owner` in the `--body` filters array. Use `true` for foreign mailing addresses, `false` to exclude them, or omit the filter for Any. The source is `MailingForeignAddressInd`: Canada (`C`) and other foreign addresses (`Y`) are international; null values and US territories are excluded.

```bash
dm properties count --body '{"filters":[{"filter_id":"international_owner","value":true}]}'
```

### Out of County Owner

Property search, count and export accept `has_out_of_county_owners` in the `--body` filters array. Use `true` for owners whose mailing address is in a different county than the property, `false` for the rest, or omit the filter for Any. The owner's county comes from their mailing ZIP: `true` means none of the counties that ZIP covers is the property's county. A ZIP that also covers the property's county, and a blank, foreign or unknown mailing ZIP, count as `false`. The filter is available only to workspaces whose filter list includes it; check with `dm filters --source-type properties --search county`.

```bash
dm properties count --body '{"filters":[{"filter_id":"has_out_of_county_owners","value":true}]}'
```

### Has Active Lien

Property search, count, export and `dm lists build` accept `has_active_lien` in the `--body` filters array. Use `true` for properties with an active lien, `false` to leave them out, or omit the filter for Any. Only active liens count, so a property whose liens are all released or satisfied matches `false`. Any other value is refused with a validation error.

```bash
dm properties count --body '{"filters":[{"filter_id":"has_active_lien","value":false}]}'
```

## Archive a mail campaign

End the campaign first with `dm mail campaigns end <id> --yes`. Archiving an active, paused, ready or draft campaign returns `409 CAMPAIGN_NOT_ENDED` without changing it.

`dm mail campaigns archive <id> --yes` cancels remaining unsent mail, releases reserved funds, and stops mail-attention reminders while keeping campaign history. Confirm the cancellation before passing `--yes`. Use `dm mail campaigns list --status archived` to view archived campaigns.


### Include and exclude prospect tags together

`dm prospects list --include-tags tag_3,tag_4 --exclude-tags tag_9` keeps
prospects with tag 3 or 4 and no tag 9. Both flags accept up to 50 tag IDs.
Exclusion wins when a prospect matches both sets. The existing `--tag` flag
continues to narrow by one tag and can be combined with these flags.
