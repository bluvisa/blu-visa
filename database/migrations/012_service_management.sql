-- =============================================================================
-- Migration 012: service management (catalog, age pricing, requirements)
--
-- STATUS: NOT APPLIED. Written in the repository only. Do not run until:
--         1. The live Supabase schema has been verified read-only.
--         2. Migration 011 status has been reconciled against the live database.
--         3. This file has been reviewed.
--         Run manually in the Supabase SQL Editor as postgres.
--         Do not rerun against the live database once applied.
--
-- Requirement source: Blu Visa Service Management Specification (approved design
-- baseline), sections 5 to 10.
--
-- Numbering: 006-010 remain reserved for the reference-data plan; 011 is the
-- admin login lockout migration. 012 is the next safe number. This migration
-- does not depend on 011.
--
-- Depends on:
--   - migration 003: public.set_updated_at()
--   - migration 004: public.admin_users, public.activity_log
--   - migration 005: public.services, public.packages, public.package_items
--   - existing reference tables: public.nationalities, public.countries
--
-- Strategy: expand-and-migrate. Legacy services.government_fee_usd_cents and
-- services.service_fee_usd_cents remain in place and are not dropped here.
-- Existing services keep their IDs, route identity, is_active state, and
-- package relationships. Each existing service receives:
--   - a backfilled title_en;
--   - one all-ages price rule from the legacy flat fees;
--   - an empty draft requirement working copy.
--
-- Security: RLS is enabled on every new table. anon and authenticated receive
-- no table privileges and no policies. service_role is the backend-only role
-- and receives only the privileges needed by the server actions. All RPC
-- functions are revoked from PUBLIC, anon, and authenticated, and granted only
-- to service_role. Every mutation function re-checks the acting admin's role
-- inside the database and writes its Activity Log entry in the same
-- transaction.
-- =============================================================================

BEGIN;

-- Guard: must run as postgres, and the dependencies must exist.
DO $guard$
BEGIN
    IF current_user <> 'postgres' THEN
        RAISE EXCEPTION 'Migration 012 must run as postgres (current_user = %)', current_user;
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
END
$guard$;

-- -----------------------------------------------------------------------------
-- A. Extend services with service configuration columns
-- -----------------------------------------------------------------------------

ALTER TABLE public.services
    ADD COLUMN title_en varchar(200),
    ADD COLUMN title_ar varchar(200),
    ADD COLUMN description_en text,
    ADD COLUMN description_ar text,
    ADD COLUMN processing_time_min_days integer,
    ADD COLUMN processing_time_max_days integer,
    ADD COLUMN processing_time_unit varchar(20),
    ADD COLUMN visa_validity_days integer,
    ADD COLUMN permitted_stay_days integer,
    ADD COLUMN entry_type varchar(20);

ALTER TABLE public.services
    ADD CONSTRAINT services_processing_time_unit_check
        CHECK (processing_time_unit IS NULL OR processing_time_unit IN ('calendar_days', 'business_days')),
    ADD CONSTRAINT services_processing_time_range_check
        CHECK (
            (processing_time_min_days IS NULL OR processing_time_min_days > 0)
            AND (processing_time_max_days IS NULL OR processing_time_max_days > 0)
            AND (
                processing_time_min_days IS NULL
                OR processing_time_max_days IS NULL
                OR processing_time_max_days >= processing_time_min_days
            )
        ),
    ADD CONSTRAINT services_visa_travel_fields_check
        CHECK (
            (visa_validity_days IS NULL OR visa_validity_days > 0)
            AND (permitted_stay_days IS NULL OR permitted_stay_days > 0)
            AND (entry_type IS NULL OR entry_type IN ('single', 'double', 'multiple'))
        ),
    ADD CONSTRAINT services_digital_arrival_card_travel_fields_check
        CHECK (
            service_type <> 'digital_arrival_card'
            OR (
                visa_validity_days IS NULL
                AND permitted_stay_days IS NULL
                AND entry_type IS NULL
            )
        );

-- Backfill a valid title for every existing service from its route and type.
UPDATE public.services s
   SET title_en = left(
       CASE s.service_type
           WHEN 'visa' THEN 'Visa'
           ELSE 'Digital Arrival Card'
       END
       || ' — '
       || COALESCE(n.name_en, 'Unknown nationality')
       || ' to '
       || COALESCE(c.name_en, 'Unknown destination'),
       200
   )
  FROM public.nationalities n, public.countries c
 WHERE n.id = s.nationality_id
   AND c.id = s.destination_country_id
   AND s.title_en IS NULL;

UPDATE public.services
   SET title_en = CASE service_type
       WHEN 'visa' THEN 'Visa service'
       ELSE 'Digital Arrival Card service'
   END
 WHERE title_en IS NULL;

ALTER TABLE public.services
    ALTER COLUMN title_en SET NOT NULL,
    ADD CONSTRAINT services_title_en_not_blank_check
        CHECK (length(btrim(title_en)) > 0);

-- -----------------------------------------------------------------------------
-- B. Age-based pricing: effective rules and pending rules for active services
-- -----------------------------------------------------------------------------

CREATE TABLE public.service_price_rules (
    id                       uuid        NOT NULL DEFAULT gen_random_uuid(),
    service_id               uuid        NOT NULL,
    min_age                  integer     NOT NULL,
    max_age                  integer,
    government_fee_usd_cents integer     NOT NULL,
    service_fee_usd_cents    integer     NOT NULL,
    created_at               timestamptz NOT NULL DEFAULT now(),
    updated_at               timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT service_price_rules_pkey PRIMARY KEY (id),
    CONSTRAINT service_price_rules_service_id_fkey
        FOREIGN KEY (service_id) REFERENCES public.services(id) ON DELETE RESTRICT,
    CONSTRAINT service_price_rules_min_age_check CHECK (min_age >= 0 AND min_age <= 150),
    CONSTRAINT service_price_rules_max_age_check
        CHECK (max_age IS NULL OR (max_age >= min_age AND max_age <= 150)),
    CONSTRAINT service_price_rules_government_fee_check
        CHECK (government_fee_usd_cents >= 0),
    CONSTRAINT service_price_rules_service_fee_check
        CHECK (service_fee_usd_cents >= 0)
);

CREATE INDEX service_price_rules_service_id_idx
    ON public.service_price_rules (service_id);

CREATE TABLE public.service_pending_price_rules (
    id                       uuid        NOT NULL DEFAULT gen_random_uuid(),
    service_id               uuid        NOT NULL,
    min_age                  integer     NOT NULL,
    max_age                  integer,
    government_fee_usd_cents integer     NOT NULL,
    service_fee_usd_cents    integer     NOT NULL,
    created_at               timestamptz NOT NULL DEFAULT now(),
    updated_at               timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT service_pending_price_rules_pkey PRIMARY KEY (id),
    CONSTRAINT service_pending_price_rules_service_id_fkey
        FOREIGN KEY (service_id) REFERENCES public.services(id) ON DELETE RESTRICT,
    CONSTRAINT service_pending_price_rules_min_age_check CHECK (min_age >= 0 AND min_age <= 150),
    CONSTRAINT service_pending_price_rules_max_age_check
        CHECK (max_age IS NULL OR (max_age >= min_age AND max_age <= 150)),
    CONSTRAINT service_pending_price_rules_government_fee_check
        CHECK (government_fee_usd_cents >= 0),
    CONSTRAINT service_pending_price_rules_service_fee_check
        CHECK (service_fee_usd_cents >= 0)
);

CREATE INDEX service_pending_price_rules_service_id_idx
    ON public.service_pending_price_rules (service_id);

