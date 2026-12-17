# Nationalities reference data: audit

Companion to `database/reference-data/nationalities.csv` and to the seed `database/seeds/nationalities.csv`. Status: **draft for review.** Nothing has been applied to any database. No migration or SQL has been created. The seed previously keyed countries by database-specific `country_id` UUIDs; it now uses the stable ISO 3166-1 alpha-2 code `country_iso2` (see section 6).

## 1. Scope

Six launch nationalities only, as set in `docs/database/reference-data-plan.md` (section 1.3): Saudi Arabian, Egyptian, Kuwaiti, Emirati, Omani, Iraqi. All six are `is_active = true`. Eligibility is not derived from residence country.

## 2. Field mapping to `public.nationalities` (migration 001)

| CSV column | Schema column | Rule used |
|---|---|---|
| `code` | `code` (varchar(10), unique) | ISO 3166-1 alpha-2 of the nationality's country. Chosen as the stable key; confirm before import. |
| `country_iso2` | (not a column) | Reference used to resolve `country_id` (uuid) at load time. Not stored in the table. |
| `name_en` | `name_en` | English demonym, as specified in the launch list. |
| `name_native` | `name_native` | Arabic masculine singular adjective, unvocalized, from Wikidata P1549 (provisional). See section 5. |
| `is_active` | `is_active` | `true` for all six launch rows. |

`country_id` is not in the CSV because the schema uses a uuid. The loader must map `country_iso2` to `countries.id`. `created_at` and `updated_at` are not in the CSV.

## 3. Sources

| Source | URL | Used for | Retrieved | Licence |
|---|---|---|---|---|
| Wikipedia, "Demonym" | https://en.wikipedia.org/wiki/Demonym | Cross-check of English demonyms (Saudi Arabia, Egypt, Kuwait, UAE, Oman, Iraq) | 2026-12-14 | Text under CC BY-SA 4.0 (page footer). Attribution and share-alike required. Not a formal licence review. |
| Wikidata, property P1549 (demonym), via `wbgetclaims` API | https://www.wikidata.org/w/api.php?action=wbgetclaims&entity=Q851&property=P1549&format=json (Q79, Q817, Q878, Q842, Q796 analogous) | Arabic `name_native` values, by explicit user approval (see section 5) | 2026-12-14 | Wikidata data is CC0 (per Wikidata terms; not re-verified against the current terms page). **Provisional:** Wikidata is a community-maintained source and is not an official nationality-name authority. Plan section 7 restricts Wikidata to cross-checks; the user approved this use as an exception. |
| Unicode CLDR (already in repo) | `database/reference-data/countries/source/` | Country ISO2 and CLDR-based country names, cross-check of ISO2 values in `countries.csv` | 2026-12-14 (existing) | Unicode License V3, see `database/reference-data/countries/source/cldr-LICENSE.txt` |

Attribution for the English demonyms: "Demonym", Wikipedia, CC BY-SA 4.0.

Wikidata's entity-level fetch was truncated and SPARQL timed out. The per-property `wbgetclaims` API worked and is the Wikidata route used in section 5. Wikidata's `lastrevid` was not returned in these responses. Q851 was last modified 2026-12-14T11:31:23Z (from the entity header).

## 4. Validation results

Run against the CSV on 2026-12-14:

- Row count: 6 (expected 6).
- Duplicate `code`: none.
- Duplicate `name_en`: none.
- `is_active` not `true`: none.
- Every `country_iso2` resolves to exactly one row in `database/reference-data/countries.csv`: yes (SA, EG, KW, AE, OM, IQ).
- Country names resolved: Saudi Arabia, Egypt, Kuwait, United Arab Emirates, Oman, Iraq.
- Re-run after the Wikidata fill and the unvocalized normalization (2026-12-14):
  - `name_native` present for all six rows, and no duplicates.
  - No Arabic diacritics (U+064B–U+065F, U+0670) in `name_native`. Checked by byte pattern, with a positive control that matched a vocalized sample.
  - Every row has five fields. Line endings are CRLF, matching `countries.csv`.

