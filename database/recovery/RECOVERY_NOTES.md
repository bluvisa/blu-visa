# Recovery Notes: Reconstructed Migrations 001 and 002

## Status

- `database/recovery/reconstructed/001_initial_schema.sql` and `database/recovery/reconstructed/002_destinations.sql` are **reconstructed from a live schema snapshot**, not recovered original migration files. They were moved from `database/migrations/` into `database/recovery/reconstructed/` so that they are not mistaken for historical migrations. Their contents are unchanged. See `database/recovery/reconstructed/README.md` for their provenance rules.
- **Two sets of SQL, kept separate:**
  - *Reconstructed baseline / recovery SQL:* 001 and 002, in `database/recovery/reconstructed/`. They describe the state the snapshot shows. They must be reviewed before use on any database, and they must not be run against the current live database.
  - *Actual manually applied migrations:* 003, 004 and 005, in `database/migrations/`. They were applied manually in the Supabase SQL Editor (role `postgres`) and verified read-only on 2026-12-17. They keep their numbers.
- The original SQL for Migrations 001 and 002 was executed directly in Supabase and was never saved to Git. These files describe the state the snapshot shows. They may differ from the original in formatting, statement order, and any detail the snapshot does not record.
- **This documentation update did not execute any SQL** and did not connect to any database. Manual execution of Migrations 003, 004 and 005 against the live Supabase database is recorded in Migration status below; those results come from read-only verification supplied for this review.
- **Live state and migration-file history are different.** Migrations 003, 004 and 005 were applied manually in the Supabase SQL Editor and verified against the live database on 2026-12-17 (see Current live state and Migration status). Their migration-history records are not verified. Migrations 001 and 002 alone do not reproduce the current live state.
- **Migration 013 was executed successfully in the Supabase project on 2026-12-21.** That confirms migration execution only. The Migration 013 postflight security audit (`database/scripts/postflight_migration_013_security_readonly.sql`) has not been completed, and live RPC integration verification against the applied schema has not been performed. See Migration status and Open items and uncertainties.
- **A fresh database rebuilt from `001` to `005` has not been tested.** See Rebuild vs. recovery.

## Migration status

Two things are tracked separately:

- **Live execution:** what was applied to the live database and verified read-only.
- **Migration-history record:** whether Supabase migration history or this repository records the migration. The repository has no migration-history tracking mechanism (no `supabase/` directory and no migration runner exists in the repo). The Supabase migration-history table was not checked.