CREATE TRIGGER set_service_price_rules_updated_at
    BEFORE UPDATE ON public.service_price_rules
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER set_service_pending_price_rules_updated_at
    BEFORE UPDATE ON public.service_pending_price_rules
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- Database-level protection against overlapping age ranges. The service row is
-- locked so concurrent writers for the same service are serialized.
CREATE OR REPLACE FUNCTION public.service_price_rules_prevent_overlap()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    PERFORM 1 FROM public.services s WHERE s.id = NEW.service_id FOR UPDATE;
    IF EXISTS (
        SELECT 1
          FROM public.service_price_rules r
         WHERE r.service_id = NEW.service_id
           AND r.id <> NEW.id
           AND r.min_age <= COALESCE(NEW.max_age, 2147483647)
           AND COALESCE(r.max_age, 2147483647) >= NEW.min_age
    ) THEN
        RAISE EXCEPTION 'Age price rules must not overlap for this service.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$fn$;

CREATE TRIGGER service_price_rules_prevent_overlap_trg
    BEFORE INSERT OR UPDATE ON public.service_price_rules
    FOR EACH ROW
    EXECUTE FUNCTION public.service_price_rules_prevent_overlap();

CREATE OR REPLACE FUNCTION public.service_pending_price_rules_prevent_overlap()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    PERFORM 1 FROM public.services s WHERE s.id = NEW.service_id FOR UPDATE;
    IF EXISTS (
        SELECT 1
          FROM public.service_pending_price_rules r
         WHERE r.service_id = NEW.service_id
           AND r.id <> NEW.id
           AND r.min_age <= COALESCE(NEW.max_age, 2147483647)
           AND COALESCE(r.max_age, 2147483647) >= NEW.min_age
    ) THEN
        RAISE EXCEPTION 'Age price rules must not overlap for this service.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END;
$fn$;

CREATE TRIGGER service_pending_price_rules_prevent_overlap_trg
    BEFORE INSERT OR UPDATE ON public.service_pending_price_rules
    FOR EACH ROW
    EXECUTE FUNCTION public.service_pending_price_rules_prevent_overlap();

-- Backfill: existing flat government and service fees become one all-ages rule.
INSERT INTO public.service_price_rules (
    service_id, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents
)
SELECT id, 0, NULL, government_fee_usd_cents, service_fee_usd_cents
  FROM public.services;

-- -----------------------------------------------------------------------------
-- C. Pending configuration for active services
-- -----------------------------------------------------------------------------

CREATE TABLE public.service_pending_configs (
    service_id               uuid         NOT NULL,
    title_en                 varchar(200) NOT NULL,
    title_ar                 varchar(200),
    description_en           text,
    description_ar           text,
    processing_time_min_days integer,
    processing_time_max_days integer,
    processing_time_unit     varchar(20),
    visa_validity_days       integer,
    permitted_stay_days      integer,
    entry_type               varchar(20),
    created_at               timestamptz  NOT NULL DEFAULT now(),
    updated_at               timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT service_pending_configs_pkey PRIMARY KEY (service_id),
    CONSTRAINT service_pending_configs_service_id_fkey
        FOREIGN KEY (service_id) REFERENCES public.services(id) ON DELETE RESTRICT,
    CONSTRAINT service_pending_configs_title_en_check
        CHECK (length(btrim(title_en)) > 0),
    CONSTRAINT service_pending_configs_processing_time_unit_check
        CHECK (processing_time_unit IS NULL OR processing_time_unit IN ('calendar_days', 'business_days')),
    CONSTRAINT service_pending_configs_processing_time_range_check
        CHECK (
            (processing_time_min_days IS NULL OR processing_time_min_days > 0)
            AND (processing_time_max_days IS NULL OR processing_time_max_days > 0)
            AND (
                processing_time_min_days IS NULL
                OR processing_time_max_days IS NULL
                OR processing_time_max_days >= processing_time_min_days
            )
        ),
    CONSTRAINT service_pending_configs_visa_travel_fields_check
        CHECK (
            (visa_validity_days IS NULL OR visa_validity_days > 0)
            AND (permitted_stay_days IS NULL OR permitted_stay_days > 0)
            AND (entry_type IS NULL OR entry_type IN ('single', 'double', 'multiple'))
        )
);

CREATE TRIGGER set_service_pending_configs_updated_at
    BEFORE UPDATE ON public.service_pending_configs
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- -----------------------------------------------------------------------------
-- D. Requirement document types (administrator-controlled configuration)
-- -----------------------------------------------------------------------------

CREATE TABLE public.requirement_document_types (
    key        varchar(60)  NOT NULL,
    name_en    varchar(150) NOT NULL,
    name_ar    varchar(150),
    is_active  boolean      NOT NULL DEFAULT true,
    created_at timestamptz  NOT NULL DEFAULT now(),
    updated_at timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT requirement_document_types_pkey PRIMARY KEY (key),
    CONSTRAINT requirement_document_types_key_format_check
        CHECK (key ~ '^[a-z][a-z0-9_]*$'),
    CONSTRAINT requirement_document_types_name_en_check
        CHECK (length(btrim(name_en)) > 0)
);

CREATE TRIGGER set_requirement_document_types_updated_at
    BEFORE UPDATE ON public.requirement_document_types
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

-- Starter types from the approved specification examples. Administrators can
-- add more types through the Requirements tab.
INSERT INTO public.requirement_document_types (key, name_en)
VALUES
    ('passport', 'Passport'),
    ('personal_photograph', 'Personal photograph'),
    ('flight_ticket', 'Flight ticket'),
    ('hotel_reservation', 'Hotel reservation');

-- -----------------------------------------------------------------------------
-- E. Versioned requirements
--   service_requirement_versions: one editable draft per service, plus
--     immutable applied versions.
--   service_requirements: fields/documents in a version.
--   requirement_conditions: gender, minimum age, maximum age (AND logic).
--   requirement_options: options for single/multi select fields.
-- -----------------------------------------------------------------------------

CREATE TABLE public.service_requirement_versions (
    id            uuid        NOT NULL DEFAULT gen_random_uuid(),
    service_id    uuid        NOT NULL,
    version_number integer,
    status        varchar(10) NOT NULL,
    applied_at    timestamptz,
    applied_by    uuid,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT service_requirement_versions_pkey PRIMARY KEY (id),
    CONSTRAINT service_requirement_versions_service_id_fkey
        FOREIGN KEY (service_id) REFERENCES public.services(id) ON DELETE RESTRICT,
    CONSTRAINT service_requirement_versions_applied_by_fkey
        FOREIGN KEY (applied_by) REFERENCES public.admin_users(id) ON DELETE RESTRICT,
    CONSTRAINT service_requirement_versions_id_service_key UNIQUE (id, service_id),
    CONSTRAINT service_requirement_versions_status_check
        CHECK (status IN ('draft', 'applied')),
    CONSTRAINT service_requirement_versions_state_check
        CHECK (
            (
                status = 'draft'
                AND version_number IS NULL
                AND applied_at IS NULL
                AND applied_by IS NULL
            )
            OR (
                status = 'applied'
                AND version_number IS NOT NULL
                AND version_number >= 1
                AND applied_at IS NOT NULL
                AND applied_by IS NOT NULL
            )
        )
);

CREATE UNIQUE INDEX service_requirement_versions_service_version_key
    ON public.service_requirement_versions (service_id, version_number)
    WHERE status = 'applied';

CREATE UNIQUE INDEX service_requirement_versions_one_draft_key
    ON public.service_requirement_versions (service_id)
    WHERE status = 'draft';

CREATE INDEX service_requirement_versions_service_status_idx
    ON public.service_requirement_versions (service_id, status);

