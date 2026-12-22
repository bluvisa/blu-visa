-- =============================================================================
-- Migration 013: routes, normalized Visa configuration, package validation,
--                central document library, and test Visa cleanup
--
-- STATUS: NOT APPLIED. Prepared in the repository only. Do not run against the
--         live Supabase database until this file has been reviewed and the
--         read-only preflight checks in docs/database/service-management.md
--         have been completed. Run manually in the Supabase SQL Editor as
--         postgres. Do not rerun once applied.
--
-- Depends on:
--   - migration 003: public.set_updated_at()
--   - migration 004: public.admin_users, public.activity_log
--   - migration 005: public.services, public.packages, public.package_items
--   - migration 012: service management tables, helpers, and functions
--                    (Migration 012 is applied and verified live.)
--
-- Summary:
--   A. Remove exactly one test-only Visa service by exact ID and its dependent
--      records. If the exact service is referenced by a package, the migration
--      aborts before any cleanup or trigger-state change; packages and
--      package_items are never modified or deleted. No other service,
--      reference row, admin account, or activity-log row is deleted.
--   B. Add public.routes (nationality + destination pair) and reference it from
--      services and packages. Backfill routes from the remaining real rows.
--   C. Add normalized Visa configuration tables (processing options, entry
--      options, valid combinations, age price rules) with effective and pending
--      counterparts, plus a pending-state marker.
--   D. Add the central document library: document_categories (six seeded
--      categories) and new columns on requirement_document_types.
--   E. Replace/extend RPCs for route-first service management, Visa config
--      draft/apply, Visa price resolution, package validation, and document
--      category/type management.
--   F. Security: RLS on every new table, explicit REVOKE from anon,
--      authenticated, and service_role, then minimal service_role grants. All
--      functions are revoked from PUBLIC, anon, and authenticated and granted
--      only to service_role. Management RPCs re-check the acting admin's role
--      through public.service_assert_manager and log to public.activity_log.
--   G. Function privileges and verification queries.
--
-- Notes:
--   - Legacy services.government_fee_usd_cents / service_fee_usd_cents and the
--     012 Visa travel columns remain in place (expand-and-migrate). They are
--     not used for new Visa configuration.
--   - Digital Arrival Card pricing continues to use public.service_price_rules.
--     Visa pricing uses public.visa_price_rules.
--   - No default Visa processing options, durations, combinations, or prices
--     are created by this migration.
-- =============================================================================

BEGIN;

-- Guard: must run as postgres, and dependencies must exist.
DO $guard$
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Migration 013 must run as postgres (current_user = %)', current_user;
    END IF;
    IF to_regprocedure('public.set_updated_at()') IS NULL THEN
        RAISE EXCEPTION 'public.set_updated_at() is missing. Apply migration 003 first.';
    END IF;
    IF to_regclass('public.admin_users') IS NULL OR to_regclass('public.activity_log') IS NULL THEN
        RAISE EXCEPTION 'admin_users or activity_log is missing. Apply migration 004 first.';
    END IF;
    IF to_regclass('public.services') IS NULL
       OR to_regclass('public.packages') IS NULL
       OR to_regclass('public.package_items') IS NULL THEN
        RAISE EXCEPTION 'services, packages, or package_items is missing. Apply migration 005 first.';
    END IF;
    IF to_regclass('public.service_price_rules') IS NULL
       OR to_regclass('public.service_requirement_versions') IS NULL
       OR to_regclass('public.service_requirements') IS NULL
       OR to_regclass('public.requirement_document_types') IS NULL
       OR to_regprocedure('public.service_assert_manager(uuid)') IS NULL
       OR to_regprocedure('public.service_validate_price_rules(jsonb)') IS NULL THEN
        RAISE EXCEPTION 'Migration 012 objects are missing. Apply migration 012 first.';
    END IF;
END
$guard$;

-- -----------------------------------------------------------------------------
-- A. Remove the test-only Visa service by exact ID
--    Authorized exception to the normal no-physical-delete rule.
--    Only dependent rows for this exact service_id are removed.
-- -----------------------------------------------------------------------------

-- Abort before changing trigger state or deleting anything if the exact test
-- service is referenced by a package. Package rows and package_items are never
-- modified by this migration.
DO $cleanup_guard$
DECLARE
    v_test_service_id uuid := '43af79e5-57d5-4ffb-9358-8edd1b5f91ce'::uuid;
BEGIN
    IF EXISTS (
        SELECT 1
          FROM public.package_items pi
          JOIN public.packages p ON p.id = pi.package_id
         WHERE pi.service_id = v_test_service_id
    ) THEN
        RAISE EXCEPTION 'Migration 013 aborted: test service % is referenced by one or more packages; no cleanup was performed.',
            v_test_service_id
            USING ERRCODE = '23514';
    END IF;
END
$cleanup_guard$;

-- Temporarily disable the 012 immutability guards so applied requirement
-- versions of the test service can be removed. All changes are in this
-- transaction; the guards are re-enabled before COMMIT.
ALTER TABLE public.service_requirement_versions
    DISABLE TRIGGER service_requirement_versions_guard_trg;
ALTER TABLE public.service_requirements
    DISABLE TRIGGER service_requirements_guard_trg;
ALTER TABLE public.requirement_conditions
    DISABLE TRIGGER requirement_conditions_guard_trg;
ALTER TABLE public.requirement_options
    DISABLE TRIGGER requirement_options_guard_trg;

DO $cleanup$
DECLARE
    v_test_service_id uuid := '43af79e5-57d5-4ffb-9358-8edd1b5f91ce'::uuid;
    v_deleted integer := 0;
BEGIN
    -- Remove requirement child rows for this exact service only.
    DELETE FROM public.requirement_options
     WHERE requirement_id IN (
         SELECT r.id
           FROM public.service_requirements r
           JOIN public.service_requirement_versions v ON v.id = r.version_id
          WHERE v.service_id = v_test_service_id
     );

    DELETE FROM public.requirement_conditions
     WHERE requirement_id IN (
         SELECT r.id
           FROM public.service_requirements r
           JOIN public.service_requirement_versions v ON v.id = r.version_id
          WHERE v.service_id = v_test_service_id
     );

    DELETE FROM public.service_requirements
     WHERE version_id IN (
         SELECT v.id
           FROM public.service_requirement_versions v
          WHERE v.service_id = v_test_service_id
     );

    UPDATE public.services
       SET current_requirement_version_id = NULL
     WHERE id = v_test_service_id;

    DELETE FROM public.service_requirement_versions
     WHERE service_id = v_test_service_id;

    DELETE FROM public.service_pending_configs
     WHERE service_id = v_test_service_id;

    DELETE FROM public.service_pending_price_rules
     WHERE service_id = v_test_service_id;

    DELETE FROM public.service_price_rules
     WHERE service_id = v_test_service_id;

    -- No package or package_items row is deleted or modified. The guard above
    -- ensures the service delete cannot leave a package incomplete.
    DELETE FROM public.services
     WHERE id = v_test_service_id;
    GET DIAGNOSTICS v_deleted = ROW_COUNT;

    IF v_deleted > 0 THEN
        INSERT INTO public.activity_log (
            actor_type, actor_admin_id, action, entity_type, entity_id,
            reason, before_data, after_data
        ) VALUES (
            'system', NULL, 'test_service_removed', 'service', v_test_service_id,
            'Migration 013 cleanup of the test-only Visa service',
            jsonb_build_object('service_id', v_test_service_id, 'service_type', 'visa'),
            NULL
        );
    END IF;
END
$cleanup$;

ALTER TABLE public.service_requirement_versions
    ENABLE TRIGGER service_requirement_versions_guard_trg;
ALTER TABLE public.service_requirements
    ENABLE TRIGGER service_requirements_guard_trg;
ALTER TABLE public.requirement_conditions
    ENABLE TRIGGER requirement_conditions_guard_trg;
ALTER TABLE public.requirement_options
    ENABLE TRIGGER requirement_options_guard_trg;

-- -----------------------------------------------------------------------------
-- A1. Requirement immutability and pointer protection (D1 / D1b)
--
-- Applied requirement versions and their definitions are immutable. The
-- 012 guard triggers named below already block UPDATE/DELETE; they are
-- extended here so direct INSERTs into applied versions (or into applied
-- requirement definitions/children) are also rejected for every role except
-- the official apply workflow.
--
-- The official apply workflow (service_apply_requirement_draft_locked) is
-- SECURITY DEFINER and owned by postgres, so current_user is 'postgres' only
-- while that function runs. The trigger functions remain SECURITY INVOKER so
-- current_user reflects the actual calling context; service_role cannot
-- obtain this context through table grants or direct SQL.
-- -----------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.service_requirement_versions_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.status = 'applied' AND current_user <> 'postgres' THEN
            RAISE EXCEPTION 'Applied requirement versions are immutable.' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;
    IF TG_OP = 'DELETE' THEN
        IF OLD.status = 'applied' THEN
            RAISE EXCEPTION 'Applied requirement versions are immutable.' USING ERRCODE = '23514';
        END IF;
        RETURN OLD;
    END IF;
    IF OLD.status = 'applied' THEN
        RAISE EXCEPTION 'Applied requirement versions are immutable.' USING ERRCODE = '23514';
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
        RAISE EXCEPTION 'Requirement version status cannot be changed directly.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS service_requirement_versions_guard_trg ON public.service_requirement_versions;
CREATE TRIGGER service_requirement_versions_guard_trg
    BEFORE INSERT OR UPDATE OR DELETE ON public.service_requirement_versions
    FOR EACH ROW
    EXECUTE FUNCTION public.service_requirement_versions_guard();

CREATE OR REPLACE FUNCTION public.service_requirements_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_old_version uuid;
    v_new_version uuid;
    v_applied boolean;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF current_user <> 'postgres' THEN
            SELECT EXISTS (
                SELECT 1 FROM public.service_requirement_versions v
                 WHERE v.id = NEW.version_id AND v.status = 'applied'
            ) INTO v_applied;
            IF v_applied THEN
                RAISE EXCEPTION 'Applied requirement definitions are immutable.' USING ERRCODE = '23514';
            END IF;
        END IF;
        RETURN NEW;
    END IF;
    v_old_version := OLD.version_id;
    SELECT EXISTS (
        SELECT 1 FROM public.service_requirement_versions v
         WHERE v.id = v_old_version AND v.status = 'applied'
    ) INTO v_applied;
    IF v_applied THEN
        RAISE EXCEPTION 'Applied requirement definitions are immutable.' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.version_id IS DISTINCT FROM OLD.version_id THEN
        v_new_version := NEW.version_id;
        SELECT EXISTS (
            SELECT 1 FROM public.service_requirement_versions v
             WHERE v.id = v_new_version AND v.status = 'applied'
        ) INTO v_applied;
        IF v_applied THEN
            RAISE EXCEPTION 'Applied requirement definitions are immutable.' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$fn$;

DROP TRIGGER IF EXISTS service_requirements_guard_trg ON public.service_requirements;
CREATE TRIGGER service_requirements_guard_trg
    BEFORE INSERT OR UPDATE OR DELETE ON public.service_requirements
    FOR EACH ROW
    EXECUTE FUNCTION public.service_requirements_guard();

CREATE OR REPLACE FUNCTION public.requirement_child_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_old_requirement uuid;
    v_new_requirement uuid;
    v_applied boolean;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF current_user <> 'postgres' THEN
            SELECT EXISTS (
                SELECT 1
                  FROM public.service_requirements r
                  JOIN public.service_requirement_versions v ON v.id = r.version_id
                 WHERE r.id = NEW.requirement_id AND v.status = 'applied'
            ) INTO v_applied;
            IF v_applied THEN
                RAISE EXCEPTION 'Applied requirement definitions are immutable.' USING ERRCODE = '23514';
            END IF;
        END IF;
        RETURN NEW;
    END IF;
    v_old_requirement := OLD.requirement_id;
    SELECT EXISTS (
        SELECT 1
          FROM public.service_requirements r
          JOIN public.service_requirement_versions v ON v.id = r.version_id
         WHERE r.id = v_old_requirement AND v.status = 'applied'
    ) INTO v_applied;
    IF v_applied THEN
        RAISE EXCEPTION 'Applied requirement definitions are immutable.' USING ERRCODE = '23514';
    END IF;
    IF TG_OP = 'UPDATE' AND NEW.requirement_id IS DISTINCT FROM OLD.requirement_id THEN
        v_new_requirement := NEW.requirement_id;
        SELECT EXISTS (
            SELECT 1
              FROM public.service_requirements r
              JOIN public.service_requirement_versions v ON v.id = r.version_id
             WHERE r.id = v_new_requirement AND v.status = 'applied'
        ) INTO v_applied;
        IF v_applied THEN
            RAISE EXCEPTION 'Applied requirement definitions are immutable.' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$fn$;

DROP TRIGGER IF EXISTS requirement_conditions_guard_trg ON public.requirement_conditions;
CREATE TRIGGER requirement_conditions_guard_trg
    BEFORE INSERT OR UPDATE OR DELETE ON public.requirement_conditions
    FOR EACH ROW
    EXECUTE FUNCTION public.requirement_child_guard();

DROP TRIGGER IF EXISTS requirement_options_guard_trg ON public.requirement_options;
CREATE TRIGGER requirement_options_guard_trg
    BEFORE INSERT OR UPDATE OR DELETE ON public.requirement_options
    FOR EACH ROW
    EXECUTE FUNCTION public.requirement_child_guard();

-- Protect services.current_requirement_version_id. Only the official apply
-- workflow (SECURITY DEFINER as postgres) may change it, and any non-null
-- value must be an applied requirement version belonging to the same service.
CREATE OR REPLACE FUNCTION public.services_current_requirement_version_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_status varchar(10);
    v_service_id uuid;
BEGIN
    IF TG_OP = 'UPDATE'
       AND NEW.current_requirement_version_id IS NOT DISTINCT FROM OLD.current_requirement_version_id THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'INSERT' AND NEW.current_requirement_version_id IS NULL THEN
        RETURN NEW;
    END IF;

    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Only the requirement apply workflow can change the current requirement version.'
            USING ERRCODE = '23514';
    END IF;

    IF NEW.current_requirement_version_id IS NULL THEN
        RETURN NEW;
    END IF;

    SELECT v.status, v.service_id
      INTO v_status, v_service_id
      FROM public.service_requirement_versions v
     WHERE v.id = NEW.current_requirement_version_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'The current requirement version does not exist.' USING ERRCODE = '23514';
    END IF;
    IF v_service_id <> NEW.id THEN
        RAISE EXCEPTION 'The current requirement version must belong to the same service.'
            USING ERRCODE = '23514';
    END IF;
    IF v_status <> 'applied' THEN
        RAISE EXCEPTION 'The current requirement version must be an applied version.'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS services_current_requirement_version_guard_trg ON public.services;
CREATE TRIGGER services_current_requirement_version_guard_trg
    BEFORE INSERT OR UPDATE ON public.services
    FOR EACH ROW
    EXECUTE FUNCTION public.services_current_requirement_version_guard();

-- -----------------------------------------------------------------------------
-- B. Routes: one row per nationality + destination country pair
-- -----------------------------------------------------------------------------

CREATE TABLE public.routes (
    id                      uuid        NOT NULL DEFAULT gen_random_uuid(),
    nationality_id          uuid        NOT NULL,
    destination_country_id  uuid        NOT NULL,
    is_active               boolean     NOT NULL DEFAULT true,
    created_at              timestamptz NOT NULL DEFAULT now(),
    updated_at              timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT routes_pkey PRIMARY KEY (id),
    CONSTRAINT routes_nationality_destination_key
        UNIQUE (nationality_id, destination_country_id),
    -- Composite FK target for services and packages.
    CONSTRAINT routes_id_route_key
        UNIQUE (id, nationality_id, destination_country_id),
    CONSTRAINT routes_nationality_id_fkey
        FOREIGN KEY (nationality_id) REFERENCES public.nationalities(id) ON DELETE RESTRICT,
    CONSTRAINT routes_destination_country_id_fkey
        FOREIGN KEY (destination_country_id) REFERENCES public.countries(id) ON DELETE RESTRICT
);

CREATE INDEX routes_destination_country_id_idx ON public.routes (destination_country_id);
CREATE INDEX routes_is_active_idx ON public.routes (is_active);

CREATE TRIGGER set_routes_updated_at
    BEFORE UPDATE ON public.routes
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- Routes are never physically deleted; they are deactivated instead.
CREATE OR REPLACE FUNCTION public.routes_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    RAISE EXCEPTION 'Routes cannot be physically deleted. Deactivate the route instead.'
        USING ERRCODE = '23514';
END;
$fn$;

CREATE TRIGGER routes_guard_trg
    BEFORE DELETE ON public.routes
    FOR EACH ROW
    EXECUTE FUNCTION public.routes_guard();

-- Backfill routes from remaining real services and packages only.
INSERT INTO public.routes (nationality_id, destination_country_id, is_active)
SELECT DISTINCT pair.nationality_id, pair.destination_country_id, true
  FROM (
        SELECT s.nationality_id, s.destination_country_id
          FROM public.services s
        UNION
        SELECT p.nationality_id, p.destination_country_id
          FROM public.packages p
       ) AS pair
ON CONFLICT (nationality_id, destination_country_id) DO NOTHING;

ALTER TABLE public.services
    ADD COLUMN route_id uuid;

ALTER TABLE public.packages
    ADD COLUMN route_id uuid;

UPDATE public.services s
   SET route_id = r.id
  FROM public.routes r
 WHERE r.nationality_id = s.nationality_id
   AND r.destination_country_id = s.destination_country_id;

UPDATE public.packages p
   SET route_id = r.id
  FROM public.routes r
 WHERE r.nationality_id = p.nationality_id
   AND r.destination_country_id = p.destination_country_id;

DO $route_check$
BEGIN
    IF EXISTS (SELECT 1 FROM public.services WHERE route_id IS NULL) THEN
        RAISE EXCEPTION 'Could not backfill route_id for every service.';
    END IF;
    IF EXISTS (SELECT 1 FROM public.packages WHERE route_id IS NULL) THEN
        RAISE EXCEPTION 'Could not backfill route_id for every package.';
    END IF;
END
$route_check$;

ALTER TABLE public.services
    ALTER COLUMN route_id SET NOT NULL,
    ADD CONSTRAINT services_route_id_fkey
        FOREIGN KEY (route_id, nationality_id, destination_country_id)
        REFERENCES public.routes (id, nationality_id, destination_country_id)
        ON DELETE RESTRICT,
    ADD CONSTRAINT services_route_service_type_key
        UNIQUE (route_id, service_type);

ALTER TABLE public.packages
    ALTER COLUMN route_id SET NOT NULL,
    ADD CONSTRAINT packages_route_id_fkey
        FOREIGN KEY (route_id, nationality_id, destination_country_id)
        REFERENCES public.routes (id, nationality_id, destination_country_id)
        ON DELETE RESTRICT;

CREATE INDEX services_route_id_idx ON public.services (route_id);
CREATE INDEX packages_route_id_idx ON public.packages (route_id);

-- -----------------------------------------------------------------------------
-- C. Normalized Visa configuration (effective and pending)
--    A Visa service is a services row with service_type = 'visa'.
--    Effective tables hold the live configuration. For active Visa services,
--    edits are written to the matching *_pending_* tables and only replace the
--    effective rows when service_apply_pending_changes succeeds atomically.
-- -----------------------------------------------------------------------------

-- Required composite FK target so Visa tables can only reference Visa rows.
ALTER TABLE public.services
    ADD CONSTRAINT services_id_service_type_key UNIQUE (id, service_type);

-- C1. Processing options: exactly standard, express, priority.
CREATE TABLE public.visa_processing_options (
    service_id               uuid         NOT NULL,
    service_type             varchar(30)  NOT NULL DEFAULT 'visa',
    processing_level         varchar(20)  NOT NULL,
    is_enabled               boolean      NOT NULL DEFAULT false,
    processing_duration      integer,
    processing_duration_unit varchar(20),
    created_at               timestamptz  NOT NULL DEFAULT now(),
    updated_at               timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT visa_processing_options_pkey PRIMARY KEY (service_id, processing_level),
    CONSTRAINT visa_processing_options_service_fkey
        FOREIGN KEY (service_id, service_type)
        REFERENCES public.services (id, service_type) ON DELETE RESTRICT,
    CONSTRAINT visa_processing_options_service_type_check
        CHECK (service_type = 'visa'),
    CONSTRAINT visa_processing_options_level_check
        CHECK (processing_level IN ('standard', 'express', 'priority')),
    CONSTRAINT visa_processing_options_duration_check
        CHECK (processing_duration IS NULL OR processing_duration > 0),
    CONSTRAINT visa_processing_options_unit_check
        CHECK (processing_duration_unit IS NULL
               OR processing_duration_unit IN ('hours', 'calendar_days', 'business_days')),
    CONSTRAINT visa_processing_options_enabled_shape_check
        CHECK (
            NOT is_enabled
            OR (
                processing_duration IS NOT NULL
                AND processing_duration > 0
                AND processing_duration_unit IS NOT NULL
            )
        )
);

