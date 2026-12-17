--
-- PostgreSQL database dump
--

\restrict FOF07xzvQbt5Qjyf95gDx4MRv5MPxFbcMaiCKZ304dpIswkN96claZRT9wPIjfn

-- Dumped from database version 17.12
-- Dumped by pg_dump version 18.0

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: pg_database_owner
--

CREATE SCHEMA public;


ALTER SCHEMA public OWNER TO pg_database_owner;

--
-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: pg_database_owner
--

COMMENT ON SCHEMA public IS 'standard public schema';


--
-- Name: rls_auto_enable(); Type: FUNCTION; Schema: public; Owner: postgres
--

CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'pg_catalog'
    AS $$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$$;


ALTER FUNCTION public.rls_auto_enable() OWNER TO postgres;

SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: countries; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.countries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    iso2 character(2) NOT NULL,
    iso3 character(3) NOT NULL,
    name_en character varying(150) NOT NULL,
    name_native character varying(150),
    phone_code character varying(10),
    default_currency_id uuid,
    flag_storage_path text,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    name_ar character varying(150)
);
ALTER TABLE ONLY public.countries ALTER COLUMN id SET (pg_attver=117484552);
ALTER TABLE ONLY public.countries ALTER COLUMN iso2 SET (pg_attver=117484552);
ALTER TABLE ONLY public.countries ALTER COLUMN iso3 SET (pg_attver=117484552);
ALTER TABLE ONLY public.countries ALTER COLUMN name_en SET (pg_attver=117484552);
ALTER TABLE ONLY public.countries ALTER COLUMN name_native SET (pg_attver=117484552);
ALTER TABLE ONLY public.countries ALTER COLUMN phone_code SET (pg_attver=117484552);
ALTER TABLE ONLY public.countries ALTER COLUMN default_currency_id SET (pg_attver=117484552);
ALTER TABLE ONLY public.countries ALTER COLUMN flag_storage_path SET (pg_attver=117484552);
ALTER TABLE ONLY public.countries ALTER COLUMN is_active SET (pg_attver=117484552);
ALTER TABLE ONLY public.countries ALTER COLUMN created_at SET (pg_attver=117484552);
ALTER TABLE ONLY public.countries ALTER COLUMN updated_at SET (pg_attver=117484552);
ALTER TABLE ONLY public.countries ALTER COLUMN name_ar SET (pg_attver=150998440);


ALTER TABLE public.countries OWNER TO postgres;

--
-- Name: currencies; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.currencies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code character varying(3) NOT NULL,
    name character varying(100) NOT NULL,
    symbol character varying(10),
    decimal_places smallint DEFAULT 2 NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT currencies_decimal_places_check CHECK (((decimal_places >= 0) AND (decimal_places <= 6)))
);
ALTER TABLE ONLY public.currencies ALTER COLUMN id SET (pg_attver=117456424);
ALTER TABLE ONLY public.currencies ALTER COLUMN code SET (pg_attver=117456424);
ALTER TABLE ONLY public.currencies ALTER COLUMN name SET (pg_attver=117456424);
ALTER TABLE ONLY public.currencies ALTER COLUMN symbol SET (pg_attver=117456424);
ALTER TABLE ONLY public.currencies ALTER COLUMN decimal_places SET (pg_attver=117456424);
ALTER TABLE ONLY public.currencies ALTER COLUMN is_active SET (pg_attver=117456424);
ALTER TABLE ONLY public.currencies ALTER COLUMN created_at SET (pg_attver=117456424);
ALTER TABLE ONLY public.currencies ALTER COLUMN updated_at SET (pg_attver=117456424);


ALTER TABLE public.currencies OWNER TO postgres;