CREATE TRIGGER set_service_requirement_versions_updated_at
    BEFORE UPDATE ON public.service_requirement_versions
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.service_requirements (
    id                  uuid         NOT NULL DEFAULT gen_random_uuid(),
    version_id          uuid         NOT NULL,
    requirement_key     varchar(100) NOT NULL,
    category            varchar(30)  NOT NULL,
    name_en             varchar(150) NOT NULL,
    name_ar             varchar(150),
    field_type          varchar(30),
    document_type_key   varchar(60),
    sharing_scope       varchar(20)  NOT NULL,
    allowed_formats     text[],
    max_file_size_mb    integer,
    max_file_count      integer,
    display_order       integer      NOT NULL DEFAULT 0,
    created_at          timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT service_requirements_pkey PRIMARY KEY (id),
    CONSTRAINT service_requirements_version_id_fkey
        FOREIGN KEY (version_id) REFERENCES public.service_requirement_versions(id) ON DELETE CASCADE,
    CONSTRAINT service_requirements_document_type_key_fkey
        FOREIGN KEY (document_type_key) REFERENCES public.requirement_document_types(key) ON DELETE RESTRICT,
    CONSTRAINT service_requirements_key_format_check
        CHECK (requirement_key ~ '^[a-z][a-z0-9_]*$'),
    CONSTRAINT service_requirements_category_check
        CHECK (category IN ('traveler_information', 'document')),
    CONSTRAINT service_requirements_sharing_scope_check
        CHECK (sharing_scope IN ('shared', 'service_specific')),
    CONSTRAINT service_requirements_field_type_check
        CHECK (
            field_type IS NULL
            OR field_type IN ('text', 'number', 'date', 'phone', 'email', 'country', 'address', 'single_select', 'multi_select')
        ),
    CONSTRAINT service_requirements_name_en_check
        CHECK (length(btrim(name_en)) > 0),
    CONSTRAINT service_requirements_shape_check
        CHECK (
            (
                category = 'traveler_information'
                AND field_type IS NOT NULL
                AND document_type_key IS NULL
                AND allowed_formats IS NULL
                AND max_file_size_mb IS NULL
                AND max_file_count IS NULL
            )
            OR (
                category = 'document'
                AND field_type IS NULL
                AND document_type_key IS NOT NULL
                AND allowed_formats IS NOT NULL
                AND cardinality(allowed_formats) > 0
                AND max_file_size_mb IS NOT NULL
                AND max_file_size_mb >= 1
                AND max_file_size_mb <= 100
                AND max_file_count IS NOT NULL
                AND max_file_count >= 1
            )
        ),
    CONSTRAINT service_requirements_version_key_unique
        UNIQUE (version_id, requirement_key)
);

CREATE INDEX service_requirements_version_id_idx
    ON public.service_requirements (version_id);

CREATE TABLE public.requirement_conditions (
    id             uuid        NOT NULL DEFAULT gen_random_uuid(),
    requirement_id uuid        NOT NULL,
    condition_type varchar(20) NOT NULL,
    gender_value   varchar(10),
    age_value      integer,
    created_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT requirement_conditions_pkey PRIMARY KEY (id),
    CONSTRAINT requirement_conditions_requirement_id_fkey
        FOREIGN KEY (requirement_id) REFERENCES public.service_requirements(id) ON DELETE CASCADE,
    CONSTRAINT requirement_conditions_type_check
        CHECK (condition_type IN ('gender', 'min_age', 'max_age')),
    CONSTRAINT requirement_conditions_shape_check
        CHECK (
            (
                condition_type = 'gender'
                AND gender_value IN ('male', 'female')
                AND age_value IS NULL
            )
            OR (
                condition_type IN ('min_age', 'max_age')
                AND gender_value IS NULL
                AND age_value IS NOT NULL
                AND age_value >= 0
            )
        ),
    CONSTRAINT requirement_conditions_requirement_type_unique
        UNIQUE (requirement_id, condition_type)
);

CREATE INDEX requirement_conditions_requirement_id_idx
    ON public.requirement_conditions (requirement_id);

CREATE TABLE public.requirement_options (
    id             uuid         NOT NULL DEFAULT gen_random_uuid(),
    requirement_id uuid         NOT NULL,
    option_key     varchar(100) NOT NULL,
    label_en       varchar(150) NOT NULL,
    label_ar       varchar(150),
    display_order  integer      NOT NULL DEFAULT 0,
    created_at     timestamptz  NOT NULL DEFAULT now(),
    CONSTRAINT requirement_options_pkey PRIMARY KEY (id),
    CONSTRAINT requirement_options_requirement_id_fkey
        FOREIGN KEY (requirement_id) REFERENCES public.service_requirements(id) ON DELETE CASCADE,
    CONSTRAINT requirement_options_key_format_check
        CHECK (option_key ~ '^[a-z][a-z0-9_]*$'),
    CONSTRAINT requirement_options_label_en_check
        CHECK (length(btrim(label_en)) > 0),
    CONSTRAINT requirement_options_requirement_key_unique
        UNIQUE (requirement_id, option_key)
);

CREATE INDEX requirement_options_requirement_id_idx
    ON public.requirement_options (requirement_id);

-- Immutability guards: applied versions and their definitions cannot be
-- updated or deleted. Drafts remain editable.
CREATE OR REPLACE FUNCTION public.service_requirement_versions_guard()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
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

CREATE TRIGGER service_requirement_versions_guard_trg
    BEFORE UPDATE OR DELETE ON public.service_requirement_versions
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

CREATE TRIGGER service_requirements_guard_trg
    BEFORE UPDATE OR DELETE ON public.service_requirements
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

CREATE TRIGGER requirement_conditions_guard_trg
    BEFORE UPDATE OR DELETE ON public.requirement_conditions
    FOR EACH ROW
    EXECUTE FUNCTION public.requirement_child_guard();

CREATE TRIGGER requirement_options_guard_trg
    BEFORE UPDATE OR DELETE ON public.requirement_options
    FOR EACH ROW
    EXECUTE FUNCTION public.requirement_child_guard();

-- Service pointer to the currently applied requirement version. The composite
-- foreign key ensures the version belongs to the same service.
ALTER TABLE public.services
    ADD COLUMN current_requirement_version_id uuid,
    ADD CONSTRAINT services_current_requirement_version_fkey
        FOREIGN KEY (current_requirement_version_id, id)
        REFERENCES public.service_requirement_versions (id, service_id)
        ON DELETE RESTRICT;

CREATE INDEX services_current_requirement_version_idx
    ON public.services (current_requirement_version_id);

-- Every existing service receives an empty draft working copy.
INSERT INTO public.service_requirement_versions (service_id, status)
SELECT id, 'draft' FROM public.services;

-- -----------------------------------------------------------------------------
-- F. Row Level Security and grants
-- -----------------------------------------------------------------------------

ALTER TABLE public.service_price_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_pending_price_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_pending_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requirement_document_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_requirement_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requirement_conditions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.requirement_options ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.service_price_rules,
    public.service_pending_price_rules,
    public.service_pending_configs,
    public.requirement_document_types,
    public.service_requirement_versions,
    public.service_requirements,
    public.requirement_conditions,
    public.requirement_options
FROM anon, authenticated, service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
    public.service_price_rules,
    public.service_pending_price_rules,
    public.service_pending_configs,
    public.service_requirement_versions,
    public.service_requirements,
    public.requirement_conditions,
    public.requirement_options
TO service_role;

-- Document types are configuration rows: add and update, never delete.
GRANT SELECT, INSERT, UPDATE ON TABLE public.requirement_document_types TO service_role;

-- services already grants SELECT, INSERT, UPDATE to service_role (005); the new
-- columns are covered by those table-level grants. DELETE remains absent (N28).

-- -----------------------------------------------------------------------------
-- G. Database functions
-- -----------------------------------------------------------------------------

-- G1. Role check repeated inside every mutation function.
CREATE OR REPLACE FUNCTION public.service_assert_manager(p_actor_admin_id uuid)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    IF p_actor_admin_id IS NULL THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    PERFORM 1
      FROM public.admin_users au
     WHERE au.id = p_actor_admin_id
       AND au.is_active
       AND au.role IN ('super_admin', 'operations_admin')
     FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
END;
$fn$;