| Migration | File | Live database | Verification (read-only) | Execution method and role | Migration-history record |
|---|---|---|---|---|---|
| 001 | `database/recovery/reconstructed/001_initial_schema.sql` | Part of the existing foundation. Original SQL was run manually in Supabase and was never saved to Git. | Compared against the live schema snapshot (`live_schema_public.sql`). Not re-verified against a rebuild. | Manual, in Supabase. Execution role and date **unverified**. | None recorded. File is reconstructed. |
| 002 | `database/recovery/reconstructed/002_destinations.sql` | Same as 001. | Same as 001. | Manual, in Supabase. Execution role and date **unverified**. | None recorded. File is reconstructed. |
| 003 | `003_permissions_and_updated_at.sql` | **Manually applied** and live-verified. | Verified: `public.set_updated_at()` exists and matches the Migration 003 definition; four `BEFORE UPDATE` triggers call it; Section A table grants; Section B `pg_default_acl`. | Supabase SQL Editor, role `postgres`. Execution date **unverified**. | **Not verified.** The Supabase migration-history table has not been inspected. Not an execution failure. |
| 004 | `004_admin_users_and_activity_log.sql` | **Applied** to the live database. | Verified: tables, owner, RLS, grants, and triggers (see Migrations 004 and 005 live verification). | Supabase SQL Editor, role `postgres`. Executed and verified 2026-12-17. | **Not verified.** The Supabase migration-history table has not been inspected. |
| 005 | `005_catalog_services_packages.sql` | **Applied** to the live database. | Verified: tables, owner, RLS, grants, triggers, constraints, indexes, and composite foreign keys (see Migrations 004 and 005 live verification). | Supabase SQL Editor, role `postgres`. Executed and verified 2026-12-17. | **Not verified.** Not checked against Supabase migration history. |
| 011 | `011_admin_login_lockout_and_session.sql` | **Applied** to the live database (inferred from live columns and RPCs; repository header still says NOT APPLIED). | Live columns `failed_login_count`, `locked_until`, `last_activity_at` and RPCs `admin_record_failed_login`, `admin_record_successful_login` present. | Manual, Supabase SQL Editor. Execution date unverified. | **Not verified.** Do not rerun. |
| 012 | `012_service_management.sql` | **Applied** to the live database and verified successfully (repository header still says NOT APPLIED; file not modified after execution). | Verified live: service management tables, functions, constraints, triggers, and grants. | Manual, Supabase SQL Editor, role `postgres`. Applied before Migration 013 work. | **Not verified.** Do not rerun. Applied schema is the baseline for Migration 013. |
| 013 | `013_routes_visa_configuration_document_library.sql` | **APPLIED.** Executed successfully in the Supabase project on 2026-12-21. Post-migration checks confirmed `routes`, `document_categories`, and `visa_combinations` exist, and the test-only Visa service was removed by the migration as intended. | Post-migration checks (2026-12-21) confirmed table existence and test service removal. **Postflight security audit not completed. Live RPC integration verification not performed.** | Manual execution in the Supabase project, 2026-12-21. Execution role not independently verified (the migration guard requires `postgres`). | **Not verified.** Do not rerun. Repository header still says NOT APPLIED; file not modified after execution. |

Notes:

- Execution role `postgres` for 003–005 is the intended role. For 004 and 005, the SQL files contain a guard that raises an error unless `current_user` is `postgres`. Table ownership of `postgres` was verified.
- Migration 013 execution is recorded as successful, but the Migration 013 postflight security audit (`database/scripts/postflight_migration_013_security_readonly.sql`) and live RPC integration verification have not been completed. No claim is made here that all Migration 013 security checks are complete.
- "Execution method: Supabase SQL Editor" is the method stated in the verification brief for this review. It is not independently confirmed by a query result.
- The header comments in `004_admin_users_and_activity_log.sql` and `005_catalog_services_packages.sql` record the applied status: manually applied through the Supabase SQL Editor as `postgres`, live-verified on 2026-12-17, migration-history record not verified. They no longer say `DRAFT` or `Not executed`. Only comments were changed; no executable SQL was changed.

### Rerun policy

- **Do not rerun 001 through 005 against the current live database.** The live database already holds the objects these files create.
- Migrations 004 and 005 use plain `CREATE TABLE` and `CREATE TRIGGER` statements with no `IF NOT EXISTS` guard, so a rerun would fail on the existing tables. The 003 header no longer describes that file as re-runnable. Its idempotence has not been tested. Do not rerun 003 against the live database. Any future reuse requires reviewing the target database's current schema, privileges, functions, and triggers.
- **Do not rerun Migration 013 against the current live database.** It has been applied; its migration-history record is not verified. Its rerun behavior has not been tested.
- Any future migration must be checked against the live state before it is run.

### Rebuild vs. recovery

- **Recovery or continuation of the existing live database:** the live state is the result of the original SQL for 001 and 002 plus the manual changes in 003, 004 and 005. Use the verification records in this file. Do not rerun migrations.
- **Fresh rebuild from migration files:** this would apply 001, 002 (from `database/recovery/reconstructed/`), 003, 004 and 005 (from `database/migrations/`) in order to a new, empty database. **This has not been tested, and must not be claimed as tested.** Known gaps: 001 and 002 are reconstructed, not the original SQL. Supabase platform defaults on a new project are not verified. Discrepancy 6 (`supabase_admin` default privileges) is still open.

