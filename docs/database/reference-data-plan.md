# Reference Data Plan: Countries, Currencies, Destinations

Status: **Revised draft.** Architectural decisions below are approved. Licensing and data-quality items in Section 11 remain unresolved. Reference CSVs for currencies and country-currency mappings are staged in `database/reference-data/` (see Section 12). No SQL has been generated and no reference-data migration has been implemented. Supabase has been modified by Migrations 003 to 005 (manually applied and verified 2026-12-17; see `database/recovery/RECOVERY_NOTES.md`, Migration status). None of those migrations is a reference-data migration, and nothing in this plan has been applied to Supabase.

## 0. Current state

- **Live Supabase schema exists.** The following have been applied directly in Supabase:
  - **Migration 001:** `currencies`, `countries`, `nationalities`
  - **Migration 002:** `name_ar` added to `countries`; `destinations` table created
- **Migration files are not yet committed.** `database/migrations/` holds 003 to 005 as untracked files, applied manually to the live database. 001 and 002 are reconstructed recovery artifacts, moved to `database/recovery/reconstructed/`, and are not original migrations. Committing the files is the first step (Section 4, step 1).
- **Git:** the repository has an initial commit, `f4c46db` ("chore: initialize Blu Visa project structure"). Several files are uncommitted, including the migration files, the recovery artifacts, the reference data, and this plan. Inventory: `database/recovery/RECOVERY_NOTES.md` and `database/reference-data/ISO-3166-HOLD.md`.

Column definitions for the live tables are not recorded in this document. They must be exported read-only from Supabase and compared against the field lists below before any migration is written.

## 1. Approved decisions

### 1.1 Country–currency relationship: many-to-many

A new table `country_currencies` links countries and currencies.

| Column | Purpose |
|---|---|
| `country_id` | Reference to `countries` |
| `currency_id` | Reference to `currencies` |
| `is_primary` | Marks the main currency for the country |
| `created_at` | Record creation time |

Rules:
- A country may have **many** currencies.
- A country may have **at most one** primary currency. Enforced in the database with a partial unique index on `(country_id)` where `is_primary = true`. Not implemented yet.
- A country may have **zero** currencies (for example, Antarctica). Such countries have no rows.
- A currency may be linked to many countries (EUR, XOF, XCD, and similar).

**Scope boundary:** `country_currencies` records *which currencies are used by a country*. It does **not** define which currencies Blu Visa accepts for payment. Payment currency configuration is a separate future concern and will get its own table.

The existing `countries.default_currency_id` column (from Migration 001) is superseded by `country_currencies.is_primary`. Its retirement is a separate, later migration step (Section 8).

### 1.2 Country and territory scope

- Include **all officially assigned ISO 3166-1 entries**, including territories, as independent country records. Examples: Hong Kong (HK), Macao (MO), Puerto Rico (PR), Greenland (GL), Réunion (RE).
- **Taiwan (TW), Western Sahara (EH), and Palestine (PS)** use their ISO 3166-1 codes and standard neutral names. The naming follows the ISO list, not a political position.
- **Kosovo (XK)** is not an officially assigned ISO 3166-1 entry. It is kept **outside** the core dataset and recorded as a possible future exception (Section 1.7).
- **Proposed, not implemented:** a nullable `parent_country_id` on `countries`, referencing `countries.id`, to represent parent–territory relationships (for example, Puerto Rico → United States). Null for all sovereign states.

### 1.3 Active status

| Table | Rule |
|---|---|
| `countries` | All valid catalog entries are active by default. |
| `currencies` | Valid active ISO 4217 currencies are active. Withdrawn codes are inactive. |
| `nationalities` | Only the six launch nationalities are active: Saudi Arabian, Egyptian, Kuwaiti, Emirati, Omani, Iraqi. |
| `destinations` | Only destinations explicitly approved for Blu Visa services are active. |

**Important:** `countries.is_active = true` means the country is a valid entry in the reference catalog. **It does not mean Blu Visa offers visa services for that country.** Service availability is determined by visa routes and destinations (Section 1.6), not by the country catalog.

### 1.4 Names and localization

| Field | Source | Rule |
|---|---|---|
| `name_en` | ISO 3166-1 / CLDR English | Standard English short name |
| `name_ar` | Unicode CLDR `ar` | Taken as published. Missing → `NULL`. Never machine-translated or invented. |
| `name_native` | CLDR, documented native-language selection | Set only where CLDR gives a clear choice. Countries with several official languages are not assumed to have one native name; ambiguous cases are `NULL` and reviewed. |

