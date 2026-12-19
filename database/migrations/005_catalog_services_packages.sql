-- =============================================================================
-- Migration 005: services, packages, package_items
--
-- STATUS: Applied manually to the live Supabase database via SQL Editor as postgres;
--         verified with read-only queries on 2026-12-17. Migration-history record
--         not verified. Do not rerun against the live database (see
--         database/recovery/RECOVERY_NOTES.md, Migration status).
--
-- Source: docs/database/services-packages.md (Sections 2, 3, and 0.1).
--
-- Run only:
--   - as postgres (Supabase SQL Editor), after review;
--   - after migration 004 is applied (admin_users, activity_log) and after
--     public.set_updated_at() exists (migration 003);
--   - after N28 (no hard delete; deactivate only) and N29 (backend-only catalog
--     access) are confirmed, and the per-table grants below are approved (N31).
--
-- Depends on existing tables: nationalities(id), countries(id).
--
-- Enforced by the database:
--   - one service per (nationality, destination, service_type);
--   - a package's items are on the package's own route (composite FKs);
--   - a package holds at most one service of each type (follows from the unique
--     route + type key on services and the PK on package_items).
--
-- Enforced by the backend, in transactions with row locks (services-packages.md 3.1):
--   - package activation (exactly one visa and one arrival card, both active);
--   - package fee <= sum of item service fees;
--   - service fee reduction and service deactivation checks against active packages.
-- =============================================================================

BEGIN;

-- Guard: must run as postgres, and migration 003's function must exist.
DO $$
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Migration 005 must run as postgres (current_user = %)', current_user;
    END IF;
    IF to_regprocedure('public.set_updated_at()') IS NULL THEN
        RAISE EXCEPTION 'public.set_updated_at() is missing. Apply migration 003 first.';
    END IF;
    IF to_regclass('public.activity_log') IS NULL THEN
        RAISE EXCEPTION 'activity_log is missing. Apply migration 004 first.';
    END IF;
END
$$;

-- -----------------------------------------------------------------------------
-- B1. services
-- The sellable unit: one route (nationality + destination country) and one
-- service type, with a government fee and a Blu Visa service fee (USD cents).
-- is_active defaults to false: explicit approval before sale.
-- -----------------------------------------------------------------------------

CREATE TABLE public.services (
    id                       uuid         NOT NULL DEFAULT gen_random_uuid(),
    nationality_id           uuid         NOT NULL,
    destination_country_id   uuid         NOT NULL,
    service_type             varchar(30)  NOT NULL,
    government_fee_usd_cents integer      NOT NULL,
    service_fee_usd_cents    integer      NOT NULL,
    is_active                boolean      NOT NULL DEFAULT false,
    created_at               timestamptz  NOT NULL DEFAULT now(),
    updated_at               timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT services_pkey PRIMARY KEY (id),
    CONSTRAINT services_route_type_key
        UNIQUE (nationality_id, destination_country_id, service_type),
    -- Composite FK target for package_items. Not a separate business rule.
    CONSTRAINT services_id_route_key
        UNIQUE (id, nationality_id, destination_country_id),
    CONSTRAINT services_nationality_id_fkey
        FOREIGN KEY (nationality_id) REFERENCES public.nationalities(id) ON DELETE RESTRICT,
    CONSTRAINT services_destination_country_id_fkey
        FOREIGN KEY (destination_country_id) REFERENCES public.countries(id) ON DELETE RESTRICT,
    CONSTRAINT services_service_type_check
        CHECK (service_type IN ('visa', 'digital_arrival_card')),
    CONSTRAINT services_government_fee_check
        CHECK (government_fee_usd_cents >= 0),
    CONSTRAINT services_service_fee_check
        CHECK (service_fee_usd_cents >= 0)
);

-- The unique key above leads with nationality_id. This index supports the FK on
-- destination_country_id.
CREATE INDEX services_destination_country_id_idx ON public.services (destination_country_id);

CREATE TRIGGER set_services_updated_at
    BEFORE UPDATE ON public.services
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- B2. packages
-- A named bundle on one route. Stores only its own Blu Visa service fee.
-- Government fees and discounts are derived at read time and never stored.
-- -----------------------------------------------------------------------------

