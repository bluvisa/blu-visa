-- =============================================================================
-- Migration 011: admin login lockout and inactivity tracking
--
-- STATUS: NOT APPLIED. Written in the repository only. Do not run until it has
--         been reviewed. Run manually in the Supabase SQL Editor as postgres.
--         Do not rerun against the live database once applied.
--
-- Requirement sources:
--   - docs/database/admin-roles-permissions.md Section 6: lock the account for
--     15 minutes after 5 failed login attempts; admin sessions expire after
--     30 minutes of inactivity.
--   - docs/architecture/ADMIN_PANEL_ARCHITECTURE.md Section 5: the failed-login
--     counter and locked_until are stored on admin_users; locked_until is checked
--     before password verification; the counter resets on success and when a
--     lock expires; only known active admins are counted.
--   - Numbering: admin authentication migrations come after 010 (Task 0.8).
--
-- Depends on: 003 (public.set_updated_at), 004 (public.admin_users).
-- Does not change: activity_log, catalog tables, existing grants, or RLS.
--
-- Grants: admin_users already grants SELECT, INSERT, UPDATE to service_role (004).
-- Table-level grants cover the new columns, so no grant change is needed.
-- The two new functions are restricted to service_role (RPC rule, Section 4).
-- =============================================================================

BEGIN;

-- Guard: must run as postgres, the table owner the project policy requires.
DO $$
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Migration 011 must run as postgres (current_user = %)', current_user;
    END IF;
    IF to_regclass('public.admin_users') IS NULL THEN
        RAISE EXCEPTION 'public.admin_users is missing. Apply migration 004 first.';
    END IF;
    IF to_regprocedure('public.set_updated_at()') IS NULL THEN
        RAISE EXCEPTION 'public.set_updated_at() is missing. Apply migration 003 first.';
    END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- A. Lockout and inactivity columns on admin_users
--
-- failed_login_count: consecutive failed password attempts since the last
--                     success or the last lock.
-- locked_until:       no password check is made while this is in the future.
-- last_activity_at:   last authenticated request to the admin panel. Drives the
--                     30-minute inactivity timeout. NULL until the first login.
-- -----------------------------------------------------------------------------

ALTER TABLE public.admin_users
    ADD COLUMN failed_login_count integer     NOT NULL DEFAULT 0,
    ADD COLUMN locked_until       timestamptz,
    ADD COLUMN last_activity_at   timestamptz,
    ADD CONSTRAINT admin_users_failed_login_count_check
        CHECK (failed_login_count >= 0);

-- -----------------------------------------------------------------------------
-- B. admin_record_failed_login
--
-- Called by the backend only after Supabase Auth rejects a password for a known,
-- active admin. Runs under a row lock so concurrent attempts are counted in order.
--
-- Returns the resulting locked_until (NULL when not locked). Returns no rows when
-- the account is unknown or inactive: nothing is counted for those.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_record_failed_login(
    p_admin_id     uuid,
    p_max_attempts integer,
    p_lock_minutes integer
)
RETURNS TABLE (failed_login_count integer, locked_until timestamptz)
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
    v_now          timestamptz := now();
    v_count        integer;
    v_locked_until timestamptz;
BEGIN
    IF p_admin_id IS NULL
       OR p_max_attempts IS NULL
       OR p_lock_minutes IS NULL
       OR p_max_attempts < 1
       OR p_lock_minutes < 1 THEN
        RAISE EXCEPTION 'invalid lockout parameters';
    END IF;

    SELECT au.failed_login_count, au.locked_until
      INTO v_count, v_locked_until
      FROM public.admin_users au
     WHERE au.id = p_admin_id
       AND au.is_active
       FOR UPDATE;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    IF v_locked_until IS NOT NULL AND v_locked_until > v_now THEN
        -- Already locked. Do not extend the lock or count further attempts.
        RETURN QUERY SELECT v_count, v_locked_until;
        RETURN;
    END IF;

    -- No lock, or a lock that has expired: the counter starts again.
    v_count := (CASE WHEN v_locked_until IS NULL THEN v_count ELSE 0 END) + 1;

    IF v_count >= p_max_attempts THEN
        v_locked_until := v_now + make_interval(mins => p_lock_minutes);
        v_count := 0;
    ELSE
        v_locked_until := NULL;
    END IF;

    UPDATE public.admin_users au
       SET failed_login_count = v_count,
           locked_until       = v_locked_until
     WHERE au.id = p_admin_id;

    RETURN QUERY SELECT v_count, v_locked_until;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_failed_login(uuid, integer, integer)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_record_failed_login(uuid, integer, integer)
    TO service_role;

-- -----------------------------------------------------------------------------
-- C. admin_record_successful_login
--
-- Called after Supabase Auth accepts the password and the account is re-checked
-- as active. Clears the failure counter and any expired lock, and starts the
-- inactivity clock. Returns false if no active account matches.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.admin_record_successful_login(p_admin_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
    UPDATE public.admin_users au
       SET failed_login_count = 0,
           locked_until       = NULL,
           last_activity_at   = now()
     WHERE au.id = p_admin_id
       AND au.is_active;

    RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_record_successful_login(uuid)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_record_successful_login(uuid)
    TO service_role;

COMMIT;

-- -----------------------------------------------------------------------------
-- Verification (read-only; run after applying, not part of the migration)
--
--   -- Expect: three new columns on admin_users.
--   SELECT column_name, data_type, is_nullable, column_default
--     FROM information_schema.columns
--    WHERE table_schema = 'public' AND table_name = 'admin_users'
--      AND column_name IN ('failed_login_count', 'locked_until', 'last_activity_at')
--    ORDER BY column_name;
--
--   -- Expect: both functions owned by postgres; EXECUTE only for postgres and service_role.
--   SELECT p.proname, pg_get_userbyid(p.proowner) AS owner, p.proacl
--     FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public'
--      AND p.proname IN ('admin_record_failed_login', 'admin_record_successful_login');
--
--   -- Expect: no rows.
--   SELECT routine_name, grantee, privilege_type
--     FROM information_schema.routine_privileges
--    WHERE routine_schema = 'public'
--      AND routine_name IN ('admin_record_failed_login', 'admin_record_successful_login')
--      AND grantee IN ('anon', 'authenticated', 'PUBLIC');
-- -----------------------------------------------------------------------------