**Missing-value policy (approved):**
- `name_native` stays `NULL` when a country has multiple official languages and no approved single-name selection rule exists.
- `name_native` stays `NULL` when CLDR lacks a reliable native name for the territory. It is never invented or inferred, including from a de facto language, a neighbouring country, or a machine translation.
- `name_ar` follows the same rule: CLDR as published, otherwise `NULL`.

### 1.5 Phone codes

- Stored as **text in international format**, with a leading plus sign, for example `+966`.
- A missing phone code stays `NULL` until verified against ITU-T E.164 or another authoritative source. It is never inferred from a neighbouring or sovereign country's code.
- Two cases must be kept distinct in the review records:
  - **No geographic calling code** (expected, not yet verified): territories with no geographic numbering plan, such as the Antarctic and sub-Antarctic entries. Recorded as a hypothesis until E.164 confirms it.
  - **Not found in the current source**: the territory has no value in libphonenumber. This is a gap in the source, not a finding that no code exists.
- Calling codes are **shared** by multiple countries or territories (for example, `+1` covers the US, Canada, and many Caribbean entries; `+44` covers the UK, Guernsey, Isle of Man, and Jersey; `+262` covers Réunion and Mayotte). Each country row stores its own value; sharing is documented, not deduplicated.

### 1.6 Countries, destinations, and visa routes

Three distinct concepts:

| Concept | Meaning | Example |
|---|---|---|
| **Country** | Entry in the ISO catalog; the legal and currency unit | Indonesia |
| **Destination** (searchable) | A place a user may search for or travel to; may be a city, island, or region | Bali |
| **Visa destination** (rule target) | The country whose entry rules apply to a route | Indonesia |

Rules:
- Every searchable destination **must link to a country** (Bali → Indonesia).
- **Visa routes and visa eligibility rules reference `country_id`** (the destination country), never a free-text destination name. A visa for "Bali" is a visa for Indonesia.
- Searchable destinations never drive legal or eligibility logic.

**Open for review:** Migration 002 created a `destinations` table. Its columns are not recorded in Git and must be exported before this model is finalized. If it currently holds only free-text names, it will need a `country_id` foreign key. Whether it should keep the searchable-destination role or be split into two tables is an open decision (Section 2).

### 1.7 Excluded and future exceptions

- **Kosovo (XK):** excluded from the core ISO dataset. A future `is_exception` or separate catalog may be added if the product needs it. Not implemented.
- **Non-ISO entries** (for example, `EU`, `UK`) are not catalog countries.

### 1.8 Currencies

- `code`: ISO 4217 alphabetic code, uppercase, unique.
- `name`: ISO 4217 name.
- `symbol`: CLDR symbol where clear; ambiguous symbols (`$`, `¥`, `kr`) are not treated as identifiers. `code` is always the identifier.
- `decimal_places`: ISO 4217 minor units. Cross-checked against CLDR.
- `is_active`: valid active ISO 4217 codes are active.

Funds and special-purpose codes (for example, `XAU`, `XDR`, `XTS`) are excluded unless a catalog country uses them as a legal currency.

### 1.9 Flags

Deferred. `flag_storage_path` stays `NULL` until properly licensed assets are selected for a later phase.

## 12. Focused currency catalog (Blu Visa launch scope)

Status: staged in the working tree, not committed, not loaded into Supabase.

### 12.1 Catalog

`database/reference-data/currencies.csv` now holds **29 ISO 4217 codes**, not the full ISO list:

USD, EUR, GBP, AED, SAR, EGP, KWD, OMR, IQD, CAD, AUD, NZD, CHF, SEK, NOK, DKK, JPY, CNY, INR, KRW, SGD, HKD, QAR, BHD, JOD, TRY, ZAR, BRL, MXN.

- Source for `name` and `symbol`: Unicode CLDR 49 (English).
- Source for `decimal_places`: CLDR 49, with one reviewed ISO 4217 override: **IQD = 3** (CLDR gives 0). Evidence and rationale are in `database/reference-data/currencies-focused/SOURCES.md`. Direct verification against SIX/ISO's own list is a non-blocking follow-up.
- All rows have `is_active = true`.
- Other ISO 4217 codes (including historical and non-circulating ones) were removed from this table. Re-adding a code is a catalog decision, not a data refresh.

### 12.2 Business roles of two currencies (documentation only)

- **USD: product pricing currency.** Blu Visa prices its services in USD.
- **EUR: payment currency for Stripe.** Payments are taken in EUR.

These roles are recorded here only. The `currencies` table has **no business-specific columns** for them. Payment currency configuration remains a separate future table (Section 1.1 scope boundary).

### 12.3 Country mapping

`database/reference-data/country-currencies.csv` is filtered to **104 rows** whose currency is in the 29-code catalog. Countries with no remaining mapping (145) are listed in `database/reference-data/currencies-focused/country-currencies-focused-unmapped.csv`. No replacement or primary currency was invented for them.

