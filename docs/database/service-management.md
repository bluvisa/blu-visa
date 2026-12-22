# Service Management (Catalog: Routes and Services)

Status: **Migrations 011, 012 and 013 are APPLIED to the live Supabase database.** Migration 013 (`database/migrations/013_routes_visa_configuration_document_library.sql`) was executed successfully in the Supabase project on 2026-12-21. The Migration 013 postflight security audit and live RPC integration verification remain pending (Sections 4.10 and 7). Last updated 2026-12-21.

Source: Blu Visa Service Management Specification (approved design baseline), scope Catalog / Routes / Services. This document records what was implemented, the migration status, the preflight checks, and the verification still pending after Migration 013 was applied.

Depends on:
- `docs/database/services-packages.md`: existing `services`, `packages`, `package_items`, derived package pricing, and package constraints.
- `docs/database/admin-roles-permissions.md`: Super Admin and Operations Admin are the only roles that manage services.
- `docs/database/applications-orders.md`: order pricing and requirement snapshots (order management is out of scope here).

---

## 1. Status and constraints

- Migration 012 (`database/migrations/012_service_management.sql`) is **APPLIED** to the live Supabase database and verified. Do not rerun it. Its file header still says `NOT APPLIED`; the file was not modified after execution. The live applied schema is the baseline for Migration 013.
- Migration 011 (admin login lockout) is also applied live (columns and functions verified), even though its repository header still says `NOT APPLIED`.
- Migration 013 (`database/migrations/013_routes_visa_configuration_document_library.sql`) is **APPLIED** to the live Supabase database; it was executed successfully in the Supabase project on 2026-12-21. It adds the `routes` table, normalized Visa configuration, package validation, the central document library, and removes the test-only Visa service. Successful execution is recorded separately from the remaining postflight security audit and live RPC integration verification (Sections 4.10 and 7). Do not rerun it. Its repository header still says `NOT APPLIED`; the file was not modified after execution.
- Migrations 001–005 and 011–012 were not rerun, renumbered, or modified by the Migration 013 work. 006–010 remain reserved for the reference-data plan.
- Migration 012 originally stated that no `routes` table existed. Migration 013 adds `public.routes` (one row per nationality + destination country pair); the route-first catalog model supersedes derived routes.
- No physical deletion of services, packages, routes, document categories, or document types. New services start inactive. The only authorized physical deletion is the test-only Visa service removed by Migration 013 (exact ID, Section 4.6).
- No Digital Arrival Card travel fields were invented. Migration 013 moves Visa processing times, validity, permitted stay, and entry type into normalized Visa tables; the legacy 012 columns on `services` remain for expand-and-migrate compatibility but are no longer used for new Visa configuration.
- No new UI library was added; the admin UI uses the existing components and tokens.
- No global default maximum file count: `max_file_count` is configured per document requirement.

## 2. Preflight results and remaining checks

Read-only preflight was run through the Supabase REST API before Migration 012 was applied (service-role key used server-side only; no secrets printed, no writes performed). The REST API exposes the `public` and `graphql_public` schemas only, so `supabase_migrations` and `pg_catalog` details still need the SQL Editor queries below. Migration 012 was subsequently applied manually and verified; the preflight notes below are kept as the historical record.

### 2.1 Verified via REST (read-only, before Migration 012 was applied)

1. **Live `public` tables**: `activity_log`, `admin_users`, `countries`, `currencies`, `destinations`, `nationalities`, `package_items`, `packages`, `services`.
2. **Migration status inferred from live schema**
   - Migrations 001–005: live tables/columns match (including `admin_users`, `activity_log`, `services`, `packages`, `package_items`, `currencies`, `destinations`). The `set_updated_at` trigger function is not exposed as an RPC (expected for a trigger function); trigger existence still needs a SQL Editor check.
   - **Migration 011 appears APPLIED live**: `admin_users` has `failed_login_count`, `locked_until`, and `last_activity_at`, and RPCs `admin_record_failed_login` and `admin_record_successful_login` exist. This contradicts the `STATUS: NOT APPLIED` header in `database/migrations/011_admin_login_lockout_and_session.sql`; do not rerun 011, and update the repository record.
   - **Migration 012 was NOT applied at preflight time**: none of the 012 tables, columns, or functions existed (`service_price_rules` returned `PGRST205` table not found). Migration 012 was later applied manually as `postgres` and verified successfully. It is the applied baseline for Migration 013.