### Migration-history reconciliation (not executed)

- The Supabase migration-history records for 003, 004 and 005 are not verified. No reconciliation has been run, and no history record has been created.
- Recommended approach, to be decided in a separate reviewed step: first read the live Supabase migration-history table (read-only) to see what it records. Then decide whether to add records for 003–005 through a tool that writes history without re-executing the SQL, or to keep this file as the authoritative manual record. Confirm the live state again with read-only queries before any history record is written.
- Do not treat the unverified history status as an execution failure. The objects and privileges are verified to exist.

## Source

- Snapshot: `database/recovery/live_schema_public.sql`
- Produced by `pg_dump --schema-only --schema=public` (pg_dump 18.0 against PostgreSQL 17.12). Data was not included.
- The snapshot is treated as authoritative for the `public` schema at the time of export.

## Current live state (verified 2026-12-17)

This section describes the live database. It is not a statement about what the migration files contain.

### Table privileges on `countries`, `currencies`, `nationalities`, `destinations`

| Role | Privileges |
|---|---|
| `anon` | SELECT only |
| `authenticated` | SELECT only |
| `service_role` | ALL table privileges |

- The excess privileges previously held by `anon` and `authenticated` (`TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN`) have been removed.
- `service_role` previously lacked SELECT. It now holds ALL table privileges.

### Default privileges (verified 2026-12-17)

Source: live read-only query of `pg_default_acl` for schema `public`. The following results were obtained from the live Supabase database and supplied for this recovery review. The assistant did not run the query. All listed grants have `is_grantable = false`.

Default privileges apply only to objects created later by the owning role. They do **not** change the privileges on tables that already exist (see Table privileges above).

Keep tables, sequences, and functions separate. A "—" below means the query reported no default grant for that role and object type.

**Objects created by `postgres` (schema `public`)**

| Object type | `anon` | `authenticated` | `postgres` | `service_role` |
|---|---|---|---|---|
| Tables (`r`) | SELECT | SELECT | all table privileges | all table privileges |
| Sequences (`S`) | — | — | SELECT, UPDATE, USAGE | — |
| Functions (`f`) | — | — | EXECUTE | — |

**Objects created by `supabase_admin` (schema `public`)**

| Object type | `anon` | `authenticated` | `postgres` | `service_role` |
|---|---|---|---|---|
| Tables (`r`) | all table privileges | all table privileges | all table privileges | all table privileges |
| Sequences (`S`) | SELECT, UPDATE, USAGE | SELECT, UPDATE, USAGE | SELECT, UPDATE, USAGE | SELECT, UPDATE, USAGE |
| Functions (`f`) | EXECUTE | EXECUTE | EXECUTE | EXECUTE |

**Security implication (verified configuration discrepancy, open).**

- Defaults for `postgres` are restricted for `anon` and `authenticated`: SELECT on future tables only, with no sequence or function grants.
- Defaults for `supabase_admin` are broad: `anon` and `authenticated` receive all table privileges on future tables, plus UPDATE and USAGE on sequences and EXECUTE on functions.
- Whether a future table is affected depends on which role creates it. This note does **not** establish that future objects will be created by `supabase_admin`. The role that actually runs migrations and creates operational objects must be established separately (see Open items and uncertainties).
- Treat this as an open security/configuration issue. A deliberate decision is needed before creating sensitive operational tables or applying further migrations under an uncertain owner context. No remediation has been applied or written here.

### updated_at maintenance

- Function `public.set_updated_at()` exists. Its live definition matches Migration 003 section C exactly (confirmed in the post-P4 review; see the Migration 003 vs live state section below).
- Four `BEFORE UPDATE ... FOR EACH ROW` triggers exist: `set_countries_updated_at`, `set_currencies_updated_at`, `set_nationalities_updated_at`, `set_destinations_updated_at`.

