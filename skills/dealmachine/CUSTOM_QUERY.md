# DealMachine Custom Query Skill (MCP)

**Running a query needs a plan with custom agent access, and no standard plan includes it today.** To ask for it, the user books a call with sales: https://book.dealmachine.com/sales/call. The reference, the field catalog and the validator are open without it.

When a query is refused with `custom_query_plan_required`, nothing ran and nothing was charged:

1. Do not retry or reword it. Every query, count and estimate gets the same answer.
2. Tell the user it needs that plan and give them the booking link.
3. Offer what filters can do, and do it when it answers the question: the ordinary property, people and company searches count and return records that match a set of filters.
4. Ask what they want Custom Query for. If they say, send the same query once more with `access_reason`: one sentence, up to 300 characters, without names, contact details or addresses. It is refused again, and the DealMachine team sees the reason.

Use `dealmachine_query_reference`, `dealmachine_query_sql_validate`, and `dealmachine_query_sql` when your connected DealMachine MCP account exposes Custom Query tools. The text compiles to a structured query against DealMachine's serving engine; nothing runs as raw SQL.

## When to use Custom Query

Use Custom Query when the plan has it and the user asks a question whose answer is a count, a grouped breakdown, a ranking, a comparison, an OR-across-filter count, a cross-dataset join, or a small custom-column record pull. For building reusable lists/exports or looking up one known address or person, prefer the standard search, list, or enrichment tools.

## MCP workflow

1. **Discover the catalog (FREE):** Call `dealmachine_query_reference` once per session to see the grammar, rules, and compact field catalog.
2. **Look up fixed-list labels (FREE):** Whenever a field shows `[N values]` (such as `additional_property_types`, `occupation`, `mortgage_1_loan_type`, or `building_style`), call `dealmachine_query_reference` with `field` (and optional `value_search`, such as `"duplex"` or `"warehouse"`) to read exact quoted labels. Never guess a label.
3. **Validate complex drafts (FREE):** Call `dealmachine_query_sql_validate` to check syntax, field aliases, joins, and city/county resolution before running.
4. **Quote paid record rows first (FREE):** Counts and grouped summaries cost 0 credits and run immediately with `dealmachine_query_sql`. Record rows (and `SUM`/`AVG`/`MIN`/`MAX` or grouping by public ID) cost 1 data credit per distinct delivered entity with billing-cycle deduplication: call `dealmachine_query_sql` with `estimate_cost: true` first, report `credits.estimated` to the user, and rerun with `estimate_cost: false` only after approval.
5. **Read free answers for what they are:** A free count describes at least 10 records: a total that comes back `null` means fewer than 10 (never say zero), and smaller groups are left out, so say that when it matters. A free count cannot be narrowed by public IDs (except one `dm_company_id`, to count the properties or people joined to that company), cannot combine a name or a street address with other details, and cannot ask about a company's phone or email or a property owner's name: select those records instead, which is paid. When a quote has `query.estimate_is_maximum`, report it as the most the page can cost. The most a page can cost, its `LIMIT` for each kind of record it selects, is held before it runs and the unused part is returned, so set `LIMIT` to what the user agreed to pay for: a balance or credit limit below it is refused before anything is read. Records already paid for this cycle open free by ID.
6. **Present readable results:** Fixed-list columns return stored IDs; map them using `query.value_labels` so the user sees human labels (such as "Single Family"), never numeric IDs. Report `credits.used` when above zero.

## Custom Query Skill

### Location rules (WITHIN)
- Put every place the user names in `WITHIN`: `ZIP 78701, 78704`, `STATE TX`, `COUNTY 'Travis, TX'` (or FIPS `48453`), `CITY 'St. Louis, MO'`. Mix place kinds with commas (1 to 15 places).
- Always write the two-letter state after a city or county name (`CITY 'Austin, TX'`, `COUNTY 'Wayne, MI'`) so it resolves without ambiguity. Never invent a placeholder ZIP like `00000`, and never use `WHERE city = '...'` for a property city filter.
- `CITY` and `COUNTY` in `WITHIN` work ONLY with `FROM properties`. When the user asks for people or companies in a city or county (for example, renters in Austin, TX), either start `FROM properties WITHIN CITY 'Austin, TX' JOIN people USING renters` (or `owners` / `residents`) or scope `FROM people` / `FROM companies` with `WITHIN STATE` or `WITHIN ZIP`.
- Omit `WITHIN` only when the user clearly asks about the whole country, and always add a narrowing `WHERE`. Nationwide `GROUP BY` allows only summary dimensions (such as `state`, `county`, `year_built`, `property_type`), never `zip` and never a public ID.