3. **Existing catalog data**
   - `services`: 1 row — id `43af79e5-57d5-4ffb-9358-8edd1b5f91ce`, nationality `4a1cbbfe-e15e-4160-98f8-7f3f79ce1f87`, destination country `9adbeeab-a712-43e4-8ea7-81441b85a766`, type `visa`, government fee 2500 cents, service fee 2500 cents, `is_active = true`.
   - `packages`: 0 rows. `package_items`: 0 rows. No active packages are at risk when the migration runs.
   - `nationalities`: 6 rows. `countries`: 249 rows.
   - `admin_users` and `activity_log` are reachable by `service_role`.
4. **Anon access probes**
   - `services`, `packages`, `package_items`, `admin_users`, `activity_log`: 401 `42501 permission denied` (grants revoked from `anon`, as intended).
   - `nationalities`, `countries`: readable by `anon` (public reference data).
5. **Not available via REST**: exact `supabase_migrations` history (`PGRST106`: schema not exposed), RLS flags, full table/function grants, extensions, triggers.

### 2.2 Preflight SQL Editor checks (read-only, as `postgres`)

These read-only checks were the preflight checks for Migration 013 and are kept as the historical record. Migration 012 is already applied; the Migration 013 preflight and verification queries are in `database/scripts/preflight_migration_013_readonly.sql` and at the end of the Migration 013 file. Any check whose result is not recorded remains pending verification (Section 4.10):

```sql
-- Applied migrations
select version, name, inserted_at
  from supabase_migrations.schema_migrations
 order by version;

-- Extensions
select extname, extversion from pg_extension order by extname;

-- RLS state on public tables
select c.relname, c.relrowsecurity, c.relforcerowsecurity
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and c.relkind = 'r'
 order by c.relname;

-- Table grants
select table_name, grantee, privilege_type
  from information_schema.role_table_grants
 where table_schema = 'public'
   and grantee in ('anon', 'authenticated', 'service_role')
 order by table_name, grantee, privilege_type;

-- Function grants
select p.proname, pg_get_function_identity_arguments(p.oid) as args,
       coalesce(array_to_string(p.proacl, ', '), '(default)') as acl
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'public'
 order by p.proname;

-- updated_at triggers from migration 003
select tgname, tgrelid::regclass as table_name
  from pg_trigger
 where tgname in ('set_countries_updated_at', 'set_currencies_updated_at',
                  'set_nationalities_updated_at', 'set_destinations_updated_at')
   and not tgisinternal
 order by tgname;
```

After applying Migration 012, run the verification queries included at the end of the migration file (table list, RLS enabled, grants, backfilled rules, draft versions, function grants).

## 3. Migration 012 summary

Expand-and-migrate; legacy `services.government_fee_usd_cents` and `services.service_fee_usd_cents` remain in place and are not dropped.

### 3.1 Schema changes

- `services` gains configuration columns: `title_en`, `title_ar`, `description_en`, `description_ar`, `processing_time_min_days`, `processing_time_max_days`, `processing_time_unit`, `visa_validity_days`, `permitted_stay_days`, `entry_type`, and `current_requirement_version_id`.
  - `title_en` is backfilled for existing services from the route identity (nationality, destination, type).
  - Identity columns (`nationality_id`, `destination_country_id`, `service_type`) are not changed; the existing unique constraint allows at most one Visa and one Digital Arrival Card per route.
  - Existing services keep their IDs, active state, and package relationships, and each receives one all-ages price rule from the legacy flat fees plus an empty draft requirement working copy.
- `service_price_rules`: `service_id`, `min_age`, `max_age` (null = unbounded), `government_fee_usd_cents`, `service_fee_usd_cents`. Integer USD cents; no stored total. Trigger prevents overlapping rules; RPC validation enforces complete coverage from age 0 with no gaps or overlaps, inclusive boundaries.
- `service_pending_configs` and `service_pending_price_rules`: pending changes for active services.
- `requirement_document_types`: administrator-controlled, extensible document types, seeded with `passport`, `personal_photograph`, `flight_ticket`, `hotel_reservation`.
- `service_requirement_versions` (`draft` / `applied`), `service_requirements`, `requirement_conditions` (gender, min age, max age, AND-combined), `requirement_options`.
  - Applied versions are immutable (guarded by triggers).
  - A service has one draft working copy and points at its current applied version through `services.current_requirement_version_id` (composite FK ensures the version belongs to the service).
  - Existing orders are out of scope, but applied versions are immutable snapshots so order-time snapshots remain stable.