Launch nationality markets (SA, EG, KW, AE, OM, IQ) each map to exactly one currency with `is_primary = true`: SAR, EGP, KWD, AED, OMR, IQD.

### 12.4 Licensing for this catalog

- Names, symbols and decimal places: **Unicode License V3** (CLDR 49). The full licence file is kept in `database/reference-data/currencies-focused/source/cldr-LICENSE.txt`, with attribution in `SOURCES.md`.
- The country mapping's `sources` and URL columns still name the SIX ISO 4217 List One as a cross-check source. The SIX-derived entity-name column was removed from the replaced file. **The SIX licence is unresolved** (Section 7 and `database/reference-data/currencies/source/SOURCE.md`); the cross-check reference should be re-verified or removed before this mapping is seeded.

### 12.5 Files replaced and preserved

- Replaced: `database/reference-data/currencies.csv` (29 rows, was 155) and `database/reference-data/country-currencies.csv` (104 rows, was 251).
- Previous versions preserved in `database/reference-data/currencies-focused/previous/`.
- Candidate builds, audits, diffs and the CLDR source files are in `database/reference-data/currencies-focused/`.

## 2. Pending schema decisions

These need a decision before a migration is written.

1. **`destinations` role:** keep as searchable destinations (with `country_id`), or split into `destinations` (searchable) and a separate `visa_destinations`/`visa_routes` table? Recommended: keep `destinations` for search, add a `country_id` foreign key, and create visa route tables that reference `country_id` only.
2. **Retire `countries.default_currency_id`:** drop it after backfill, or keep as a denormalized convenience? Recommended: drop after backfill and verification.
3. **`country_currencies` uniqueness:** enforce `(country_id, currency_id)` unique as well as the single-primary index. Recommended: yes.

## 3. Proposed schema change (not implemented)

Changes are described, not written as SQL.

| Change | Table | Description |
|---|---|---|
| Add | `country_currencies` | New join table with columns in Section 1.1, FKs to `countries` and `currencies`, unique `(country_id, currency_id)`, partial unique index for primary currency |
| Add | `countries.parent_country_id` | Nullable self-referencing FK to `countries.id` |
| Backfill | `country_currencies` | One row per existing `countries.default_currency_id` value, with `is_primary = true` |
| Modify (pending Section 2) | `destinations` | Ensure `country_id` FK (NOT NULL once backfilled) |
| Retire (pending Section 2) | `countries.default_currency_id` | Removed after backfill is verified |
| Later | Visa route tables | Reference `country_id` (destination country) |
| Later | Payment currency configuration | Separate table; out of scope here |

## 4. Migration sequence

Migrations are numbered and kept in `database/migrations/` in order. Each is reviewed before it is run.

Migrations 001 to 005 are already used (see `database/recovery/RECOVERY_NOTES.md`, Migration status). The steps below start at 006.

1. **Commit the reconstructed 001 and 002 files to Git as recovery artifacts.** They live in `database/recovery/reconstructed/` (untracked), not in `database/migrations/`. They are not original migrations. Their provenance and review requirements are in `database/recovery/reconstructed/README.md`.
2. **Migration 006: `country_currencies`.** Create the table and indexes. No data change yet.
3. **Migration 007: backfill and verify.** Populate `country_currencies` from `countries.default_currency_id` with `is_primary = true`. Verify every country with a currency has exactly one primary row.
4. **Migration 008: `countries.parent_country_id`.** Add nullable column. No data populated yet.
5. **Migration 009: `destinations.country_id`.** Add FK, backfill from the destination's country (manually reviewed), then set NOT NULL. Depends on Section 2.1.
6. **Migration 010: retire `countries.default_currency_id`.** Only after the application no longer reads it and verification passes. Depends on Section 2.2.
7. **Later migrations (011 onward):** visa routes and eligibility rules, referencing `country_id`.

Each step is tested on a branch or local database before anything runs against the live project.

## 5. Normalization and review

- Trim whitespace; collapse internal double spaces; NFC normalization for Arabic and native names.
- No transliteration or machine translation. Missing → `NULL`.
- Every ambiguous or missing value is listed in a review report (CSV) with: record, field, each source's value, reason, and a reviewer decision (accept source A, accept source B, manual decision with reason, or defer).
- Decisions are recorded in `docs/decisions/` before import. Records with open review items are not imported as active.

## 6. Import approach (future)

