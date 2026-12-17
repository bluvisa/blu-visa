-- =============================================================================
-- Migration 003: table privileges, default privileges, and updated_at triggers
--
-- Records changes that were executed manually in Supabase after the 001/002
-- baseline:
--   A. Privileges on the four existing public tables.
--   B. Default privileges for future tables created by role postgres in public.
--   C. public.set_updated_at() and BEFORE UPDATE triggers that maintain updated_at.
--
-- Supersedes the earlier draft 003_updated_at_triggers.sql (never applied). Its
-- function in section C is written to match the live definition exactly (see
-- RECOVERY_NOTES.md, Discrepancy 7); its trigger names are the names that exist
-- in the live database.
--
-- STATUS: Applied manually to the current live Supabase database via SQL Editor as
--         postgres. Live state verified with read-only queries on 2026-12-17. The
--         execution date is unverified. Migration-history record: not verified.
--         Must NOT be rerun against the current live database. Any future reuse
--         requires reviewing the target database's current schema, privileges,
--         functions, and triggers first (see database/recovery/RECOVERY_NOTES.md,
--         Migration status).
--
-- Scope:
--   - Changes privileges only on: countries, currencies, nationalities,
--     destinations (section A), default privileges for postgres in public (B),
--     and public.set_updated_at() with four triggers (C).
--   - Does not change columns, data, constraints, indexes, RLS policies, or
--     owners. Does not touch Supabase-managed objects: rls_auto_enable(), the
--     ensure_rls and pgrst/issue_* event triggers, supabase_admin default
--     privileges, or schema-level USAGE grants.
--
-- Fresh-database safety:
--   - Migrations 001 and 002 grant only SELECT to anon and authenticated. On a
--     new project, Supabase default privileges for postgres in public also add
--     REFERENCES, TRIGGER, TRUNCATE and MAINTAIN to new tables.
--       Section A corrects existing table privileges: on a fresh database, it
--       corrects the four tables created by 001 and 002.
--       Section B corrects default privileges for future tables created by postgres.
--     Together they are intended to bring a fresh database to the same state as production (not tested).
--   - Idempotence (REVOKE, GRANT, CREATE OR REPLACE FUNCTION, and DROP TRIGGER IF
--     EXISTS before each CREATE TRIGGER) is a design intent only. It has not been
--     tested and does not make this file safe to rerun against the live database.
--   - Must run as postgres (the table and default-privilege owner), which is
--     the default SQL Editor role in Supabase.
--
-- Known limit: section A revokes privileges from anon and authenticated on the
-- four tables. Confirm that no application code depends on TRUNCATE, REFERENCES,
-- TRIGGER or MAINTAIN before applying. See database/recovery/RECOVERY_NOTES.md,
-- Discrepancy 1.
--
-- Do not run against any database before review.
-- =============================================================================

BEGIN;

-- -----------------------------------------------------------------------------
-- A. Table privileges on existing public tables
--    anon and authenticated: SELECT only.
--    service_role: all table privileges.
-- -----------------------------------------------------------------------------

REVOKE ALL ON TABLE public.countries, public.currencies, public.nationalities, public.destinations
    FROM anon, authenticated;

GRANT SELECT ON TABLE public.countries, public.currencies, public.nationalities, public.destinations
    TO anon, authenticated;

GRANT ALL ON TABLE public.countries, public.currencies, public.nationalities, public.destinations
    TO service_role;

-- -----------------------------------------------------------------------------
-- B. Default privileges for future tables created by postgres in public
--    Affects only objects created later by postgres. Existing tables are not
--    changed here (see section A). Defaults set by supabase_admin are
--    Supabase-managed and are not changed.
-- -----------------------------------------------------------------------------

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    REVOKE ALL ON TABLES FROM anon, authenticated, service_role;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT SELECT ON TABLES TO anon, authenticated;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
    GRANT ALL ON TABLES TO service_role;

-- -----------------------------------------------------------------------------
-- C. updated_at maintenance
--    One trigger function, attached as BEFORE UPDATE FOR EACH ROW to each table.
--    Every UPDATE sets updated_at = now().
--    Trigger names match the existing live triggers: set_<table>_updated_at.
--    Each is dropped by exact name before it is recreated, so the migration
--    is safe to re-run.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'pg_catalog'
AS $function$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS set_countries_updated_at ON public.countries;
CREATE TRIGGER set_countries_updated_at
    BEFORE UPDATE ON public.countries
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_currencies_updated_at ON public.currencies;
CREATE TRIGGER set_currencies_updated_at
    BEFORE UPDATE ON public.currencies
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_nationalities_updated_at ON public.nationalities;
CREATE TRIGGER set_nationalities_updated_at
    BEFORE UPDATE ON public.nationalities
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_destinations_updated_at ON public.destinations;
CREATE TRIGGER set_destinations_updated_at
    BEFORE UPDATE ON public.destinations
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

COMMIT;

-- -----------------------------------------------------------------------------
-- Verification queries (read-only; run after applying, not part of the migration)
--
--   -- Expected: SELECT for anon and authenticated; ALL for service_role; nothing else.
--   SELECT table_name, grantee, privilege_type
--     FROM information_schema.role_table_grants
--    WHERE table_schema = 'public'
--      AND table_name IN ('countries', 'currencies', 'nationalities', 'destinations')
--      AND grantee IN ('anon', 'authenticated', 'service_role')
--    ORDER BY table_name, grantee, privilege_type;
--
--   -- Expected: postgres defaults for tables: anon/authenticated = r (SELECT),
--   -- service_role = arwdDxtm (all), and no TRUNCATE/REFERENCES/TRIGGER/MAINTAIN for anon/authenticated.
--   SELECT pg_get_userbyid(d.defaclrole) AS for_role, d.defaclobjtype, d.defaclacl
--     FROM pg_default_acl d
--     JOIN pg_namespace n ON n.oid = d.defaclnamespace
--    WHERE n.nspname = 'public';
--
--   -- Expected: exactly four rows, all BEFORE UPDATE, FOR EACH ROW.
--   SELECT tgname, tgrelid::regclass AS table_name
--     FROM pg_trigger
--    WHERE tgname IN ('set_countries_updated_at', 'set_currencies_updated_at',
--                     'set_nationalities_updated_at', 'set_destinations_updated_at')
--      AND NOT tgisinternal
--    ORDER BY tgname;
-- -----------------------------------------------------------------------------