### 3.2 RPCs (backend only)

All functions use `SET search_path = public, pg_temp`, re-check the acting admin's role with `service_assert_manager`, use row locks (`FOR UPDATE`) where needed, and write Activity Log entries atomically in the same transaction.

| Function | Purpose |
| --- | --- |
| `service_create` | Create a service (inactive) with optional initial all-ages fees. |
| `service_save_config` | Save general / processing fields. Inactive: writes effective columns. Active: writes pending config. |
| `service_save_price_rules` | Validate complete age pricing, enforce package constraints, write effective or pending rules. |
| `service_save_requirement_draft` | Replace the draft working copy; never touches the applied version. |
| `service_apply_requirement_draft` | Apply the working copy as a new immutable version. |
| `service_apply_pending_changes` | Transactionally apply pending config, pending pricing, and requirement draft. |
| `service_set_active` | Activate (validates complete config, applied requirement version, no pending changes, package constraints) or deactivate (blocked while in active packages). |
| `service_create_document_type` | Add an administrator-controlled document type. |

Helper functions: `service_validate_price_rules`, `package_min_combined_service_fee`, `service_check_active_packages`, `service_requirement_version_snapshot`, `service_apply_requirement_draft_locked`, `service_log_activity`, `service_assert_manager`.

### 3.3 Security

- RLS enabled on every new table. `anon` and `authenticated` have no table privileges and no policies.
- `service_role` is the backend-only role and has only the privileges needed by the server actions. The service role key is used only on the server (`createSupabaseAdminClient`).
- All new functions are revoked from `PUBLIC`, `anon`, and `authenticated`, and granted `EXECUTE` only to `service_role`.
- Server actions call `requireAdmin()` and `canManageServices(admin.role)` before any data access; Sales Admin and Marketing Admin are denied server-side.

### 3.4 Package compatibility

- `packages.service_fee_usd_cents` remains the flat package service fee. Government fees are resolved from each service's age price rules.
- Whenever a service's service fee rules change or a service is deactivated, the migration checks every active package containing that service: `package service fee <= minimum combined service fee across all ages`, computed from the piecewise union of age-rule boundaries. Violations raise a safe error; nothing changes.

## 4. Migration 013 summary (APPLIED 2026-12-21)

File: `database/migrations/013_routes_visa_configuration_document_library.sql`. Applied to the Supabase project on 2026-12-21. Execution role not independently verified; the migration's guard requires `postgres`. Do not rerun once applied. Migration 013 does not connect to or modify the live database by itself.

### 4.1 Routes (independent table)

- `public.routes`: `id` (uuid PK), `nationality_id`, `destination_country_id`, `is_active` (default true), `created_at`, `updated_at`. Only the route pair, its active flag, and timestamps — no duplicated service data.
- `UNIQUE (nationality_id, destination_country_id)` prevents duplicate routes. Composite `UNIQUE (id, nationality_id, destination_country_id)` is the FK target for services and packages.
- FKs to `nationalities(id)` and `countries(id)` are `ON DELETE RESTRICT`. `routes_guard_trg` blocks physical deletion; routes are deactivated instead.
- Existing real services and packages are backfilled into `routes` (`ON CONFLICT DO NOTHING`), and `services.route_id` / `packages.route_id` are added, backfilled, made `NOT NULL`, and linked by composite FK `(route_id, nationality_id, destination_country_id)` so the pair always matches the route.
- `services` keeps its existing `UNIQUE (nationality_id, destination_country_id, service_type)` and adds `UNIQUE (route_id, service_type)`: each route has at most one Visa and one Digital Arrival Card service. Existing foreign keys and package relationships are preserved.

### 4.2 Normalized Visa configuration

Visa is one product per route. Customers select a processing level and entry type at purchase. All tables reference `services(id, service_type)` with `CHECK (service_type = 'visa')`, so only Visa services can own Visa configuration. Every table has an effective and a `*_pending_*` counterpart.