1. Stage raw source files in `database/reference-data/` unmodified, with source, version, and retrieval date.
2. Normalize with a repeatable script in `database/scripts/`.
3. Validate: unique `iso2`, `iso3`, `code`; every currency link resolves; phone codes match `+` followed by digits; expected counts.
4. Review gate: import is blocked while review items remain open.
5. Idempotent load: upsert on natural keys (`iso2`, `code`) so reruns do not duplicate rows. Seeds live in `database/seeds/`.
6. Order: currencies → countries → `country_currencies`.
7. Verify row counts and a checksum against the staged file.
8. Test on a non-production database first.

Seeds that reference a country use the stable ISO 3166-1 alpha-2 code (`country_iso2`, matching `countries.iso2`). The import resolves it to `countries.id` at load time. Seeds never contain database-specific UUIDs. See `database/reference-data/nationalities-audit.md`, section 6, for the nationalities rules and lookup procedure. `country_iso2` is an import identifier only. The database stores `nationalities.country_id`, a foreign key to `countries.id`. Loader implementation for nationalities is deferred until the data-import workflow is designed.

## 7. Source licensing

Selected technical sources:

| Source | Role | License status |
|---|---|---|
| ISO 3166-1 | Country codes and English short names | **Unresolved.** Copyrighted by ISO. Commercial redistribution not verified. **Held from Git commits** until licensing is confirmed; see `database/reference-data/ISO-3166-HOLD.md`. |
| Unicode CLDR | Arabic/native names, currency symbols | Unicode License V3 is understood to be permissive with notice. **Verify against current terms.** |
| ISO 4217 via SIX | Currency codes, names, minor units | **Unresolved.** Copyrighted by ISO; SIX download terms not verified. **Held from Git commits** until licensing is confirmed; see `database/reference-data/ISO-3166-HOLD.md`. |
| ITU-T E.164 | Calling code authority | **Unresolved.** Terms not verified. |
| Google libphonenumber | Phone code cross-check | Apache 2.0 is understood to permit commercial use with notice. **Verify.** |

**No commercial redistribution is claimed as permitted for any source until evidence from the publisher's current terms is recorded in `database/reference-data/SOURCES.md`.** Permissive sources are preferred where the data is equivalent. Wikidata (CC0) may be used for cross-checks only.

## 8. Unresolved decisions (for approval)

1. Confirm the `destinations` role (Section 2.1).
2. Confirm retirement of `countries.default_currency_id` (Section 2.2).
3. Confirm `(country_id, currency_id)` uniqueness (Section 2.3).
4. Choose the source for the official English short names if ISO terms do not permit reproduction.
5. Confirm `+966`-style phone code format stored as text.
6. Confirm `name_native` selection rule for multilingual countries. **Interim decision:** until an approved rule exists, `name_native` stays `NULL` for multi-official-language countries (Section 1.4, missing-value policy).
7. Defer flags to a later phase (approved; confirm).

## 9. Next steps

1. Commit the reconstructed 001 and 002 files from `database/recovery/reconstructed/` to Git as recovery artifacts (currently untracked). ISO 3166 files stay held.
2. Verify each source's license against its publisher's current terms.
3. Resolve the decisions in Section 8.
4. Only then: download approved sources and build the review report.

## 10. Approved architectural decisions (summary)

- Option B: `country_currencies` many-to-many, at most one primary per country.
- All ISO 3166-1 entries as countries, including territories; Kosovo excluded.
- `parent_country_id` proposed, not implemented.
- Country catalog activation ≠ visa service availability.
- Nationalities: six launch entries active. Destinations: explicit approval only.
- Phone codes as text, international format.
- Flags deferred; `flag_storage_path` NULL.
- Visa rules reference `country_id`; searchable destinations link to countries.

## 11. Unresolved licensing and data-quality questions

### Licensing
- ISO 3166-1: are reproduction and redistribution of codes and names permitted for a commercial product? Evidence needed.
- ISO 4217 / SIX: are the code list and minor units permitted for commercial use? Evidence needed.
- ITU-T E.164: terms for reusing calling code data? Evidence needed.
- Unicode CLDR: confirm the current Unicode License terms and notice requirements.
- libphonenumber: confirm Apache 2.0 notice requirements and whether its metadata is covered by the same license.

### Data quality
- Arabic names missing from CLDR for some countries or territories → `NULL` and reviewed.
- Native names where a country has several official languages → `NULL` unless a clear CLDR selection exists.
- Shared currencies and territories using another country's currency (for example, Pitcairn → NZD) → confirm the `is_primary` assignment.
- Countries with no currency → zero rows in `country_currencies`; confirm.
- Shared calling codes → confirm each country stores its own code.
- Symbol ambiguity → confirm `code` is the only identifier used in the product.
- Live `destinations` contents → unknown until exported; may contain free-text names without a country link.
- Live `nationalities` contents → unknown until exported; confirm the six active launch entries exist.