### Investor and business vocabulary to verified fields
Compare boolean flag fields with `true` or `false` (or `1` / `0`). Use only fields present in the live catalog.
- **Property distress and ownership**:
  - Vacant: `is_vacant_home = true`
  - Absentee owner: `has_absentee_owners = true` (or `is_owner_occupied = false`)
  - Out-of-state / out-of-county owner: `has_out_of_state_owners = true`, `has_out_of_county_owners = true`
  - Tired landlord: `has_tired_landlords = true`
  - Senior owner: `has_senior_owners = true` (use this property flag for senior owners rather than guessing a people age)
  - Tax delinquent / tax sale / tax suit: `is_tax_delinquent = true`, `is_aged_tax_delinquent = true`, `has_tax_auction_scheduled = true`, `has_tax_suit_filed = true`
  - Preforeclosure / facing foreclosure: ALWAYS `is_preforeclosure = true` (narrow with `property_preforeclosure_status`, `foreclosure_auction_date`, `foreclosure_default_date`). Never look for or substitute a last-known `foreclosure_status` field; a zero count is the real answer.
  - Probate / recent death: `is_pre_probate = true`, `has_active_probate = true`, `has_recent_death = true`
  - Divorce / separated / co-owner moved out: `is_likely_recent_divorce = true` (premium)
  - Zombie property: `is_zombie_property = true`; bank-owned / REO: `is_bank_owned = true`
  - Free and clear / no mortgage: `is_free_and_clear = true` (or `num_mortgages = 0`)
  - Underwater / negative equity: `is_underwater = true`
  - Active lien / HOA lien: `has_active_lien = true`, `has_hoa_lien = true`
  - Corporate / LLC / Trust owned: `is_corporate_owned = true`, `is_owned_by_trust = true`, or `ownership_entity_type IN ('Corporation', 'Trust')`
  - Long-time owner / likely to move / empty nester: `is_long_time_owner = true`, `is_likely_to_move = true`, `is_empty_nester = true`
  - Landlocked / corner lot: `is_landlocked = true`, `is_corner_lot = true`
- **Listing and market status**:
  - Off market: `is_off_market = true` (or `market_status = 'Off Market'`)
  - Active / Pending / Expired / Recently Sold: `is_mls_active = true`, `is_mls_pending = true`, `is_mls_listing_expired = true`, `is_recently_sold = true`, or `market_status IN ('Active', 'Pending', 'Contingent', 'Recently Sold', 'Expired Listings', 'Off Market')`
  - Price drop / below market: `has_mls_price_drop = true`, `is_active_listing_below_market = true`
  - Asking price / days on market: `mls_current_listing_price`, `mls_days_on_market`
- **Property type, value, equity, size, sale, and mortgage**:
  - `property_type` (fixed list, quote exact labels): `'Single Family'`, `'Townhouse'`, `'Condominium'` (never `'Condo'`), `'Mobile Home'`, `'Multi Family'` (never `'Multifamily'`), `'Vacant Land'`, `'Apartment'`, `'Retail'`, `'Industrial'`, `'Office'`, `'Mixed Use'`, `'Hospitality'`, `'Healthcare'`, `'Agriculture'`, `'Development Site'`, `'Special Purpose'`.
  - Specific subtypes (duplex, triplex, fourplex, warehouse, self-storage, strip mall): look up exact labels on `additional_property_types` first (never guess a label from its 500+ list). Pair or verify with `num_units` when unit count is stated (for example, `num_units = 2` for duplexes, `num_units BETWEEN 2 AND 4` for small multifamily).
  - Value and equity: `estimated_value`, `estimated_equity_percentage` (default unquantified "high equity" to `>= 50`), `estimated_equity_amount`, `estimated_loan_to_value_percentage`.
  - Size and building: `num_bedrooms`, `num_bathrooms`, `living_area_sqft`, `lot_size_acres`, `year_built`, `num_units`.
  - Sale and mortgage: `last_sale_date` (`'YYYY-MM-DD'`), `last_sale_price`, `mortgage_1_loan_balance`, `mortgage_1_loan_interest_rate`, `mortgage_1_loan_type` (fixed list, look up exact label such as `'FHA'` or `'VA'`), `num_mortgages`, `tax_amount`.