- `visa_processing_options` / `visa_pending_processing_options`: PK `(service_id, processing_level)`; levels exactly `standard`, `express`, `priority`; `is_enabled`; `processing_duration` (positive integer) and `processing_duration_unit` (`hours`, `calendar_days`, `business_days`) configured per Visa. Enabled options require a duration and unit.
- `visa_entry_options` / `visa_pending_entry_options`: PK `(service_id, entry_type)`; types exactly `single`, `double`, `multiple`; `is_enabled`; `validity_days` and `permitted_stay_days` (positive integers) depend on entry type, not processing level. Enabled options require both.
- `visa_combinations` / `visa_pending_combinations`: PK `(service_id, processing_level, entry_type)`; `is_enabled`; FKs to the processing and entry option rows. A combination is purchasable only when the combination, processing option, and entry option are all enabled. An enabled combination must reference enabled processing and entry options in both effective and pending tables: triggers reject enabling a combination whose option is disabled and reject disabling an option while an enabled combination depends on it. `visa_validate_configuration` applies the same rule to effective and pending configuration, and `visa_resolve_price` rejects unavailable processing levels, entry types, and combinations.
  - **Required admin UI behavior:** when an administrator disables a processing option or entry option, the UI must also disable (or block saving) any dependent enabled combinations first. The normalized Visa workspace now does this: `applyVisaProcessingOptionsForm` and `applyVisaEntryOptionsForm` in `visa-workspace-form.ts` disable dependent combinations automatically, and `purchasableCombinations` / `validateVisaConfiguration` in `visa-config-rules.ts` report the same validation error.
- `visa_price_rules` / `visa_pending_price_rules`: belong to one Visa combination; `min_age`, `max_age` (null = unbounded), `government_fee_usd_cents`, `service_fee_usd_cents` (both non-negative integer USD cents). Statement-level `AFTER INSERT` / `AFTER UPDATE` overlap triggers with transition tables lock affected combination rows in deterministic order and reject overlapping ranges within a multi-row statement and against existing rows, including concurrent writers under `READ COMMITTED`. `service_validate_price_rules` enforces complete, contiguous coverage from age 0 with an unbounded final rule.
- `visa_pending_config_state`: marker showing the pending Visa tables were seeded from the effective configuration and represent the full candidate.
- No default processing options, durations, combinations, or prices are created for any service. A missing row means disabled.
- Age is completed years on the Order Creation Date. `visa_resolve_price` rejects inactive services, disabled processing levels, disabled entry types, non-enabled combinations, and ages without a rule; it returns fees in integer cents, duration, validity, stay, and total.

### 4.3 Draft and Apply Changes

- Migration 012 behavior is preserved: inactive services save directly to effective tables; active services write pending rows while effective rows stay unchanged.
- For active Visa services, the first pending save seeds all four pending groups from the effective configuration. `visa_prepare_pending(p_service_id, p_actor_admin_id)` requires a manager actor, locks the service row, verifies the service exists, is a Visa service, and is active before touching any pending table; invalid calls cannot create pending state. The obsolete one-argument signature is dropped and revoked. `visa_save_processing_options`, `visa_save_entry_options`, `visa_save_combinations`, and `visa_save_price_rules` then edit the pending candidate. Omitted options/combinations are disabled, not deleted, so price rows are preserved.
- `service_apply_pending_changes` validates the complete pending candidate (`visa_validate_configuration` with `p_use_pending = true`), validates active package compatibility, then swaps all pending Visa rows into the effective tables and clears the pending rows and state marker inside one transaction. Any validation failure rolls back the entire apply; no partially applied configuration is possible.
- `service_set_active` validates the effective Visa configuration on activation and refuses activation while pending changes exist. Deactivation clears pending rows and is blocked while the service belongs to an active package.
- Residual pending rows on an inactive service (for example after a direct status change) would otherwise block activation because Apply Changes requires an active service. `service_discard_inactive_pending_changes(p_service_id, p_actor_admin_id)` is the safe recovery path: it requires a manager actor, locks the inactive service, deletes only pending rows for that exact `service_id` (Visa pending tables plus `service_pending_configs` and `service_pending_price_rules`), and never modifies effective configuration or the `services` row. It logs `service_inactive_pending_discarded` when rows are removed.

### 4.4 Digital Arrival Card pricing (unchanged model)