CREATE TABLE public.visa_pending_processing_options (
    service_id               uuid         NOT NULL,
    service_type             varchar(30)  NOT NULL DEFAULT 'visa',
    processing_level         varchar(20)  NOT NULL,
    is_enabled               boolean      NOT NULL DEFAULT false,
    processing_duration      integer,
    processing_duration_unit varchar(20),
    created_at               timestamptz  NOT NULL DEFAULT now(),
    updated_at               timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT visa_pending_processing_options_pkey PRIMARY KEY (service_id, processing_level),
    CONSTRAINT visa_pending_processing_options_service_fkey
        FOREIGN KEY (service_id, service_type)
        REFERENCES public.services (id, service_type) ON DELETE RESTRICT,
    CONSTRAINT visa_pending_processing_options_service_type_check
        CHECK (service_type = 'visa'),
    CONSTRAINT visa_pending_processing_options_level_check
        CHECK (processing_level IN ('standard', 'express', 'priority')),
    CONSTRAINT visa_pending_processing_options_duration_check
        CHECK (processing_duration IS NULL OR processing_duration > 0),
    CONSTRAINT visa_pending_processing_options_unit_check
        CHECK (processing_duration_unit IS NULL
               OR processing_duration_unit IN ('hours', 'calendar_days', 'business_days')),
    CONSTRAINT visa_pending_processing_options_enabled_shape_check
        CHECK (
            NOT is_enabled
            OR (
                processing_duration IS NOT NULL
                AND processing_duration > 0
                AND processing_duration_unit IS NOT NULL
            )
        )
);

-- C2. Entry options: exactly single, double, multiple.
--     Validity and permitted stay depend on entry type, not processing level.
CREATE TABLE public.visa_entry_options (
    service_id            uuid         NOT NULL,
    service_type          varchar(30)  NOT NULL DEFAULT 'visa',
    entry_type            varchar(20)  NOT NULL,
    is_enabled            boolean      NOT NULL DEFAULT false,
    validity_days         integer,
    permitted_stay_days   integer,
    created_at            timestamptz  NOT NULL DEFAULT now(),
    updated_at            timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT visa_entry_options_pkey PRIMARY KEY (service_id, entry_type),
    CONSTRAINT visa_entry_options_service_fkey
        FOREIGN KEY (service_id, service_type)
        REFERENCES public.services (id, service_type) ON DELETE RESTRICT,
    CONSTRAINT visa_entry_options_service_type_check
        CHECK (service_type = 'visa'),
    CONSTRAINT visa_entry_options_entry_type_check
        CHECK (entry_type IN ('single', 'double', 'multiple')),
    CONSTRAINT visa_entry_options_validity_check
        CHECK (validity_days IS NULL OR validity_days > 0),
    CONSTRAINT visa_entry_options_stay_check
        CHECK (permitted_stay_days IS NULL OR permitted_stay_days > 0),
    CONSTRAINT visa_entry_options_enabled_shape_check
        CHECK (
            NOT is_enabled
            OR (
                validity_days IS NOT NULL
                AND validity_days > 0
                AND permitted_stay_days IS NOT NULL
                AND permitted_stay_days > 0
            )
        )
);

CREATE TABLE public.visa_pending_entry_options (
    service_id            uuid         NOT NULL,
    service_type          varchar(30)  NOT NULL DEFAULT 'visa',
    entry_type            varchar(20)  NOT NULL,
    is_enabled            boolean      NOT NULL DEFAULT false,
    validity_days         integer,
    permitted_stay_days   integer,
    created_at            timestamptz  NOT NULL DEFAULT now(),
    updated_at            timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT visa_pending_entry_options_pkey PRIMARY KEY (service_id, entry_type),
    CONSTRAINT visa_pending_entry_options_service_fkey
        FOREIGN KEY (service_id, service_type)
        REFERENCES public.services (id, service_type) ON DELETE RESTRICT,
    CONSTRAINT visa_pending_entry_options_service_type_check
        CHECK (service_type = 'visa'),
    CONSTRAINT visa_pending_entry_options_entry_type_check
        CHECK (entry_type IN ('single', 'double', 'multiple')),
    CONSTRAINT visa_pending_entry_options_validity_check
        CHECK (validity_days IS NULL OR validity_days > 0),
    CONSTRAINT visa_pending_entry_options_stay_check
        CHECK (permitted_stay_days IS NULL OR permitted_stay_days > 0),
    CONSTRAINT visa_pending_entry_options_enabled_shape_check
        CHECK (
            NOT is_enabled
            OR (
                validity_days IS NOT NULL
                AND validity_days > 0
                AND permitted_stay_days IS NOT NULL
                AND permitted_stay_days > 0
            )
        )
);

-- C3. Valid processing level + entry type combinations.
CREATE TABLE public.visa_combinations (
    service_id       uuid         NOT NULL,
    service_type     varchar(30)  NOT NULL DEFAULT 'visa',
    processing_level varchar(20)  NOT NULL,
    entry_type       varchar(20)  NOT NULL,
    is_enabled       boolean      NOT NULL DEFAULT false,
    created_at       timestamptz  NOT NULL DEFAULT now(),
    updated_at       timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT visa_combinations_pkey
        PRIMARY KEY (service_id, processing_level, entry_type),
    CONSTRAINT visa_combinations_service_fkey
        FOREIGN KEY (service_id, service_type)
        REFERENCES public.services (id, service_type) ON DELETE RESTRICT,
    CONSTRAINT visa_combinations_processing_fkey
        FOREIGN KEY (service_id, processing_level)
        REFERENCES public.visa_processing_options (service_id, processing_level)
        ON DELETE RESTRICT,
    CONSTRAINT visa_combinations_entry_fkey
        FOREIGN KEY (service_id, entry_type)
        REFERENCES public.visa_entry_options (service_id, entry_type)
        ON DELETE RESTRICT,
    CONSTRAINT visa_combinations_service_type_check
        CHECK (service_type = 'visa'),
    CONSTRAINT visa_combinations_processing_level_check
        CHECK (processing_level IN ('standard', 'express', 'priority')),
    CONSTRAINT visa_combinations_entry_type_check
        CHECK (entry_type IN ('single', 'double', 'multiple'))
);

CREATE TABLE public.visa_pending_combinations (
    service_id       uuid         NOT NULL,
    service_type     varchar(30)  NOT NULL DEFAULT 'visa',
    processing_level varchar(20)  NOT NULL,
    entry_type       varchar(20)  NOT NULL,
    is_enabled       boolean      NOT NULL DEFAULT false,
    created_at       timestamptz  NOT NULL DEFAULT now(),
    updated_at       timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT visa_pending_combinations_pkey
        PRIMARY KEY (service_id, processing_level, entry_type),
    CONSTRAINT visa_pending_combinations_service_fkey
        FOREIGN KEY (service_id, service_type)
        REFERENCES public.services (id, service_type) ON DELETE RESTRICT,
    CONSTRAINT visa_pending_combinations_processing_fkey
        FOREIGN KEY (service_id, processing_level)
        REFERENCES public.visa_pending_processing_options (service_id, processing_level)
        ON DELETE RESTRICT,
    CONSTRAINT visa_pending_combinations_entry_fkey
        FOREIGN KEY (service_id, entry_type)
        REFERENCES public.visa_pending_entry_options (service_id, entry_type)
        ON DELETE RESTRICT,
    CONSTRAINT visa_pending_combinations_service_type_check
        CHECK (service_type = 'visa'),
    CONSTRAINT visa_pending_combinations_processing_level_check
        CHECK (processing_level IN ('standard', 'express', 'priority')),
    CONSTRAINT visa_pending_combinations_entry_type_check
        CHECK (entry_type IN ('single', 'double', 'multiple'))
);

-- Enforce D2: hitting an enabled combination requires both referenced options
-- to be enabled. Effective and pending tables use the same rule.
CREATE OR REPLACE FUNCTION public.visa_combinations_enabled_options_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_processing_enabled boolean;
    v_entry_enabled boolean;
BEGIN
    IF NOT NEW.is_enabled THEN
        RETURN NEW;
    END IF;

    IF TG_TABLE_NAME = 'visa_combinations' THEN
        SELECT EXISTS (
            SELECT 1
              FROM public.visa_processing_options p
             WHERE p.service_id = NEW.service_id
               AND p.processing_level = NEW.processing_level
               AND p.is_enabled
        ) INTO v_processing_enabled;
        SELECT EXISTS (
            SELECT 1
              FROM public.visa_entry_options e
             WHERE e.service_id = NEW.service_id
               AND e.entry_type = NEW.entry_type
               AND e.is_enabled
        ) INTO v_entry_enabled;
    ELSE
        SELECT EXISTS (
            SELECT 1
              FROM public.visa_pending_processing_options p
             WHERE p.service_id = NEW.service_id
               AND p.processing_level = NEW.processing_level
               AND p.is_enabled
        ) INTO v_processing_enabled;
        SELECT EXISTS (
            SELECT 1
              FROM public.visa_pending_entry_options e
             WHERE e.service_id = NEW.service_id
               AND e.entry_type = NEW.entry_type
               AND e.is_enabled
        ) INTO v_entry_enabled;
    END IF;

    IF NOT COALESCE(v_processing_enabled, false)
       OR NOT COALESCE(v_entry_enabled, false) THEN
        RAISE EXCEPTION 'Enabled Visa combinations must reference enabled processing and entry options.'
            USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$fn$;

CREATE TRIGGER visa_combinations_enabled_options_guard_trg
    BEFORE INSERT OR UPDATE ON public.visa_combinations
    FOR EACH ROW
    EXECUTE FUNCTION public.visa_combinations_enabled_options_guard();

CREATE TRIGGER visa_pending_combinations_enabled_options_guard_trg
    BEFORE INSERT OR UPDATE ON public.visa_pending_combinations
    FOR EACH ROW
    EXECUTE FUNCTION public.visa_combinations_enabled_options_guard();

-- Disabling a processing or entry option while an enabled combination still
-- references it is rejected, so the invariant holds in both directions.
CREATE OR REPLACE FUNCTION public.visa_option_combinations_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_has_enabled_combination boolean := false;
BEGIN
    IF TG_OP <> 'UPDATE' THEN
        RETURN NEW;
    END IF;
    IF NOT (OLD.is_enabled AND NOT NEW.is_enabled) THEN
        RETURN NEW;
    END IF;

    IF TG_TABLE_NAME = 'visa_processing_options' THEN
        SELECT EXISTS (
            SELECT 1
              FROM public.visa_combinations c
             WHERE c.service_id = OLD.service_id
               AND c.processing_level = OLD.processing_level
               AND c.is_enabled
        ) INTO v_has_enabled_combination;
        IF v_has_enabled_combination THEN
            RAISE EXCEPTION 'Disable dependent Visa combinations before disabling this processing level.'
                USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'visa_pending_processing_options' THEN
        SELECT EXISTS (
            SELECT 1
              FROM public.visa_pending_combinations c
             WHERE c.service_id = OLD.service_id
               AND c.processing_level = OLD.processing_level
               AND c.is_enabled
        ) INTO v_has_enabled_combination;
        IF v_has_enabled_combination THEN
            RAISE EXCEPTION 'Disable dependent Visa combinations before disabling this processing level.'
                USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'visa_entry_options' THEN
        SELECT EXISTS (
            SELECT 1
              FROM public.visa_combinations c
             WHERE c.service_id = OLD.service_id
               AND c.entry_type = OLD.entry_type
               AND c.is_enabled
        ) INTO v_has_enabled_combination;
        IF v_has_enabled_combination THEN
            RAISE EXCEPTION 'Disable dependent Visa combinations before disabling this entry type.'
                USING ERRCODE = '23514';
        END IF;
    ELSIF TG_TABLE_NAME = 'visa_pending_entry_options' THEN
        SELECT EXISTS (
            SELECT 1
              FROM public.visa_pending_combinations c
             WHERE c.service_id = OLD.service_id
               AND c.entry_type = OLD.entry_type
               AND c.is_enabled
        ) INTO v_has_enabled_combination;
        IF v_has_enabled_combination THEN
            RAISE EXCEPTION 'Disable dependent Visa combinations before disabling this entry type.'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$fn$;

CREATE TRIGGER visa_processing_options_combinations_guard_trg
    BEFORE UPDATE ON public.visa_processing_options
    FOR EACH ROW
    EXECUTE FUNCTION public.visa_option_combinations_guard();

CREATE TRIGGER visa_pending_processing_options_combinations_guard_trg
    BEFORE UPDATE ON public.visa_pending_processing_options
    FOR EACH ROW
    EXECUTE FUNCTION public.visa_option_combinations_guard();

CREATE TRIGGER visa_entry_options_combinations_guard_trg
    BEFORE UPDATE ON public.visa_entry_options
    FOR EACH ROW
    EXECUTE FUNCTION public.visa_option_combinations_guard();

CREATE TRIGGER visa_pending_entry_options_combinations_guard_trg
    BEFORE UPDATE ON public.visa_pending_entry_options
    FOR EACH ROW
    EXECUTE FUNCTION public.visa_option_combinations_guard();

-- C4. Age-based Visa pricing per valid combination.
CREATE TABLE public.visa_price_rules (
    id                       uuid         NOT NULL DEFAULT gen_random_uuid(),
    service_id               uuid         NOT NULL,
    service_type             varchar(30)  NOT NULL DEFAULT 'visa',
    processing_level         varchar(20)  NOT NULL,
    entry_type               varchar(20)  NOT NULL,
    min_age                  integer      NOT NULL,
    max_age                  integer,
    government_fee_usd_cents integer      NOT NULL,
    service_fee_usd_cents    integer      NOT NULL,
    created_at               timestamptz  NOT NULL DEFAULT now(),
    updated_at               timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT visa_price_rules_pkey PRIMARY KEY (id),
    CONSTRAINT visa_price_rules_service_fkey
        FOREIGN KEY (service_id, service_type)
        REFERENCES public.services (id, service_type) ON DELETE RESTRICT,
    CONSTRAINT visa_price_rules_combination_fkey
        FOREIGN KEY (service_id, processing_level, entry_type)
        REFERENCES public.visa_combinations (service_id, processing_level, entry_type)
        ON DELETE RESTRICT,
    CONSTRAINT visa_price_rules_service_type_check
        CHECK (service_type = 'visa'),
    CONSTRAINT visa_price_rules_processing_level_check
        CHECK (processing_level IN ('standard', 'express', 'priority')),
    CONSTRAINT visa_price_rules_entry_type_check
        CHECK (entry_type IN ('single', 'double', 'multiple')),
    CONSTRAINT visa_price_rules_min_age_check
        CHECK (min_age >= 0 AND min_age <= 150),
    CONSTRAINT visa_price_rules_max_age_check
        CHECK (max_age IS NULL OR (max_age >= min_age AND max_age <= 150)),
    CONSTRAINT visa_price_rules_government_fee_check
        CHECK (government_fee_usd_cents >= 0),
    CONSTRAINT visa_price_rules_service_fee_check
        CHECK (service_fee_usd_cents >= 0)
);

CREATE INDEX visa_price_rules_combination_idx
    ON public.visa_price_rules (service_id, processing_level, entry_type);

CREATE TABLE public.visa_pending_price_rules (
    id                       uuid         NOT NULL DEFAULT gen_random_uuid(),
    service_id               uuid         NOT NULL,
    service_type             varchar(30)  NOT NULL DEFAULT 'visa',
    processing_level         varchar(20)  NOT NULL,
    entry_type               varchar(20)  NOT NULL,
    min_age                  integer      NOT NULL,
    max_age                  integer,
    government_fee_usd_cents integer      NOT NULL,
    service_fee_usd_cents    integer      NOT NULL,
    created_at               timestamptz  NOT NULL DEFAULT now(),
    updated_at               timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT visa_pending_price_rules_pkey PRIMARY KEY (id),
    CONSTRAINT visa_pending_price_rules_service_fkey
        FOREIGN KEY (service_id, service_type)
        REFERENCES public.services (id, service_type) ON DELETE RESTRICT,
    CONSTRAINT visa_pending_price_rules_combination_fkey
        FOREIGN KEY (service_id, processing_level, entry_type)
        REFERENCES public.visa_pending_combinations (service_id, processing_level, entry_type)
        ON DELETE RESTRICT,
    CONSTRAINT visa_pending_price_rules_service_type_check
        CHECK (service_type = 'visa'),
    CONSTRAINT visa_pending_price_rules_processing_level_check
        CHECK (processing_level IN ('standard', 'express', 'priority')),
    CONSTRAINT visa_pending_price_rules_entry_type_check
        CHECK (entry_type IN ('single', 'double', 'multiple')),
    CONSTRAINT visa_pending_price_rules_min_age_check
        CHECK (min_age >= 0 AND min_age <= 150),
    CONSTRAINT visa_pending_price_rules_max_age_check
        CHECK (max_age IS NULL OR (max_age >= min_age AND max_age <= 150)),
    CONSTRAINT visa_pending_price_rules_government_fee_check
        CHECK (government_fee_usd_cents >= 0),
    CONSTRAINT visa_pending_price_rules_service_fee_check
        CHECK (service_fee_usd_cents >= 0)
);

CREATE INDEX visa_pending_price_rules_combination_idx
    ON public.visa_pending_price_rules (service_id, processing_level, entry_type);

-- C5. Pending-state marker. One row means the pending Visa tables were seeded
--     from the effective configuration and represent the full candidate.
CREATE TABLE public.visa_pending_config_state (
    service_id   uuid        NOT NULL,
    service_type varchar(30) NOT NULL DEFAULT 'visa',
    created_at   timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT visa_pending_config_state_pkey PRIMARY KEY (service_id),
    CONSTRAINT visa_pending_config_state_service_fkey
        FOREIGN KEY (service_id, service_type)
        REFERENCES public.services (id, service_type) ON DELETE RESTRICT,
    CONSTRAINT visa_pending_config_state_service_type_check
        CHECK (service_type = 'visa')
);

-- updated_at triggers for all Visa configuration tables.
CREATE TRIGGER set_visa_processing_options_updated_at
    BEFORE UPDATE ON public.visa_processing_options
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_visa_pending_processing_options_updated_at
    BEFORE UPDATE ON public.visa_pending_processing_options
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_visa_entry_options_updated_at
    BEFORE UPDATE ON public.visa_entry_options
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_visa_pending_entry_options_updated_at
    BEFORE UPDATE ON public.visa_pending_entry_options
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_visa_combinations_updated_at
    BEFORE UPDATE ON public.visa_combinations
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_visa_pending_combinations_updated_at
    BEFORE UPDATE ON public.visa_pending_combinations
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_visa_price_rules_updated_at
    BEFORE UPDATE ON public.visa_price_rules
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_visa_pending_price_rules_updated_at
    BEFORE UPDATE ON public.visa_pending_price_rules
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Overlap guards: statement-level AFTER triggers with transition tables.
-- A row-level BEFORE trigger cannot see rows written by the same multi-row
-- statement. The transition table new_rows contains every row inserted or
-- updated by the statement, so the checks below cover both rows within the
-- statement and rows against pre-existing data. Every affected combination
-- row is locked in deterministic order before checking, which serializes
-- concurrent writers for the same Visa combination.
CREATE OR REPLACE FUNCTION public.visa_price_rules_prevent_overlap()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    PERFORM 1
      FROM public.visa_combinations c
     WHERE EXISTS (
         SELECT 1
           FROM new_rows n
          WHERE n.service_id = c.service_id
            AND n.processing_level = c.processing_level
            AND n.entry_type = c.entry_type
     )
     ORDER BY c.service_id, c.processing_level, c.entry_type
     FOR UPDATE;

    IF EXISTS (
        SELECT 1
          FROM new_rows a
          JOIN new_rows b
            ON b.service_id = a.service_id
           AND b.processing_level = a.processing_level
           AND b.entry_type = a.entry_type
           AND b.id <> a.id
           AND a.min_age <= COALESCE(b.max_age, 2147483647)
           AND COALESCE(a.max_age, 2147483647) >= b.min_age
    ) OR EXISTS (
        SELECT 1
          FROM new_rows a
          JOIN public.visa_price_rules r
            ON r.service_id = a.service_id
           AND r.processing_level = a.processing_level
           AND r.entry_type = a.entry_type
           AND r.id <> a.id
           AND NOT EXISTS (
               SELECT 1
                 FROM new_rows same
                WHERE same.id = r.id
           )
           AND a.min_age <= COALESCE(r.max_age, 2147483647)
           AND COALESCE(a.max_age, 2147483647) >= r.min_age
    ) THEN
        RAISE EXCEPTION 'Visa age price rules must not overlap for this combination.'
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$fn$;

CREATE TRIGGER visa_price_rules_prevent_overlap_trg
    AFTER INSERT ON public.visa_price_rules
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.visa_price_rules_prevent_overlap();

CREATE TRIGGER visa_price_rules_prevent_overlap_update_trg
    AFTER UPDATE ON public.visa_price_rules
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.visa_price_rules_prevent_overlap();

