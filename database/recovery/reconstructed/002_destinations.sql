-- =============================================================================
-- Migration 002: countries.name_ar and destinations
--
-- PROVENANCE: Reconstructed from the live schema snapshot
-- database/recovery/live_schema_public.sql. This is NOT the original migration
-- file. The 001/002 split is inferred. See database/recovery/RECOVERY_NOTES.md.
--
-- NOT INCLUDED (see RECOVERY_NOTES.md): data, pg_attver column options, owners,
-- default privileges, and the REFERENCES/TRIGGER/TRUNCATE/MAINTAIN and
-- service_role table grants.
--
-- Do not run against any database before review.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- countries: add Arabic name
-- -----------------------------------------------------------------------------

ALTER TABLE public.countries
    ADD COLUMN name_ar character varying(150);

-- -----------------------------------------------------------------------------
-- destinations
-- Searchable places (cities, islands, regions, etc.) that link to a country.
-- Visa rules must reference country_id, not destination name.
-- -----------------------------------------------------------------------------

CREATE TABLE public.destinations (
    id               uuid                     DEFAULT gen_random_uuid() NOT NULL,
    country_id       uuid                     NOT NULL,
    name_en          character varying(150)   NOT NULL,
    name_ar          character varying(150),
    slug             character varying(180)   NOT NULL,
    destination_type character varying(30)    DEFAULT 'city'::character varying NOT NULL,
    is_active        boolean                  DEFAULT true NOT NULL,
    created_at       timestamp with time zone DEFAULT now() NOT NULL,
    updated_at       timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT destinations_destination_type_check
        CHECK (((destination_type)::text = ANY ((ARRAY['country'::character varying,
                                                       'city'::character varying,
                                                       'island'::character varying,
                                                       'region'::character varying,
                                                       'area'::character varying])::text[])))
);

ALTER TABLE ONLY public.destinations
    ADD CONSTRAINT destinations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.destinations
    ADD CONSTRAINT destinations_slug_key UNIQUE (slug);

ALTER TABLE ONLY public.destinations
    ADD CONSTRAINT destinations_country_id_fkey
    FOREIGN KEY (country_id) REFERENCES public.countries(id) ON DELETE RESTRICT;

CREATE INDEX idx_destinations_active  ON public.destinations USING btree (is_active);
CREATE INDEX idx_destinations_country ON public.destinations USING btree (country_id);
CREATE INDEX idx_destinations_name_en ON public.destinations USING btree (name_en);

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------

ALTER TABLE public.destinations ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can view active destinations"
    ON public.destinations FOR SELECT TO authenticated, anon
    USING ((is_active = true));

-- -----------------------------------------------------------------------------
-- Table privileges (SELECT only; see RECOVERY_NOTES.md for the excluded grants)
-- -----------------------------------------------------------------------------

GRANT SELECT ON TABLE public.destinations TO anon, authenticated;