- `service_price_rules` / `service_pending_price_rules` remain the Digital Arrival Card pricing tables. `service_save_price_rules` rejects Visa services and directs them to `visa_save_price_rules`. `service_check_active_packages` is Digital Arrival Card only.
- `service_save_config` rejects Visa processing time, validity, stay, and entry type fields; those are managed by the Visa option/combination RPCs. General title/description fields continue to work for both service types.

### 4.5 Package validation

- Packages remain associated with a route and its Visa + Digital Arrival Card services. `package_validate(p_package_id)` checks: exactly one Visa and one Digital Arrival Card item; all items belong to the package route (route ID and copied route columns); both services are active; the Visa effective configuration is complete; Digital Arrival Card age pricing is complete; and the package service fee does not exceed the combined component service fees for any valid Visa combination and supported age.
- `price_rules_min_combined_service_fee` evaluates the union of both rule sets' `min_age` and `max_age + 1` boundaries, so age-range boundaries and unbounded final rules are handled correctly. `package_min_combined_service_fee` repeats this across every purchasable Visa combination, and `visa_check_active_packages` blocks Visa pricing changes that would break an active package.
- No redundant package totals, government fees, or discounts are stored. The existing package pricing model is unchanged.

### 4.6 Test Visa cleanup

- The only physical deletion is the test-only Visa service with exact ID `43af79e5-57d5-4ffb-9358-8edd1b5f91ce`. Dependent rows for that exact `service_id` are removed first (requirement options/conditions/requirements/versions, pending config, pending/effective legacy price rules). The 012 requirement guard triggers are disabled only for that cleanup block and re-enabled in the same transaction.
- If the exact test service is referenced by a package (`package_items`), Migration 013 aborts before any cleanup or trigger-state change. It never deletes or modifies `packages` or `package_items`; the test-service cleanup does not touch package rows at all.
- No real service, route, package, reference row, admin account, or activity log entry is deleted. Activity log remains append-only; one `system` `test_service_removed` entry is appended if the service was present.
- The test record is never used as a backfill source for routes or Visa configuration, and no default Visa options or prices are created.

### 4.7 RPCs (backend only)

All management RPCs re-check the acting admin with `service_assert_manager` (Super Admin and Operations Admin only), use `FOR UPDATE` where needed, and write Activity Log entries atomically.

| Function | Purpose |
| --- | --- |
| `route_create` | Create a route (nationality + destination) with duplicate and active-reference checks. |
| `route_set_active` | Activate/deactivate a route. |
| `service_create` (replaced signature) | Create a service inside an existing active route; Visa initial flat fees are rejected; Digital Arrival Card optional initial all-ages fee remains. |
| `service_save_config` (updated) | General fields; Digital Arrival Card processing time. Visa processing/travel fields rejected. |
| `service_save_price_rules` (updated) | Digital Arrival Card only; validates and checks active packages. |
| `visa_save_processing_options` | Save the complete processing option list for a Visa (effective or pending). |
| `visa_save_entry_options` | Save the complete entry option list for a Visa (effective or pending). |
| `visa_save_combinations` | Save the complete valid combination list for a Visa (effective or pending). |
| `visa_save_price_rules` | Validate and save complete age pricing for one Visa combination (effective or pending). |
| `visa_resolve_price` | Resolve effective Visa price for a combination and applicant age on the order date. |
| `service_apply_pending_changes` (updated) | Validate and apply all pending changes atomically for active Visa or Digital Arrival Card services. |
| `service_set_active` (updated) | Activation/deactivation with Visa or Digital Arrival Card validation and package checks. |
| `package_validate` | Validate package composition, route, active services, and fee compatibility across all valid Visa combinations and ages. |
| `service_discard_inactive_pending_changes` | Safe recovery: discard residual pending rows for an inactive service without modifying effective configuration. |
| `document_category_create` / `document_category_update` / `document_category_set_active` | Manage document categories. |
| `document_type_create` / `document_type_update` / `document_type_set_active` | Manage document types (category, descriptions, icon, active flag). |

Removed obsolete entry points: `service_create(uuid, uuid, varchar, varchar, uuid, integer, integer)`, `service_create_document_type(varchar, varchar, varchar, uuid)`, `package_min_combined_service_fee(uuid, uuid, jsonb)`, and the obsolete `visa_prepare_pending(uuid)` signature. Helpers added: `visa_prepare_pending(uuid, uuid)`, `visa_validate_configuration`, `price_rules_min_combined_service_fee`, `visa_check_active_packages`, `admin_log_activity`, `service_discard_inactive_pending_changes`.

