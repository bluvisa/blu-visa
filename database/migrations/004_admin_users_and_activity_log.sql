-- =============================================================================
-- Migration 004: admin_users and activity_log
--
-- STATUS: Applied manually to the live Supabase database via SQL Editor as postgres;
--         verified with read-only queries on 2026-12-17. Migration-history record
--         not verified. Do not rerun against the live database (see
--         database/recovery/RECOVERY_NOTES.md, Migration status).
--
-- Run only:
--   - as postgres (Supabase SQL Editor), after review;
--   - after 003 has been applied (public.set_updated_at() must exist);
--   - after these decisions are confirmed (recorded in docs/database/admin-roles-permissions.md, Section 11):
--       N12  Supabase Auth is the admin identity provider (admin_users.id = auth user id)
--       N13  activity_log is a single generic, append-only table (resolves applications-orders.md T13)
--       N11  backend-only access (service_role); no direct client access
--       N31  explicit per-table REVOKE on new tables (no reliance on default privileges)
--
-- Tables: admin_users, activity_log
-- Policy notes:
--   - Admin roles are application roles. Marketing and other admin roles have no
--     Postgres role; the backend enforces them.
--   - No policies are created for anon or authenticated. With RLS enabled and no
--     policy, those roles see zero rows. Their grants are revoked as well.
--   - service_role is granted only the privileges the backend needs.
-- =============================================================================

BEGIN;

-- Guard: must run as postgres, the table owner the project policy requires.
DO $$
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Migration 004 must run as postgres (current_user = %)', current_user;
    END IF;
    IF to_regprocedure('public.set_updated_at()') IS NULL THEN
        RAISE EXCEPTION 'public.set_updated_at() is missing. Apply migration 003 first.';
    END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- A1. admin_users
-- Admin identity and single role. Roles are fixed at four values.
-- Physical deletion is not permitted (admin-roles-permissions.md Section 6).
-- -----------------------------------------------------------------------------

CREATE TABLE public.admin_users (
    id           uuid         NOT NULL,
    email        varchar(254) NOT NULL,
    full_name    varchar(150) NOT NULL,
    role         varchar(20)  NOT NULL,
    is_active    boolean      NOT NULL DEFAULT true,
    disabled_at  timestamptz,
    created_by   uuid,
    created_at   timestamptz  NOT NULL DEFAULT now(),
    updated_at   timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT admin_users_pkey PRIMARY KEY (id),
    CONSTRAINT admin_users_id_auth_users_fkey
        FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE RESTRICT,
    CONSTRAINT admin_users_created_by_fkey
        FOREIGN KEY (created_by) REFERENCES public.admin_users(id) ON DELETE RESTRICT,
    CONSTRAINT admin_users_role_check
        CHECK (role IN ('super_admin', 'sales_admin', 'operations_admin', 'marketing_admin')),
    CONSTRAINT admin_users_disabled_state_check
        CHECK ((is_active AND disabled_at IS NULL) OR (NOT is_active AND disabled_at IS NOT NULL))
);

-- One account per organization email, case-insensitive.
CREATE UNIQUE INDEX admin_users_email_lower_key ON public.admin_users (lower(email));

-- Role lookups for active admins.
CREATE INDEX admin_users_active_role_idx ON public.admin_users (role) WHERE is_active;

-- Note: "at least one active super_admin" and "no self-edit" are enforced in the
-- backend, inside a transaction, with row locks. A CHECK cannot count rows.

CREATE TRIGGER set_admin_users_updated_at
    BEFORE UPDATE ON public.admin_users
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.admin_users FROM anon, authenticated, service_role;

-- Backend only. No DELETE and no TRUNCATE: accounts are disabled, never removed.
GRANT SELECT, INSERT, UPDATE ON TABLE public.admin_users TO service_role;

-- -----------------------------------------------------------------------------
-- H2. activity_log
-- Append-only audit trail for admin and system actions.
-- Customer actors are added in a later migration, once customers exists.
-- before_data and after_data must never contain raw passport or DOB values.
-- -----------------------------------------------------------------------------

CREATE TABLE public.activity_log (
    id              uuid        NOT NULL DEFAULT gen_random_uuid(),
    occurred_at     timestamptz NOT NULL DEFAULT now(),
    actor_type      varchar(10) NOT NULL,
    actor_admin_id  uuid,
    action          varchar(80) NOT NULL,
    entity_type     varchar(60) NOT NULL,
    entity_id       uuid,
    reason          text,
    before_data     jsonb,
    after_data      jsonb,
    CONSTRAINT activity_log_pkey PRIMARY KEY (id),
    CONSTRAINT activity_log_actor_admin_fkey
        FOREIGN KEY (actor_admin_id) REFERENCES public.admin_users(id) ON DELETE RESTRICT,
    CONSTRAINT activity_log_actor_type_check
        CHECK (actor_type IN ('admin', 'system')),
    CONSTRAINT activity_log_actor_consistency_check
        CHECK ((actor_type = 'admin') = (actor_admin_id IS NOT NULL))
);

CREATE INDEX activity_log_actor_admin_idx ON public.activity_log (actor_admin_id, occurred_at);
CREATE INDEX activity_log_entity_idx      ON public.activity_log (entity_type, entity_id, occurred_at);
CREATE INDEX activity_log_occurred_idx    ON public.activity_log (occurred_at);

-- Append-only enforcement. No updated_at column, by documented exception.
CREATE OR REPLACE FUNCTION public.activity_log_block_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
    RAISE EXCEPTION 'public.activity_log is append-only';
END;
$$;

REVOKE ALL ON FUNCTION public.activity_log_block_change() FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER activity_log_no_update_delete
    BEFORE UPDATE OR DELETE ON public.activity_log
    FOR EACH ROW
    EXECUTE FUNCTION public.activity_log_block_change();

CREATE TRIGGER activity_log_no_truncate
    BEFORE TRUNCATE ON public.activity_log
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.activity_log_block_change();

ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.activity_log FROM anon, authenticated, service_role;

-- Backend only: insert and read. The backend filters reads by role
-- (Super Admin: all rows; other admins: their own rows).
GRANT SELECT, INSERT ON TABLE public.activity_log TO service_role;

COMMIT;

-- -----------------------------------------------------------------------------
-- Verification (read-only; run after applying, not part of the migration)
--
--   -- Expect: postgres owns both tables; RLS enabled.
--   SELECT c.relname, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity
--     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public' AND c.relname IN ('admin_users', 'activity_log');
--
--   -- Expect: no rows for anon or authenticated on either table.
--   SELECT table_name, grantee, privilege_type
--     FROM information_schema.role_table_grants
--    WHERE table_schema = 'public'
--      AND table_name IN ('admin_users', 'activity_log')
--      AND grantee IN ('anon', 'authenticated', 'service_role')
--    ORDER BY table_name, grantee, privilege_type;
--
--   -- Expect: activity_log_no_update_delete and activity_log_no_truncate present.
--   SELECT tgname, tgrelid::regclass FROM pg_trigger
--    WHERE tgname IN ('activity_log_no_update_delete', 'activity_log_no_truncate', 'set_admin_users_updated_at')
--      AND NOT tgisinternal;
-- -----------------------------------------------------------------------------