--
-- Name: destinations; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.destinations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    country_id uuid NOT NULL,
    name_en character varying(150) NOT NULL,
    name_ar character varying(150),
    slug character varying(180) NOT NULL,
    destination_type character varying(30) DEFAULT 'city'::character varying NOT NULL,
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT destinations_destination_type_check CHECK (((destination_type)::text = ANY ((ARRAY['country'::character varying, 'city'::character varying, 'island'::character varying, 'region'::character varying, 'area'::character varying])::text[])))
);
ALTER TABLE ONLY public.destinations ALTER COLUMN id SET (pg_attver=151026440);
ALTER TABLE ONLY public.destinations ALTER COLUMN country_id SET (pg_attver=151026440);
ALTER TABLE ONLY public.destinations ALTER COLUMN name_en SET (pg_attver=151026440);
ALTER TABLE ONLY public.destinations ALTER COLUMN name_ar SET (pg_attver=151026440);
ALTER TABLE ONLY public.destinations ALTER COLUMN slug SET (pg_attver=151026440);
ALTER TABLE ONLY public.destinations ALTER COLUMN destination_type SET (pg_attver=151026440);
ALTER TABLE ONLY public.destinations ALTER COLUMN is_active SET (pg_attver=151026440);
ALTER TABLE ONLY public.destinations ALTER COLUMN created_at SET (pg_attver=151026440);
ALTER TABLE ONLY public.destinations ALTER COLUMN updated_at SET (pg_attver=151026440);


ALTER TABLE public.destinations OWNER TO postgres;

--
-- Name: nationalities; Type: TABLE; Schema: public; Owner: postgres
--

CREATE TABLE public.nationalities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    country_id uuid NOT NULL,
    code character varying(10) NOT NULL,
    name_en character varying(150) NOT NULL,
    name_native character varying(150),
    is_active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);
ALTER TABLE ONLY public.nationalities ALTER COLUMN id SET (pg_attver=117522256);
ALTER TABLE ONLY public.nationalities ALTER COLUMN country_id SET (pg_attver=117522256);
ALTER TABLE ONLY public.nationalities ALTER COLUMN code SET (pg_attver=117522256);
ALTER TABLE ONLY public.nationalities ALTER COLUMN name_en SET (pg_attver=117522256);
ALTER TABLE ONLY public.nationalities ALTER COLUMN name_native SET (pg_attver=117522256);
ALTER TABLE ONLY public.nationalities ALTER COLUMN is_active SET (pg_attver=117522256);
ALTER TABLE ONLY public.nationalities ALTER COLUMN created_at SET (pg_attver=117522256);
ALTER TABLE ONLY public.nationalities ALTER COLUMN updated_at SET (pg_attver=117522256);


ALTER TABLE public.nationalities OWNER TO postgres;

--
-- Name: countries countries_iso2_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.countries
    ADD CONSTRAINT countries_iso2_key UNIQUE (iso2);


--
-- Name: countries countries_iso3_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.countries
    ADD CONSTRAINT countries_iso3_key UNIQUE (iso3);


--
-- Name: countries countries_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.countries
    ADD CONSTRAINT countries_pkey PRIMARY KEY (id);


--
-- Name: currencies currencies_code_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.currencies
    ADD CONSTRAINT currencies_code_key UNIQUE (code);


--
-- Name: currencies currencies_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.currencies
    ADD CONSTRAINT currencies_pkey PRIMARY KEY (id);


--
-- Name: destinations destinations_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.destinations
    ADD CONSTRAINT destinations_pkey PRIMARY KEY (id);


--
-- Name: destinations destinations_slug_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.destinations
    ADD CONSTRAINT destinations_slug_key UNIQUE (slug);


--
-- Name: nationalities nationalities_code_key; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.nationalities
    ADD CONSTRAINT nationalities_code_key UNIQUE (code);


--
-- Name: nationalities nationalities_pkey; Type: CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.nationalities
    ADD CONSTRAINT nationalities_pkey PRIMARY KEY (id);


--
-- Name: idx_countries_active; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_countries_active ON public.countries USING btree (is_active);


--
-- Name: idx_countries_currency; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_countries_currency ON public.countries USING btree (default_currency_id);


--
-- Name: idx_destinations_active; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_destinations_active ON public.destinations USING btree (is_active);