## 5. Unresolved values (not invented)

- **`name_native` (all six): filled from Wikidata (P1549), by explicit user approval.** No official or authoritative Arabic demonym list was found. The Wikipedia "Demonym" page has no Arabic forms for these entries, and CLDR does not publish demonyms.

  **Override:** plan section 7 limits Wikidata to cross-checks. The user approved using Wikidata for these six values on 2026-12-14. Wikidata is community-edited, so these values are sourced but not officially reviewed. Each is a masculine singular form, chosen to match the English adjective. Other Wikidata Arabic forms (feminine, plural, dialect) are not stored.

  **Naming convention:** all Arabic `name_native` values are unvocalized (no diacritics, no tashkeel). Masculine singular form, matching the English adjective. Diacritics are stripped so that values match consistently in string comparisons.

  Values written to the CSV:

  | iso2 | English | Arabic value in CSV (unvocalized) | Wikidata source value (ar, as stored) | Other ar values in Wikidata |
  |---|---|---|---|---|
  | SA | Saudi Arabian | سعودي | سعودي | سعودية, سعوديون, سعوديين, سعوديات |
  | EG | Egyptian | مصري | مِصْرِيّ (diacritized; stripped to مصري) | مِصْرِيَّة, مِصْرِيُّونَ |
  | KW | Kuwaiti | كويتي | كويتي | كويتية, كويتيون |
  | AE | Emirati | إماراتي | إماراتي | إماراتية, إماراتيون |
  | OM | Omani | عماني | عماني | عمانية, عمانيون |
  | IQ | Iraqi | عراقي | عراقي | عراقية, عراقيون |

  Only the EG value was changed from the Wikidata form, and only by removing diacritics. The unvocalized مصري does **not** appear as an `ar` value in Wikidata's P1549 claims for Egypt. It appears there only as an `ary` (Moroccan Arabic) value. It is therefore a normalization of the `ar` value مِصْرِيّ, not a separately sourced form.

  Wikidata stores several ar values per country. The reviewer may select a different form. Arabic forms must not be machine-translated or inferred from the country's `name_ar`.

  **Provisional status:** Wikidata is provisional and community-maintained. It is not an official nationality-name authority. These six values need review against an official or authoritative Arabic demonym source before import.
- **English demonyms vs Wikipedia:** Wikipedia lists "Saudis (also Saudi Arabians)" for Saudi Arabia. The launch spec uses "Saudi Arabian", which is kept. Reviewer to confirm the preferred English form.
- **Retrieval date:** corrected to 2026-12-14 (the session date). An earlier version wrongly used 2026-12-15.
- **Licence clearance:** CC BY-SA 4.0 is share-alike. Whether that is acceptable for a commercial product is a legal decision not made here.

## 6. Seed structure and country lookup (database-independent)

### 6.0 Rules for `country_iso2`

- `country_iso2` is a **seed and import identifier only**. It is the ISO 3166-1 alpha-2 code that points to a country in the seed file.
- `public.nationalities` has **no `country_iso2` column**. It stores `country_id` (uuid), a foreign key to `public.countries(id)`.
- The loader must resolve `countries.iso2` to `countries.id` (section 6.3, step 4) before any row is written.
- The seed must **not** be inserted directly as though `country_iso2` were a column of `nationalities`. Such an insert fails, because the table has no such column.
- Loader implementation is **deferred** until the data-import workflow is designed (`docs/database/reference-data-plan.md`, section 6). This change adds no loader and no script under `database/scripts/`.

### 6.1 Schema facts used