### Not reported as changed

- RLS enablement and the four `"Anyone can view active ..."` SELECT policies.
- The Supabase-managed event triggers and `rls_auto_enable()`.

## Migration execution policy

### Verified evidence (live checks)

SQL Editor execution role:

| Field | Value |
|---|---|
| current_user | postgres |
| session_user | postgres |
| current_role | postgres |
| configured_role | none |

Existing `public` table ownership:

| Table | Owner |
|---|---|
| countries | postgres |
| currencies | postgres |
| destinations | postgres |
| nationalities | postgres |

All four existing tables are owned by `postgres`.

These checks show the SQL Editor session role and the current table ownership at the time they were run. They do not show which role executed the original, unsaved SQL for Migrations 001 and 002, or any other historical migration.

### Policy

- `postgres` is the standard expected execution role for manual database migrations in the current Blu Visa development workflow.
- Manual migrations executed through Supabase SQL Editor must be run in a session where `current_user` is `postgres`.
- Newly created application tables are expected to be owned by `postgres`.
- Table ownership should be verified after creating new tables.
- Migration execution must follow the documented and reviewed SQL migration files.
- Do not use `supabase_admin` as the intended migration execution role.
- This is a project policy based on the verified current SQL Editor session and existing table ownership. It is not proof that every historical migration was executed under `postgres`.
- If an automated migration pipeline is introduced later, its effective PostgreSQL role and resulting table ownership must be verified separately.

### Unresolved: `supabase_admin` Default Privileges

This policy does **not** resolve the `supabase_admin` issue (see Default privileges above and Discrepancy 6).

- `supabase_admin` currently has broad Default Privileges in `public`.
- The actual impact depends on which role creates future objects.
- `postgres` is the selected intended migration role, but the `supabase_admin` configuration remains an unresolved security/configuration issue. No remediation has been applied or written here.

## Migration file history

| File | Status |
|---|---|
| `database/recovery/reconstructed/001_initial_schema.sql` | Reconstructed from the snapshot. Its original SQL was executed manually in Supabase and never saved to Git. Recovery artifact, not an original migration. Requires review before use on any database. |
| `database/recovery/reconstructed/002_destinations.sql` | Same as 001. |
| `003_permissions_and_updated_at.sql` | Records the changes in Current live state (sections A to C). Manually applied in Supabase (SQL Editor, role `postgres`) and live-verified 2026-12-17. Execution date unverified. **Migration-history record not verified.** Must not be rerun against the live database. |
| `004_admin_users_and_activity_log.sql` | Applied to the live database (SQL Editor, role `postgres`) and live-verified 2026-12-17. See Migrations 004 and 005 live verification. Migration-history record not verified. |
| `005_catalog_services_packages.sql` | Applied to the live database (SQL Editor, role `postgres`) and live-verified 2026-12-17. See Migrations 004 and 005 live verification. Migration-history record not verified. |
| `013_routes_visa_configuration_document_library.sql` | Applied to the live database (Supabase project) on 2026-12-21. Post-migration checks confirmed `routes`, `document_categories`, and `visa_combinations` exist and the test-only Visa service was removed. Postflight security audit and live RPC integration verification are pending. Migration-history record not verified. Must not be rerun. |

Header comments in `004` and `005` record the applied status (manual application as `postgres`, live-verified 2026-12-17, migration-history record not verified). See Migration status.

A database built from 001 and 002 alone does **not** have the `set_updated_at()` function or its triggers. Migrations 004 and 005 also depend on the 003 function. Migrations 001 and 002 explicitly grant SELECT to `anon` and `authenticated` only. They grant nothing to `service_role`; `service_role` table privileges depend on the default-privilege configuration for the role that creates the tables. Migration 003 supplies the explicit grants (section A) and triggers (section C).

## Migration 003 vs live state (compared 2026-12-17)