- **People** (`people.<field>` when joined, bare name when `FROM people`):
  - Demographics: `person_age`, `marital_status` (`'Married'`, `'Single'`, `'Divorced'`, `'Widow'`), `homeowner_status` (`'Homeowner'`, `'Renter'`, `'Family Member of Homeowner'`), `household_size`, `estimated_household_income`, `residence_length`.
  - **Net worth is a fixed-list bucket field, NOT a number**: use exact quoted bucket labels such as `net_worth IN ('$1,000,000-1,999,999', '$2,000,000 or more')` for millionaires. Never write `net_worth >= 1000000`.
  - Occupation and signals: `occupation` and `occupation_group` (look up exact labels before filtering), `is_real_estate_agent = true`, `is_business_owner = true`, `has_investment_type_real_estate = true`, `has_likely_to_move = true`, `has_veteran_in_household = true`, `has_potential_first_time_home_buyer = true`.
  - Contact availability: `has_phone_number = true`, `has_active_phone_number = true`, `has_non_dnc_phone = true`, `has_wireless_phone = true`, `has_email_address = true`, `has_deliverable_email = true`.
- **Companies** (`companies.<field>` when joined, bare name when `FROM companies`):
  - Identity and category: `dm_company_id`, `name`, `legal_name`, `brand_name`, `company_type` (dimension), `industry_category` (dimension), `industry_subcategory` (dimension), `local_business_category` (dimension, snake_case such as `'hair_salon'`, `'coffee_shop'`, `'roofing'`), `naics_code` (dimension), `sic_code` (dimension).
  - Locations and digital presence: `owned_property_count`, `physical_location_count`, `open_location_count`, `has_physical_location`, `has_website`, `primary_website_domain`, `primary_website_url`, `website_platform` (dimension, such as `'WordPress'`, `'Shopify'`), `has_business_phone`, `business_phone`, `has_business_email`, `business_email`, `has_social_profile`, `has_officers`, `officer_count`, `work_email_contact_count`.
  - Scale and status: `employee_count`, `employee_count_bucket` (dimension), `annual_revenue`, `annual_revenue_bucket` (dimension), `incorporation_date` (`'YYYY-MM-DD'` string), `year_founded` (string), `is_active`.

### Fixed-list lookup discipline
- Every catalog field marked `values:` or `[N values]` takes exact quoted labels with `=`, `!=`, `IN`, or `NOT IN`.
- Never guess a label for a `[N values]` field (such as `additional_property_types`, `occupation`, `mortgage_1_loan_type`, `building_style`, `lifestyle_segment`). Always look up its exact labels first, and include all matching labels in `IN (...)` when the user's phrase spans multiple entries.

### Select-only pitfalls (never use in WHERE or ORDER BY)
- `properties.address` (select only; filter locations with `WITHIN`)
- `properties.lot_size_sqft` (use `lot_size_acres` in `WHERE` and `ORDER BY`)
- `properties.total_estimated_loan_balance` (use `mortgage_1_loan_balance` in `WHERE`)
- `properties.mortgage_1_loan_amount`, `mortgage_1_lender_name`, `mortgage_1_financing_type`, all `mortgage_2..4_*`, `total_open_lien_amount`
- `people.phone_1..3` and `people.email_1..4` (use `has_phone_number`, `has_active_phone_number`, `has_non_dnc_phone`, `has_wireless_phone`, `has_email_address`, or `has_deliverable_email` in `WHERE`)