CREATE OR REPLACE FUNCTION public.visa_pending_price_rules_prevent_overlap()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    PERFORM 1
      FROM public.visa_pending_combinations c
     WHERE EXISTS (
         SELECT 1
           FROM new_rows n
          WHERE n.service_id = c.service_id
            AND n.processing_level = c.processing_level
            AND n.entry_type = c.entry_type
     )
     ORDER BY c.service_id, c.processing_level, c.entry_type
     FOR UPDATE;

    IF EXISTS (
        SELECT 1
          FROM new_rows a
          JOIN new_rows b
            ON b.service_id = a.service_id
           AND b.processing_level = a.processing_level
           AND b.entry_type = a.entry_type
           AND b.id <> a.id
           AND a.min_age <= COALESCE(b.max_age, 2147483647)
           AND COALESCE(a.max_age, 2147483647) >= b.min_age
    ) OR EXISTS (
        SELECT 1
          FROM new_rows a
          JOIN public.visa_pending_price_rules r
            ON r.service_id = a.service_id
           AND r.processing_level = a.processing_level
           AND r.entry_type = a.entry_type
           AND r.id <> a.id
           AND NOT EXISTS (
               SELECT 1
                 FROM new_rows same
                WHERE same.id = r.id
           )
           AND a.min_age <= COALESCE(r.max_age, 2147483647)
           AND COALESCE(a.max_age, 2147483647) >= r.min_age
    ) THEN
        RAISE EXCEPTION 'Visa age price rules must not overlap for this combination.'
            USING ERRCODE = '23514';
    END IF;
    RETURN NULL;
END;
$fn$;

CREATE TRIGGER visa_pending_price_rules_prevent_overlap_trg
    AFTER INSERT ON public.visa_pending_price_rules
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.visa_pending_price_rules_prevent_overlap();

CREATE TRIGGER visa_pending_price_rules_prevent_overlap_update_trg
    AFTER UPDATE ON public.visa_pending_price_rules
    REFERENCING NEW TABLE AS new_rows
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.visa_pending_price_rules_prevent_overlap();

-- -----------------------------------------------------------------------------
-- D. Central document library
-- -----------------------------------------------------------------------------

CREATE TABLE public.document_categories (
    key        varchar(60)  NOT NULL,
    name_en    varchar(150) NOT NULL,
    name_ar    varchar(150),
    is_active  boolean      NOT NULL DEFAULT true,
    created_at timestamptz  NOT NULL DEFAULT now(),
    updated_at timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT document_categories_pkey PRIMARY KEY (key),
    CONSTRAINT document_categories_key_format_check
        CHECK (key ~ '^[a-z][a-z0-9_]*$'),
    CONSTRAINT document_categories_name_en_check
        CHECK (length(btrim(name_en)) > 0)
);

CREATE TRIGGER set_document_categories_updated_at
    BEFORE UPDATE ON public.document_categories
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

INSERT INTO public.document_categories (key, name_en, name_ar)
VALUES
    ('identity_documents', 'Identity Documents', 'وثائق الهوية'),
    ('travel_documents', 'Travel Documents', 'وثائق السفر'),
    ('financial_documents', 'Financial Documents', 'الوثائق المالية'),
    ('accommodation_documents', 'Accommodation Documents', 'وثائق الإقامة'),
    ('employment_documents', 'Employment Documents', 'وثائق العمل'),
    ('other_documents', 'Other Documents', 'وثائق أخرى');

-- Extend the existing document types table without changing existing keys.
ALTER TABLE public.requirement_document_types
    ADD COLUMN category_key varchar(60),
    ADD COLUMN description_en text,
    ADD COLUMN description_ar text,
    ADD COLUMN icon varchar(100);

UPDATE public.requirement_document_types
   SET category_key = CASE key
       WHEN 'passport' THEN 'identity_documents'
       WHEN 'personal_photograph' THEN 'identity_documents'
       WHEN 'flight_ticket' THEN 'travel_documents'
       WHEN 'hotel_reservation' THEN 'accommodation_documents'
       ELSE 'other_documents'
   END
 WHERE category_key IS NULL;

ALTER TABLE public.requirement_document_types
    ALTER COLUMN category_key SET NOT NULL,
    ADD CONSTRAINT requirement_document_types_category_key_fkey
        FOREIGN KEY (category_key) REFERENCES public.document_categories(key)
        ON DELETE RESTRICT;

CREATE INDEX requirement_document_types_category_idx
    ON public.requirement_document_types (category_key);

-- Document category guard: no physical deletion; deactivation requires no
-- active document types remaining in the category.
CREATE OR REPLACE FUNCTION public.document_categories_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Document categories cannot be physically deleted.'
            USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'UPDATE' AND OLD.is_active AND NOT NEW.is_active THEN
        IF EXISTS (
            SELECT 1
              FROM public.requirement_document_types dt
             WHERE dt.category_key = OLD.key
               AND dt.is_active
        ) THEN
            RAISE EXCEPTION 'Move or deactivate the document types in this category before deactivating it.'
                USING ERRCODE = '23514';
        END IF;
    END IF;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER document_categories_guard_trg
    BEFORE UPDATE OR DELETE ON public.document_categories
    FOR EACH ROW
    EXECUTE FUNCTION public.document_categories_guard();

-- Document type guard: no physical deletion; new types need an active category;
-- deactivation is blocked while referenced by an active service's effective
-- (applied) requirements.
CREATE OR REPLACE FUNCTION public.requirement_document_types_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Document types cannot be physically deleted.'
            USING ERRCODE = '23514';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF NOT EXISTS (
            SELECT 1
              FROM public.document_categories c
             WHERE c.key = NEW.category_key
               AND c.is_active
        ) THEN
            RAISE EXCEPTION 'Inactive document categories cannot be used for new document types.'
                USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' THEN
        IF NEW.category_key IS DISTINCT FROM OLD.category_key THEN
            IF NOT EXISTS (
                SELECT 1
                  FROM public.document_categories c
                 WHERE c.key = NEW.category_key
                   AND c.is_active
            ) THEN
                RAISE EXCEPTION 'Inactive document categories cannot be used for new document types.'
                    USING ERRCODE = '23514';
            END IF;
        END IF;

        IF OLD.is_active AND NOT NEW.is_active THEN
            IF EXISTS (
                SELECT 1
                  FROM public.services s
                  JOIN public.service_requirement_versions v
                    ON v.id = s.current_requirement_version_id
                   AND v.status = 'applied'
                  JOIN public.service_requirements r
                    ON r.version_id = v.id
                 WHERE s.is_active
                   AND r.document_type_key = OLD.key
            ) THEN
                RAISE EXCEPTION 'Document type cannot be deactivated while it is referenced by an active service''s effective requirements.'
                    USING ERRCODE = '23514';
            END IF;
        END IF;

        IF NOT OLD.is_active AND NEW.is_active THEN
            IF NOT EXISTS (
                SELECT 1
                  FROM public.document_categories c
                 WHERE c.key = NEW.category_key
                   AND c.is_active
            ) THEN
                RAISE EXCEPTION 'Reactivate the document category before activating its document types.'
                    USING ERRCODE = '23514';
            END IF;
        END IF;
        RETURN NEW;
    END IF;

    RETURN NEW;
END;
$fn$;

CREATE TRIGGER requirement_document_types_guard_trg
    BEFORE INSERT OR UPDATE OR DELETE ON public.requirement_document_types
    FOR EACH ROW
    EXECUTE FUNCTION public.requirement_document_types_guard();

-- Service requirements guard: inactive document types cannot be selected for
-- new or updated service requirements (draft save or apply).
CREATE OR REPLACE FUNCTION public.service_requirements_document_type_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    IF NEW.category = 'document' AND NEW.document_type_key IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1
              FROM public.requirement_document_types dt
             WHERE dt.key = NEW.document_type_key
               AND dt.is_active
        ) THEN
            RAISE EXCEPTION 'Inactive document types cannot be selected for service requirements.'
                USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$fn$;

CREATE TRIGGER service_requirements_document_type_guard_trg
    BEFORE INSERT OR UPDATE ON public.service_requirements
    FOR EACH ROW
    EXECUTE FUNCTION public.service_requirements_document_type_guard();