### 4.8 Central document library

- `document_categories`: `key` PK, `name_en`, `name_ar`, `is_active`, timestamps. Seeded with six categories: `identity_documents`, `travel_documents`, `financial_documents`, `accommodation_documents`, `employment_documents`, `other_documents` (with English and Arabic names).
- `requirement_document_types` gains `category_key` (NOT NULL, FK to `document_categories`, `ON DELETE RESTRICT`), `description_en`, `description_ar`, `icon`. Existing keys are unchanged. Seeded assignments: `passport` and `personal_photograph` → Identity; `flight_ticket` → Travel; `hotel_reservation` → Accommodation; any other existing type → Other.
- Rules enforced by triggers and RPCs: Super Admin and Operations Admin only (Sales/Marketing denied); no physical deletion of categories or types; a category with active document types cannot be deactivated; inactive categories cannot be used for new document types; inactive document types cannot be selected for new or applied service requirements; a document type cannot be deactivated while referenced by an active service's effective applied requirements. Global name/description/icon/category changes apply immediately to all catalogs because requirement versions store the stable `document_type_key`, not frozen display metadata.
- Order creation snapshots of document metadata and requirement configuration are an order-time requirement (no orders tables exist yet; see `applications-orders.md`).

### 4.9 Security

- RLS enabled on every new table; explicit `REVOKE ALL` from `anon`, `authenticated`, and `service_role`, then minimal grants to `service_role` only. `routes`, `document_categories`, and `requirement_document_types` grant `SELECT, INSERT, UPDATE` and no `DELETE`. Visa configuration tables grant `SELECT, INSERT, UPDATE, DELETE` to `service_role` because the backend RPCs manage effective/pending swaps; `anon` and `authenticated` have no access.
- All new and replaced functions use `SET search_path = public, pg_temp`, are revoked from `PUBLIC`, `anon`, and `authenticated`, and granted `EXECUTE` only to `service_role`. Trigger functions are revoked from all roles.
- Applied requirement versions and their definitions are immutable: triggers named `service_requirement_versions_guard_trg`, `service_requirements_guard_trg`, `requirement_conditions_guard_trg`, and `requirement_options_guard_trg` block direct INSERTs into applied versions/definitions/children as well as UPDATE/DELETE. `services_current_requirement_version_guard_trg` blocks unauthorized changes to `services.current_requirement_version_id` and requires any non-null pointer to be an applied version belonging to the same service. The official apply function `service_apply_requirement_draft_locked` is `SECURITY DEFINER` owned by `postgres` (verified during migration), so `current_user = 'postgres'` only inside that function; the guard trigger functions remain `SECURITY INVOKER`, and `service_role` has no direct-write bypass.
- `activity_log` remains append-only; all admin changes are logged through `service_log_activity` / `admin_log_activity`.

### 4.10 Verification status and remaining items for Migration 013

- **Execution complete (2026-12-21):** Migration 013 was executed successfully in the Supabase project. Post-migration checks confirmed `routes`, `document_categories`, and `visa_combinations` exist, and the test-only Visa service was removed by the migration as intended.
- **Postflight security audit — pending:** The read-only audit script `database/scripts/postflight_migration_013_security_readonly.sql` has not been completed, and its results are not recorded in this document. The security checks for Migration 013 are not all complete until that audit has been run as `postgres` and reviewed.
- **Live RPC integration verification — pending:** Frontend unit and component tests pass against mocked data clients. Live RPC calls against the applied Migration 013 schema have not yet been performed for route management, service management, normalized Visa configuration save/apply, or document library management. This verification must be completed before relying on the admin UI against the live database.
- **Read-only verification queries:** The queries at the end of the migration file cover new tables/RLS/owner, no anon/authenticated grants, test service gone, route consistency, six categories and document type assignments, no invented Visa config rows, expected constraints and triggers, no anon/authenticated function execution, obsolete signatures absent, and active Visa services with incomplete configuration. Run and record them as part of the remaining verification.
- **Frontend integration complete (Phases 1–5):** The route-first admin frontend and normalized Visa configuration integration are implemented. `service-data.ts`, `actions.ts`, and `document-library-data.ts` call the Migration 013 RPCs (`route_create`, `route_set_active`, route-scoped `service_create`, `service_set_active`, `service_save_config`, `service_save_price_rules`, `service_save_requirement_draft`, `service_apply_requirement_draft`, `service_apply_pending_changes`, `service_discard_inactive_pending_changes`, `visa_save_processing_options`, `visa_save_entry_options`, `visa_save_combinations`, `visa_save_price_rules`, `document_category_create`, `document_category_update`, `document_category_set_active`, `document_type_create`, `document_type_update`, and `document_type_set_active`). The admin UI includes the Route Workspace, the normalized Visa workspace tabs (Processing, Entry & Travel, Combinations, Pricing), and the Document Library. Disabling a processing option or entry option disables dependent combinations through the workspace form helpers, matching the database rule in Section 4.2.
- **Frontend verification:** 33 test files and 493 tests passed, along with typecheck, lint, and production build. These checks do not replace the pending live RPC integration verification above.

