# DealMachine interface reference

This reference matches DealMachine CLI and hosted MCP 0.3.0.

## Hosted MCP Tools

Use these exact Tool IDs. Do not pluralize `property`.

### Discovery and account

- `dealmachine_recipes`
- `dealmachine_filters`
- `dealmachine_fields`
- `dealmachine_location_search`
- `dealmachine_usage`
- `dealmachine_whoami`

### Property intelligence

- `dealmachine_property_count`
- `dealmachine_property_search`
- `dealmachine_property_get`
- `dealmachine_property_get_many`
- `dealmachine_property_export`
- `dealmachine_comps`

### People intelligence

- `dealmachine_people_count`
- `dealmachine_people_search`
- `dealmachine_people_get`
- `dealmachine_people_get_many`

People export is available through the CLI.

### Enrichment

- `dealmachine_enrich_address`
- `dealmachine_enrich_latlng`
- `dealmachine_enrich_apn`
- `dealmachine_enrich_email`
- `dealmachine_enrich_phone`
- `dealmachine_enrich_name`

### Custom Query (needs a plan with custom agent access)

No standard plan includes it today. To ask for it, book a call with sales: https://book.dealmachine.com/sales/call. The MCP Tools show for accounts on DealMachine's newer property data either way; without the plan a query is refused with `custom_query_plan_required`. Follow [CUSTOM_QUERY.md](CUSTOM_QUERY.md) or load the MCP `custom-query` prompt.

- `dealmachine_query_reference`
- `dealmachine_query_sql_validate`
- `dealmachine_query_sql`

## CLI command map

Run `dm <command> --help` for options and examples. Prefer `--json` for automation.

### Authentication and account

- `dm login`
- `dm whoami`, `dm usage`
- `dm agents guide|playbook|skill [name]|permissions`
- `dm agents install claude-code` for native Claude Code skill installation

### Data discovery and research

- `dm recipes`, `dm filters`, `dm fields`
- `dm locations search|autocomplete|get`
- `dm properties search|count|get|ids|export`
- `dm properties mailing-address set|remove <property_id>` (writes your team's owner mailing address)
- `dm properties mailing-address use-for-mail <property_id> on|off` (switches that saved address on or off for mail and exports, no USPS check)
- `dm people search|count|get|ids|export`
- `dm enrich address|latlng|apn|email|phone|name`
- `dm comps`
- `dm map picture` (a map saved as a PNG or an interactive page, flat or in 3D, with region numbers, map layers and numbers of your own from a file; no credits)
- `dm map layers|layer|at|shapes|export` (flood zones, schools, hospitals and other map layers: find one, read it at a place, list its shapes, save one for a map of your own; no credits)
- `dm addresses autocomplete|validate`
- `dm phones dnc`

A specific person by name uses `dm enrich name`, not `dm people search`. To combine a name with age,
birth month or other filters, use `dm people search` with `person_given_name` and `person_surname`,
in capital letters. Property search, people
search, and name enrichment accept `--estimate-cost`; non-interactive paid execution requires
explicit `--yes` after approval.

Commands that create or mutate lists, tasks, mail, billing, subscriptions,
account settings, or developer licenses are outside this skill. Do not invoke
them from an OpenAI plugin workflow.