-- G2. Activity log helper. Called inside the same transaction as the mutation.
CREATE OR REPLACE FUNCTION public.service_log_activity(
    p_actor_admin_id uuid,
    p_action text,
    p_service_id uuid,
    p_before jsonb,
    p_after jsonb
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    INSERT INTO public.activity_log (
        actor_type, actor_admin_id, action, entity_type, entity_id, before_data, after_data
    ) VALUES (
        'admin', p_actor_admin_id, p_action, 'service', p_service_id, p_before, p_after
    );
END;
$fn$;

-- G3. Validate a complete age price rule set.
CREATE OR REPLACE FUNCTION public.service_validate_price_rules(p_rules jsonb)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_elem jsonb;
    v_ordered jsonb;
    v_num numeric;
    v_min integer;
    v_max integer;
    v_prev_max integer;
    v_last_max integer;
    v_has_prev boolean := false;
BEGIN
    IF p_rules IS NULL OR jsonb_typeof(p_rules) <> 'array' OR jsonb_array_length(p_rules) = 0 THEN
        RAISE EXCEPTION 'Add at least one age price rule.' USING ERRCODE = '23514';
    END IF;

    FOR v_elem IN SELECT value FROM jsonb_array_elements(p_rules) LOOP
        IF jsonb_typeof(v_elem) <> 'object' THEN
            RAISE EXCEPTION 'Each age price rule must be an object.' USING ERRCODE = '22023';
        END IF;

        IF jsonb_typeof(v_elem->'min_age') IS DISTINCT FROM 'number' THEN
            RAISE EXCEPTION 'Each price rule needs a whole-number minimum age.' USING ERRCODE = '22023';
        END IF;
        v_num := (v_elem->>'min_age')::numeric;
        IF v_num <> trunc(v_num) OR v_num < 0 OR v_num > 150 THEN
            RAISE EXCEPTION 'Minimum age must be a whole number from 0 to 150.' USING ERRCODE = '22023';
        END IF;

        IF v_elem ? 'max_age' AND jsonb_typeof(v_elem->'max_age') <> 'null' THEN
            IF jsonb_typeof(v_elem->'max_age') IS DISTINCT FROM 'number' THEN
                RAISE EXCEPTION 'Maximum age must be a whole number or empty.' USING ERRCODE = '22023';
            END IF;
            v_num := (v_elem->>'max_age')::numeric;
            IF v_num <> trunc(v_num) OR v_num < 0 OR v_num > 150 THEN
                RAISE EXCEPTION 'Maximum age must be a whole number from 0 to 150.' USING ERRCODE = '22023';
            END IF;
        END IF;

        IF jsonb_typeof(v_elem->'government_fee_usd_cents') IS DISTINCT FROM 'number' THEN
            RAISE EXCEPTION 'Each price rule needs a whole-number government fee.' USING ERRCODE = '22023';
        END IF;
        v_num := (v_elem->>'government_fee_usd_cents')::numeric;
        IF v_num <> trunc(v_num) OR v_num < 0 OR v_num > 2147483647 THEN
            RAISE EXCEPTION 'Government fee must be a valid non-negative USD amount.' USING ERRCODE = '22023';
        END IF;

        IF jsonb_typeof(v_elem->'service_fee_usd_cents') IS DISTINCT FROM 'number' THEN
            RAISE EXCEPTION 'Each price rule needs a whole-number Blu Visa service fee.' USING ERRCODE = '22023';
        END IF;
        v_num := (v_elem->>'service_fee_usd_cents')::numeric;
        IF v_num <> trunc(v_num) OR v_num < 0 OR v_num > 2147483647 THEN
            RAISE EXCEPTION 'Blu Visa service fee must be a valid non-negative USD amount.' USING ERRCODE = '22023';
        END IF;
    END LOOP;

    SELECT jsonb_agg(elem ORDER BY (elem->>'min_age')::integer)
      INTO v_ordered
      FROM jsonb_array_elements(p_rules) AS elem;

    FOR v_elem IN SELECT value FROM jsonb_array_elements(v_ordered) LOOP
        v_min := (v_elem->>'min_age')::integer;
        IF v_elem ? 'max_age' AND jsonb_typeof(v_elem->'max_age') <> 'null' THEN
            v_max := (v_elem->>'max_age')::integer;
        ELSE
            v_max := NULL;
        END IF;

        IF NOT v_has_prev THEN
            IF v_min <> 0 THEN
                RAISE EXCEPTION 'Age pricing must start at age 0.' USING ERRCODE = '23514';
            END IF;
            v_has_prev := true;
        ELSE
            IF v_prev_max IS NULL THEN
                RAISE EXCEPTION 'Age price rules must not overlap an unbounded rule.' USING ERRCODE = '23514';
            END IF;
            IF v_min <= v_prev_max THEN
                RAISE EXCEPTION 'Age price rules must not overlap.' USING ERRCODE = '23514';
            END IF;
            IF v_min > v_prev_max + 1 THEN
                RAISE EXCEPTION 'Age price rules must cover every age without gaps.' USING ERRCODE = '23514';
            END IF;
        END IF;
        IF v_max IS NOT NULL AND v_max < v_min THEN
            RAISE EXCEPTION 'Maximum age must be greater than or equal to minimum age.' USING ERRCODE = '23514';
        END IF;
        v_prev_max := v_max;
        v_last_max := v_max;
    END LOOP;

    IF v_last_max IS NOT NULL THEN
        RAISE EXCEPTION 'The last age price rule must have no maximum age.' USING ERRCODE = '23514';
    END IF;
END;
$fn$;

-- G4. Minimum combined Blu Visa service fee across all ages for a package.
-- Evaluates the piecewise intervals using the union of all relevant rule
-- boundaries. p_override_rules replaces the rules for p_override_service_id
-- when checking a proposed change.
CREATE OR REPLACE FUNCTION public.package_min_combined_service_fee(
    p_package_id uuid,
    p_override_service_id uuid,
    p_override_rules jsonb
)
RETURNS integer
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_services uuid[];
    v_boundaries integer[] := ARRAY[0];
    v_unique integer[];
    v_service uuid;
    v_boundary integer;
    v_fee integer;
    v_sum bigint;
    v_min bigint;
    v_extra integer[];
BEGIN
    SELECT array_agg(DISTINCT pi.service_id)
      INTO v_services
      FROM public.package_items pi
     WHERE pi.package_id = p_package_id;

    IF v_services IS NULL OR cardinality(v_services) = 0 THEN
        RETURN NULL;
    END IF;

    FOREACH v_service IN ARRAY v_services LOOP
        IF p_override_service_id IS NOT NULL AND v_service = p_override_service_id THEN
            SELECT array_agg(DISTINCT (elem->>'min_age')::integer)
              INTO v_extra
              FROM jsonb_array_elements(p_override_rules) elem
             WHERE elem ? 'min_age';
        ELSE
            SELECT array_agg(DISTINCT r.min_age)
              INTO v_extra
              FROM public.service_price_rules r
             WHERE r.service_id = v_service;
        END IF;
        IF v_extra IS NOT NULL THEN
            v_boundaries := v_boundaries || v_extra;
        END IF;
    END LOOP;

    SELECT array_agg(DISTINCT b ORDER BY b)
      INTO v_unique
      FROM unnest(v_boundaries) AS b;

    v_min := NULL;
    FOREACH v_boundary IN ARRAY v_unique LOOP
        v_sum := 0;
        FOREACH v_service IN ARRAY v_services LOOP
            v_fee := NULL;
            IF p_override_service_id IS NOT NULL AND v_service = p_override_service_id THEN
                SELECT (elem->>'service_fee_usd_cents')::integer
                  INTO v_fee
                  FROM jsonb_array_elements(p_override_rules) elem
                 WHERE (elem->>'min_age')::integer <= v_boundary
                   AND (
                       NOT (elem ? 'max_age')
                       OR jsonb_typeof(elem->'max_age') = 'null'
                       OR (elem->>'max_age')::integer >= v_boundary
                   )
                 LIMIT 1;
            ELSE
                SELECT r.service_fee_usd_cents
                  INTO v_fee
                  FROM public.service_price_rules r
                 WHERE r.service_id = v_service
                   AND r.min_age <= v_boundary
                   AND (r.max_age IS NULL OR r.max_age >= v_boundary)
                 LIMIT 1;
            END IF;
            IF v_fee IS NULL THEN
                RAISE EXCEPTION 'Service % has no price rule covering age %.', v_service, v_boundary USING ERRCODE = '23514';
            END IF;
            v_sum := v_sum + v_fee;
        END LOOP;
        IF v_min IS NULL OR v_sum < v_min THEN
            v_min := v_sum;
        END IF;
    END LOOP;

    RETURN v_min::integer;
END;
$fn$;

-- G5. Block a service fee change that would break an active package's fee.
CREATE OR REPLACE FUNCTION public.service_check_active_packages(
    p_service_id uuid,
    p_override_rules jsonb
)
RETURNS void
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_pkg record;
    v_min integer;
BEGIN
    FOR v_pkg IN
        SELECT p.id, p.name_en, p.service_fee_usd_cents
          FROM public.packages p
          JOIN public.package_items pi ON pi.package_id = p.id
         WHERE pi.service_id = p_service_id
           AND p.is_active
         ORDER BY p.id
         FOR UPDATE OF p
    LOOP
        v_min := public.package_min_combined_service_fee(v_pkg.id, p_service_id, p_override_rules);
        IF v_min IS NOT NULL AND v_pkg.service_fee_usd_cents > v_min THEN
            RAISE EXCEPTION 'Cannot change the Blu Visa service fee because active package "%" would exceed the combined service fees of its services. Lower the package fee first.', v_pkg.name_en USING ERRCODE = '23514';
        END IF;
    END LOOP;
END;
$fn$;

-- G6. Requirement version snapshot used to detect whether a draft differs from
-- the currently applied version.
CREATE OR REPLACE FUNCTION public.service_requirement_version_snapshot(p_version_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $fn$
    SELECT COALESCE(
        jsonb_agg(
            jsonb_build_object(
                'key', r.requirement_key,
                'category', r.category,
                'name_en', r.name_en,
                'name_ar', r.name_ar,
                'field_type', r.field_type,
                'document_type_key', r.document_type_key,
                'sharing_scope', r.sharing_scope,
                'allowed_formats', COALESCE(to_jsonb(r.allowed_formats), '[]'::jsonb),
                'max_file_size_mb', r.max_file_size_mb,
                'max_file_count', r.max_file_count,
                'display_order', r.display_order,
                'conditions', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'type', c.condition_type,
                            'gender', c.gender_value,
                            'age', c.age_value
                        )
                        ORDER BY c.condition_type
                    )
                      FROM public.requirement_conditions c
                     WHERE c.requirement_id = r.id
                ), '[]'::jsonb),
                'options', COALESCE((
                    SELECT jsonb_agg(
                        jsonb_build_object(
                            'key', o.option_key,
                            'label_en', o.label_en,
                            'label_ar', o.label_ar,
                            'display_order', o.display_order
                        )
                        ORDER BY o.option_key
                    )
                      FROM public.requirement_options o
                     WHERE o.requirement_id = r.id
                ), '[]'::jsonb)
            )
            ORDER BY r.requirement_key
        ),
        '[]'::jsonb
    )
      FROM public.service_requirements r
     WHERE r.version_id = p_version_id;