## 5. Frontend surfaces

- Navigation → Catalog: **Routes** (`/routes`), Services (`/services`), **Document Library** (`/document-library`). Packages is listed in navigation but not yet available; the `/packages` page is not built yet.
- `/routes`: one row per route with Applicant Nationality, Destination Country, Visa Service Status, Digital Arrival Card Status, Last Updated, and Actions; search and nationality/destination filters; Add New Route.
- `/routes/new`: create a route by creating its first Visa or Digital Arrival Card service (starts inactive).
- `/routes/[nationalityId]/[destinationCountryId]`: Route Workspace with separate Visa and Digital Arrival Card cards (Not Created / Inactive / Active; Add, Edit, Activate, Deactivate).
- `/services/[id]`: Service Workspace with header (title, type, nationality, destination, status, save state). Visa services use the tabs General, Processing, Entry & Travel, Combinations, Pricing, Requirements, Review. Digital Arrival Card services use General, Processing & Travel, Pricing, Requirements, Review.
  - Autosave with Saving... / Saved / Save failed and a Save now retry; tab switching keeps local state; leaving with unsaved changes warns; pending edits are flushed on unmount.
  - Inactive services save directly and stay inactive. Active services save configuration, Visa options and pricing as pending changes and show them until applied in Review.
  - Requirements edits always save to the working copy. Applying creates a new immutable version; applying pending changes also applies the requirement working copy.
  - Review shows the activation checklist, pending change controls, and deactivation confirmation.
  - Keyboard-accessible tablist (Arrow keys, Home, End); RTL-ready styling and Arabic fields.
- `/document-library`: manage document categories and document types (create, edit, activate/deactivate; no deletion).
- Legacy `/services/new` redirects to `/routes/new`; `/services/[id]/edit` redirects to `/services/[id]`.

## 6. Tests

Run from `frontend/`:

- `npm test` — unit and component tests, including `service-data.test.ts`, `service-pricing-display.test.ts`, `pricing-rules.test.ts`, `requirement-rules.test.ts`, `route-rules.test.ts`, `visa-config-rules.test.ts`, `visa-workspace-form.test.ts`, `visa-workspace-save.test.ts`, `visa-service-data.test.ts`, `document-library-rules.test.ts`, `document-library-data.test.ts`, `migration-013.test.ts`, `migration-013-frontend-contract.test.ts`, `workspace-form.test.ts`, `review-tab.test.tsx`, `actions.test.ts`, and navigation/dashboard tests.
- `npm run typecheck`
- `npm run lint`
- `npm run build`

Frontend verification (Phases 1–5) passed: 33 test files, 493 tests, typecheck, lint, and production build. Live RPC integration testing against the applied Migration 013 schema has not been performed (Section 4.10).

## 7. Open items

1. **Postflight security audit (pending):** Run `database/scripts/postflight_migration_013_security_readonly.sql` as `postgres` (strictly read-only) and record the results. Migration 013 has been executed, but its security checks are not complete until this audit is reviewed.
2. **Live RPC integration verification (pending):** Exercise the admin UI and server actions against the applied Migration 013 schema and record the results (Section 4.10).
3. Migration 013 has been applied and must not be rerun. Do not rerun Migrations 001–012 either.
4. Reconcile the repository status headers of applied migrations 011, 012 and 013 and, if desired, verify the Supabase migration-history record for 013 in a separate documentation change (prior migration files were not modified).
5. Package management admin UI (`/packages`) remains pending; the catalog navigation item is not available yet.