- `public.countries.iso2` is `character(2) NOT NULL`, with unique constraint `countries_iso2_key` (migration 001 snapshot; present in the live schema per `database/recovery/live_schema_public.sql`). It is the stable ISO 3166-1 alpha-2 identifier of a country.
- `public.countries.id` is a `uuid` generated per database. It is not stable across databases and must not appear in seed files.
- `public.nationalities.country_id` is `uuid NOT NULL`, with foreign key `nationalities_country_id_fkey` referencing `countries(id)` `ON DELETE RESTRICT`. The foreign key is unchanged by this work.
- `public.nationalities.code` is `varchar(10) NOT NULL` with unique constraint `nationalities_code_key`.

### 6.2 Seed columns

`database/seeds/nationalities.csv` now has the columns:

| Column | Meaning |
|---|---|
| `country_iso2` | ISO 3166-1 alpha-2 code of the nationality's country. Resolved to `countries.id` at load time. Matches `countries.iso2`. |
| `code` | Nationality code, unique (`nationalities.code`). Same value as `country_iso2` for the six launch rows. |
| `name_en` | English demonym. |
| `name_native` | Arabic value (see section 5 for provisional status). |
| `is_active` | `true` for the six launch rows. |

The six approved rows are unchanged in content. Only the first column changed: `country_id` UUID values were replaced with `country_iso2` codes (SA, EG, KW, AE, OM, IQ). The seed is now identical in content to `database/reference-data/nationalities.csv`.

The name `country_iso2` was chosen because it matches the existing `database/reference-data/nationalities.csv` and the `country_iso2` column used in the country-currency files. The column maps to `countries.iso2`.

### 6.3 Lookup procedure (documented, not implemented)

No existing import script resolves ISO codes to `countries.id` for nationalities. `database/scripts/` is empty. The procedure below is documented only. It has not been run and no SQL has been executed.

1. **Confirm the target countries exist** (read-only): every `country_iso2` in the seed has exactly one row in `countries` with the same `iso2`. For the six launch codes this is SA, EG, KW, AE, OM, IQ.
2. **Stage** the seed rows in a temporary table with columns `country_iso2`, `code`, `name_en`, `name_native`, `is_active`.
3. **Validate** before writing:
   - every `country_iso2` joins to exactly one `countries` row;
   - `code` is unique within the seed;
   - row count is 6.
   Stop if any check fails. Do not insert rows with a null `country_id`.
4. **Upsert** on the natural key `code` so reruns do not duplicate rows. Shape of the statement, for review only:

   ```sql
   INSERT INTO public.nationalities (country_id, code, name_en, name_native, is_active)
   SELECT c.id, s.code, s.name_en, s.name_native, s.is_active
   FROM staging_nationalities s
   JOIN public.countries c ON c.iso2 = s.country_iso2
   ON CONFLICT (code) DO UPDATE
     SET country_id  = EXCLUDED.country_id,
         name_en     = EXCLUDED.name_en,
         name_native = EXCLUDED.name_native,
         is_active   = EXCLUDED.is_active;
   ```

   `updated_at` is maintained by the `set_nationalities_updated_at` trigger (migration 003, section C). It is not set manually.
5. **Verify** row count and that every `nationalities.country_id` resolves to a `countries` row whose `iso2` matches the seed.

Execution rules that apply: run only in a session where `current_user` is `postgres` (see `database/recovery/RECOVERY_NOTES.md`, Migration execution policy), and only after review. Test on a non-production database first.

### 6.4 Smallest proposed implementation (not written)

- A single loader, for example `database/scripts/load_nationalities.py`, that reads the seed CSV, runs the checks in step 1 to 3 with read-only queries, and prints the upsert in step 4 for a reviewer to run in the SQL Editor. It does not connect to the database by itself.
- No new migration is needed. The schema already supports this lookup.
- The loader is not written in this change. It needs a decision on whether the reviewer runs the printed SQL manually (the project's current practice) or whether a tool connects to the database.

### 6.5 Hold note

The six `country_iso2` values are ISO 3166-1 alpha-2 codes used as identifiers. The seed is not derived from the held ISO 3166 source files (see `database/reference-data/ISO-3166-HOLD.md`). Step 1 of the lookup reads the live `countries` table, not `countries.csv`, so it does not depend on the held file.