### Joins, grouping, aggregates, and readable columns
- Supported joins: `properties <-> people` supports `all`, `owners`, `residents`, `renters`. `properties <-> companies` supports `owners`. `companies <-> people` supports `all`, `owners`. At most two joins; use `VIA <dataset>` when the second join starts from the first joined dataset.
- Always pair every `JOIN` with a selective `WHERE` condition on the `FROM` dataset (and a bounded `WITHIN` scope) so the join stays under the 25,000 joined-record read limit. Across a whole city or county, combine with a selective distress, vacancy, or value condition rather than `property_type` alone.
- Across any join, count distinct entities with `COUNT(DISTINCT people.dm_person_id)` or `COUNT(DISTINCT dm_property_id)`, not `COUNT(*)` over fanout.
- Breakdowns ("by county", "by city", "by ZIP", "by state", "by property type", "by year built") group ONLY by that summary dimension. Never add a public ID to `GROUP BY` for a breakdown.
- Preserve `OR` logic with parentheses, such as `(is_vacant_home = true OR is_tax_delinquent = true)`. Never turn `OR` into `AND`.
- `SUM`, `AVG`, `MIN`, and `MAX` require a numeric field and the dataset's public ID in `GROUP BY` (they require `WITHIN` and meter each entity). `COUNT(field)` is not valid; use `COUNT(*)` or `COUNT(DISTINCT field)`.
- No `HAVING`, no `SELECT *`, no subqueries, no date math, and no `<` or `>` on text fields. `ORDER BY` references only selected fields or `AS` aliases.
- Keep record rows readable and ready to act on:
  - Property rows: always include `dm_property_id, address` plus the requested columns.
  - People rows (`FROM people` or `JOIN people` listing people): always include `people.dm_person_id, people.full_name, people.phone_1, people.phone_2, people.email_1, people.email_2` (bare names when `FROM people`, plus `street, city, state, zip`). People rankings repeat those name and contact columns in `GROUP BY` beside `people.dm_person_id`.
  - Company rows: always include `dm_company_id, name` plus the requested columns. Company rankings use `GROUP BY companies.dm_company_id, companies.name` with `COUNT(DISTINCT dm_property_id) AS properties`.

### Worked patterns

Unique owners of vacant OR tax-delinquent homes in a ZIP:
```
SELECT COUNT(DISTINCT people.dm_person_id) AS unique_owners
FROM properties
WITHIN ZIP 78701
JOIN people USING owners
WHERE (is_vacant_home = true OR is_tax_delinquent = true)
```

Renters in vacant single-family homes in a city (use `FROM properties WITHIN CITY` then join renters):
```
SELECT dm_property_id, address, people.dm_person_id, people.full_name, people.phone_1, people.phone_2, people.email_1, people.email_2
FROM properties
WITHIN CITY 'Austin, TX'
JOIN people USING renters
WHERE property_type = 'Single Family' AND is_vacant_home = true
LIMIT 25
```

Millionaires living in a ZIP with active phone numbers:
```
SELECT dm_person_id, full_name, phone_1, phone_2, email_1, email_2, street, city, state, zip, net_worth
FROM people
WITHIN ZIP 78704
WHERE net_worth IN ('$1,000,000-1,999,999', '$2,000,000 or more')
  AND has_active_phone_number = true
LIMIT 25
```

Property count breakdown by county across a state:
```
SELECT county, COUNT(*) AS properties
FROM properties
WITHIN STATE MO
WHERE ownership_entity_type = 'Government'
GROUP BY county
ORDER BY properties DESC
LIMIT 25
```

Top LLCs or companies owning the most single-family homes in Travis County:
```
SELECT companies.dm_company_id, companies.name, COUNT(DISTINCT dm_property_id) AS properties
FROM properties
WITHIN COUNTY 'Travis, TX'
JOIN companies USING owners
WHERE property_type = 'Single Family'
GROUP BY companies.dm_company_id, companies.name
ORDER BY properties DESC
LIMIT 10
```

Companies in Texas broken down by website platform:
```
SELECT website_platform, COUNT(*) AS companies
FROM companies
WITHIN STATE TX
WHERE has_website = true AND website_platform IS NOT NULL
GROUP BY website_platform
ORDER BY companies DESC
LIMIT 25
```