$fn$;

-- G7. Create a service and its initial requirement working copy.
CREATE OR REPLACE FUNCTION public.service_create(
    p_nationality_id uuid,
    p_destination_country_id uuid,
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
    v_nat_active boolean;
    v_dest_active boolean;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    IF v_title = '' OR length(v_title) > 200 THEN
        RAISE EXCEPTION 'Enter a service title.' USING ERRCODE = '22023';
    END IF;
    IF p_service_type NOT IN ('visa', 'digital_arrival_card') THEN
        RAISE EXCEPTION 'Select a valid service type.' USING ERRCODE = '22023';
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

    IF (p_initial_government_fee_usd_cents IS NULL) <> (p_initial_service_fee_usd_cents IS NULL) THEN
        RAISE EXCEPTION 'Both initial fees must be provided together.' USING ERRCODE = '22023';
    END IF;
    IF p_initial_government_fee_usd_cents IS NOT NULL THEN
        IF p_initial_government_fee_usd_cents < 0 OR p_initial_service_fee_usd_cents < 0 THEN
            RAISE EXCEPTION 'Enter a valid non-negative USD amount.' USING ERRCODE = '23514';
        END IF;
    END IF;

    INSERT INTO public.services (
        nationality_id, destination_country_id, service_type, title_en,
        government_fee_usd_cents, service_fee_usd_cents, is_active
    ) VALUES (
        p_nationality_id, p_destination_country_id, p_service_type, v_title,
        COALESCE(p_initial_government_fee_usd_cents, 0),
        COALESCE(p_initial_service_fee_usd_cents, 0),
        false
    )
    RETURNING id INTO v_id;

    INSERT INTO public.service_requirement_versions (service_id, status)
    VALUES (v_id, 'draft');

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
            'nationality_id', p_nationality_id,
            'destination_country_id', p_destination_country_id,
            'service_type', p_service_type,
            'title_en', v_title,
            'is_active', false
        )
    );

    RETURN v_id;
END;
$fn$;

-- G8. Autosave General / Processing & Travel configuration.
-- Inactive services: saved directly to services (effective).
-- Active services: saved to service_pending_configs until applied.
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

    IF v_service.service_type = 'digital_arrival_card' AND (
           (p_patch ? 'visa_validity_days' AND jsonb_typeof(p_patch->'visa_validity_days') <> 'null')
        OR (p_patch ? 'permitted_stay_days' AND jsonb_typeof(p_patch->'permitted_stay_days') <> 'null')
        OR (p_patch ? 'entry_type' AND jsonb_typeof(p_patch->'entry_type') <> 'null')
    ) THEN
        RAISE EXCEPTION 'Visa-specific travel fields are not allowed for Digital Arrival Card services.' USING ERRCODE = '23514';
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

        -- Reflect pending edits in the route/service "last updated" timestamp.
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

-- G9. Save a complete age price rule set. Validated transactionally and checked
-- against active package constraints.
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
    PERFORM public.service_validate_price_rules(p_rules);

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;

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