Read-only comparison. Migration 003 was not modified during this comparison.

### Section B: default privileges

Section B contains three statements. All three use `ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public` and act on `TABLES` only:

| Statement | Effect |
|---|---|
| `REVOKE ALL ON TABLES FROM anon, authenticated, service_role` | Removes the default table grants from these roles for `postgres`-created tables. |
| `GRANT SELECT ON TABLES TO anon, authenticated` | Default SELECT for `anon` and `authenticated`. |
| `GRANT ALL ON TABLES TO service_role` | Default ALL for `service_role`. |

What this covers:

- **Owner:** `postgres` only.
- **Object type:** tables only. Sequences and functions are not touched.
- **Roles:** `anon` and `authenticated` get SELECT; `service_role` gets ALL.

Comparison with live:

- The live `postgres` table defaults for `anon` (SELECT), `authenticated` (SELECT), and `service_role` (all table privileges) match the grants configured by the three Section B statements. None of these statements names `postgres` as a grantee; therefore, Section B does not explicitly grant, revoke, or alter privileges for `postgres` as a grantee. The live `postgres` all-table-privileges entry is not configured by these three statements. PostgreSQL default privileges determine which grants are automatically applied to future objects created by the specified owner.
- Section B does **not** address the live `postgres` sequence defaults (SELECT, UPDATE, USAGE for `postgres` only) or the live `postgres` function default (EXECUTE for `postgres` only). Neither gives `anon`, `authenticated`, or `service_role` any grant, so Section B is not needed for them.
- Section B does **not** resolve the separately verified `supabase_admin` defaults. It contains no statement that targets `supabase_admin`. Its header (lines 64 to 65) says so: `supabase_admin` defaults are Supabase-managed and not changed.

Conclusion: Section B configures defaults for `postgres` only, and the live `postgres` table defaults match it. The `supabase_admin` discrepancy stays open.

### Section C: `public.set_updated_at()`

| Item | Migration 003 section C | Live definition | Result |
|---|---|---|---|
| Name and schema | `public.set_updated_at()` | `public.set_updated_at()` | Match |
| Return type | `trigger` | `trigger` | Match |
| Language | `plpgsql` | `plpgsql` | Match |
| `search_path` | `SET search_path TO 'pg_catalog'` | `SET search_path TO 'pg_catalog'` | Match |
| Body, line 1 | `NEW.updated_at = now();` | `NEW.updated_at = now();` | Match |
| Body, lines 2 to 3 | `RETURN NEW;` / `END;` | `RETURN NEW;` / `END;` | Match |
| Dollar quoting | `$function$` | `$function$` | Match |

Status: **matched.** Migration 003 section C was corrected to the live text, and the later review after P4 confirmed an exact match between the live definition and Migration 003. The earlier differences (`:=` vs `=`, `search_path` syntax, `$$` vs `$function$`) were resolved by that correction and are not open. The four triggers were verified by name earlier; their definitions were not part of the function comparison.

## Migrations 004 and 005 live verification (2026-12-17)

Method: read-only SQL queries against the live Supabase database. The results were supplied for this recovery review. The assistant did not connect to or execute anything against Supabase. Execution method: Supabase SQL Editor, role `postgres`. Executed and verified on 2026-12-17.

Only existence, ownership, RLS, privileges, and constraint and index presence were checked. Trigger **behaviour** (for example, that `activity_log` rejects UPDATE, DELETE, and TRUNCATE) was not tested.

### Migration 004: `admin_users` and `activity_log`

- `public.admin_users` and `public.activity_log` exist. Both are owned by `postgres`.
- RLS is enabled on both tables.
- `anon` and `authenticated` have no table privileges.
- `service_role` has `admin_users`: SELECT, INSERT, UPDATE; `activity_log`: SELECT, INSERT.
- Triggers exist: `set_admin_users_updated_at`, `activity_log_no_update_delete`, `activity_log_no_truncate`.
- Result: all checks returned the expected results.