-- Apply-time validation is separate from the row trigger because a saved draft
-- can outlive a document type's active status. This check runs before creating
-- a new immutable applied version.
CREATE OR REPLACE FUNCTION public.service_validate_requirement_document_types(
    p_version_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    IF EXISTS (
        SELECT 1
          FROM public.service_requirements r
          LEFT JOIN public.requirement_document_types dt
            ON dt.key = r.document_type_key
         WHERE r.version_id = p_version_id
           AND r.category = 'document'
           AND (
               dt.key IS NULL
               OR NOT dt.is_active
           )
    ) THEN
        RAISE EXCEPTION 'Cannot apply requirement draft: every document requirement must reference an active document type.'
            USING ERRCODE = '23514';
    END IF;
END;
$fn$;

-- Override the 012 apply implementation so stale drafts are validated before
-- any immutable-version rows are inserted. The wrapper and pending-changes RPC
-- both reach this locked implementation in the same transaction.
CREATE OR REPLACE FUNCTION public.service_apply_requirement_draft_locked(
    p_service_id uuid,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_draft_id uuid;
    v_draft_count integer;
    v_current_snapshot jsonb;
    v_draft_snapshot jsonb;
    v_next_version integer;
    v_new_id uuid;
    v_req record;
    v_new_req_id uuid;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;

    SELECT id INTO v_draft_id
      FROM public.service_requirement_versions
     WHERE service_id = p_service_id AND status = 'draft'
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No requirement working copy exists for this service.' USING ERRCODE = 'P0002';
    END IF;

    SELECT count(*) INTO v_draft_count
      FROM public.service_requirements
     WHERE version_id = v_draft_id;
    IF v_draft_count = 0 THEN
        RAISE EXCEPTION 'Add at least one requirement before applying.' USING ERRCODE = '23514';
    END IF;

    PERFORM public.service_validate_requirement_document_types(v_draft_id);

    v_draft_snapshot := public.service_requirement_version_snapshot(v_draft_id);
    IF v_service.current_requirement_version_id IS NOT NULL THEN
        v_current_snapshot := public.service_requirement_version_snapshot(v_service.current_requirement_version_id);
    ELSE
        v_current_snapshot := NULL;
    END IF;

    IF v_current_snapshot IS NOT NULL AND v_current_snapshot = v_draft_snapshot THEN
        RETURN jsonb_build_object('applied', false, 'message', 'No requirement changes to apply.');
    END IF;

    SELECT COALESCE(max(version_number), 0) + 1 INTO v_next_version
      FROM public.service_requirement_versions
     WHERE service_id = p_service_id AND status = 'applied';

    INSERT INTO public.service_requirement_versions (
        service_id, version_number, status, applied_at, applied_by
    ) VALUES (
        p_service_id, v_next_version, 'applied', now(), p_actor_admin_id
    )
    RETURNING id INTO v_new_id;

    FOR v_req IN
        SELECT * FROM public.service_requirements
         WHERE version_id = v_draft_id
         ORDER BY display_order, requirement_key
    LOOP
        INSERT INTO public.service_requirements (
            version_id, requirement_key, category, name_en, name_ar, field_type,
            document_type_key, sharing_scope, allowed_formats, max_file_size_mb,
            max_file_count, display_order
        ) VALUES (
            v_new_id, v_req.requirement_key, v_req.category, v_req.name_en,
            v_req.name_ar, v_req.field_type, v_req.document_type_key,
            v_req.sharing_scope, v_req.allowed_formats, v_req.max_file_size_mb,
            v_req.max_file_count, v_req.display_order
        ) RETURNING id INTO v_new_req_id;

        INSERT INTO public.requirement_conditions (
            requirement_id, condition_type, gender_value, age_value
        )
        SELECT v_new_req_id, condition_type, gender_value, age_value
          FROM public.requirement_conditions
         WHERE requirement_id = v_req.id;

        INSERT INTO public.requirement_options (
            requirement_id, option_key, label_en, label_ar, display_order
        )
        SELECT v_new_req_id, option_key, label_en, label_ar, display_order
          FROM public.requirement_options
         WHERE requirement_id = v_req.id;
    END LOOP;

    UPDATE public.services
       SET current_requirement_version_id = v_new_id
     WHERE id = p_service_id;

    PERFORM public.service_log_activity(
        p_actor_admin_id,
        'service_requirements_applied',
        p_service_id,
        jsonb_build_object('previous_version_number', v_next_version - 1),
        jsonb_build_object('version_number', v_next_version, 'requirement_count', v_draft_count)
    );

    RETURN jsonb_build_object(
        'applied', true,
        'version_number', v_next_version,
        'requirement_count', v_draft_count
    );
END;
$fn$;

-- Verify the official apply workflow runs as the correct SECURITY DEFINER
-- owner. The guard triggers above rely on current_user being 'postgres' only
-- inside this function.
DO $apply_security_check$
DECLARE
    v_owner name;
    v_secdef boolean;
BEGIN
    SELECT pg_get_userbyid(p.proowner), p.prosecdef
      INTO v_owner, v_secdef
      FROM pg_proc p
     WHERE p.oid = 'public.service_apply_requirement_draft_locked(uuid, uuid)'::regprocedure;
    IF v_owner IS DISTINCT FROM 'postgres' OR NOT COALESCE(v_secdef, false) THEN
        RAISE EXCEPTION 'service_apply_requirement_draft_locked must be SECURITY DEFINER owned by postgres (owner=%, security_definer=%).',
            v_owner, v_secdef;
    END IF;
END
$apply_security_check$;

-- -----------------------------------------------------------------------------
-- E. Row Level Security and table grants
-- -----------------------------------------------------------------------------

ALTER TABLE public.routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visa_processing_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visa_pending_processing_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visa_entry_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visa_pending_entry_options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visa_combinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visa_pending_combinations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visa_price_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visa_pending_price_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.visa_pending_config_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.document_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requirement_document_types ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.routes,
    public.visa_processing_options,
    public.visa_pending_processing_options,
    public.visa_entry_options,
    public.visa_pending_entry_options,
    public.visa_combinations,
    public.visa_pending_combinations,
    public.visa_price_rules,
    public.visa_pending_price_rules,
    public.visa_pending_config_state,
    public.document_categories,
    public.requirement_document_types
FROM anon, authenticated, service_role;

-- Routes: create and update only; no physical deletion.
GRANT SELECT, INSERT, UPDATE ON TABLE public.routes TO service_role;

-- Visa configuration tables are managed only through the backend RPCs.
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.visa_processing_options,
    public.visa_pending_processing_options,
    public.visa_entry_options,
    public.visa_pending_entry_options,
    public.visa_combinations,
    public.visa_pending_combinations,
    public.visa_price_rules,
    public.visa_pending_price_rules,
    public.visa_pending_config_state
TO service_role;

-- Document library: add and update only; never delete.
GRANT SELECT, INSERT, UPDATE ON TABLE public.document_categories TO service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.requirement_document_types TO service_role;

-- -----------------------------------------------------------------------------
-- F. Database functions
-- -----------------------------------------------------------------------------

-- Remove obsolete entry points that would bypass the new model.
DROP FUNCTION IF EXISTS public.service_create(uuid, uuid, varchar, varchar, uuid, integer, integer);
DROP FUNCTION IF EXISTS public.service_create_document_type(varchar, varchar, varchar, uuid);
DROP FUNCTION IF EXISTS public.package_min_combined_service_fee(uuid, uuid, jsonb);
DROP FUNCTION IF EXISTS public.visa_prepare_pending(uuid);

-- F1. Generic activity-log helper for routes and document library changes.
CREATE OR REPLACE FUNCTION public.admin_log_activity(
    p_actor_admin_id uuid,
    p_action text,
    p_entity_type text,
    p_entity_id uuid,
    p_before jsonb,
    p_after jsonb
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    INSERT INTO public.activity_log (
        actor_type, actor_admin_id, action, entity_type, entity_id,
        before_data, after_data
    ) VALUES (
        'admin', p_actor_admin_id, p_action, p_entity_type, p_entity_id,
        p_before, p_after
    );
END;
$fn$;

-- F2. Route RPCs.
CREATE OR REPLACE FUNCTION public.route_create(
    p_nationality_id uuid,
    p_destination_country_id uuid,
    p_actor_admin_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_id uuid;
    v_nat_active boolean;
    v_dest_active boolean;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    IF p_nationality_id IS NULL OR p_destination_country_id IS NULL THEN
        RAISE EXCEPTION 'Select a nationality and destination country.' USING ERRCODE = '22023';
    END IF;

    SELECT is_active INTO v_nat_active
      FROM public.nationalities WHERE id = p_nationality_id;
    IF v_nat_active IS NULL OR NOT v_nat_active THEN
        RAISE EXCEPTION 'Select an active nationality.' USING ERRCODE = '22023';
    END IF;

    SELECT is_active INTO v_dest_active
      FROM public.countries WHERE id = p_destination_country_id;
    IF v_dest_active IS NULL OR NOT v_dest_active THEN
        RAISE EXCEPTION 'Select an active destination country.' USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.routes r
         WHERE r.nationality_id = p_nationality_id
           AND r.destination_country_id = p_destination_country_id
    ) THEN
        RAISE EXCEPTION 'A route already exists for this nationality and destination.'
            USING ERRCODE = '23505';
    END IF;

    INSERT INTO public.routes (nationality_id, destination_country_id, is_active)
    VALUES (p_nationality_id, p_destination_country_id, true)
    RETURNING id INTO v_id;

    PERFORM public.admin_log_activity(
        p_actor_admin_id, 'route_created', 'route', v_id, NULL,
        jsonb_build_object(
            'nationality_id', p_nationality_id,
            'destination_country_id', p_destination_country_id,
            'is_active', true
        )
    );

    RETURN v_id;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.route_set_active(
    p_route_id uuid,
    p_is_active boolean,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_route public.routes%ROWTYPE;
    v_before jsonb;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);
    IF p_is_active IS NULL THEN
        RAISE EXCEPTION 'Invalid route status.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_route FROM public.routes WHERE id = p_route_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Route not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_route.is_active = p_is_active THEN
        RETURN jsonb_build_object(
            'changed', false,
            'message', CASE WHEN p_is_active THEN 'Route is already active.' ELSE 'Route is already inactive.' END
        );
    END IF;

    v_before := jsonb_build_object('is_active', v_route.is_active);
    UPDATE public.routes SET is_active = p_is_active WHERE id = p_route_id;

    PERFORM public.admin_log_activity(
        p_actor_admin_id,
        CASE WHEN p_is_active THEN 'route_activated' ELSE 'route_deactivated' END,
        'route', p_route_id, v_before, jsonb_build_object('is_active', p_is_active)
    );

    RETURN jsonb_build_object(
        'changed', true,
        'message', CASE WHEN p_is_active THEN 'Route activated.' ELSE 'Route deactivated.' END
    );
END;
$fn$;

-- F3. Seed pending Visa configuration from effective configuration once.
-- Manager authorization, service existence/type, active-service validation,
-- and row locking happen before any pending-state mutation.
CREATE OR REPLACE FUNCTION public.visa_prepare_pending(
    p_service_id uuid,
    p_actor_admin_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    SELECT * INTO v_service
      FROM public.services
     WHERE id = p_service_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_service.service_type <> 'visa' THEN
        RAISE EXCEPTION 'Visa pending configuration applies only to Visa services.'
            USING ERRCODE = '23514';
    END IF;
    IF NOT v_service.is_active THEN
        RAISE EXCEPTION 'Only active services use pending changes. Discard residual pending rows for an inactive service first.'
            USING ERRCODE = '23514';
    END IF;

    PERFORM 1
      FROM public.visa_pending_config_state
     WHERE service_id = p_service_id
     FOR UPDATE;
    IF FOUND THEN
        RETURN;
    END IF;

    -- Clear any stale pending rows before seeding from the effective rows.
    DELETE FROM public.visa_pending_price_rules WHERE service_id = p_service_id;
    DELETE FROM public.visa_pending_combinations WHERE service_id = p_service_id;
    DELETE FROM public.visa_pending_entry_options WHERE service_id = p_service_id;
    DELETE FROM public.visa_pending_processing_options WHERE service_id = p_service_id;

    INSERT INTO public.visa_pending_processing_options (
        service_id, service_type, processing_level, is_enabled,
        processing_duration, processing_duration_unit
    )
    SELECT service_id, service_type, processing_level, is_enabled,
           processing_duration, processing_duration_unit
      FROM public.visa_processing_options
     WHERE service_id = p_service_id;

    INSERT INTO public.visa_pending_entry_options (
        service_id, service_type, entry_type, is_enabled,
        validity_days, permitted_stay_days
    )
    SELECT service_id, service_type, entry_type, is_enabled,
           validity_days, permitted_stay_days
      FROM public.visa_entry_options
     WHERE service_id = p_service_id;

    INSERT INTO public.visa_pending_combinations (
        service_id, service_type, processing_level, entry_type, is_enabled
    )
    SELECT service_id, service_type, processing_level, entry_type, is_enabled
      FROM public.visa_combinations
     WHERE service_id = p_service_id;

    INSERT INTO public.visa_pending_price_rules (
        service_id, service_type, processing_level, entry_type,
        min_age, max_age, government_fee_usd_cents, service_fee_usd_cents
    )
    SELECT service_id, service_type, processing_level, entry_type,
           min_age, max_age, government_fee_usd_cents, service_fee_usd_cents
      FROM public.visa_price_rules
     WHERE service_id = p_service_id;

    INSERT INTO public.visa_pending_config_state (service_id, service_type)
    VALUES (p_service_id, 'visa');
END;
$fn$;

-- F3b. Safe recovery path for residual pending rows on an inactive service.
-- Removes pending rows for this exact service only; effective configuration
-- and the services row are not modified.
CREATE OR REPLACE FUNCTION public.service_discard_inactive_pending_changes(
    p_service_id uuid,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_visa_price_count integer := 0;
    v_visa_combination_count integer := 0;
    v_visa_entry_count integer := 0;
    v_visa_processing_count integer := 0;
    v_visa_state_count integer := 0;
    v_dac_rule_count integer := 0;
    v_config_count integer := 0;
    v_total_count integer := 0;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    SELECT * INTO v_service
      FROM public.services
     WHERE id = p_service_id
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_service.is_active THEN
        RAISE EXCEPTION 'Pending changes can only be discarded for an inactive service.'
            USING ERRCODE = '23514';
    END IF;

    DELETE FROM public.visa_pending_price_rules
     WHERE service_id = p_service_id;
    GET DIAGNOSTICS v_visa_price_count = ROW_COUNT;

    DELETE FROM public.visa_pending_combinations
     WHERE service_id = p_service_id;
    GET DIAGNOSTICS v_visa_combination_count = ROW_COUNT;

    DELETE FROM public.visa_pending_entry_options
     WHERE service_id = p_service_id;
    GET DIAGNOSTICS v_visa_entry_count = ROW_COUNT;

    DELETE FROM public.visa_pending_processing_options
     WHERE service_id = p_service_id;
    GET DIAGNOSTICS v_visa_processing_count = ROW_COUNT;

    DELETE FROM public.visa_pending_config_state
     WHERE service_id = p_service_id;
    GET DIAGNOSTICS v_visa_state_count = ROW_COUNT;

    DELETE FROM public.service_pending_price_rules
     WHERE service_id = p_service_id;
    GET DIAGNOSTICS v_dac_rule_count = ROW_COUNT;

    DELETE FROM public.service_pending_configs
     WHERE service_id = p_service_id;
    GET DIAGNOSTICS v_config_count = ROW_COUNT;

    v_total_count := v_visa_price_count + v_visa_combination_count
                   + v_visa_entry_count + v_visa_processing_count
                   + v_visa_state_count + v_dac_rule_count + v_config_count;

    IF v_total_count > 0 THEN
        PERFORM public.service_log_activity(
            p_actor_admin_id,
            'service_inactive_pending_discarded',
            p_service_id,
            NULL,
            jsonb_build_object(
                'visa_price_rules', v_visa_price_count,
                'visa_combinations', v_visa_combination_count,
                'visa_entry_options', v_visa_entry_count,
                'visa_processing_options', v_visa_processing_count,
                'visa_pending_state', v_visa_state_count,
                'pending_price_rules', v_dac_rule_count,
                'pending_config', v_config_count,
                'total_rows', v_total_count
            )
        );
    END IF;

    RETURN jsonb_build_object(
        'discarded', v_total_count > 0,
        'discarded_rows', v_total_count
    );
END;
$fn$;

-- F4. Validate a complete Visa configuration (effective or pending).
CREATE OR REPLACE FUNCTION public.visa_validate_configuration(
    p_service_id uuid,
    p_use_pending boolean
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_prefix text := CASE WHEN p_use_pending THEN 'pending_' ELSE '' END;
    v_service_type varchar;
    v_count integer;
    v_combo record;
    v_rules jsonb;
BEGIN
    SELECT service_type INTO v_service_type
      FROM public.services WHERE id = p_service_id;
    IF v_service_type IS NULL THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_service_type <> 'visa' THEN
        RAISE EXCEPTION 'Visa configuration applies only to Visa services.' USING ERRCODE = '23514';
    END IF;

    EXECUTE format($sql$
        SELECT count(*)
          FROM public.visa_%sprocessing_options
         WHERE service_id = $1
           AND is_enabled
    $sql$, v_prefix) INTO v_count USING p_service_id;
    IF v_count = 0 THEN
        RAISE EXCEPTION 'Enable at least one processing level before activating or applying changes.'
            USING ERRCODE = '23514';
    END IF;

    EXECUTE format($sql$
        SELECT count(*)
          FROM public.visa_%sentry_options
         WHERE service_id = $1
           AND is_enabled
    $sql$, v_prefix) INTO v_count USING p_service_id;
    IF v_count = 0 THEN
        RAISE EXCEPTION 'Enable at least one entry type before activating or applying changes.'
            USING ERRCODE = '23514';
    END IF;

    EXECUTE format($sql$
        SELECT count(*)
          FROM public.visa_%scombinations c
          LEFT JOIN public.visa_%sprocessing_options p
            ON p.service_id = c.service_id
           AND p.processing_level = c.processing_level
          LEFT JOIN public.visa_%sentry_options e
            ON e.service_id = c.service_id
           AND e.entry_type = c.entry_type
         WHERE c.service_id = $1
           AND c.is_enabled
           AND (
               p.service_id IS NULL
               OR NOT p.is_enabled
               OR e.service_id IS NULL
               OR NOT e.is_enabled
           )
    $sql$, v_prefix, v_prefix, v_prefix) INTO v_count USING p_service_id;
    IF v_count > 0 THEN
        RAISE EXCEPTION 'Enabled Visa combinations must reference enabled processing and entry options.'
            USING ERRCODE = '23514';
    END IF;

    EXECUTE format($sql$
        SELECT count(*)
          FROM public.visa_%scombinations c
          JOIN public.visa_%sprocessing_options p
            ON p.service_id = c.service_id
           AND p.processing_level = c.processing_level
          JOIN public.visa_%sentry_options e
            ON e.service_id = c.service_id
           AND e.entry_type = c.entry_type
         WHERE c.service_id = $1
           AND c.is_enabled
           AND p.is_enabled
           AND e.is_enabled
    $sql$, v_prefix, v_prefix, v_prefix) INTO v_count USING p_service_id;
    IF v_count = 0 THEN
        RAISE EXCEPTION 'Enable at least one valid processing and entry combination before activating or applying changes.'
            USING ERRCODE = '23514';
    END IF;

    FOR v_combo IN EXECUTE format($sql$
        SELECT c.processing_level, c.entry_type
          FROM public.visa_%scombinations c
          JOIN public.visa_%sprocessing_options p
            ON p.service_id = c.service_id
           AND p.processing_level = c.processing_level
          JOIN public.visa_%sentry_options e
            ON e.service_id = c.service_id
           AND e.entry_type = c.entry_type
         WHERE c.service_id = $1
           AND c.is_enabled
           AND p.is_enabled
           AND e.is_enabled
         ORDER BY c.processing_level, c.entry_type
    $sql$, v_prefix, v_prefix, v_prefix) USING p_service_id
    LOOP
        EXECUTE format($sql$
            SELECT COALESCE(
                jsonb_agg(
                    jsonb_build_object(
                        'min_age', r.min_age,
                        'max_age', r.max_age,
                        'government_fee_usd_cents', r.government_fee_usd_cents,
                        'service_fee_usd_cents', r.service_fee_usd_cents
                    )
                    ORDER BY r.min_age
                ),
                '[]'::jsonb
            )
              FROM public.visa_%sprice_rules r
             WHERE r.service_id = $1
               AND r.processing_level = $2
               AND r.entry_type = $3
        $sql$, v_prefix) INTO v_rules
        USING p_service_id, v_combo.processing_level, v_combo.entry_type;

        IF v_rules IS NULL OR jsonb_array_length(v_rules) = 0 THEN
            RAISE EXCEPTION 'Add complete age pricing for % / % before activating or applying changes.',
                v_combo.processing_level, v_combo.entry_type
                USING ERRCODE = '23514';
        END IF;
        PERFORM public.service_validate_price_rules(v_rules);
    END LOOP;
END;
$fn$;

-- F5. Minimum combined Blu Visa service fee for two complete age-rule sets.
-- Evaluates the piecewise intervals using both min_age boundaries and
-- max_age + 1 boundaries, so gaps and unbounded rules are handled correctly.
CREATE OR REPLACE FUNCTION public.price_rules_min_combined_service_fee(
    p_left_rules jsonb,
    p_right_rules jsonb
)
RETURNS bigint
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_boundaries integer[] := ARRAY[0];
    v_unique integer[];
    v_boundary integer;
    v_left_fee integer;
    v_right_fee integer;
    v_sum bigint;
    v_min bigint;
    v_elem jsonb;
BEGIN
    PERFORM public.service_validate_price_rules(p_left_rules);
    PERFORM public.service_validate_price_rules(p_right_rules);

    FOR v_elem IN SELECT value FROM jsonb_array_elements(p_left_rules) LOOP
        v_boundaries := v_boundaries || (v_elem->>'min_age')::integer;
        IF v_elem ? 'max_age' AND jsonb_typeof(v_elem->'max_age') <> 'null' THEN
            v_boundaries := v_boundaries || ((v_elem->>'max_age')::integer + 1);
        END IF;
    END LOOP;

    FOR v_elem IN SELECT value FROM jsonb_array_elements(p_right_rules) LOOP
        v_boundaries := v_boundaries || (v_elem->>'min_age')::integer;
        IF v_elem ? 'max_age' AND jsonb_typeof(v_elem->'max_age') <> 'null' THEN
            v_boundaries := v_boundaries || ((v_elem->>'max_age')::integer + 1);
        END IF;
    END LOOP;

    SELECT array_agg(DISTINCT b ORDER BY b)
      INTO v_unique
      FROM unnest(v_boundaries) AS b;

    v_min := NULL;
    FOREACH v_boundary IN ARRAY v_unique LOOP
        SELECT (elem->>'service_fee_usd_cents')::integer
          INTO v_left_fee
          FROM jsonb_array_elements(p_left_rules) elem
         WHERE (elem->>'min_age')::integer <= v_boundary
           AND (
               NOT (elem ? 'max_age')
               OR jsonb_typeof(elem->'max_age') = 'null'
               OR (elem->>'max_age')::integer >= v_boundary
           )
         LIMIT 1;

        SELECT (elem->>'service_fee_usd_cents')::integer
          INTO v_right_fee
          FROM jsonb_array_elements(p_right_rules) elem
         WHERE (elem->>'min_age')::integer <= v_boundary
           AND (
               NOT (elem ? 'max_age')
               OR jsonb_typeof(elem->'max_age') = 'null'
               OR (elem->>'max_age')::integer >= v_boundary
           )
         LIMIT 1;

        IF v_left_fee IS NULL OR v_right_fee IS NULL THEN
            RAISE EXCEPTION 'Age pricing does not cover age %.', v_boundary
                USING ERRCODE = '23514';
        END IF;

        v_sum := v_left_fee::bigint + v_right_fee::bigint;
        IF v_min IS NULL OR v_sum < v_min THEN
            v_min := v_sum;
        END IF;
    END LOOP;

    IF v_min IS NULL THEN
        RAISE EXCEPTION 'Age pricing could not be evaluated.' USING ERRCODE = '23514';
    END IF;
    RETURN v_min;
END;
$fn$;

-- F6. Minimum combined service fee for a package across every purchasable Visa
-- combination and every supported age. p_visa_use_pending selects pending Visa
-- tables; p_dac_override_rules replaces effective DAC rules when checking a
-- proposed DAC price change.
CREATE OR REPLACE FUNCTION public.package_min_combined_service_fee(
    p_package_id uuid,
    p_visa_use_pending boolean,
    p_dac_service_id uuid,
    p_dac_override_rules jsonb
)
RETURNS bigint
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_prefix text := CASE WHEN p_visa_use_pending THEN 'pending_' ELSE '' END;
    v_package public.packages%ROWTYPE;
    v_visa_count integer;
    v_dac_count integer;
    v_total_count integer;
    v_visa_service_id uuid;
    v_dac_service_id uuid;
    v_dac_rules jsonb;
    v_visa_rules jsonb;
    v_combo record;
    v_combo_count integer := 0;
    v_combo_min bigint;
    v_min bigint;
BEGIN
    SELECT * INTO v_package FROM public.packages WHERE id = p_package_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Package not found.' USING ERRCODE = 'P0002';
    END IF;

    SELECT
        count(*) FILTER (WHERE s.service_type = 'visa'),
        count(*) FILTER (WHERE s.service_type = 'digital_arrival_card'),
        count(*)
      INTO v_visa_count, v_dac_count, v_total_count
      FROM public.package_items pi
      JOIN public.services s ON s.id = pi.service_id
     WHERE pi.package_id = p_package_id;

    IF v_total_count <> 2 OR v_visa_count <> 1 OR v_dac_count <> 1 THEN
        RAISE EXCEPTION 'A package must contain exactly one Visa service and one Digital Arrival Card service.'
            USING ERRCODE = '23514';
    END IF;

    SELECT s.id INTO v_visa_service_id
      FROM public.package_items pi
      JOIN public.services s ON s.id = pi.service_id
     WHERE pi.package_id = p_package_id
       AND s.service_type = 'visa';

    SELECT s.id INTO v_dac_service_id
      FROM public.package_items pi
      JOIN public.services s ON s.id = pi.service_id
     WHERE pi.package_id = p_package_id
       AND s.service_type = 'digital_arrival_card';

    IF p_dac_service_id IS NOT NULL AND p_dac_service_id <> v_dac_service_id THEN
        RAISE EXCEPTION 'The Digital Arrival Card service is not part of this package.'
            USING ERRCODE = '23514';
    END IF;

    IF p_dac_override_rules IS NOT NULL THEN
        v_dac_rules := p_dac_override_rules;
    ELSE
        SELECT COALESCE(
            jsonb_agg(
                jsonb_build_object(
                    'min_age', r.min_age,
                    'max_age', r.max_age,
                    'government_fee_usd_cents', r.government_fee_usd_cents,
                    'service_fee_usd_cents', r.service_fee_usd_cents
                )
                ORDER BY r.min_age
            ),
            '[]'::jsonb
        )
          INTO v_dac_rules
          FROM public.service_price_rules r
         WHERE r.service_id = v_dac_service_id;
    END IF;
    PERFORM public.service_validate_price_rules(v_dac_rules);

    FOR v_combo IN EXECUTE format($sql$
        SELECT c.processing_level, c.entry_type
          FROM public.visa_%scombinations c
          JOIN public.visa_%sprocessing_options p
            ON p.service_id = c.service_id
           AND p.processing_level = c.processing_level
          JOIN public.visa_%sentry_options e
            ON e.service_id = c.service_id
           AND e.entry_type = c.entry_type
         WHERE c.service_id = $1
           AND c.is_enabled
           AND p.is_enabled
           AND e.is_enabled
         ORDER BY c.processing_level, c.entry_type
    $sql$, v_prefix, v_prefix, v_prefix) USING v_visa_service_id
    LOOP
        v_combo_count := v_combo_count + 1;

        EXECUTE format($sql$
            SELECT COALESCE(
                jsonb_agg(
                    jsonb_build_object(
                        'min_age', r.min_age,
                        'max_age', r.max_age,
                        'government_fee_usd_cents', r.government_fee_usd_cents,
                        'service_fee_usd_cents', r.service_fee_usd_cents
                    )
                    ORDER BY r.min_age
                ),
                '[]'::jsonb
            )
              FROM public.visa_%sprice_rules r
             WHERE r.service_id = $1
               AND r.processing_level = $2
               AND r.entry_type = $3
        $sql$, v_prefix) INTO v_visa_rules
        USING v_visa_service_id, v_combo.processing_level, v_combo.entry_type;

        v_combo_min := public.price_rules_min_combined_service_fee(v_visa_rules, v_dac_rules);
        IF v_min IS NULL OR v_combo_min < v_min THEN
            v_min := v_combo_min;
        END IF;
    END LOOP;

    IF v_combo_count = 0 THEN
        RAISE EXCEPTION 'The Visa service has no purchasable combination.'
            USING ERRCODE = '23514';
    END IF;

    RETURN v_min;
END;
$fn$;

-- F7. Active-package fee checks, split by pricing model.
CREATE OR REPLACE FUNCTION public.visa_check_active_packages(
    p_visa_service_id uuid,
    p_use_pending boolean
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_pkg record;
    v_min bigint;
BEGIN
    FOR v_pkg IN
        SELECT p.id, p.name_en, p.service_fee_usd_cents
          FROM public.packages p
          JOIN public.package_items pi ON pi.package_id = p.id
         WHERE pi.service_id = p_visa_service_id
           AND p.is_active
         ORDER BY p.id
         FOR UPDATE OF p
    LOOP
        v_min := public.package_min_combined_service_fee(
            v_pkg.id, p_use_pending, NULL, NULL
        );
        IF v_min IS NOT NULL AND v_pkg.service_fee_usd_cents::bigint > v_min THEN
            RAISE EXCEPTION 'Cannot change the Visa pricing because active package "%" would exceed the combined service fees of its services. Lower the package fee first.',
                v_pkg.name_en USING ERRCODE = '23514';
        END IF;
    END LOOP;
END;
$fn$;

CREATE OR REPLACE FUNCTION public.service_check_active_packages(
    p_service_id uuid,
    p_override_rules jsonb
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service_type varchar;
    v_pkg record;
    v_min bigint;
BEGIN
    SELECT service_type INTO v_service_type
      FROM public.services WHERE id = p_service_id;
    IF v_service_type IS NULL THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_service_type <> 'digital_arrival_card' THEN
        RAISE EXCEPTION 'service_check_active_packages applies only to Digital Arrival Card services.'
            USING ERRCODE = '23514';
    END IF;

    FOR v_pkg IN
        SELECT p.id, p.name_en, p.service_fee_usd_cents
          FROM public.packages p
          JOIN public.package_items pi ON pi.package_id = p.id
         WHERE pi.service_id = p_service_id
           AND p.is_active
         ORDER BY p.id
         FOR UPDATE OF p
    LOOP
        v_min := public.package_min_combined_service_fee(
            v_pkg.id, false, p_service_id, p_override_rules
        );
        IF v_min IS NOT NULL AND v_pkg.service_fee_usd_cents::bigint > v_min THEN
            RAISE EXCEPTION 'Cannot change the Digital Arrival Card service fee because active package "%" would exceed the combined service fees of its services. Lower the package fee first.',
                v_pkg.name_en USING ERRCODE = '23514';
        END IF;
    END LOOP;
END;
$fn$;

-- F8. Create a service within an existing route (route-first canonical flow).
CREATE OR REPLACE FUNCTION public.service_create(
    p_route_id uuid,
    p_service_type varchar,
    p_title_en varchar,
    p_actor_admin_id uuid,
    p_initial_government_fee_usd_cents integer DEFAULT NULL,
    p_initial_service_fee_usd_cents integer DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_id uuid;
    v_title text := btrim(COALESCE(p_title_en, ''));
    v_route public.routes%ROWTYPE;
    v_nat_active boolean;
    v_dest_active boolean;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    IF p_route_id IS NULL THEN
        RAISE EXCEPTION 'Select a route before creating a service.' USING ERRCODE = '22023';
    END IF;
    IF v_title = '' OR length(v_title) > 200 THEN
        RAISE EXCEPTION 'Enter a service title.' USING ERRCODE = '22023';
    END IF;
    IF p_service_type NOT IN ('visa', 'digital_arrival_card') THEN
        RAISE EXCEPTION 'Select a valid service type.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_route
      FROM public.routes
     WHERE id = p_route_id
     FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Route not found. Create the route before creating a service.'
            USING ERRCODE = 'P0002';
    END IF;
    IF NOT v_route.is_active THEN
        RAISE EXCEPTION 'Route is inactive. Activate the route before creating a service.'
            USING ERRCODE = '23514';
    END IF;

    SELECT is_active INTO v_nat_active
      FROM public.nationalities WHERE id = v_route.nationality_id;
    IF v_nat_active IS NULL OR NOT v_nat_active THEN
        RAISE EXCEPTION 'Select an active nationality.' USING ERRCODE = '22023';
    END IF;

    SELECT is_active INTO v_dest_active
      FROM public.countries WHERE id = v_route.destination_country_id;
    IF v_dest_active IS NULL OR NOT v_dest_active THEN
        RAISE EXCEPTION 'Select an active destination country.' USING ERRCODE = '22023';
    END IF;

    IF (p_initial_government_fee_usd_cents IS NULL) <> (p_initial_service_fee_usd_cents IS NULL) THEN
        RAISE EXCEPTION 'Both initial fees must be provided together.' USING ERRCODE = '22023';
    END IF;
    IF p_service_type = 'visa' AND p_initial_government_fee_usd_cents IS NOT NULL THEN
        RAISE EXCEPTION 'Visa pricing is configured per processing and entry combination; initial flat fees are not allowed for Visa services.'
            USING ERRCODE = '23514';
    END IF;
    IF p_initial_government_fee_usd_cents IS NOT NULL
       AND (p_initial_government_fee_usd_cents < 0 OR p_initial_service_fee_usd_cents < 0) THEN
        RAISE EXCEPTION 'Enter a valid non-negative USD amount.' USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.services (
        route_id, nationality_id, destination_country_id, service_type,
        title_en, government_fee_usd_cents, service_fee_usd_cents, is_active
    ) VALUES (
        p_route_id, v_route.nationality_id, v_route.destination_country_id,
        p_service_type, v_title,
        COALESCE(p_initial_government_fee_usd_cents, 0),
        COALESCE(p_initial_service_fee_usd_cents, 0),
        false
    )
    RETURNING id INTO v_id;

    INSERT INTO public.service_requirement_versions (service_id, status)
    VALUES (v_id, 'draft');

    -- Optional initial flat price is supported only for Digital Arrival Card.
    IF p_initial_government_fee_usd_cents IS NOT NULL THEN
        INSERT INTO public.service_price_rules (
            service_id, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents
        ) VALUES (
            v_id, 0, NULL,
            p_initial_government_fee_usd_cents,
            p_initial_service_fee_usd_cents
        );
    END IF;

    PERFORM public.service_log_activity(
        p_actor_admin_id,
        'service_created',
        v_id,
        NULL,
        jsonb_build_object(
            'route_id', p_route_id,
            'nationality_id', v_route.nationality_id,
            'destination_country_id', v_route.destination_country_id,
            'service_type', p_service_type,
            'title_en', v_title,
            'is_active', false
        )
    );

    RETURN v_id;
END;
$fn$;

-- F9. Save General configuration (and DAC processing time).
-- Visa processing times, validity, stay, and entry type are rejected here and
-- managed through the Visa option/combination RPCs below.
CREATE OR REPLACE FUNCTION public.service_save_config(
    p_service_id uuid,
    p_patch jsonb,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_pending public.service_pending_configs%ROWTYPE;
    v_before jsonb;
    v_after jsonb;
    v_title text;
    v_mode text;
    v_key text;
    v_allowed text[] := ARRAY[
        'title_en', 'title_ar', 'description_en', 'description_ar',
        'processing_time_min_days', 'processing_time_max_days', 'processing_time_unit',
        'visa_validity_days', 'permitted_stay_days', 'entry_type'
    ];
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
        RAISE EXCEPTION 'Invalid configuration update.' USING ERRCODE = '22023';
    END IF;
    FOR v_key IN SELECT jsonb_object_keys(p_patch) LOOP
        IF NOT (v_key = ANY (v_allowed)) THEN
            RAISE EXCEPTION 'Unsupported configuration field: %', v_key USING ERRCODE = '22023';
        END IF;
    END LOOP;

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;

    IF p_patch ? 'title_en' THEN
        v_title := btrim(COALESCE(p_patch->>'title_en', ''));
        IF v_title = '' OR length(v_title) > 200 THEN
            RAISE EXCEPTION 'Enter a service title.' USING ERRCODE = '22023';
        END IF;
    END IF;

    IF v_service.service_type = 'visa' AND (
           p_patch ? 'processing_time_min_days'
        OR p_patch ? 'processing_time_max_days'
        OR p_patch ? 'processing_time_unit'
        OR p_patch ? 'visa_validity_days'
        OR p_patch ? 'permitted_stay_days'
        OR p_patch ? 'entry_type'
    ) THEN
        RAISE EXCEPTION 'Visa processing times, validity, stay, and entry type are configured through Visa processing options, entry options, and combinations.'
            USING ERRCODE = '23514';
    END IF;

    IF v_service.service_type = 'digital_arrival_card' AND (
           (p_patch ? 'visa_validity_days' AND jsonb_typeof(p_patch->'visa_validity_days') <> 'null')
        OR (p_patch ? 'permitted_stay_days' AND jsonb_typeof(p_patch->'permitted_stay_days') <> 'null')
        OR (p_patch ? 'entry_type' AND jsonb_typeof(p_patch->'entry_type') <> 'null')
    ) THEN
        RAISE EXCEPTION 'Visa-specific travel fields are not allowed for Digital Arrival Card services.'
            USING ERRCODE = '23514';
    END IF;

    IF v_service.is_active THEN
        v_mode := 'pending';

        INSERT INTO public.service_pending_configs (
            service_id, title_en, title_ar, description_en, description_ar,
            processing_time_min_days, processing_time_max_days, processing_time_unit,
            visa_validity_days, permitted_stay_days, entry_type
        )
        SELECT id, title_en, title_ar, description_en, description_ar,
               processing_time_min_days, processing_time_max_days, processing_time_unit,
               visa_validity_days, permitted_stay_days, entry_type
          FROM public.services
         WHERE id = p_service_id
        ON CONFLICT (service_id) DO NOTHING;

        SELECT * INTO v_pending
          FROM public.service_pending_configs
         WHERE service_id = p_service_id
         FOR UPDATE;

        v_before := jsonb_build_object(
            'title_en', v_pending.title_en,
            'title_ar', v_pending.title_ar,
            'description_en', v_pending.description_en,
            'description_ar', v_pending.description_ar,
            'processing_time_min_days', v_pending.processing_time_min_days,
            'processing_time_max_days', v_pending.processing_time_max_days,
            'processing_time_unit', v_pending.processing_time_unit,
            'visa_validity_days', v_pending.visa_validity_days,
            'permitted_stay_days', v_pending.permitted_stay_days,
            'entry_type', v_pending.entry_type
        );

        UPDATE public.service_pending_configs SET
            title_en = CASE WHEN p_patch ? 'title_en' THEN btrim(p_patch->>'title_en') ELSE title_en END,
            title_ar = CASE WHEN p_patch ? 'title_ar' THEN NULLIF(btrim(COALESCE(p_patch->>'title_ar', '')), '') ELSE title_ar END,
            description_en = CASE WHEN p_patch ? 'description_en' THEN NULLIF(btrim(COALESCE(p_patch->>'description_en', '')), '') ELSE description_en END,
            description_ar = CASE WHEN p_patch ? 'description_ar' THEN NULLIF(btrim(COALESCE(p_patch->>'description_ar', '')), '') ELSE description_ar END,
            processing_time_min_days = CASE WHEN p_patch ? 'processing_time_min_days' THEN NULLIF(p_patch->>'processing_time_min_days', '')::integer ELSE processing_time_min_days END,
            processing_time_max_days = CASE WHEN p_patch ? 'processing_time_max_days' THEN NULLIF(p_patch->>'processing_time_max_days', '')::integer ELSE processing_time_max_days END,
            processing_time_unit = CASE WHEN p_patch ? 'processing_time_unit' THEN NULLIF(btrim(COALESCE(p_patch->>'processing_time_unit', '')), '') ELSE processing_time_unit END,
            visa_validity_days = CASE WHEN p_patch ? 'visa_validity_days' THEN NULLIF(p_patch->>'visa_validity_days', '')::integer ELSE visa_validity_days END,
            permitted_stay_days = CASE WHEN p_patch ? 'permitted_stay_days' THEN NULLIF(p_patch->>'permitted_stay_days', '')::integer ELSE permitted_stay_days END,
            entry_type = CASE WHEN p_patch ? 'entry_type' THEN NULLIF(btrim(COALESCE(p_patch->>'entry_type', '')), '') ELSE entry_type END
        WHERE service_id = p_service_id
        RETURNING * INTO v_pending;

        v_after := jsonb_build_object(
            'title_en', v_pending.title_en,
            'title_ar', v_pending.title_ar,
            'description_en', v_pending.description_en,
            'description_ar', v_pending.description_ar,
            'processing_time_min_days', v_pending.processing_time_min_days,
            'processing_time_max_days', v_pending.processing_time_max_days,
            'processing_time_unit', v_pending.processing_time_unit,
            'visa_validity_days', v_pending.visa_validity_days,
            'permitted_stay_days', v_pending.permitted_stay_days,
            'entry_type', v_pending.entry_type
        );

        PERFORM public.service_log_activity(
            p_actor_admin_id, 'service_pending_config_updated', p_service_id, v_before, v_after
        );

        UPDATE public.services SET updated_at = now() WHERE id = p_service_id;

        RETURN jsonb_build_object('mode', v_mode, 'updated_at', v_pending.updated_at);
    ELSE
        v_mode := 'effective';

        v_before := jsonb_build_object(
            'title_en', v_service.title_en,
            'title_ar', v_service.title_ar,
            'description_en', v_service.description_en,
            'description_ar', v_service.description_ar,
            'processing_time_min_days', v_service.processing_time_min_days,
            'processing_time_max_days', v_service.processing_time_max_days,
            'processing_time_unit', v_service.processing_time_unit,
            'visa_validity_days', v_service.visa_validity_days,
            'permitted_stay_days', v_service.permitted_stay_days,
            'entry_type', v_service.entry_type
        );

        UPDATE public.services SET
            title_en = CASE WHEN p_patch ? 'title_en' THEN btrim(p_patch->>'title_en') ELSE title_en END,
            title_ar = CASE WHEN p_patch ? 'title_ar' THEN NULLIF(btrim(COALESCE(p_patch->>'title_ar', '')), '') ELSE title_ar END,
            description_en = CASE WHEN p_patch ? 'description_en' THEN NULLIF(btrim(COALESCE(p_patch->>'description_en', '')), '') ELSE description_en END,
            description_ar = CASE WHEN p_patch ? 'description_ar' THEN NULLIF(btrim(COALESCE(p_patch->>'description_ar', '')), '') ELSE description_ar END,
            processing_time_min_days = CASE WHEN p_patch ? 'processing_time_min_days' THEN NULLIF(p_patch->>'processing_time_min_days', '')::integer ELSE processing_time_min_days END,
            processing_time_max_days = CASE WHEN p_patch ? 'processing_time_max_days' THEN NULLIF(p_patch->>'processing_time_max_days', '')::integer ELSE processing_time_max_days END,
            processing_time_unit = CASE WHEN p_patch ? 'processing_time_unit' THEN NULLIF(btrim(COALESCE(p_patch->>'processing_time_unit', '')), '') ELSE processing_time_unit END,
            visa_validity_days = CASE WHEN p_patch ? 'visa_validity_days' THEN NULLIF(p_patch->>'visa_validity_days', '')::integer ELSE visa_validity_days END,
            permitted_stay_days = CASE WHEN p_patch ? 'permitted_stay_days' THEN NULLIF(p_patch->>'permitted_stay_days', '')::integer ELSE permitted_stay_days END,
            entry_type = CASE WHEN p_patch ? 'entry_type' THEN NULLIF(btrim(COALESCE(p_patch->>'entry_type', '')), '') ELSE entry_type END
        WHERE id = p_service_id
        RETURNING * INTO v_service;

        v_after := jsonb_build_object(
            'title_en', v_service.title_en,
            'title_ar', v_service.title_ar,
            'description_en', v_service.description_en,
            'description_ar', v_service.description_ar,
            'processing_time_min_days', v_service.processing_time_min_days,
            'processing_time_max_days', v_service.processing_time_max_days,
            'processing_time_unit', v_service.processing_time_unit,
            'visa_validity_days', v_service.visa_validity_days,
            'permitted_stay_days', v_service.permitted_stay_days,
            'entry_type', v_service.entry_type
        );

        PERFORM public.service_log_activity(
            p_actor_admin_id, 'service_config_updated', p_service_id, v_before, v_after
        );

        RETURN jsonb_build_object('mode', v_mode, 'updated_at', v_service.updated_at);
    END IF;
END;
$fn$;

-- F10. Save Digital Arrival Card age price rules (unchanged pricing model).
CREATE OR REPLACE FUNCTION public.service_save_price_rules(
    p_service_id uuid,
    p_rules jsonb,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_count integer;
    v_mode text;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_service.service_type = 'visa' THEN
        RAISE EXCEPTION 'Visa pricing is configured per processing and entry combination through visa_save_price_rules.'
            USING ERRCODE = '23514';
    END IF;

    PERFORM public.service_validate_price_rules(p_rules);
    PERFORM public.service_check_active_packages(p_service_id, p_rules);

    IF v_service.is_active THEN
        v_mode := 'pending';
        DELETE FROM public.service_pending_price_rules WHERE service_id = p_service_id;
        INSERT INTO public.service_pending_price_rules (
            service_id, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents
        )
        SELECT
            p_service_id,
            (elem->>'min_age')::integer,
            CASE
                WHEN elem ? 'max_age' AND jsonb_typeof(elem->'max_age') <> 'null'
                    THEN (elem->>'max_age')::integer
                ELSE NULL
            END,
            (elem->>'government_fee_usd_cents')::integer,
            (elem->>'service_fee_usd_cents')::integer
          FROM jsonb_array_elements(p_rules) AS elem;
        GET DIAGNOSTICS v_count = ROW_COUNT;

        PERFORM public.service_log_activity(
            p_actor_admin_id, 'service_pending_price_rules_updated', p_service_id, NULL,
            jsonb_build_object('rule_count', v_count, 'rules', p_rules)
        );
    ELSE
        v_mode := 'effective';
        DELETE FROM public.service_price_rules WHERE service_id = p_service_id;
        INSERT INTO public.service_price_rules (
            service_id, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents
        )
        SELECT
            p_service_id,
            (elem->>'min_age')::integer,
            CASE
                WHEN elem ? 'max_age' AND jsonb_typeof(elem->'max_age') <> 'null'
                    THEN (elem->>'max_age')::integer
                ELSE NULL
            END,
            (elem->>'government_fee_usd_cents')::integer,
            (elem->>'service_fee_usd_cents')::integer
          FROM jsonb_array_elements(p_rules) AS elem;
        GET DIAGNOSTICS v_count = ROW_COUNT;

        PERFORM public.service_log_activity(
            p_actor_admin_id, 'service_price_rules_updated', p_service_id, NULL,
            jsonb_build_object('rule_count', v_count, 'rules', p_rules)
        );
    END IF;

    UPDATE public.services SET updated_at = now() WHERE id = p_service_id;

    RETURN jsonb_build_object('mode', v_mode, 'rule_count', v_count);
END;
$fn$;

-- F11. Visa configuration save RPCs. Active services write pending tables;
-- inactive services write effective tables directly.
CREATE OR REPLACE FUNCTION public.visa_save_processing_options(
    p_service_id uuid,
    p_options jsonb,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_elem jsonb;
    v_level text;
    v_enabled boolean;
    v_duration integer;
    v_duration_num numeric;
    v_unit text;
    v_seen text[] := ARRAY[]::text[];
    v_count integer := 0;
    v_mode text;
    v_pending boolean;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);
    IF p_options IS NULL OR jsonb_typeof(p_options) <> 'array' THEN
        RAISE EXCEPTION 'Processing options must be a list.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_service.service_type <> 'visa' THEN
        RAISE EXCEPTION 'Visa configuration applies only to Visa services.' USING ERRCODE = '23514';
    END IF;

    FOR v_elem IN SELECT value FROM jsonb_array_elements(p_options) LOOP
        IF jsonb_typeof(v_elem) <> 'object' THEN
            RAISE EXCEPTION 'Each processing option must be an object.' USING ERRCODE = '22023';
        END IF;
        v_level := btrim(COALESCE(v_elem->>'processing_level', ''));
        IF v_level NOT IN ('standard', 'express', 'priority') THEN
            RAISE EXCEPTION 'Select a valid processing level.' USING ERRCODE = '22023';
        END IF;
        IF v_level = ANY (v_seen) THEN
            RAISE EXCEPTION 'Duplicate processing level "%".', v_level USING ERRCODE = '22023';
        END IF;
        v_seen := v_seen || v_level;

        IF NOT (v_elem ? 'is_enabled') OR jsonb_typeof(v_elem->'is_enabled') <> 'boolean' THEN
            RAISE EXCEPTION 'Each processing option needs an enabled flag.' USING ERRCODE = '22023';
        END IF;
        v_enabled := (v_elem->>'is_enabled')::boolean;

        v_duration := NULL;
        IF v_elem ? 'processing_duration' AND jsonb_typeof(v_elem->'processing_duration') <> 'null' THEN
            IF jsonb_typeof(v_elem->'processing_duration') <> 'number' THEN
                RAISE EXCEPTION 'Processing duration must be a whole number.' USING ERRCODE = '22023';
            END IF;
            v_duration_num := (v_elem->>'processing_duration')::numeric;
            IF v_duration_num <> trunc(v_duration_num)
               OR v_duration_num <= 0
               OR v_duration_num > 2147483647 THEN
                RAISE EXCEPTION 'Processing duration must be a positive whole number.' USING ERRCODE = '22023';
            END IF;
            v_duration := v_duration_num::integer;
        END IF;

        v_unit := NULLIF(btrim(COALESCE(v_elem->>'processing_duration_unit', '')), '');
        IF v_unit IS NOT NULL AND v_unit NOT IN ('hours', 'calendar_days', 'business_days') THEN
            RAISE EXCEPTION 'Select a valid processing duration unit.' USING ERRCODE = '22023';
        END IF;
        IF v_enabled AND (v_duration IS NULL OR v_unit IS NULL) THEN
            RAISE EXCEPTION 'Enabled processing levels need a duration and unit.' USING ERRCODE = '23514';
        END IF;
    END LOOP;

    v_pending := v_service.is_active;
    IF v_pending THEN
        PERFORM public.visa_prepare_pending(p_service_id, p_actor_admin_id);
    END IF;
    v_mode := CASE WHEN v_pending THEN 'pending' ELSE 'effective' END;

    FOR v_elem IN SELECT value FROM jsonb_array_elements(p_options) LOOP
        v_level := btrim(v_elem->>'processing_level');
        v_enabled := (v_elem->>'is_enabled')::boolean;
        v_duration := CASE
            WHEN v_elem ? 'processing_duration'
             AND jsonb_typeof(v_elem->'processing_duration') <> 'null'
                THEN (v_elem->>'processing_duration')::integer
            ELSE NULL
        END;
        v_unit := NULLIF(btrim(COALESCE(v_elem->>'processing_duration_unit', '')), '');

        IF v_pending THEN
            INSERT INTO public.visa_pending_processing_options (
                service_id, service_type, processing_level, is_enabled,
                processing_duration, processing_duration_unit
            ) VALUES (
                p_service_id, 'visa', v_level, v_enabled, v_duration, v_unit
            )
            ON CONFLICT (service_id, processing_level) DO UPDATE SET
                is_enabled = EXCLUDED.is_enabled,
                processing_duration = EXCLUDED.processing_duration,
                processing_duration_unit = EXCLUDED.processing_duration_unit;
        ELSE
            INSERT INTO public.visa_processing_options (
                service_id, service_type, processing_level, is_enabled,
                processing_duration, processing_duration_unit
            ) VALUES (
                p_service_id, 'visa', v_level, v_enabled, v_duration, v_unit
            )
            ON CONFLICT (service_id, processing_level) DO UPDATE SET
                is_enabled = EXCLUDED.is_enabled,
                processing_duration = EXCLUDED.processing_duration,
                processing_duration_unit = EXCLUDED.processing_duration_unit;
        END IF;
        v_count := v_count + 1;
    END LOOP;

    IF v_pending THEN
        UPDATE public.visa_pending_processing_options
           SET is_enabled = false
         WHERE service_id = p_service_id
           AND NOT (processing_level = ANY (v_seen));
    ELSE
        UPDATE public.visa_processing_options
           SET is_enabled = false
         WHERE service_id = p_service_id
           AND NOT (processing_level = ANY (v_seen));
    END IF;

    PERFORM public.service_log_activity(
        p_actor_admin_id,
        CASE WHEN v_pending
            THEN 'visa_pending_processing_options_updated'
            ELSE 'visa_processing_options_updated'
        END,
        p_service_id, NULL,
        jsonb_build_object('mode', v_mode, 'options', p_options)
    );
    UPDATE public.services SET updated_at = now() WHERE id = p_service_id;

    RETURN jsonb_build_object('mode', v_mode, 'option_count', v_count);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.visa_save_entry_options(
    p_service_id uuid,
    p_options jsonb,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_elem jsonb;
    v_entry text;
    v_enabled boolean;
    v_validity integer;
    v_stay integer;
    v_num numeric;
    v_seen text[] := ARRAY[]::text[];
    v_count integer := 0;
    v_mode text;
    v_pending boolean;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);
    IF p_options IS NULL OR jsonb_typeof(p_options) <> 'array' THEN
        RAISE EXCEPTION 'Entry options must be a list.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_service.service_type <> 'visa' THEN
        RAISE EXCEPTION 'Visa configuration applies only to Visa services.' USING ERRCODE = '23514';
    END IF;

    FOR v_elem IN SELECT value FROM jsonb_array_elements(p_options) LOOP
        IF jsonb_typeof(v_elem) <> 'object' THEN
            RAISE EXCEPTION 'Each entry option must be an object.' USING ERRCODE = '22023';
        END IF;
        v_entry := btrim(COALESCE(v_elem->>'entry_type', ''));
        IF v_entry NOT IN ('single', 'double', 'multiple') THEN
            RAISE EXCEPTION 'Select a valid entry type.' USING ERRCODE = '22023';
        END IF;
        IF v_entry = ANY (v_seen) THEN
            RAISE EXCEPTION 'Duplicate entry type "%".', v_entry USING ERRCODE = '22023';
        END IF;
        v_seen := v_seen || v_entry;

        IF NOT (v_elem ? 'is_enabled') OR jsonb_typeof(v_elem->'is_enabled') <> 'boolean' THEN
            RAISE EXCEPTION 'Each entry option needs an enabled flag.' USING ERRCODE = '22023';
        END IF;
        v_enabled := (v_elem->>'is_enabled')::boolean;

        v_validity := NULL;
        IF v_elem ? 'validity_days' AND jsonb_typeof(v_elem->'validity_days') <> 'null' THEN
            IF jsonb_typeof(v_elem->'validity_days') <> 'number' THEN
                RAISE EXCEPTION 'Validity days must be a whole number.' USING ERRCODE = '22023';
            END IF;
            v_num := (v_elem->>'validity_days')::numeric;
            IF v_num <> trunc(v_num) OR v_num <= 0 OR v_num > 2147483647 THEN
                RAISE EXCEPTION 'Validity days must be a positive whole number.' USING ERRCODE = '22023';
            END IF;
            v_validity := v_num::integer;
        END IF;

        v_stay := NULL;
        IF v_elem ? 'permitted_stay_days' AND jsonb_typeof(v_elem->'permitted_stay_days') <> 'null' THEN
            IF jsonb_typeof(v_elem->'permitted_stay_days') <> 'number' THEN
                RAISE EXCEPTION 'Permitted stay days must be a whole number.' USING ERRCODE = '22023';
            END IF;
            v_num := (v_elem->>'permitted_stay_days')::numeric;
            IF v_num <> trunc(v_num) OR v_num <= 0 OR v_num > 2147483647 THEN
                RAISE EXCEPTION 'Permitted stay days must be a positive whole number.' USING ERRCODE = '22023';
            END IF;
            v_stay := v_num::integer;
        END IF;

        IF v_enabled AND (v_validity IS NULL OR v_stay IS NULL) THEN
            RAISE EXCEPTION 'Enabled entry types need validity days and permitted stay days.'
                USING ERRCODE = '23514';
        END IF;
    END LOOP;

    v_pending := v_service.is_active;
    IF v_pending THEN
        PERFORM public.visa_prepare_pending(p_service_id, p_actor_admin_id);
    END IF;
    v_mode := CASE WHEN v_pending THEN 'pending' ELSE 'effective' END;

    FOR v_elem IN SELECT value FROM jsonb_array_elements(p_options) LOOP
        v_entry := btrim(v_elem->>'entry_type');
        v_enabled := (v_elem->>'is_enabled')::boolean;
        v_validity := CASE
            WHEN v_elem ? 'validity_days'
             AND jsonb_typeof(v_elem->'validity_days') <> 'null'
                THEN (v_elem->>'validity_days')::integer
            ELSE NULL
        END;
        v_stay := CASE
            WHEN v_elem ? 'permitted_stay_days'
             AND jsonb_typeof(v_elem->'permitted_stay_days') <> 'null'
                THEN (v_elem->>'permitted_stay_days')::integer
            ELSE NULL
        END;

        IF v_pending THEN
            INSERT INTO public.visa_pending_entry_options (
                service_id, service_type, entry_type, is_enabled,
                validity_days, permitted_stay_days
            ) VALUES (
                p_service_id, 'visa', v_entry, v_enabled, v_validity, v_stay
            )
            ON CONFLICT (service_id, entry_type) DO UPDATE SET
                is_enabled = EXCLUDED.is_enabled,
                validity_days = EXCLUDED.validity_days,
                permitted_stay_days = EXCLUDED.permitted_stay_days;
        ELSE
            INSERT INTO public.visa_entry_options (
                service_id, service_type, entry_type, is_enabled,
                validity_days, permitted_stay_days
            ) VALUES (
                p_service_id, 'visa', v_entry, v_enabled, v_validity, v_stay
            )
            ON CONFLICT (service_id, entry_type) DO UPDATE SET
                is_enabled = EXCLUDED.is_enabled,
                validity_days = EXCLUDED.validity_days,
                permitted_stay_days = EXCLUDED.permitted_stay_days;
        END IF;
        v_count := v_count + 1;
    END LOOP;

    IF v_pending THEN
        UPDATE public.visa_pending_entry_options
           SET is_enabled = false
         WHERE service_id = p_service_id
           AND NOT (entry_type = ANY (v_seen));
    ELSE
        UPDATE public.visa_entry_options
           SET is_enabled = false
         WHERE service_id = p_service_id
           AND NOT (entry_type = ANY (v_seen));
    END IF;

    PERFORM public.service_log_activity(
        p_actor_admin_id,
        CASE WHEN v_pending
            THEN 'visa_pending_entry_options_updated'
            ELSE 'visa_entry_options_updated'
        END,
        p_service_id, NULL,
        jsonb_build_object('mode', v_mode, 'options', p_options)
    );
    UPDATE public.services SET updated_at = now() WHERE id = p_service_id;

    RETURN jsonb_build_object('mode', v_mode, 'option_count', v_count);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.visa_save_combinations(
    p_service_id uuid,
    p_combinations jsonb,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_elem jsonb;
    v_level text;
    v_entry text;
    v_enabled boolean;
    v_keys text[] := ARRAY[]::text[];
    v_key text;
    v_count integer := 0;
    v_mode text;
    v_pending boolean;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);
    IF p_combinations IS NULL OR jsonb_typeof(p_combinations) <> 'array' THEN
        RAISE EXCEPTION 'Valid combinations must be a list.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_service.service_type <> 'visa' THEN
        RAISE EXCEPTION 'Visa configuration applies only to Visa services.' USING ERRCODE = '23514';
    END IF;

    FOR v_elem IN SELECT value FROM jsonb_array_elements(p_combinations) LOOP
        IF jsonb_typeof(v_elem) <> 'object' THEN
            RAISE EXCEPTION 'Each combination must be an object.' USING ERRCODE = '22023';
        END IF;
        v_level := btrim(COALESCE(v_elem->>'processing_level', ''));
        IF v_level NOT IN ('standard', 'express', 'priority') THEN
            RAISE EXCEPTION 'Select a valid processing level.' USING ERRCODE = '22023';
        END IF;
        v_entry := btrim(COALESCE(v_elem->>'entry_type', ''));
        IF v_entry NOT IN ('single', 'double', 'multiple') THEN
            RAISE EXCEPTION 'Select a valid entry type.' USING ERRCODE = '22023';
        END IF;
        IF NOT (v_elem ? 'is_enabled') OR jsonb_typeof(v_elem->'is_enabled') <> 'boolean' THEN
            RAISE EXCEPTION 'Each combination needs an enabled flag.' USING ERRCODE = '22023';
        END IF;
        v_key := v_level || ':' || v_entry;
        IF v_key = ANY (v_keys) THEN
            RAISE EXCEPTION 'Duplicate combination %.', v_key USING ERRCODE = '22023';
        END IF;
        v_keys := v_keys || v_key;
    END LOOP;

    v_pending := v_service.is_active;
    IF v_pending THEN
        PERFORM public.visa_prepare_pending(p_service_id, p_actor_admin_id);
    END IF;
    v_mode := CASE WHEN v_pending THEN 'pending' ELSE 'effective' END;

    FOR v_elem IN SELECT value FROM jsonb_array_elements(p_combinations) LOOP
        v_level := btrim(v_elem->>'processing_level');
        v_entry := btrim(v_elem->>'entry_type');
        v_enabled := (v_elem->>'is_enabled')::boolean;

        -- Ensure the referenced option rows exist (disabled placeholders when
        -- not configured yet); no durations or times are invented.
        IF v_pending THEN
            INSERT INTO public.visa_pending_processing_options (
                service_id, service_type, processing_level
            ) VALUES (p_service_id, 'visa', v_level)
            ON CONFLICT (service_id, processing_level) DO NOTHING;
            INSERT INTO public.visa_pending_entry_options (
                service_id, service_type, entry_type
            ) VALUES (p_service_id, 'visa', v_entry)
            ON CONFLICT (service_id, entry_type) DO NOTHING;
            INSERT INTO public.visa_pending_combinations (
                service_id, service_type, processing_level, entry_type, is_enabled
            ) VALUES (p_service_id, 'visa', v_level, v_entry, v_enabled)
            ON CONFLICT (service_id, processing_level, entry_type) DO UPDATE SET
                is_enabled = EXCLUDED.is_enabled;
        ELSE
            INSERT INTO public.visa_processing_options (
                service_id, service_type, processing_level
            ) VALUES (p_service_id, 'visa', v_level)
            ON CONFLICT (service_id, processing_level) DO NOTHING;
            INSERT INTO public.visa_entry_options (
                service_id, service_type, entry_type
            ) VALUES (p_service_id, 'visa', v_entry)
            ON CONFLICT (service_id, entry_type) DO NOTHING;
            INSERT INTO public.visa_combinations (
                service_id, service_type, processing_level, entry_type, is_enabled
            ) VALUES (p_service_id, 'visa', v_level, v_entry, v_enabled)
            ON CONFLICT (service_id, processing_level, entry_type) DO UPDATE SET
                is_enabled = EXCLUDED.is_enabled;
        END IF;
        v_count := v_count + 1;
    END LOOP;

    -- Omitted combinations are disabled, preserving their existing price rows.
    IF v_pending THEN
        UPDATE public.visa_pending_combinations
           SET is_enabled = false
         WHERE service_id = p_service_id
           AND NOT ((processing_level || ':' || entry_type) = ANY (v_keys));
    ELSE
        UPDATE public.visa_combinations
           SET is_enabled = false
         WHERE service_id = p_service_id
           AND NOT ((processing_level || ':' || entry_type) = ANY (v_keys));
    END IF;

    PERFORM public.service_log_activity(
        p_actor_admin_id,
        CASE WHEN v_pending
            THEN 'visa_pending_combinations_updated'
            ELSE 'visa_combinations_updated'
        END,
        p_service_id, NULL,
        jsonb_build_object('mode', v_mode, 'combinations', p_combinations)
    );
    UPDATE public.services SET updated_at = now() WHERE id = p_service_id;

    RETURN jsonb_build_object('mode', v_mode, 'combination_count', v_count);
END;
$fn$;

CREATE OR REPLACE FUNCTION public.visa_save_price_rules(
    p_service_id uuid,
    p_processing_level varchar,
    p_entry_type varchar,
    p_rules jsonb,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_level text := btrim(COALESCE(p_processing_level, ''));
    v_entry text := btrim(COALESCE(p_entry_type, ''));
    v_pending boolean;
    v_mode text;
    v_exists boolean := false;
    v_count integer := 0;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    IF v_level NOT IN ('standard', 'express', 'priority') THEN
        RAISE EXCEPTION 'Select a valid processing level.' USING ERRCODE = '22023';
    END IF;
    IF v_entry NOT IN ('single', 'double', 'multiple') THEN
        RAISE EXCEPTION 'Select a valid entry type.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;
    IF v_service.service_type <> 'visa' THEN
        RAISE EXCEPTION 'Visa configuration applies only to Visa services.' USING ERRCODE = '23514';
    END IF;

    PERFORM public.service_validate_price_rules(p_rules);

    v_pending := v_service.is_active;
    IF v_pending THEN
        PERFORM public.visa_prepare_pending(p_service_id, p_actor_admin_id);
    END IF;
    v_mode := CASE WHEN v_pending THEN 'pending' ELSE 'effective' END;

    IF v_pending THEN
        SELECT EXISTS (
            SELECT 1 FROM public.visa_pending_combinations
             WHERE service_id = p_service_id
               AND processing_level = v_level
               AND entry_type = v_entry
        ) INTO v_exists;
    ELSE
        SELECT EXISTS (
            SELECT 1 FROM public.visa_combinations
             WHERE service_id = p_service_id
               AND processing_level = v_level
               AND entry_type = v_entry
        ) INTO v_exists;
    END IF;
    IF NOT v_exists THEN
        RAISE EXCEPTION 'Define the processing and entry combination before saving prices.'
            USING ERRCODE = '23514';
    END IF;

    IF v_pending THEN
        DELETE FROM public.visa_pending_price_rules
         WHERE service_id = p_service_id
           AND processing_level = v_level
           AND entry_type = v_entry;
        INSERT INTO public.visa_pending_price_rules (
            service_id, service_type, processing_level, entry_type,
            min_age, max_age, government_fee_usd_cents, service_fee_usd_cents
        )
        SELECT
            p_service_id, 'visa', v_level, v_entry,
            (elem->>'min_age')::integer,
            CASE
                WHEN elem ? 'max_age' AND jsonb_typeof(elem->'max_age') <> 'null'
                    THEN (elem->>'max_age')::integer
                ELSE NULL
            END,
            (elem->>'government_fee_usd_cents')::integer,
            (elem->>'service_fee_usd_cents')::integer
          FROM jsonb_array_elements(p_rules) AS elem;
        GET DIAGNOSTICS v_count = ROW_COUNT;
    ELSE
        DELETE FROM public.visa_price_rules
         WHERE service_id = p_service_id
           AND processing_level = v_level
           AND entry_type = v_entry;
        INSERT INTO public.visa_price_rules (
            service_id, service_type, processing_level, entry_type,
            min_age, max_age, government_fee_usd_cents, service_fee_usd_cents
        )
        SELECT
            p_service_id, 'visa', v_level, v_entry,
            (elem->>'min_age')::integer,
            CASE
                WHEN elem ? 'max_age' AND jsonb_typeof(elem->'max_age') <> 'null'
                    THEN (elem->>'max_age')::integer
                ELSE NULL
            END,
            (elem->>'government_fee_usd_cents')::integer,
            (elem->>'service_fee_usd_cents')::integer
          FROM jsonb_array_elements(p_rules) AS elem;
        GET DIAGNOSTICS v_count = ROW_COUNT;
    END IF;

    PERFORM public.service_log_activity(
        p_actor_admin_id,
        CASE WHEN v_pending
            THEN 'visa_pending_price_rules_updated'
            ELSE 'visa_price_rules_updated'
        END,
        p_service_id, NULL,
        jsonb_build_object(
            'mode', v_mode,
            'processing_level', v_level,
            'entry_type', v_entry,
            'rule_count', v_count,
            'rules', p_rules
        )
    );
    UPDATE public.services SET updated_at = now() WHERE id = p_service_id;

    RETURN jsonb_build_object('mode', v_mode, 'rule_count', v_count);
END;
$fn$;

-- F12. Resolve the effective Visa price for a combination and an applicant's
-- age in completed years on the order creation date.
CREATE OR REPLACE FUNCTION public.visa_resolve_price(
    p_service_id uuid,
    p_processing_level varchar,
    p_entry_type varchar,
    p_date_of_birth date,
    p_order_date date
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_processing public.visa_processing_options%ROWTYPE;
    v_entry public.visa_entry_options%ROWTYPE;
    v_combination public.visa_combinations%ROWTYPE;
    v_rule public.visa_price_rules%ROWTYPE;
    v_age integer;
BEGIN
    IF p_service_id IS NULL
       OR p_processing_level IS NULL
       OR p_entry_type IS NULL
       OR p_date_of_birth IS NULL
       OR p_order_date IS NULL THEN
        RAISE EXCEPTION 'Provide the service, processing level, entry type, date of birth, and order creation date.'
            USING ERRCODE = '22023';
    END IF;
    IF p_order_date < p_date_of_birth THEN
        RAISE EXCEPTION 'Order creation date cannot be before the date of birth.'
            USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.routes r
         WHERE r.id = v_service.route_id
           AND r.is_active
    ) THEN
        RAISE EXCEPTION 'The service route is not active.' USING ERRCODE = '23514';
    END IF;
    IF v_service.service_type <> 'visa' THEN
        RAISE EXCEPTION 'Price resolution applies only to Visa services.' USING ERRCODE = '23514';
    END IF;
    IF NOT v_service.is_active THEN
        RAISE EXCEPTION 'Service is not active.' USING ERRCODE = '23514';
    END IF;

    v_age := EXTRACT(YEAR FROM p_order_date)::integer
           - EXTRACT(YEAR FROM p_date_of_birth)::integer
           - CASE
                 WHEN (EXTRACT(MONTH FROM p_order_date), EXTRACT(DAY FROM p_order_date))
                    < (EXTRACT(MONTH FROM p_date_of_birth), EXTRACT(DAY FROM p_date_of_birth))
                 THEN 1
                 ELSE 0
             END;

    SELECT * INTO v_processing
      FROM public.visa_processing_options
     WHERE service_id = p_service_id
       AND processing_level = p_processing_level;
    IF NOT FOUND
       OR NOT v_processing.is_enabled
       OR v_processing.processing_duration IS NULL
       OR v_processing.processing_duration_unit IS NULL THEN
        RAISE EXCEPTION 'The selected processing level is not available for this Visa.'
            USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_entry
      FROM public.visa_entry_options
     WHERE service_id = p_service_id
       AND entry_type = p_entry_type;
    IF NOT FOUND
       OR NOT v_entry.is_enabled
       OR v_entry.validity_days IS NULL
       OR v_entry.permitted_stay_days IS NULL THEN
        RAISE EXCEPTION 'The selected entry type is not available for this Visa.'
            USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_combination
      FROM public.visa_combinations
     WHERE service_id = p_service_id
       AND processing_level = p_processing_level
       AND entry_type = p_entry_type;
    IF NOT FOUND OR NOT v_combination.is_enabled THEN
        RAISE EXCEPTION 'The selected processing and entry combination is not available for this Visa.'
            USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_rule
      FROM public.visa_price_rules
     WHERE service_id = p_service_id
       AND processing_level = p_processing_level
       AND entry_type = p_entry_type
       AND min_age <= v_age
       AND (max_age IS NULL OR max_age >= v_age)
     ORDER BY min_age
     LIMIT 1;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No valid price is configured for this Visa combination and age.'
            USING ERRCODE = '23514';
    END IF;

    RETURN jsonb_build_object(
        'service_id', p_service_id,
        'processing_level', p_processing_level,
        'entry_type', p_entry_type,
        'age', v_age,
        'processing_duration', v_processing.processing_duration,
        'processing_duration_unit', v_processing.processing_duration_unit,
        'validity_days', v_entry.validity_days,
        'permitted_stay_days', v_entry.permitted_stay_days,
        'government_fee_usd_cents', v_rule.government_fee_usd_cents,
        'service_fee_usd_cents', v_rule.service_fee_usd_cents,
        'total_usd_cents',
            v_rule.government_fee_usd_cents::bigint + v_rule.service_fee_usd_cents::bigint
    );
END;
$fn$;

-- F13. Apply all pending changes for an active service atomically.
CREATE OR REPLACE FUNCTION public.service_apply_pending_changes(
    p_service_id uuid,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_pending public.service_pending_configs%ROWTYPE;
    v_has_pending_config boolean := false;
    v_has_pending_rules boolean := false;
    v_has_pending_visa boolean := false;
    v_rules jsonb;
    v_effective_rules jsonb;
    v_candidate_title text;
    v_candidate_min integer;
    v_candidate_max integer;
    v_candidate_unit text;
    v_candidate_visa_days integer;
    v_candidate_stay_days integer;
    v_candidate_entry text;
    v_draft_id uuid;
    v_req_count integer;
    v_req_result jsonb;
    v_before jsonb;
    v_after jsonb;
    v_rule_count integer;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT v_service.is_active THEN
        RAISE EXCEPTION 'Only active services use pending changes.' USING ERRCODE = '23514';
    END IF;

    SELECT * INTO v_pending
      FROM public.service_pending_configs
     WHERE service_id = p_service_id
     FOR UPDATE;
    v_has_pending_config := FOUND;

    v_has_pending_visa := EXISTS (
        SELECT 1 FROM public.visa_pending_config_state WHERE service_id = p_service_id
    );

    IF v_service.service_type = 'digital_arrival_card' THEN
        SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'min_age', r.min_age,
            'max_age', r.max_age,
            'government_fee_usd_cents', r.government_fee_usd_cents,
            'service_fee_usd_cents', r.service_fee_usd_cents
        ) ORDER BY r.min_age), '[]'::jsonb)
          INTO v_rules
          FROM public.service_pending_price_rules r
         WHERE r.service_id = p_service_id;
        v_has_pending_rules := jsonb_array_length(v_rules) > 0;
    END IF;

    IF v_has_pending_config THEN
        v_candidate_title := v_pending.title_en;
        v_candidate_min := v_pending.processing_time_min_days;
        v_candidate_max := v_pending.processing_time_max_days;
        v_candidate_unit := v_pending.processing_time_unit;
        v_candidate_visa_days := v_pending.visa_validity_days;
        v_candidate_stay_days := v_pending.permitted_stay_days;
        v_candidate_entry := v_pending.entry_type;
    ELSE
        v_candidate_title := v_service.title_en;
        v_candidate_min := v_service.processing_time_min_days;
        v_candidate_max := v_service.processing_time_max_days;
        v_candidate_unit := v_service.processing_time_unit;
        v_candidate_visa_days := v_service.visa_validity_days;
        v_candidate_stay_days := v_service.permitted_stay_days;
        v_candidate_entry := v_service.entry_type;
    END IF;

    IF v_candidate_title IS NULL OR btrim(v_candidate_title) = '' THEN
        RAISE EXCEPTION 'Enter a service title before applying changes.' USING ERRCODE = '23514';
    END IF;

    IF v_service.service_type = 'digital_arrival_card' THEN
        IF v_candidate_min IS NULL OR v_candidate_max IS NULL OR v_candidate_unit IS NULL
           OR v_candidate_min <= 0 OR v_candidate_max < v_candidate_min
           OR v_candidate_unit NOT IN ('calendar_days', 'business_days') THEN
            RAISE EXCEPTION 'Complete the processing time range and unit before applying changes.'
                USING ERRCODE = '23514';
        END IF;
        IF v_candidate_visa_days IS NOT NULL
           OR v_candidate_stay_days IS NOT NULL
           OR v_candidate_entry IS NOT NULL THEN
            RAISE EXCEPTION 'Visa-specific travel fields are not allowed for Digital Arrival Card services.'
                USING ERRCODE = '23514';
        END IF;

        IF v_has_pending_rules THEN
            PERFORM public.service_validate_price_rules(v_rules);
            PERFORM public.service_check_active_packages(p_service_id, v_rules);
        ELSE
            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'min_age', r.min_age,
                'max_age', r.max_age,
                'government_fee_usd_cents', r.government_fee_usd_cents,
                'service_fee_usd_cents', r.service_fee_usd_cents
            ) ORDER BY r.min_age), '[]'::jsonb)
              INTO v_effective_rules
              FROM public.service_price_rules r
             WHERE r.service_id = p_service_id;
            PERFORM public.service_validate_price_rules(v_effective_rules);
            PERFORM public.service_check_active_packages(p_service_id, v_effective_rules);
        END IF;
    ELSE
        IF EXISTS (
            SELECT 1 FROM public.service_pending_price_rules WHERE service_id = p_service_id
        ) THEN
            RAISE EXCEPTION 'Visa services use Visa price rules, not legacy service price rules.'
                USING ERRCODE = '23514';
        END IF;
        IF v_has_pending_visa THEN
            PERFORM public.visa_validate_configuration(p_service_id, true);
            PERFORM public.visa_check_active_packages(p_service_id, true);
        ELSE
            PERFORM public.visa_validate_configuration(p_service_id, false);
            PERFORM public.visa_check_active_packages(p_service_id, false);
        END IF;
    END IF;

    SELECT id INTO v_draft_id
      FROM public.service_requirement_versions
     WHERE service_id = p_service_id
       AND status = 'draft'
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No requirement working copy exists for this service.' USING ERRCODE = '23514';
    END IF;
    SELECT count(*) INTO v_req_count
      FROM public.service_requirements
     WHERE version_id = v_draft_id;
    IF v_req_count = 0 AND v_service.current_requirement_version_id IS NOT NULL THEN
        RAISE EXCEPTION 'Add at least one requirement before applying changes.' USING ERRCODE = '23514';
    END IF;

    IF v_req_count > 0 THEN
        PERFORM public.service_validate_requirement_document_types(v_draft_id);
    END IF;

    v_before := jsonb_build_object(
        'title_en', v_service.title_en,
        'processing_time_min_days', v_service.processing_time_min_days,
        'processing_time_max_days', v_service.processing_time_max_days,
        'processing_time_unit', v_service.processing_time_unit,
        'visa_validity_days', v_service.visa_validity_days,
        'permitted_stay_days', v_service.permitted_stay_days,
        'entry_type', v_service.entry_type,
        'current_requirement_version_id', v_service.current_requirement_version_id,
        'visa_pending', v_has_pending_visa
    );

    IF v_has_pending_config THEN
        IF v_service.service_type = 'digital_arrival_card' THEN
            UPDATE public.services SET
                title_en = v_pending.title_en,
                title_ar = v_pending.title_ar,
                description_en = v_pending.description_en,
                description_ar = v_pending.description_ar,
                processing_time_min_days = v_pending.processing_time_min_days,
                processing_time_max_days = v_pending.processing_time_max_days,
                processing_time_unit = v_pending.processing_time_unit,
                visa_validity_days = NULL,
                permitted_stay_days = NULL,
                entry_type = NULL
            WHERE id = p_service_id;
        ELSE
            UPDATE public.services SET
                title_en = v_pending.title_en,
                title_ar = v_pending.title_ar,
                description_en = v_pending.description_en,
                description_ar = v_pending.description_ar
            WHERE id = p_service_id;
        END IF;
        DELETE FROM public.service_pending_configs WHERE service_id = p_service_id;
    END IF;

    IF v_service.service_type = 'digital_arrival_card' AND v_has_pending_rules THEN
        DELETE FROM public.service_price_rules WHERE service_id = p_service_id;
        INSERT INTO public.service_price_rules (
            service_id, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents
        )
        SELECT
            p_service_id,
            (elem->>'min_age')::integer,
            CASE
                WHEN elem ? 'max_age' AND jsonb_typeof(elem->'max_age') <> 'null'
                    THEN (elem->>'max_age')::integer
                ELSE NULL
            END,
            (elem->>'government_fee_usd_cents')::integer,
            (elem->>'service_fee_usd_cents')::integer
          FROM jsonb_array_elements(v_rules) AS elem;
        GET DIAGNOSTICS v_rule_count = ROW_COUNT;
        DELETE FROM public.service_pending_price_rules WHERE service_id = p_service_id;
    END IF;

    IF v_service.service_type = 'visa' AND v_has_pending_visa THEN
        DELETE FROM public.visa_price_rules WHERE service_id = p_service_id;
        DELETE FROM public.visa_combinations WHERE service_id = p_service_id;
        DELETE FROM public.visa_entry_options WHERE service_id = p_service_id;
        DELETE FROM public.visa_processing_options WHERE service_id = p_service_id;

        INSERT INTO public.visa_processing_options (
            service_id, service_type, processing_level, is_enabled,
            processing_duration, processing_duration_unit
        )
        SELECT service_id, service_type, processing_level, is_enabled,
               processing_duration, processing_duration_unit
          FROM public.visa_pending_processing_options
         WHERE service_id = p_service_id;

        INSERT INTO public.visa_entry_options (
            service_id, service_type, entry_type, is_enabled,
            validity_days, permitted_stay_days
        )
        SELECT service_id, service_type, entry_type, is_enabled,
               validity_days, permitted_stay_days
          FROM public.visa_pending_entry_options
         WHERE service_id = p_service_id;

        INSERT INTO public.visa_combinations (
            service_id, service_type, processing_level, entry_type, is_enabled
        )
        SELECT service_id, service_type, processing_level, entry_type, is_enabled
          FROM public.visa_pending_combinations
         WHERE service_id = p_service_id;

        INSERT INTO public.visa_price_rules (
            service_id, service_type, processing_level, entry_type,
            min_age, max_age, government_fee_usd_cents, service_fee_usd_cents
        )
        SELECT service_id, service_type, processing_level, entry_type,
               min_age, max_age, government_fee_usd_cents, service_fee_usd_cents
          FROM public.visa_pending_price_rules
         WHERE service_id = p_service_id;

        DELETE FROM public.visa_pending_price_rules WHERE service_id = p_service_id;
        DELETE FROM public.visa_pending_combinations WHERE service_id = p_service_id;
        DELETE FROM public.visa_pending_entry_options WHERE service_id = p_service_id;
        DELETE FROM public.visa_pending_processing_options WHERE service_id = p_service_id;
        DELETE FROM public.visa_pending_config_state WHERE service_id = p_service_id;
    END IF;

    IF v_req_count > 0 THEN
        v_req_result := public.service_apply_requirement_draft_locked(p_service_id, p_actor_admin_id);
    ELSE
        v_req_result := jsonb_build_object('applied', false);
    END IF;

    UPDATE public.services SET updated_at = now() WHERE id = p_service_id;
    SELECT * INTO v_service FROM public.services WHERE id = p_service_id;

    v_after := jsonb_build_object(
        'title_en', v_service.title_en,
        'processing_time_min_days', v_service.processing_time_min_days,
        'processing_time_max_days', v_service.processing_time_max_days,
        'processing_time_unit', v_service.processing_time_unit,
        'visa_validity_days', v_service.visa_validity_days,
        'permitted_stay_days', v_service.permitted_stay_days,
        'entry_type', v_service.entry_type,
        'current_requirement_version_id', v_service.current_requirement_version_id
    );

    PERFORM public.service_log_activity(
        p_actor_admin_id, 'service_changes_applied', p_service_id, v_before, v_after
    );

    RETURN jsonb_build_object('applied', true, 'requirement_result', v_req_result);
END;
$fn$;

-- F14. Activate or deactivate a service with full validation and package checks.
CREATE OR REPLACE FUNCTION public.service_set_active(
    p_service_id uuid,
    p_is_active boolean,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_rules jsonb;
    v_req_count integer;
    v_pkg record;
    v_package_names text[] := ARRAY[]::text[];
    v_before jsonb;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);
    IF p_is_active IS NULL THEN
        RAISE EXCEPTION 'Invalid service status.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_service.is_active = p_is_active THEN
        RETURN jsonb_build_object(
            'changed', false,
            'message', CASE WHEN p_is_active THEN 'Service is already active.' ELSE 'Service is already inactive.' END
        );
    END IF;

    IF p_is_active AND NOT EXISTS (
        SELECT 1 FROM public.routes r
         WHERE r.id = v_service.route_id
           AND r.is_active
    ) THEN
        RAISE EXCEPTION 'Activate the route before activating its service.' USING ERRCODE = '23514';
    END IF;

    v_before := jsonb_build_object('is_active', v_service.is_active);

    IF p_is_active THEN
        IF v_service.title_en IS NULL OR btrim(v_service.title_en) = '' THEN
            RAISE EXCEPTION 'Enter a service title before activating.' USING ERRCODE = '23514';
        END IF;

        IF v_service.service_type = 'digital_arrival_card' THEN
            IF v_service.processing_time_min_days IS NULL
               OR v_service.processing_time_max_days IS NULL
               OR v_service.processing_time_unit IS NULL
               OR v_service.processing_time_min_days <= 0
               OR v_service.processing_time_max_days < v_service.processing_time_min_days
               OR v_service.processing_time_unit NOT IN ('calendar_days', 'business_days') THEN
                RAISE EXCEPTION 'Complete the processing time range and unit before activating.'
                    USING ERRCODE = '23514';
            END IF;
            IF v_service.visa_validity_days IS NOT NULL
               OR v_service.permitted_stay_days IS NOT NULL
               OR v_service.entry_type IS NOT NULL THEN
                RAISE EXCEPTION 'Visa-specific travel fields are not allowed for Digital Arrival Card services.'
                    USING ERRCODE = '23514';
            END IF;

            SELECT COALESCE(jsonb_agg(jsonb_build_object(
                'min_age', r.min_age,
                'max_age', r.max_age,
                'government_fee_usd_cents', r.government_fee_usd_cents,
                'service_fee_usd_cents', r.service_fee_usd_cents
            ) ORDER BY r.min_age), '[]'::jsonb)
              INTO v_rules
              FROM public.service_price_rules r
             WHERE r.service_id = p_service_id;
            PERFORM public.service_validate_price_rules(v_rules);
            PERFORM public.service_check_active_packages(p_service_id, v_rules);
        ELSE
            PERFORM public.visa_validate_configuration(p_service_id, false);
            PERFORM public.visa_check_active_packages(p_service_id, false);
        END IF;

        IF v_service.current_requirement_version_id IS NULL THEN
            RAISE EXCEPTION 'Apply a requirement version before activating.' USING ERRCODE = '23514';
        END IF;
        SELECT count(*) INTO v_req_count
          FROM public.service_requirements
         WHERE version_id = v_service.current_requirement_version_id;
        IF v_req_count = 0 THEN
            RAISE EXCEPTION 'The applied requirement version must contain at least one requirement.'
                USING ERRCODE = '23514';
        END IF;

        IF EXISTS (
            SELECT 1
              FROM public.service_requirements r
              JOIN public.requirement_document_types dt
                ON dt.key = r.document_type_key
             WHERE r.version_id = v_service.current_requirement_version_id
               AND NOT dt.is_active
        ) THEN
            RAISE EXCEPTION 'The applied requirement version references an inactive document type. Update the requirements before activating.'
                USING ERRCODE = '23514';
        END IF;

        IF EXISTS (SELECT 1 FROM public.service_pending_configs WHERE service_id = p_service_id)
           OR EXISTS (SELECT 1 FROM public.service_pending_price_rules WHERE service_id = p_service_id)
           OR EXISTS (SELECT 1 FROM public.visa_pending_config_state WHERE service_id = p_service_id)
           OR EXISTS (SELECT 1 FROM public.visa_pending_processing_options WHERE service_id = p_service_id)
           OR EXISTS (SELECT 1 FROM public.visa_pending_entry_options WHERE service_id = p_service_id)
           OR EXISTS (SELECT 1 FROM public.visa_pending_combinations WHERE service_id = p_service_id)
           OR EXISTS (SELECT 1 FROM public.visa_pending_price_rules WHERE service_id = p_service_id) THEN
            RAISE EXCEPTION 'Apply pending changes before activating.' USING ERRCODE = '23514';
        END IF;

        UPDATE public.services SET is_active = true WHERE id = p_service_id;
        PERFORM public.service_log_activity(
            p_actor_admin_id, 'service_activated', p_service_id, v_before,
            jsonb_build_object('is_active', true)
        );
        RETURN jsonb_build_object('changed', true, 'message', 'Service activated.');
    ELSE
        FOR v_pkg IN
            SELECT p.name_en
              FROM public.packages p
              JOIN public.package_items pi ON pi.package_id = p.id
             WHERE pi.service_id = p_service_id
               AND p.is_active
             ORDER BY p.name_en
             FOR UPDATE OF p
        LOOP
            v_package_names := v_package_names || v_pkg.name_en;
        END LOOP;
        IF cardinality(v_package_names) > 0 THEN
            RAISE EXCEPTION 'Cannot deactivate this service because it is included in active package(s) %. Deactivate the package first.',
                array_to_string(ARRAY(SELECT '"' || x || '"' FROM unnest(v_package_names) AS x), ', ')
                USING ERRCODE = '23514';
        END IF;

        UPDATE public.services SET is_active = false WHERE id = p_service_id;
        DELETE FROM public.service_pending_configs WHERE service_id = p_service_id;
        DELETE FROM public.service_pending_price_rules WHERE service_id = p_service_id;
        IF v_service.service_type = 'visa' THEN
            DELETE FROM public.visa_pending_price_rules WHERE service_id = p_service_id;
            DELETE FROM public.visa_pending_combinations WHERE service_id = p_service_id;
            DELETE FROM public.visa_pending_entry_options WHERE service_id = p_service_id;
            DELETE FROM public.visa_pending_processing_options WHERE service_id = p_service_id;
            DELETE FROM public.visa_pending_config_state WHERE service_id = p_service_id;
        END IF;
        PERFORM public.service_log_activity(
            p_actor_admin_id, 'service_deactivated', p_service_id, v_before,
            jsonb_build_object('is_active', false)
        );
        RETURN jsonb_build_object('changed', true, 'message', 'Service deactivated.');
    END IF;
END;
$fn$;

-- F15. Package validation across route, active services, all purchasable Visa
-- combinations, all supported ages, and DAC pricing.
CREATE OR REPLACE FUNCTION public.package_validate(p_package_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_package public.packages%ROWTYPE;
    v_visa_count integer;
    v_dac_count integer;
    v_total_count integer;
    v_visa_service_id uuid;
    v_dac_service_id uuid;
    v_dac_rules jsonb;
    v_min bigint;
BEGIN
    IF p_package_id IS NULL THEN
        RAISE EXCEPTION 'Package is required.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_package FROM public.packages WHERE id = p_package_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Package not found.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.routes r
         WHERE r.id = v_package.route_id
           AND r.is_active
    ) THEN
        RAISE EXCEPTION 'The package route is not active.' USING ERRCODE = '23514';
    END IF;

    SELECT
        count(*) FILTER (WHERE s.service_type = 'visa'),
        count(*) FILTER (WHERE s.service_type = 'digital_arrival_card'),
        count(*)
      INTO v_visa_count, v_dac_count, v_total_count
      FROM public.package_items pi
      JOIN public.services s ON s.id = pi.service_id
     WHERE pi.package_id = p_package_id;

    IF v_total_count <> 2 OR v_visa_count <> 1 OR v_dac_count <> 1 THEN
        RAISE EXCEPTION 'A package must contain exactly one Visa service and one Digital Arrival Card service.'
            USING ERRCODE = '23514';
    END IF;

    SELECT s.id INTO v_visa_service_id
      FROM public.package_items pi
      JOIN public.services s ON s.id = pi.service_id
     WHERE pi.package_id = p_package_id
       AND s.service_type = 'visa';

    SELECT s.id INTO v_dac_service_id
      FROM public.package_items pi
      JOIN public.services s ON s.id = pi.service_id
     WHERE pi.package_id = p_package_id
       AND s.service_type = 'digital_arrival_card';

    IF EXISTS (
        SELECT 1
          FROM public.package_items pi
          JOIN public.services s ON s.id = pi.service_id
         WHERE pi.package_id = p_package_id
           AND (
               s.route_id <> v_package.route_id
               OR pi.nationality_id <> v_package.nationality_id
               OR pi.destination_country_id <> v_package.destination_country_id
           )
    ) THEN
        RAISE EXCEPTION 'All services in a package must belong to the package route.'
            USING ERRCODE = '23514';
    END IF;

    IF EXISTS (
        SELECT 1
          FROM public.package_items pi
          JOIN public.services s ON s.id = pi.service_id
         WHERE pi.package_id = p_package_id
           AND NOT s.is_active
    ) THEN
        RAISE EXCEPTION 'Both services in the package must be active.'
            USING ERRCODE = '23514';
    END IF;

    PERFORM public.visa_validate_configuration(v_visa_service_id, false);

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
        'min_age', r.min_age,
        'max_age', r.max_age,
        'government_fee_usd_cents', r.government_fee_usd_cents,
        'service_fee_usd_cents', r.service_fee_usd_cents
    ) ORDER BY r.min_age), '[]'::jsonb)
      INTO v_dac_rules
      FROM public.service_price_rules r
     WHERE r.service_id = v_dac_service_id;
    PERFORM public.service_validate_price_rules(v_dac_rules);

    v_min := public.package_min_combined_service_fee(
        p_package_id, false, v_dac_service_id, NULL
    );
    IF v_package.service_fee_usd_cents::bigint > v_min THEN
        RAISE EXCEPTION 'Package service fee exceeds the combined component service fees for at least one valid Visa combination and supported age.'
            USING ERRCODE = '23514';
    END IF;

    RETURN jsonb_build_object(
        'valid', true,
        'package_id', p_package_id,
        'visa_service_id', v_visa_service_id,
        'digital_arrival_card_service_id', v_dac_service_id,
        'min_combined_service_fee_usd_cents', v_min
    );
END;
$fn$;

-- F16. Document category management RPCs.
CREATE OR REPLACE FUNCTION public.document_category_create(
    p_key varchar,
    p_name_en varchar,
    p_name_ar varchar,
    p_actor_admin_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_key text := btrim(COALESCE(p_key, ''));
    v_name text := btrim(COALESCE(p_name_en, ''));
    v_name_ar text := NULLIF(btrim(COALESCE(p_name_ar, '')), '');
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    IF v_key !~ '^[a-z][a-z0-9_]*$' OR length(v_key) > 60 THEN
        RAISE EXCEPTION 'Category key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.'
            USING ERRCODE = '22023';
    END IF;
    IF v_name = '' OR length(v_name) > 150 THEN
        RAISE EXCEPTION 'Enter a category name.' USING ERRCODE = '22023';
    END IF;
    IF v_name_ar IS NOT NULL AND length(v_name_ar) > 150 THEN
        RAISE EXCEPTION 'Arabic category name is too long.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.document_categories (key, name_en, name_ar, is_active)
    VALUES (v_key, v_name, v_name_ar, true);

    PERFORM public.admin_log_activity(
        p_actor_admin_id, 'document_category_created', 'document_category',
        NULL, NULL,
        jsonb_build_object(
            'key', v_key, 'name_en', v_name, 'name_ar', v_name_ar, 'is_active', true
        )
    );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.document_category_update(
    p_key varchar,
    p_name_en varchar,
    p_name_ar varchar,
    p_actor_admin_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_key text := btrim(COALESCE(p_key, ''));
    v_name text := btrim(COALESCE(p_name_en, ''));
    v_name_ar text := NULLIF(btrim(COALESCE(p_name_ar, '')), '');
    v_category public.document_categories%ROWTYPE;
    v_before jsonb;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    IF v_name = '' OR length(v_name) > 150 THEN
        RAISE EXCEPTION 'Enter a category name.' USING ERRCODE = '22023';
    END IF;
    IF v_name_ar IS NOT NULL AND length(v_name_ar) > 150 THEN
        RAISE EXCEPTION 'Arabic category name is too long.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_category
      FROM public.document_categories
     WHERE key = v_key
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Document category not found.' USING ERRCODE = 'P0002';
    END IF;

    v_before := jsonb_build_object(
        'key', v_category.key,
        'name_en', v_category.name_en,
        'name_ar', v_category.name_ar,
        'is_active', v_category.is_active
    );

    UPDATE public.document_categories
       SET name_en = v_name,
           name_ar = v_name_ar
     WHERE key = v_key;

    PERFORM public.admin_log_activity(
        p_actor_admin_id, 'document_category_updated', 'document_category',
        NULL, v_before,
        jsonb_build_object(
            'key', v_key, 'name_en', v_name, 'name_ar', v_name_ar,
            'is_active', v_category.is_active
        )
    );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.document_category_set_active(
    p_key varchar,
    p_is_active boolean,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_key text := btrim(COALESCE(p_key, ''));
    v_category public.document_categories%ROWTYPE;
    v_before jsonb;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);
    IF p_is_active IS NULL THEN
        RAISE EXCEPTION 'Invalid category status.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_category
      FROM public.document_categories
     WHERE key = v_key
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Document category not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_category.is_active = p_is_active THEN
        RETURN jsonb_build_object(
            'changed', false,
            'message', CASE WHEN p_is_active THEN 'Category is already active.' ELSE 'Category is already inactive.' END
        );
    END IF;

    IF NOT p_is_active AND EXISTS (
        SELECT 1 FROM public.requirement_document_types dt
         WHERE dt.category_key = v_key
           AND dt.is_active
    ) THEN
        RAISE EXCEPTION 'Move or deactivate the document types in this category before deactivating it.'
            USING ERRCODE = '23514';
    END IF;

    v_before := jsonb_build_object('key', v_category.key, 'is_active', v_category.is_active);
    UPDATE public.document_categories SET is_active = p_is_active WHERE key = v_key;

    PERFORM public.admin_log_activity(
        p_actor_admin_id,
        CASE WHEN p_is_active THEN 'document_category_activated' ELSE 'document_category_deactivated' END,
        'document_category', NULL, v_before, jsonb_build_object('key', v_key, 'is_active', p_is_active)
    );

    RETURN jsonb_build_object(
        'changed', true,
        'message', CASE WHEN p_is_active THEN 'Category activated.' ELSE 'Category deactivated.' END
    );
END;
$fn$;

-- F17. Document type management RPCs.
CREATE OR REPLACE FUNCTION public.document_type_create(
    p_key varchar,
    p_name_en varchar,
    p_name_ar varchar,
    p_category_key varchar,
    p_description_en text,
    p_description_ar text,
    p_icon varchar,
    p_actor_admin_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_key text := btrim(COALESCE(p_key, ''));
    v_name text := btrim(COALESCE(p_name_en, ''));
    v_name_ar text := NULLIF(btrim(COALESCE(p_name_ar, '')), '');
    v_category_key text := btrim(COALESCE(p_category_key, ''));
    v_description_en text := NULLIF(btrim(COALESCE(p_description_en, '')), '');
    v_description_ar text := NULLIF(btrim(COALESCE(p_description_ar, '')), '');
    v_icon text := NULLIF(btrim(COALESCE(p_icon, '')), '');
    v_category_active boolean;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    IF v_key !~ '^[a-z][a-z0-9_]*$' OR length(v_key) > 60 THEN
        RAISE EXCEPTION 'Document type key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.'
            USING ERRCODE = '22023';
    END IF;
    IF v_name = '' OR length(v_name) > 150 THEN
        RAISE EXCEPTION 'Enter a document type name.' USING ERRCODE = '22023';
    END IF;
    IF v_name_ar IS NOT NULL AND length(v_name_ar) > 150 THEN
        RAISE EXCEPTION 'Arabic document type name is too long.' USING ERRCODE = '22023';
    END IF;
    IF v_icon IS NOT NULL AND length(v_icon) > 100 THEN
        RAISE EXCEPTION 'Icon name must be 100 characters or fewer.' USING ERRCODE = '22023';
    END IF;

    SELECT is_active INTO v_category_active
      FROM public.document_categories
     WHERE key = v_category_key;
    IF v_category_active IS NULL THEN
        RAISE EXCEPTION 'Select a document category.' USING ERRCODE = '22023';
    END IF;
    IF NOT v_category_active THEN
        RAISE EXCEPTION 'Inactive document categories cannot be used for new document types.'
            USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.requirement_document_types (
        key, name_en, name_ar, category_key, description_en, description_ar, icon
    ) VALUES (
        v_key, v_name, v_name_ar, v_category_key,
        v_description_en, v_description_ar, v_icon
    );

    PERFORM public.admin_log_activity(
        p_actor_admin_id, 'requirement_document_type_created',
        'requirement_document_type', NULL, NULL,
        jsonb_build_object(
            'key', v_key, 'name_en', v_name, 'name_ar', v_name_ar,
            'category_key', v_category_key,
            'description_en', v_description_en,
            'description_ar', v_description_ar,
            'icon', v_icon,
            'is_active', true
        )
    );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.document_type_update(
    p_key varchar,
    p_name_en varchar,
    p_name_ar varchar,
    p_category_key varchar,
    p_description_en text,
    p_description_ar text,
    p_icon varchar,
    p_actor_admin_id uuid
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_key text := btrim(COALESCE(p_key, ''));
    v_name text := btrim(COALESCE(p_name_en, ''));
    v_name_ar text := NULLIF(btrim(COALESCE(p_name_ar, '')), '');
    v_category_key text := btrim(COALESCE(p_category_key, ''));
    v_description_en text := NULLIF(btrim(COALESCE(p_description_en, '')), '');
    v_description_ar text := NULLIF(btrim(COALESCE(p_description_ar, '')), '');
    v_icon text := NULLIF(btrim(COALESCE(p_icon, '')), '');
    v_doc_type public.requirement_document_types%ROWTYPE;
    v_category_active boolean;
    v_before jsonb;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    IF v_name = '' OR length(v_name) > 150 THEN
        RAISE EXCEPTION 'Enter a document type name.' USING ERRCODE = '22023';
    END IF;
    IF v_name_ar IS NOT NULL AND length(v_name_ar) > 150 THEN
        RAISE EXCEPTION 'Arabic document type name is too long.' USING ERRCODE = '22023';
    END IF;
    IF v_icon IS NOT NULL AND length(v_icon) > 100 THEN
        RAISE EXCEPTION 'Icon name must be 100 characters or fewer.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_doc_type
      FROM public.requirement_document_types
     WHERE key = v_key
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Document type not found.' USING ERRCODE = 'P0002';
    END IF;

    SELECT is_active INTO v_category_active
      FROM public.document_categories
     WHERE key = v_category_key;
    IF v_category_active IS NULL THEN
        RAISE EXCEPTION 'Select a document category.' USING ERRCODE = '22023';
    END IF;
    IF v_category_key IS DISTINCT FROM v_doc_type.category_key AND NOT v_category_active THEN
        RAISE EXCEPTION 'Inactive document categories cannot be used for new document types.'
            USING ERRCODE = '23514';
    END IF;

    v_before := jsonb_build_object(
        'key', v_doc_type.key,
        'name_en', v_doc_type.name_en,
        'name_ar', v_doc_type.name_ar,
        'category_key', v_doc_type.category_key,
        'description_en', v_doc_type.description_en,
        'description_ar', v_doc_type.description_ar,
        'icon', v_doc_type.icon,
        'is_active', v_doc_type.is_active
    );

    UPDATE public.requirement_document_types
       SET name_en = v_name,
           name_ar = v_name_ar,
           category_key = v_category_key,
           description_en = v_description_en,
           description_ar = v_description_ar,
           icon = v_icon
     WHERE key = v_key;

    PERFORM public.admin_log_activity(
        p_actor_admin_id, 'requirement_document_type_updated',
        'requirement_document_type', NULL, v_before,
        jsonb_build_object(
            'key', v_key, 'name_en', v_name, 'name_ar', v_name_ar,
            'category_key', v_category_key,
            'description_en', v_description_en,
            'description_ar', v_description_ar,
            'icon', v_icon,
            'is_active', v_doc_type.is_active
        )
    );
END;
$fn$;

CREATE OR REPLACE FUNCTION public.document_type_set_active(
    p_key varchar,
    p_is_active boolean,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_key text := btrim(COALESCE(p_key, ''));
    v_doc_type public.requirement_document_types%ROWTYPE;
    v_before jsonb;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);
    IF p_is_active IS NULL THEN
        RAISE EXCEPTION 'Invalid document type status.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_doc_type
      FROM public.requirement_document_types
     WHERE key = v_key
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Document type not found.' USING ERRCODE = 'P0002';
    END IF;

    IF v_doc_type.is_active = p_is_active THEN
        RETURN jsonb_build_object(
            'changed', false,
            'message', CASE WHEN p_is_active THEN 'Document type is already active.' ELSE 'Document type is already inactive.' END
        );
    END IF;

    IF NOT p_is_active AND EXISTS (
        SELECT 1
          FROM public.services s
          JOIN public.service_requirement_versions v
            ON v.id = s.current_requirement_version_id
           AND v.status = 'applied'
          JOIN public.service_requirements r
            ON r.version_id = v.id
         WHERE s.is_active
           AND r.document_type_key = v_key
    ) THEN
        RAISE EXCEPTION 'Document type cannot be deactivated while it is referenced by an active service''s effective requirements.'
            USING ERRCODE = '23514';
    END IF;

    IF p_is_active AND NOT EXISTS (
        SELECT 1
          FROM public.document_categories c
         WHERE c.key = v_doc_type.category_key
           AND c.is_active
    ) THEN
        RAISE EXCEPTION 'Reactivate the document category before activating its document types.'
            USING ERRCODE = '23514';
    END IF;

    v_before := jsonb_build_object('key', v_doc_type.key, 'is_active', v_doc_type.is_active);
    UPDATE public.requirement_document_types SET is_active = p_is_active WHERE key = v_key;

    PERFORM public.admin_log_activity(
        p_actor_admin_id,
        CASE WHEN p_is_active THEN 'requirement_document_type_activated' ELSE 'requirement_document_type_deactivated' END,
        'requirement_document_type', NULL, v_before,
        jsonb_build_object('key', v_key, 'is_active', p_is_active)
    );

    RETURN jsonb_build_object(
        'changed', true,
        'message', CASE WHEN p_is_active THEN 'Document type activated.' ELSE 'Document type deactivated.' END
    );
END;
$fn$;

-- -----------------------------------------------------------------------------
-- G. Function privileges: backend only (service_role). No PUBLIC, anon, or
--    authenticated execution.
-- -----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.service_requirement_versions_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.service_requirements_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.requirement_child_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.services_current_requirement_version_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.visa_combinations_enabled_options_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.visa_option_combinations_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.routes_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.visa_price_rules_prevent_overlap() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.visa_pending_price_rules_prevent_overlap() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.document_categories_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.requirement_document_types_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.service_requirements_document_type_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.service_validate_requirement_document_types(uuid) FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.admin_log_activity(uuid, text, text, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.route_create(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.route_set_active(uuid, boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.visa_prepare_pending(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_discard_inactive_pending_changes(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.visa_validate_configuration(uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.price_rules_min_combined_service_fee(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.package_min_combined_service_fee(uuid, boolean, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.visa_check_active_packages(uuid, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_check_active_packages(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_create(uuid, varchar, varchar, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_save_config(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_save_price_rules(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.visa_save_processing_options(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.visa_save_entry_options(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.visa_save_combinations(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.visa_save_price_rules(uuid, varchar, varchar, jsonb, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.visa_resolve_price(uuid, varchar, varchar, date, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_apply_pending_changes(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_set_active(uuid, boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.package_validate(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.document_category_create(varchar, varchar, varchar, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.document_category_update(varchar, varchar, varchar, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.document_category_set_active(varchar, boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.document_type_create(varchar, varchar, varchar, varchar, text, text, varchar, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.document_type_update(varchar, varchar, varchar, varchar, text, text, varchar, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.document_type_set_active(varchar, boolean, uuid) FROM PUBLIC, anon, authenticated;

-- Re-assert the 012 helper and requirement RPC privileges for clarity.
REVOKE ALL ON FUNCTION public.service_assert_manager(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_log_activity(uuid, text, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_validate_price_rules(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_requirement_version_snapshot(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_apply_requirement_draft_locked(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_save_requirement_draft(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_apply_requirement_draft(uuid, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_log_activity(uuid, text, text, uuid, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.route_create(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.route_set_active(uuid, boolean, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.visa_prepare_pending(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_discard_inactive_pending_changes(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.visa_validate_configuration(uuid, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.price_rules_min_combined_service_fee(jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.package_min_combined_service_fee(uuid, boolean, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.visa_check_active_packages(uuid, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_check_active_packages(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_create(uuid, varchar, varchar, uuid, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_save_config(uuid, jsonb, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_save_price_rules(uuid, jsonb, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.visa_save_processing_options(uuid, jsonb, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.visa_save_entry_options(uuid, jsonb, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.visa_save_combinations(uuid, jsonb, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.visa_save_price_rules(uuid, varchar, varchar, jsonb, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.visa_resolve_price(uuid, varchar, varchar, date, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_apply_pending_changes(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_set_active(uuid, boolean, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.package_validate(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.document_category_create(varchar, varchar, varchar, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.document_category_update(varchar, varchar, varchar, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.document_category_set_active(varchar, boolean, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.document_type_create(varchar, varchar, varchar, varchar, text, text, varchar, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.document_type_update(varchar, varchar, varchar, varchar, text, text, varchar, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.document_type_set_active(varchar, boolean, uuid) TO service_role;

GRANT EXECUTE ON FUNCTION public.service_assert_manager(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_log_activity(uuid, text, uuid, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_validate_price_rules(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_requirement_version_snapshot(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_validate_requirement_document_types(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_apply_requirement_draft_locked(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_save_requirement_draft(uuid, jsonb, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_apply_requirement_draft(uuid, uuid) TO service_role;

COMMIT;

-- -----------------------------------------------------------------------------
-- Verification queries (read-only; run after applying, not part of the migration)
--
--   -- 1. New tables exist, are owned by postgres, and have RLS enabled.
--   SELECT c.relname, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity
--     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public'
--      AND c.relname IN (
--          'routes', 'document_categories',
--          'visa_processing_options', 'visa_pending_processing_options',
--          'visa_entry_options', 'visa_pending_entry_options',
--          'visa_combinations', 'visa_pending_combinations',
--          'visa_price_rules', 'visa_pending_price_rules',
--          'visa_pending_config_state'
--      )
--    ORDER BY c.relname;
--
--   -- 2. anon and authenticated have no table privileges on any new table.
--   SELECT table_name, grantee, privilege_type
--     FROM information_schema.role_table_grants
--    WHERE table_schema = 'public'
--      AND table_name IN (
--          'routes', 'document_categories',
--          'visa_processing_options', 'visa_pending_processing_options',
--          'visa_entry_options', 'visa_pending_entry_options',
--          'visa_combinations', 'visa_pending_combinations',
--          'visa_price_rules', 'visa_pending_price_rules',
--          'visa_pending_config_state'
--      )
--      AND grantee IN ('anon', 'authenticated')
--    ORDER BY table_name, grantee, privilege_type;
--
--   -- 3. Test service cleanup: expect 0 rows for the exact test ID.
--   SELECT id, service_type, title_en
--     FROM public.services
--    WHERE id = '43af79e5-57d5-4ffb-9358-8edd1b5f91ce';
--
--   -- 4. Every service and package references a route with matching pair.
--   SELECT count(*) AS inconsistent_services
--     FROM public.services s
--     LEFT JOIN public.routes r ON r.id = s.route_id
--    WHERE r.id IS NULL
--       OR r.nationality_id <> s.nationality_id
--       OR r.destination_country_id <> s.destination_country_id;
--
--   SELECT count(*) AS inconsistent_packages
--     FROM public.packages p
--     LEFT JOIN public.routes r ON r.id = p.route_id
--    WHERE r.id IS NULL
--       OR r.nationality_id <> p.nationality_id
--       OR r.destination_country_id <> p.destination_country_id;
--
--   -- 5. Six document categories seeded and existing document types assigned.
--   SELECT key, name_en, name_ar, is_active
--     FROM public.document_categories
--    ORDER BY key;
--
--   SELECT key, name_en, category_key, is_active
--     FROM public.requirement_document_types
--    ORDER BY key;
--
--   -- 6. No default Visa configuration was invented for any service.
--   SELECT
--       (SELECT count(*) FROM public.visa_processing_options) AS processing_rows,
--       (SELECT count(*) FROM public.visa_entry_options) AS entry_rows,
--       (SELECT count(*) FROM public.visa_combinations) AS combination_rows,
--       (SELECT count(*) FROM public.visa_price_rules) AS price_rows;
--
--   -- 7. Expected constraints exist (duplicate route, route/service consistency,
--   --    one service type per route, Visa combination FKs, doc category FK).
--   SELECT conname, conrelid::regclass AS table_name, contype
--     FROM pg_constraint
--    WHERE conname IN (
--        'routes_nationality_destination_key',
--        'routes_id_route_key',
--        'services_route_id_fkey',
--        'services_route_service_type_key',
--        'packages_route_id_fkey',
--        'services_id_service_type_key',
--        'visa_combinations_processing_fkey',
--        'visa_combinations_entry_fkey',
--        'visa_price_rules_combination_fkey',
--        'visa_pending_price_rules_combination_fkey',
--        'requirement_document_types_category_key_fkey'
--    )
--    ORDER BY conname;
--
--   -- 8. Expected triggers exist (updated_at, overlap guards, document guards,
--   --    inactive document type guard on service requirements).
--   SELECT tgname, tgrelid::regclass AS table_name
--     FROM pg_trigger
--    WHERE NOT tgisinternal
--      AND tgname IN (
--          'set_routes_updated_at',
--          'routes_guard_trg',
--          'service_requirement_versions_guard_trg',
--          'service_requirements_guard_trg',
--          'requirement_conditions_guard_trg',
--          'requirement_options_guard_trg',
--          'services_current_requirement_version_guard_trg',
--          'visa_combinations_enabled_options_guard_trg',
--          'visa_pending_combinations_enabled_options_guard_trg',
--          'visa_processing_options_combinations_guard_trg',
--          'visa_pending_processing_options_combinations_guard_trg',
--          'visa_entry_options_combinations_guard_trg',
--          'visa_pending_entry_options_combinations_guard_trg',
--          'visa_price_rules_prevent_overlap_trg',
--          'visa_price_rules_prevent_overlap_update_trg',
--          'visa_pending_price_rules_prevent_overlap_trg',
--          'visa_pending_price_rules_prevent_overlap_update_trg',
--          'document_categories_guard_trg',
--          'requirement_document_types_guard_trg',
--          'service_requirements_document_type_guard_trg'
--      )
--    ORDER BY tgname;
--
--   -- 9. No new function executable by anon or authenticated; old entry points
--   --    service_create(uuid, uuid, varchar, varchar, uuid, integer, integer),
--   --    service_create_document_type(varchar, varchar, varchar, uuid),
--   --    package_min_combined_service_fee(uuid, uuid, jsonb), and
--   --    visa_prepare_pending(uuid) are gone.
--   SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args,
--          r.rolname AS grantee
--     FROM pg_proc p
--     JOIN pg_namespace n ON n.oid = p.pronamespace
--     CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS acl
--     JOIN pg_roles r ON r.oid = acl.grantee
--    WHERE n.nspname = 'public'
--      AND p.proname IN (
--          'route_create', 'route_set_active',
--          'visa_prepare_pending', 'service_discard_inactive_pending_changes',
--          'visa_save_processing_options', 'visa_save_entry_options',
--          'visa_save_combinations', 'visa_save_price_rules',
--          'visa_resolve_price', 'package_validate',
--          'document_category_create', 'document_category_update',
--          'document_category_set_active', 'document_type_create',
--          'document_type_update', 'document_type_set_active',
--          'service_create'
--      )
--      AND r.rolname IN ('anon', 'authenticated')
--    ORDER BY p.proname, grantee;
--
--   -- 10. Active Visa services whose new configuration is incomplete (should be
--   --       empty after review; any existing legacy Visa service needs options
--   --       and pricing configured before sale).
--   SELECT s.id, s.title_en, s.is_active
--     FROM public.services s
--    WHERE s.service_type = 'visa'
--      AND s.is_active
--      AND NOT EXISTS (
--          SELECT 1
--            FROM public.visa_combinations c
--            JOIN public.visa_processing_options p
--              ON p.service_id = c.service_id AND p.processing_level = c.processing_level
--            JOIN public.visa_entry_options e
--              ON e.service_id = c.service_id AND e.entry_type = c.entry_type
--           WHERE c.service_id = s.id
--             AND c.is_enabled AND p.is_enabled AND e.is_enabled
--      );
--
--   -- 11. Official requirement apply is SECURITY DEFINER owned by postgres,
--   --     the one-argument visa_prepare_pending no longer exists, and no
--   --     enabled combination references a disabled option.
--   SELECT p.proname, pg_get_userbyid(p.proowner) AS owner, p.prosecdef
--     FROM pg_proc p
--     JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public'
--      AND p.oid IN (
--          'public.service_apply_requirement_draft_locked(uuid, uuid)'::regprocedure,
--          'public.visa_prepare_pending(uuid, uuid)'::regprocedure,
--          'public.service_discard_inactive_pending_changes(uuid, uuid)'::regprocedure
--      );
--
--   SELECT count(*) AS obsolete_prepare_pending_signatures
--     FROM pg_proc p
--     JOIN pg_namespace n ON n.oid = p.pronamespace
--    WHERE n.nspname = 'public'
--      AND p.proname = 'visa_prepare_pending'
--      AND p.pronargs = 1
--      AND p.proargtypes[0] = 'uuid'::regtype::oid;
--
--   SELECT count(*) AS enabled_combinations_with_disabled_options
--     FROM public.visa_combinations c
--     LEFT JOIN public.visa_processing_options p
--       ON p.service_id = c.service_id AND p.processing_level = c.processing_level
--     LEFT JOIN public.visa_entry_options e
--       ON e.service_id = c.service_id AND e.entry_type = c.entry_type
--    WHERE c.is_enabled
--      AND (p.service_id IS NULL OR NOT p.is_enabled
--           OR e.service_id IS NULL OR NOT e.is_enabled);
-- -----------------------------------------------------------------------------