-- G10. Save the editable requirement working copy.
CREATE OR REPLACE FUNCTION public.service_save_requirement_draft(
    p_service_id uuid,
    p_requirements jsonb,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
DECLARE
    v_service public.services%ROWTYPE;
    v_draft_id uuid;
    v_req jsonb;
    v_req_id uuid;
    v_key text;
    v_category text;
    v_name_en text;
    v_name_ar text;
    v_field_type text;
    v_doc_type text;
    v_scope text;
    v_formats text[];
    v_max_size integer;
    v_max_count integer;
    v_display integer;
    v_cond jsonb;
    v_cond_type text;
    v_gender text;
    v_age integer;
    v_min_age integer;
    v_max_age integer;
    v_option jsonb;
    v_option_key text;
    v_option_label text;
    v_seen_keys text[] := ARRAY[]::text[];
    v_seen_cond text[];
    v_seen_opts text[];
    v_count integer := 0;
    v_idx integer := 0;
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);

    IF p_requirements IS NULL OR jsonb_typeof(p_requirements) <> 'array' THEN
        RAISE EXCEPTION 'Requirements must be a list.' USING ERRCODE = '22023';
    END IF;

    SELECT * INTO v_service FROM public.services WHERE id = p_service_id FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Service not found.' USING ERRCODE = 'P0002';
    END IF;

    SELECT id INTO v_draft_id
      FROM public.service_requirement_versions
     WHERE service_id = p_service_id AND status = 'draft'
     FOR UPDATE;
    IF NOT FOUND THEN
        INSERT INTO public.service_requirement_versions (service_id, status)
        VALUES (p_service_id, 'draft')
        RETURNING id INTO v_draft_id;
    END IF;

    DELETE FROM public.service_requirements WHERE version_id = v_draft_id;

    FOR v_req IN SELECT value FROM jsonb_array_elements(p_requirements) LOOP
        v_idx := v_idx + 1;
        IF jsonb_typeof(v_req) <> 'object' THEN
            RAISE EXCEPTION 'Requirement % must be an object.', v_idx USING ERRCODE = '22023';
        END IF;

        v_key := btrim(COALESCE(v_req->>'key', ''));
        IF v_key !~ '^[a-z][a-z0-9_]*$' OR length(v_key) > 100 THEN
            RAISE EXCEPTION 'Requirement key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.' USING ERRCODE = '22023';
        END IF;
        IF v_key = ANY (v_seen_keys) THEN
            RAISE EXCEPTION 'Duplicate requirement key "%".', v_key USING ERRCODE = '22023';
        END IF;
        v_seen_keys := v_seen_keys || v_key;

        v_category := COALESCE(v_req->>'category', '');
        IF v_category NOT IN ('traveler_information', 'document') THEN
            RAISE EXCEPTION 'Requirement "%" has an invalid category.', v_key USING ERRCODE = '22023';
        END IF;

        v_name_en := btrim(COALESCE(v_req->>'name_en', ''));
        IF v_name_en = '' OR length(v_name_en) > 150 THEN
            RAISE EXCEPTION 'Requirement "%" needs a name.', v_key USING ERRCODE = '22023';
        END IF;
        v_name_ar := NULLIF(btrim(COALESCE(v_req->>'name_ar', '')), '');
        IF v_name_ar IS NOT NULL AND length(v_name_ar) > 150 THEN
            RAISE EXCEPTION 'Requirement "%" Arabic name is too long.', v_key USING ERRCODE = '22023';
        END IF;

        v_scope := COALESCE(v_req->>'sharing_scope', '');
        IF v_scope NOT IN ('shared', 'service_specific') THEN
            RAISE EXCEPTION 'Requirement "%" needs a valid sharing scope.', v_key USING ERRCODE = '22023';
        END IF;

        v_display := COALESCE((v_req->>'display_order')::integer, v_idx - 1);
        v_field_type := NULLIF(btrim(COALESCE(v_req->>'field_type', '')), '');
        v_doc_type := NULLIF(btrim(COALESCE(v_req->>'document_type_key', '')), '');
        v_formats := NULL;
        v_max_size := NULL;
        v_max_count := NULL;

        IF v_category = 'traveler_information' THEN
            IF v_field_type IS NULL OR v_field_type NOT IN (
                'text', 'number', 'date', 'phone', 'email', 'country', 'address', 'single_select', 'multi_select'
            ) THEN
                RAISE EXCEPTION 'Requirement "%" has an invalid field type.', v_key USING ERRCODE = '22023';
            END IF;
            IF v_doc_type IS NOT NULL
               OR (
                   v_req ? 'allowed_formats'
                   AND jsonb_typeof(v_req->'allowed_formats') <> 'null'
                   AND (
                       jsonb_typeof(v_req->'allowed_formats') <> 'array'
                       OR jsonb_array_length(v_req->'allowed_formats') > 0
                   )
               )
               OR (v_req ? 'max_file_size_mb' AND jsonb_typeof(v_req->'max_file_size_mb') <> 'null')
               OR (v_req ? 'max_file_count' AND jsonb_typeof(v_req->'max_file_count') <> 'null') THEN
                RAISE EXCEPTION 'Requirement "%" mixes document settings into a traveler information requirement.', v_key USING ERRCODE = '22023';
            END IF;
        ELSIF v_category = 'document' THEN
            IF v_field_type IS NOT NULL THEN
                RAISE EXCEPTION 'Requirement "%" mixes traveler field settings into a document requirement.', v_key USING ERRCODE = '22023';
            END IF;
            IF v_doc_type IS NULL OR NOT EXISTS (
                SELECT 1 FROM public.requirement_document_types dt WHERE dt.key = v_doc_type
            ) THEN
                RAISE EXCEPTION 'Requirement "%" must select a configured document type.', v_key USING ERRCODE = '22023';
            END IF;
            IF NOT (v_req ? 'allowed_formats')
               OR jsonb_typeof(v_req->'allowed_formats') <> 'array'
               OR jsonb_array_length(v_req->'allowed_formats') = 0 THEN
                RAISE EXCEPTION 'Requirement "%" must select at least one allowed file format.', v_key USING ERRCODE = '22023';
            END IF;
            SELECT array_agg(fmt) INTO v_formats
              FROM jsonb_array_elements_text(v_req->'allowed_formats') AS e(fmt);
            IF EXISTS (SELECT 1 FROM unnest(v_formats) AS f(fmt) WHERE fmt !~ '^[a-z0-9]{1,10}$') THEN
                RAISE EXCEPTION 'Requirement "%" has an invalid allowed file format.', v_key USING ERRCODE = '22023';
            END IF;
            IF NOT (v_req ? 'max_file_size_mb') OR jsonb_typeof(v_req->'max_file_size_mb') <> 'number' THEN
                RAISE EXCEPTION 'Requirement "%" needs a maximum file size.', v_key USING ERRCODE = '22023';
            END IF;
            v_max_size := (v_req->>'max_file_size_mb')::integer;
            IF v_max_size IS NULL OR v_max_size < 1 OR v_max_size > 100 THEN
                RAISE EXCEPTION 'Requirement "%" maximum file size must be from 1 to 100 MB.', v_key USING ERRCODE = '22023';
            END IF;
            IF NOT (v_req ? 'max_file_count') OR jsonb_typeof(v_req->'max_file_count') <> 'number' THEN
                RAISE EXCEPTION 'Requirement "%" needs a maximum file count.', v_key USING ERRCODE = '22023';
            END IF;
            v_max_count := (v_req->>'max_file_count')::integer;
            IF v_max_count IS NULL OR v_max_count < 1 THEN
                RAISE EXCEPTION 'Requirement "%" maximum file count must be one or more.', v_key USING ERRCODE = '22023';
            END IF;
        END IF;

        INSERT INTO public.service_requirements (
            version_id, requirement_key, category, name_en, name_ar, field_type,
            document_type_key, sharing_scope, allowed_formats, max_file_size_mb,
            max_file_count, display_order
        ) VALUES (
            v_draft_id, v_key, v_category, v_name_en, v_name_ar, v_field_type,
            v_doc_type, v_scope, v_formats, v_max_size, v_max_count, v_display
        ) RETURNING id INTO v_req_id;

        -- Conditions
        v_seen_cond := ARRAY[]::text[];
        v_min_age := NULL;
        v_max_age := NULL;
        IF v_req ? 'conditions' AND jsonb_typeof(v_req->'conditions') = 'array' THEN
            FOR v_cond IN SELECT value FROM jsonb_array_elements(v_req->'conditions') LOOP
                v_cond_type := COALESCE(v_cond->>'type', '');
                IF v_cond_type NOT IN ('gender', 'min_age', 'max_age') THEN
                    RAISE EXCEPTION 'Requirement "%" has an invalid condition.', v_key USING ERRCODE = '22023';
                END IF;
                IF v_cond_type = ANY (v_seen_cond) THEN
                    RAISE EXCEPTION 'Requirement "%" repeats a condition type.', v_key USING ERRCODE = '22023';
                END IF;
                v_seen_cond := v_seen_cond || v_cond_type;

                IF v_cond_type = 'gender' THEN
                    v_gender := COALESCE(v_cond->>'gender', '');
                    IF v_gender NOT IN ('male', 'female') THEN
                        RAISE EXCEPTION 'Requirement "%" has an invalid gender condition.', v_key USING ERRCODE = '22023';
                    END IF;
                    INSERT INTO public.requirement_conditions (
                        requirement_id, condition_type, gender_value
                    ) VALUES (v_req_id, 'gender', v_gender);
                ELSE
                    IF NOT (v_cond ? 'age') OR jsonb_typeof(v_cond->'age') <> 'number' THEN
                        RAISE EXCEPTION 'Requirement "%" age condition needs a whole number.', v_key USING ERRCODE = '22023';
                    END IF;
                    v_age := (v_cond->>'age')::integer;
                    IF v_age IS NULL OR v_age < 0 THEN
                        RAISE EXCEPTION 'Requirement "%" age condition must be zero or more.', v_key USING ERRCODE = '22023';
                    END IF;
                    IF v_cond_type = 'min_age' THEN
                        v_min_age := v_age;
                    ELSE
                        v_max_age := v_age;
                    END IF;
                    INSERT INTO public.requirement_conditions (
                        requirement_id, condition_type, age_value
                    ) VALUES (v_req_id, v_cond_type, v_age);
                END IF;
            END LOOP;
        END IF;
        IF v_min_age IS NOT NULL AND v_max_age IS NOT NULL AND v_min_age > v_max_age THEN
            RAISE EXCEPTION 'Requirement "%" maximum age must be greater than or equal to the minimum age.', v_key USING ERRCODE = '22023';
        END IF;

        -- Options
        v_seen_opts := ARRAY[]::text[];
        IF v_req ? 'options' AND jsonb_typeof(v_req->'options') = 'array' THEN
            IF jsonb_array_length(v_req->'options') > 0
               AND NOT (v_category = 'traveler_information' AND v_field_type IN ('single_select', 'multi_select')) THEN
                RAISE EXCEPTION 'Requirement "%" options are supported only for select fields.', v_key USING ERRCODE = '22023';
            END IF;
            FOR v_option IN SELECT value FROM jsonb_array_elements(v_req->'options') LOOP
                v_option_key := btrim(COALESCE(v_option->>'key', ''));
                IF v_option_key !~ '^[a-z][a-z0-9_]*$' OR length(v_option_key) > 100 THEN
                    RAISE EXCEPTION 'Requirement "%" has an invalid option key.', v_key USING ERRCODE = '22023';
                END IF;
                IF v_option_key = ANY (v_seen_opts) THEN
                    RAISE EXCEPTION 'Requirement "%" repeats option key "%".', v_key, v_option_key USING ERRCODE = '22023';
                END IF;
                v_seen_opts := v_seen_opts || v_option_key;
                v_option_label := btrim(COALESCE(v_option->>'label_en', ''));
                IF v_option_label = '' OR length(v_option_label) > 150 THEN
                    RAISE EXCEPTION 'Requirement "%" option needs a label.', v_key USING ERRCODE = '22023';
                END IF;
                INSERT INTO public.requirement_options (
                    requirement_id, option_key, label_en, label_ar, display_order
                ) VALUES (
                    v_req_id, v_option_key, v_option_label,
                    NULLIF(btrim(COALESCE(v_option->>'label_ar', '')), ''),
                    COALESCE((v_option->>'display_order')::integer, 0)
                );
            END LOOP;
        END IF;
        IF v_category = 'traveler_information'
           AND v_field_type IN ('single_select', 'multi_select')
           AND cardinality(v_seen_opts) = 0 THEN
            RAISE EXCEPTION 'Requirement "%" needs at least one option for a select field.', v_key USING ERRCODE = '22023';
        END IF;

        v_count := v_count + 1;
    END LOOP;

    PERFORM public.service_log_activity(
        p_actor_admin_id, 'service_requirement_draft_saved', p_service_id, NULL,
        jsonb_build_object('draft_version_id', v_draft_id, 'requirement_count', v_count)
    );

    UPDATE public.services SET updated_at = now() WHERE id = p_service_id;

    RETURN jsonb_build_object('draft_version_id', v_draft_id, 'requirement_count', v_count);
