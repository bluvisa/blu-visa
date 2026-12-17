-- =============================================================================
-- Migration 001: initial reference tables
-- Tables: currencies, countries (without name_ar), nationalities
--
-- PROVENANCE: Reconstructed from the live schema snapshot
-- database/recovery/live_schema_public.sql. This is NOT the original migration
-- file, which was never saved to Git. Split between 001 and 002 is inferred.
-- See database/recovery/RECOVERY_NOTES.md.
--
-- NOT INCLUDED (see RECOVERY_NOTES.md): data, pg_attver column options, owners,
-- platform-managed functions and event triggers, default privileges, schema
-- USAGE grants, and the REFERENCES/TRIGGER/TRUNCATE/MAINTAIN and service_role
-- table grants.
--
-- Do not run against any database before review.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Tables
-- -----------------------------------------------------------------------------

CREATE TABLE public.currencies (
    id              uuid                     DEFAULT gen_random_uuid() NOT NULL,
    code            character varying(3)     NOT NULL,
    name            character varying(100)   NOT NULL,
    symbol          character varying(10),
    decimal_places  smallint                 DEFAULT 2 NOT NULL,
    is_active       boolean                  DEFAULT true NOT NULL,
    created_at      timestamp with time zone DEFAULT now() NOT NULL,
    updated_at      timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT currencies_decimal_places_check
        CHECK (((decimal_places >= 0) AND (decimal_places <= 6)))
);

CREATE TABLE public.countries (
    id                  uuid                     DEFAULT gen_random_uuid() NOT NULL,
    iso2                character(2)             NOT NULL,
    iso3                character(3)             NOT NULL,
    name_en             character varying(150)   NOT NULL,
    name_native         character varying(150),
    phone_code          character varying(10),
    default_currency_id uuid,
    flag_storage_path   text,
    is_active           boolean                  DEFAULT true NOT NULL,
    created_at          timestamp with time zone DEFAULT now() NOT NULL,
    updated_at          timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.nationalities (
    id           uuid                     DEFAULT gen_random_uuid() NOT NULL,
    country_id   uuid                     NOT NULL,
    code         character varying(10)    NOT NULL,
    name_en      character varying(150)   NOT NULL,
    name_native  character varying(150),
    is_active    boolean                  DEFAULT true NOT NULL,
    created_at   timestamp with time zone DEFAULT now() NOT NULL,
    updated_at   timestamp with time zone DEFAULT now() NOT NULL
);

-- -----------------------------------------------------------------------------
-- Primary keys and unique constraints
-- -----------------------------------------------------------------------------

ALTER TABLE ONLY public.currencies
    ADD CONSTRAINT currencies_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.currencies
    ADD CONSTRAINT currencies_code_key UNIQUE (code);

ALTER TABLE ONLY public.countries
    ADD CONSTRAINT countries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.countries
    ADD CONSTRAINT countries_iso2_key UNIQUE (iso2);

ALTER TABLE ONLY public.countries
    ADD CONSTRAINT countries_iso3_key UNIQUE (iso3);

ALTER TABLE ONLY public.nationalities
    ADD CONSTRAINT nationalities_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.nationalities
    ADD CONSTRAINT nationalities_code_key UNIQUE (code);

-- -----------------------------------------------------------------------------
-- Foreign keys
-- -----------------------------------------------------------------------------

ALTER TABLE ONLY public.countries
    ADD CONSTRAINT countries_default_currency_id_fkey
    FOREIGN KEY (default_currency_id) REFERENCES public.currencies(id) ON DELETE RESTRICT;

ALTER TABLE ONLY public.nationalities
    ADD CONSTRAINT nationalities_country_id_fkey
    FOREIGN KEY (country_id) REFERENCES public.countries(id) ON DELETE RESTRICT;

-- -----------------------------------------------------------------------------
-- Indexes
-- -----------------------------------------------------------------------------

CREATE INDEX idx_countries_active     ON public.countries USING btree (is_active);
CREATE INDEX idx_countries_currency   ON public.countries USING btree (default_currency_id);
CREATE INDEX idx_nationalities_active ON public.nationalities USING btree (is_active);
CREATE INDEX idx_nationalities_country ON public.nationalities USING btree (country_id);

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------

ALTER TABLE public.countries     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.currencies    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.nationalities ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view active countries"
    ON public.countries FOR SELECT TO authenticated, anon
    USING ((is_active = true));

CREATE POLICY "Anyone can view active currencies"
    ON public.currencies FOR SELECT TO authenticated, anon
    USING ((is_active = true));

CREATE POLICY "Anyone can view active nationalities"
    ON public.nationalities FOR SELECT TO authenticated, anon
    USING ((is_active = true));

-- -----------------------------------------------------------------------------
-- Table privileges (SELECT only; see RECOVERY_NOTES.md for the excluded grants)
-- -----------------------------------------------------------------------------

GRANT SELECT ON TABLE public.countries     TO anon, authenticated;
GRANT SELECT ON TABLE public.currencies    TO anon, authenticated;
GRANT SELECT ON TABLE public.nationalities TO anon, authenticated;