### Migration 005: `services`, `packages`, `package_items`

- `public.services`, `public.packages`, and `public.package_items` exist. All three are owned by `postgres`.
- RLS is enabled on all three tables. No RLS policies exist on them, as intended.
- `anon` and `authenticated` have no table privileges.
- `service_role` has `services`: SELECT, INSERT, UPDATE; `packages`: SELECT, INSERT, UPDATE; `package_items`: SELECT, INSERT, DELETE.
- Triggers exist: `set_services_updated_at`, `set_packages_updated_at`.
- Primary keys, foreign keys, unique constraints, check constraints, and indexes were verified as present. The composite foreign keys enforce route consistency between `packages`, `services`, and `package_items`. The individual constraint and index definitions were not listed in the supplied results.
- Result: all checks returned the expected results.

## Initial live verification (before corrections)

These results are superseded by Current live state above. They are kept as the record of the first verification.

Results were produced by read-only `SELECT` queries and were supplied for this recovery review. The assistant did not connect to or execute anything against Supabase.

### Existing tables: privileges before correction

Superseded by Current live state. Pre-correction results for `countries`, `currencies`, `nationalities`, and `destinations`:

| Role | SELECT | INSERT / UPDATE / DELETE | TRUNCATE | REFERENCES | TRIGGER | MAINTAIN |
|---|---|---|---|---|---|---|
| `anon` | yes | no | **yes** | yes | yes | **yes** |
| `authenticated` | yes | no | **yes** | yes | yes | **yes** |
| `service_role` | **no** | no | yes | yes | yes | **yes** |

`MAINTAIN` is a **verified existing-table privilege**, reported as effective (`true`) on all four tables for all three roles. It is not only a default privilege: the default-privilege lists below describe future objects, but these privileges are already held on the existing tables.

### RLS

- RLS is **enabled** on all four tables and **not forced**. The table owner is therefore not subject to these policies.
- Each table has exactly one SELECT policy for `anon` and `authenticated`, filtering on `is_active = true`. This matches the policies in `database/recovery/reconstructed/001_initial_schema.sql` and `database/recovery/reconstructed/002_destinations.sql`.
- No INSERT, UPDATE, or DELETE policies were reported.

### Default privileges before correction (apply to future objects only)

These do not describe the privileges on the four existing tables above.

- Objects created by `postgres` grant `anon`, `authenticated`, and `service_role`: `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN`.
- Objects created by `supabase_admin` grant all table privileges to `postgres`, `anon`, `authenticated`, and `service_role`.

**Important:** these were the defaults before correction. The broad defaults were changed or verified on the current live project, and the live `postgres` table defaults are recorded in Current live state. Their behaviour on a newly created Supabase project has not been independently verified, and the current live project's configuration does not automatically apply to new projects. Which role runs migrations is still open (see Open items and uncertainties). See Discrepancy 1.

### Event triggers

- `ensure_rls` is **enabled** on `ddl_command_end` and calls `rls_auto_enable`. This automatically enables RLS on new tables in `public`. The explicit `ENABLE ROW LEVEL SECURITY` statements in the migrations are consistent with it.
Seven event triggers are reported as enabled:

| Event trigger | Status |
|---|---|
| `ensure_rls` | Enabled, `ddl_command_end`, calls `rls_auto_enable` (details above) |
| `issue_graphql_placeholder` | Enabled (Supabase platform) |
| `issue_pg_cron_access` | Enabled (Supabase platform) |
| `issue_pg_graphql_access` | Enabled (Supabase platform) |
| `issue_pg_net_access` | Enabled (Supabase platform) |
| `pgrst_ddl_watch` | Enabled (PostgREST schema reload) |
| `pgrst_drop_watch` | Enabled (PostgREST schema reload) |

The descriptions in the last four rows are my inference from the trigger names, not verified from their definitions. Their function bodies were not part of the results.