END;
$fn$;

-- G11. Apply the working copy as a new immutable requirement version.
CREATE OR REPLACE FUNCTION public.service_apply_requirement_draft_locked(
    p_service_id uuid,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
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
      FROM public.service_requirements WHERE version_id = v_draft_id;
    IF v_draft_count = 0 THEN
        RAISE EXCEPTION 'Add at least one requirement before applying.' USING ERRCODE = '23514';
    END IF;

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

CREATE OR REPLACE FUNCTION public.service_apply_requirement_draft(
    p_service_id uuid,
    p_actor_admin_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
    RETURN public.service_apply_requirement_draft_locked(p_service_id, p_actor_admin_id);
END;
$fn$;

-- G12. Apply all pending changes for an active service atomically: pending
-- configuration, pending pricing, and requirement changes (new version).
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
    IF v_candidate_min IS NULL OR v_candidate_max IS NULL OR v_candidate_unit IS NULL
       OR v_candidate_min <= 0 OR v_candidate_max < v_candidate_min
       OR v_candidate_unit NOT IN ('calendar_days', 'business_days') THEN
        RAISE EXCEPTION 'Complete the processing time range and unit before applying changes.' USING ERRCODE = '23514';
    END IF;
    IF v_service.service_type = 'visa' THEN
        IF v_candidate_visa_days IS NULL OR v_candidate_stay_days IS NULL OR v_candidate_entry IS NULL
           OR v_candidate_visa_days <= 0 OR v_candidate_stay_days <= 0
           OR v_candidate_entry NOT IN ('single', 'double', 'multiple') THEN
            RAISE EXCEPTION 'Complete the visa validity, permitted stay, and entry type before applying changes.' USING ERRCODE = '23514';
        END IF;
    ELSE
        IF v_candidate_visa_days IS NOT NULL OR v_candidate_stay_days IS NOT NULL OR v_candidate_entry IS NOT NULL THEN
            RAISE EXCEPTION 'Visa-specific travel fields are not allowed for Digital Arrival Card services.' USING ERRCODE = '23514';
        END IF;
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

    SELECT id INTO v_draft_id
      FROM public.service_requirement_versions
     WHERE service_id = p_service_id AND status = 'draft'
     FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'No requirement working copy exists for this service.' USING ERRCODE = '23514';
    END IF;
    SELECT count(*) INTO v_req_count
      FROM public.service_requirements WHERE version_id = v_draft_id;
    IF v_req_count = 0 AND v_service.current_requirement_version_id IS NOT NULL THEN
        RAISE EXCEPTION 'Add at least one requirement before applying changes.' USING ERRCODE = '23514';
    END IF;

    v_before := jsonb_build_object(
        'title_en', v_service.title_en,
        'processing_time_min_days', v_service.processing_time_min_days,
        'processing_time_max_days', v_service.processing_time_max_days,
        'processing_time_unit', v_service.processing_time_unit,
        'visa_validity_days', v_service.visa_validity_days,
        'permitted_stay_days', v_service.permitted_stay_days,
        'entry_type', v_service.entry_type,
        'current_requirement_version_id', v_service.current_requirement_version_id
    );

    IF v_has_pending_config THEN
        UPDATE public.services SET
            title_en = v_pending.title_en,
            title_ar = v_pending.title_ar,
            description_en = v_pending.description_en,
            description_ar = v_pending.description_ar,
            processing_time_min_days = v_pending.processing_time_min_days,
            processing_time_max_days = v_pending.processing_time_max_days,
            processing_time_unit = v_pending.processing_time_unit,
            visa_validity_days = v_pending.visa_validity_days,
            permitted_stay_days = v_pending.permitted_stay_days,
            entry_type = v_pending.entry_type
        WHERE id = p_service_id;
        DELETE FROM public.service_pending_configs WHERE service_id = p_service_id;
    END IF;

    IF v_has_pending_rules THEN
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

    IF v_req_count > 0 THEN
        v_req_result := public.service_apply_requirement_draft_locked(p_service_id, p_actor_admin_id);
    ELSE
        -- Legacy active service with no applied version and an empty working
        -- copy: apply configuration and pricing only.
        v_req_result := jsonb_build_object('applied', false);
    END IF;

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

-- G13. Activate or deactivate a service with full validation and package checks.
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

    v_before := jsonb_build_object('is_active', v_service.is_active);

    IF p_is_active THEN
        IF v_service.title_en IS NULL OR btrim(v_service.title_en) = '' THEN
            RAISE EXCEPTION 'Enter a service title before activating.' USING ERRCODE = '23514';
        END IF;
        IF v_service.processing_time_min_days IS NULL
           OR v_service.processing_time_max_days IS NULL
           OR v_service.processing_time_unit IS NULL
           OR v_service.processing_time_min_days <= 0
           OR v_service.processing_time_max_days < v_service.processing_time_min_days
           OR v_service.processing_time_unit NOT IN ('calendar_days', 'business_days') THEN
            RAISE EXCEPTION 'Complete the processing time range and unit before activating.' USING ERRCODE = '23514';
        END IF;
        IF v_service.service_type = 'visa' THEN
            IF v_service.visa_validity_days IS NULL
               OR v_service.permitted_stay_days IS NULL
               OR v_service.entry_type IS NULL
               OR v_service.visa_validity_days <= 0
               OR v_service.permitted_stay_days <= 0
               OR v_service.entry_type NOT IN ('single', 'double', 'multiple') THEN
                RAISE EXCEPTION 'Complete the visa validity, permitted stay, and entry type before activating.' USING ERRCODE = '23514';
            END IF;
        ELSE
            IF v_service.visa_validity_days IS NOT NULL
               OR v_service.permitted_stay_days IS NOT NULL
               OR v_service.entry_type IS NOT NULL THEN
                RAISE EXCEPTION 'Visa-specific travel fields are not allowed for Digital Arrival Card services.' USING ERRCODE = '23514';
            END IF;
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

        IF v_service.current_requirement_version_id IS NULL THEN
            RAISE EXCEPTION 'Apply a requirement version before activating.' USING ERRCODE = '23514';
        END IF;
        SELECT count(*) INTO v_req_count
          FROM public.service_requirements
         WHERE version_id = v_service.current_requirement_version_id;
        IF v_req_count = 0 THEN
            RAISE EXCEPTION 'The applied requirement version must contain at least one requirement.' USING ERRCODE = '23514';
        END IF;

        IF EXISTS (SELECT 1 FROM public.service_pending_configs WHERE service_id = p_service_id)
           OR EXISTS (SELECT 1 FROM public.service_pending_price_rules WHERE service_id = p_service_id) THEN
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
        PERFORM public.service_log_activity(
            p_actor_admin_id, 'service_deactivated', p_service_id, v_before,
            jsonb_build_object('is_active', false)
        );
        RETURN jsonb_build_object('changed', true, 'message', 'Service deactivated.');
    END IF;
END;
$fn$;

-- G14. Add an administrator-controlled document type.
CREATE OR REPLACE FUNCTION public.service_create_document_type(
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
BEGIN
    PERFORM public.service_assert_manager(p_actor_admin_id);
    IF v_key !~ '^[a-z][a-z0-9_]*$' OR length(v_key) > 60 THEN
        RAISE EXCEPTION 'Document type key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.' USING ERRCODE = '22023';
    END IF;
    IF v_name = '' OR length(v_name) > 150 THEN
        RAISE EXCEPTION 'Enter a document type name.' USING ERRCODE = '22023';
    END IF;

    INSERT INTO public.requirement_document_types (key, name_en, name_ar)
    VALUES (v_key, v_name, NULLIF(btrim(COALESCE(p_name_ar, '')), ''));

    INSERT INTO public.activity_log (
        actor_type, actor_admin_id, action, entity_type, entity_id, before_data, after_data
    ) VALUES (
        'admin', p_actor_admin_id, 'requirement_document_type_created',
        'requirement_document_type', NULL, NULL,
        jsonb_build_object('key', v_key, 'name_en', v_name)
    );
END;
$fn$;

-- -----------------------------------------------------------------------------
-- H. Function privileges: backend only (service_role). No PUBLIC, anon, or
-- authenticated execution.
-- -----------------------------------------------------------------------------

REVOKE ALL ON FUNCTION public.service_price_rules_prevent_overlap() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.service_pending_price_rules_prevent_overlap() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.service_requirement_versions_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.service_requirements_guard() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.requirement_child_guard() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.service_assert_manager(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_log_activity(uuid, text, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_validate_price_rules(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.package_min_combined_service_fee(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_check_active_packages(uuid, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_requirement_version_snapshot(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_apply_requirement_draft_locked(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_create(uuid, uuid, varchar, varchar, uuid, integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_save_config(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_save_price_rules(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_save_requirement_draft(uuid, jsonb, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_apply_requirement_draft(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_apply_pending_changes(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_set_active(uuid, boolean, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.service_create_document_type(varchar, varchar, varchar, uuid) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.service_assert_manager(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_log_activity(uuid, text, uuid, jsonb, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_validate_price_rules(jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.package_min_combined_service_fee(uuid, uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_check_active_packages(uuid, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_requirement_version_snapshot(uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_apply_requirement_draft_locked(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_create(uuid, uuid, varchar, varchar, uuid, integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_save_config(uuid, jsonb, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_save_price_rules(uuid, jsonb, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_save_requirement_draft(uuid, jsonb, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_apply_requirement_draft(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_apply_pending_changes(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_set_active(uuid, boolean, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.service_create_document_type(varchar, varchar, varchar, uuid) TO service_role;

COMMIT;

-- -----------------------------------------------------------------------------
-- Verification (read-only; run after applying, not part of the migration)
--
--   -- Expect: all new tables owned by postgres, RLS enabled.
--   SELECT c.relname, pg_get_userbyid(c.relowner) AS owner, c.relrowsecurity
--     FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
--    WHERE n.nspname = 'public'
--      AND c.relname IN (
--          'service_price_rules', 'service_pending_price_rules',
--          'service_pending_configs', 'requirement_document_types',
--          'service_requirement_versions', 'service_requirements',
--          'requirement_conditions', 'requirement_options'
--      )
--    ORDER BY c.relname;
--
--   -- Expect: no rows for anon or authenticated.
--   SELECT table_name, grantee, privilege_type
--     FROM information_schema.role_table_grants
--    WHERE table_schema = 'public'
--      AND table_name IN (
--          'service_price_rules', 'service_pending_price_rules',
--          'service_pending_configs', 'requirement_document_types',
--          'service_requirement_versions', 'service_requirements',
--          'requirement_conditions', 'requirement_options'
--      )
--      AND grantee IN ('anon', 'authenticated')
--    ORDER BY table_name, grantee, privilege_type;
--
--   -- Expect: every existing service has one all-ages rule and one draft version.
--   SELECT s.id, s.title_en, count(DISTINCT r.id) AS rule_count,
--          count(DISTINCT v.id) FILTER (WHERE v.status = 'draft') AS draft_count
--     FROM public.services s
--     LEFT JOIN public.service_price_rules r ON r.service_id = s.id
--     LEFT JOIN public.service_requirement_versions v ON v.service_id = s.id
--    GROUP BY s.id, s.title_en;
--
--   -- Expect: no function executable by anon, authenticated, or PUBLIC.
--   SELECT p.proname, grantee
--     FROM pg_proc p
--     JOIN pg_namespace n ON n.oid = p.pronamespace
--     CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS acl
--     JOIN pg_roles r ON r.oid = acl.grantee
--    WHERE n.nspname = 'public'
--      AND p.proname LIKE 'service_%'
--      AND r.rolname IN ('anon', 'authenticated')
--    ORDER BY p.proname, grantee;
-- -----------------------------------------------------------------------------