CREATE TABLE public.packages (
    id                       uuid         NOT NULL DEFAULT gen_random_uuid(),
    nationality_id           uuid         NOT NULL,
    destination_country_id   uuid         NOT NULL,
    slug                     varchar(180) NOT NULL,
    name_en                  varchar(150) NOT NULL,
    name_ar                  varchar(150),
    service_fee_usd_cents    integer      NOT NULL,
    is_active                boolean      NOT NULL DEFAULT false,
    created_at               timestamptz  NOT NULL DEFAULT now(),
    updated_at               timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT packages_pkey PRIMARY KEY (id),
    CONSTRAINT packages_slug_key UNIQUE (slug),
    -- Composite FK target for package_items.
    CONSTRAINT packages_id_route_key
        UNIQUE (id, nationality_id, destination_country_id),
    CONSTRAINT packages_nationality_id_fkey
        FOREIGN KEY (nationality_id) REFERENCES public.nationalities(id) ON DELETE RESTRICT,
    CONSTRAINT packages_destination_country_id_fkey
        FOREIGN KEY (destination_country_id) REFERENCES public.countries(id) ON DELETE RESTRICT,
    CONSTRAINT packages_service_fee_check
        CHECK (service_fee_usd_cents >= 0)
);

CREATE INDEX packages_route_idx ON public.packages (nationality_id, destination_country_id);

-- Supports the FK on destination_country_id (packages_route_idx leads with nationality_id).
CREATE INDEX packages_destination_country_id_idx ON public.packages (destination_country_id);

CREATE TRIGGER set_packages_updated_at
    BEFORE UPDATE ON public.packages
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- B3. package_items
-- Links a package to its services. The composite FKs make a cross-route item
-- impossible. Rows are replaced, not updated, so there is no updated_at.
-- -----------------------------------------------------------------------------

CREATE TABLE public.package_items (
    package_id              uuid        NOT NULL,
    service_id              uuid        NOT NULL,
    nationality_id          uuid        NOT NULL,
    destination_country_id  uuid        NOT NULL,
    created_at              timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT package_items_pkey PRIMARY KEY (package_id, service_id),
    CONSTRAINT package_items_package_route_fkey
        FOREIGN KEY (package_id, nationality_id, destination_country_id)
        REFERENCES public.packages (id, nationality_id, destination_country_id)
        ON DELETE CASCADE,
    CONSTRAINT package_items_service_route_fkey
        FOREIGN KEY (service_id, nationality_id, destination_country_id)
        REFERENCES public.services (id, nationality_id, destination_country_id)
        ON DELETE RESTRICT
);

CREATE INDEX package_items_service_id_idx ON public.package_items (service_id);

-- -----------------------------------------------------------------------------
-- Row Level Security and grants (all three tables)
-- RLS is enabled. No policies are created, so anon and authenticated see nothing.
-- Their grants are revoked explicitly (N31), not left to default privileges.
-- service_role (backend only) receives only what the catalog workflow needs:
--   services, packages:  SELECT, INSERT, UPDATE (no DELETE; deactivate instead, N28)
--   package_items:       SELECT, INSERT, DELETE (items are removed from draft packages)
-- No TRUNCATE on the three new tables for any role used by the backend.
-- (service_role keeps TRUNCATE on the four existing reference tables; see 003 section A.)
-- -----------------------------------------------------------------------------

ALTER TABLE public.services      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packages      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.package_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.services, public.packages, public.package_items
    FROM anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE ON TABLE public.services, public.packages TO service_role;
GRANT SELECT, INSERT, DELETE ON TABLE public.package_items TO service_role;

COMMIT;

-- -----------------------------------------------------------------------------
-- Verification (read-only; run after applying, not part of the migration)
--
--   -- Expect: postgres owns all three; RLS enabled.
--   SELECT c.relname, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity
--     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public'
--      AND c.relname IN ('services', 'packages', 'package_items');
--
--   -- Expect: no rows for anon or authenticated.
--   SELECT table_name, grantee, privilege_type
--     FROM information_schema.role_table_grants
--    WHERE table_schema = 'public'
--      AND table_name IN ('services', 'packages', 'package_items')
--      AND grantee IN ('anon', 'authenticated', 'service_role')
--    ORDER BY table_name, grantee, privilege_type;
--
--   -- Expect: two updated_at triggers, and no unexpected triggers.
--   SELECT tgname, tgrelid::regclass FROM pg_trigger
--    WHERE tgname IN ('set_services_updated_at', 'set_packages_updated_at')
--      AND NOT tgisinternal;
-- -----------------------------------------------------------------------------