## How the files were split

The snapshot does not record which statements came from 001 and which from 002. The split is inferred from the task description:

| File | Contents |
|---|---|
| 001 | `currencies`, `countries` (without `name_ar`), `nationalities`, their keys, FKs, indexes, RLS, policies, SELECT grants |
| 002 | `countries.name_ar` (added with `ALTER TABLE ... ADD COLUMN`), `destinations`, its keys, FK, indexes, RLS, policy, SELECT grant |

In the snapshot, `name_ar` is the last column of `countries`, which is consistent with it being added later. The split is **inferred, not confirmed**.

## Included in the migrations

- Table definitions, column types, defaults, NOT NULL, and CHECK constraints.
- Primary keys, unique constraints, and foreign keys (with `ON DELETE RESTRICT`).
- All indexes shown in the snapshot.
- `ENABLE ROW LEVEL SECURITY` on all four tables.
- The four `"Anyone can view active ..."` SELECT policies for `anon` and `authenticated`.
- SELECT privilege for `anon` and `authenticated` on the four tables.

## Intentionally excluded

| Item | Reason |
|---|---|
| Row data | Schema-only task |
| `ALTER COLUMN ... SET (pg_attver=...)` | PostgreSQL internal metadata |
| `OWNER TO postgres` / `pg_database_owner` statements | Ownership is set by the platform and environment |
| `rls_auto_enable()` function | Platform-managed (Supabase). Not reproduced. |
| `ALTER DEFAULT PRIVILEGES` (all role variants) | Platform defaults set by `supabase_admin` and `postgres`. Not reproduced. They apply to future objects created by the relevant owning role; their behaviour on a newly created project is not verified (see Current live state and Open items and uncertainties). |
| `GRANT USAGE ON SCHEMA public` (anon, authenticated, service_role, postgres) | Platform-managed schema privileges |
| `REFERENCES, TRIGGER, TRUNCATE, MAINTAIN` on the four tables for `anon` and `authenticated` | Not in 001/002. Removed live; recorded in 003 section A. See Discrepancy 1. |
| Table grants for `service_role` | Not in 001/002. Set live; recorded in 003 section A. See Discrepancy 2. |
| `\restrict` / `\unrestrict` lines, `SET` session defaults | pg_dump tooling metadata |
| `CREATE SCHEMA public` and its comment | Schema already exists in every Supabase project |

## Discrepancies between the migrations and the live database

1. **Excess privileges on existing tables (resolved live, verified 2026-12-17).** `anon` and `authenticated` no longer hold `TRUNCATE`, `REFERENCES`, `TRIGGER`, or `MAINTAIN` on the four tables. The change was manually applied in Supabase as part of 003 section A and is live-verified. The migration-history record for 003 is not verified (see Migration status). Migration files 001 and 002 do not contain this change.
2. **`service_role` lacked SELECT (resolved live, verified 2026-12-17).** `service_role` now holds ALL table privileges on the four tables. Before the correction it held `TRUNCATE`, `REFERENCES`, `TRIGGER`, and `MAINTAIN` but not `SELECT`, `INSERT`, `UPDATE`, or `DELETE`. Migrations 001 and 002 do not grant these privileges. `003` section A records the change, which was manually applied and live-verified. Whether any code had relied on the earlier missing grant has not been checked.
3. **Event trigger (resolved).** `ensure_rls` exists and is enabled, calling `rls_auto_enable`. The snapshot did not include it because event triggers are database-level objects, so the earlier uncertainty is resolved by the live query.
4. **`updated_at` triggers (resolved live, verified 2026-12-17).** `public.set_updated_at()` and four `BEFORE UPDATE` triggers now exist. The snapshot predates them. Migrations 001 and 002 do not create them. `003` section C records them. They were manually applied and live-verified, and the migration-history record for 003 is not verified.
5. **Dump version mismatch.** Dumped with pg_dump 18.0 from a PostgreSQL 17.12 server. Output should be valid, but it is not a byte-for-byte match with the original DDL.
6. **`supabase_admin` default privileges are broad (verified live 2026-12-17, open).** Future tables, sequences, and functions created by `supabase_admin` in `public` give `anon` and `authenticated` broad privileges (see Default privileges). Migration 003 does not change this. Whether this matters depends on which role creates future objects, which is not yet established. Not remediated.
7. **`set_updated_at()` text (resolved).** An earlier comparison found differences (`:=` vs `=`, `search_path` syntax, `$$` vs `$function$`). Migration 003 section C was corrected to the live text, and the post-P4 review confirmed an exact match. No open item remains.