--
-- Name: idx_destinations_country; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_destinations_country ON public.destinations USING btree (country_id);


--
-- Name: idx_destinations_name_en; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_destinations_name_en ON public.destinations USING btree (name_en);


--
-- Name: idx_nationalities_active; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_nationalities_active ON public.nationalities USING btree (is_active);


--
-- Name: idx_nationalities_country; Type: INDEX; Schema: public; Owner: postgres
--

CREATE INDEX idx_nationalities_country ON public.nationalities USING btree (country_id);


--
-- Name: countries countries_default_currency_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.countries
    ADD CONSTRAINT countries_default_currency_id_fkey FOREIGN KEY (default_currency_id) REFERENCES public.currencies(id) ON DELETE RESTRICT;


--
-- Name: destinations destinations_country_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.destinations
    ADD CONSTRAINT destinations_country_id_fkey FOREIGN KEY (country_id) REFERENCES public.countries(id) ON DELETE RESTRICT;


--
-- Name: nationalities nationalities_country_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: postgres
--

ALTER TABLE ONLY public.nationalities
    ADD CONSTRAINT nationalities_country_id_fkey FOREIGN KEY (country_id) REFERENCES public.countries(id) ON DELETE RESTRICT;


--
-- Name: countries Anyone can view active countries; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "Anyone can view active countries" ON public.countries FOR SELECT TO authenticated, anon USING ((is_active = true));


--
-- Name: currencies Anyone can view active currencies; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "Anyone can view active currencies" ON public.currencies FOR SELECT TO authenticated, anon USING ((is_active = true));


--
-- Name: destinations Anyone can view active destinations; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "Anyone can view active destinations" ON public.destinations FOR SELECT TO authenticated, anon USING ((is_active = true));


--
-- Name: nationalities Anyone can view active nationalities; Type: POLICY; Schema: public; Owner: postgres
--

CREATE POLICY "Anyone can view active nationalities" ON public.nationalities FOR SELECT TO authenticated, anon USING ((is_active = true));


--
-- Name: countries; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.countries ENABLE ROW LEVEL SECURITY;

--
-- Name: currencies; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.currencies ENABLE ROW LEVEL SECURITY;

--
-- Name: destinations; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.destinations ENABLE ROW LEVEL SECURITY;

--
-- Name: nationalities; Type: ROW SECURITY; Schema: public; Owner: postgres
--

ALTER TABLE public.nationalities ENABLE ROW LEVEL SECURITY;

--
-- Name: SCHEMA public; Type: ACL; Schema: -; Owner: pg_database_owner
--

GRANT USAGE ON SCHEMA public TO postgres;
GRANT USAGE ON SCHEMA public TO anon;
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT USAGE ON SCHEMA public TO service_role;


--
-- Name: TABLE countries; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.countries TO anon;
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.countries TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.countries TO service_role;


--
-- Name: TABLE currencies; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.currencies TO anon;
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.currencies TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.currencies TO service_role;


--
-- Name: TABLE destinations; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.destinations TO anon;
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.destinations TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.destinations TO service_role;


--
-- Name: TABLE nationalities; Type: ACL; Schema: public; Owner: postgres
--

GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.nationalities TO anon;
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.nationalities TO authenticated;
GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE public.nationalities TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;


--
-- Name: DEFAULT PRIVILEGES FOR SEQUENCES; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON SEQUENCES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;


--
-- Name: DEFAULT PRIVILEGES FOR FUNCTIONS; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON FUNCTIONS TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: postgres
--

ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLES TO service_role;


--
-- Name: DEFAULT PRIVILEGES FOR TABLES; Type: DEFAULT ACL; Schema: public; Owner: supabase_admin
--

ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO postgres;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO anon;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE supabase_admin IN SCHEMA public GRANT ALL ON TABLES TO service_role;


--
-- PostgreSQL database dump complete
--

\unrestrict FOF07xzvQbt5Qjyf95gDx4MRv5MPxFbcMaiCKZ304dpIswkN96claZRT9wPIjfn