## Open items and uncertainties

- ~~Query `pg_default_acl` to record the exact live default ACLs for `postgres` in `public`, and confirm they match `003` section B.~~ **Done 2026-12-17.** Live `postgres` table defaults match Section B. Section B does not cover sequence or function defaults (none of which grant `anon`, `authenticated`, or `service_role`).
- ~~Compare the live body of `public.set_updated_at()` with `003` section C.~~ **Done.** Exact match confirmed after the 003 correction (see Discrepancy 7).
- **Decision (open):** How to handle the `supabase_admin` default privileges (Discrepancy 6). Options include leaving them as Supabase-managed, or changing them deliberately. Any change requires a separate, reviewed decision. No SQL has been written for this.
- **Decision (open, partly addressed):** Establish which role actually runs migrations and creates future operational tables. The Migration execution policy selects `postgres` as the intended role, and the SQL Editor session and existing table ownership were verified as `postgres`. Not verified: which role executed the historical, unsaved SQL for 001 and 002. Migration 003 header says it must run as `postgres`. Confirm the role again before creating sensitive tables, because `supabase_admin` defaults would apply to objects created under that role.
- **Decision (open): migration-history reconciliation** for 003, 004 and 005. See Migration-history reconciliation above. Not executed. The header comments in `003` describe the defaults as they were before correction and should be reviewed at that point. Not changed here.
- **Pending (Migration 013):** Run the read-only postflight security audit (`database/scripts/postflight_migration_013_security_readonly.sql`) and record the results. Then perform live RPC integration verification of the frontend against the applied Migration 013 schema. Migration execution success is recorded separately and does not mean these checks are complete.
- **Cleanup (done):** the `DRAFT` / `Not executed` header comments in `004` and `005` were replaced with the applied status. Comment-only change; no executable SQL changed.
- Confirm the 001/002 split with the original Supabase SQL editor history if it is available.
- Confirm whether `gen_random_uuid()` is available without extra setup. It is built into PostgreSQL 13+, so no extension should be needed. Verify on a non-production database.
- Data-quality gaps seen in the snapshot (not changed here):
  - `countries.iso2` and `iso3` have uniqueness but no format CHECK (uppercase, letters only).
  - `countries` has no unique constraint on `name_en`.
  - `destinations.slug` has no format rule.
  - `currencies.code` has no format CHECK.
- The `destinations` table is in its current form. The plan (`docs/database/reference-data-plan.md`) describes changes to it, but those are not in these migrations.
- Nothing from `docs/database/reference-data-plan.md` (for example, `country_currencies` or `parent_country_id`) has been added.

## Verification steps before relying on these files

1. Read-only: compare the live column list, constraints, indexes, and policies with the migrations (for example, a fresh `pg_dump --schema-only` of a scratch project built from the migrations, then diffed against the live snapshot).
2. ~~Read-only: query `information_schema.role_table_grants` and `pg_policies`~~ **Done** (see Initial live verification (before corrections) and Current live state).
3. Test all migrations (001 to 005) on a **new local or branch database**, never the production project, and confirm they apply cleanly in order. **Not performed.** No fresh-database test has been run, so no clean rebuild is claimed.
