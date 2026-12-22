-- =============================================================================
-- Regression tests: Visa price-rule overlap guards (Migration 013)
--
-- STATUS: NOT EXECUTED. Prepared in the repository only.
-- Run manually as postgres in a controlled test environment ONLY after
-- Migration 013 has been reviewed, applied, and verified. Do not run against
-- production. The whole script runs inside one transaction and ends with
-- ROLLBACK, leaving no fixture rows behind.
--
-- Covers E1-E11 in docs/database/visa-price-rule-multirow-test-scenarios.md
-- for both public.visa_price_rules and public.visa_pending_price_rules.
-- Concurrent transaction scenarios C1-C4 require two database sessions and
-- are specified in that document; they cannot be executed from one script.
-- =============================================================================

BEGIN;

CREATE TEMP TABLE _visa_overlap_fixture (
    service_id uuid NOT NULL
) ON COMMIT DROP;

-- Create one isolated inactive Visa service with effective and pending
-- processing options, entry options, and combinations.
DO $fixture$
DECLARE
    v_nationality uuid;
    v_destination uuid;
    v_route uuid;
    v_service uuid;
BEGIN
    SELECT n.id, c.id
      INTO v_nationality, v_destination
      FROM public.nationalities n
      CROSS JOIN public.countries c
     WHERE NOT EXISTS (
         SELECT 1
           FROM public.routes r
          WHERE r.nationality_id = n.id
            AND r.destination_country_id = c.id
     )
     ORDER BY n.id, c.id
     LIMIT 1;

    IF v_nationality IS NULL THEN
        RAISE EXCEPTION 'No free nationality/country pair is available for the test fixture.';
    END IF;

    INSERT INTO public.routes (nationality_id, destination_country_id, is_active)
    VALUES (v_nationality, v_destination, false)
    RETURNING id INTO v_route;

    INSERT INTO public.services (
        route_id, nationality_id, destination_country_id, service_type,
        government_fee_usd_cents, service_fee_usd_cents, is_active, title_en
    ) VALUES (
        v_route, v_nationality, v_destination, 'visa',
        0, 0, false, 'Visa price-rule overlap regression fixture'
    )
    RETURNING id INTO v_service;

    INSERT INTO _visa_overlap_fixture (service_id) VALUES (v_service);

    INSERT INTO public.visa_processing_options (
        service_id, processing_level, is_enabled,
        processing_duration, processing_duration_unit
    ) VALUES
        (v_service, 'standard', true, 1, 'calendar_days'),
        (v_service, 'express', true, 1, 'calendar_days');

    INSERT INTO public.visa_entry_options (
        service_id, entry_type, is_enabled, validity_days, permitted_stay_days
    ) VALUES
        (v_service, 'single', true, 30, 15),
        (v_service, 'double', true, 30, 15);

    INSERT INTO public.visa_combinations (
        service_id, processing_level, entry_type, is_enabled
    ) VALUES
        (v_service, 'standard', 'single', true),
        (v_service, 'standard', 'double', true),
        (v_service, 'express', 'single', true);

    INSERT INTO public.visa_pending_processing_options (
        service_id, processing_level, is_enabled,
        processing_duration, processing_duration_unit
    ) VALUES
        (v_service, 'standard', true, 1, 'calendar_days'),
        (v_service, 'express', true, 1, 'calendar_days');

    INSERT INTO public.visa_pending_entry_options (
        service_id, entry_type, is_enabled, validity_days, permitted_stay_days
    ) VALUES
        (v_service, 'single', true, 30, 15),
        (v_service, 'double', true, 30, 15);

    INSERT INTO public.visa_pending_combinations (
        service_id, processing_level, entry_type, is_enabled
    ) VALUES
        (v_service, 'standard', 'single', true),
        (v_service, 'standard', 'double', true),
        (v_service, 'express', 'single', true);
END
$fixture$;

CREATE OR REPLACE FUNCTION pg_temp.assert_overlap_rejected(
    p_table text,
    p_service uuid,
    p_statement text,
    p_label text
)
RETURNS void
LANGUAGE plpgsql
AS $fn$
DECLARE
    v_before integer;
    v_after integer;
    v_message text;
BEGIN
    EXECUTE format(
        'SELECT count(*) FROM public.%I WHERE service_id = $1',
        p_table
    ) INTO v_before USING p_service;

    BEGIN
        EXECUTE p_statement;
        RAISE EXCEPTION '%: expected SQLSTATE 23514 on public.%, but the statement succeeded',
            p_label, p_table
            USING ERRCODE = 'P0001';
    EXCEPTION
        WHEN SQLSTATE '23514' THEN
            GET STACKED DIAGNOSTICS v_message = MESSAGE_TEXT;
            IF v_message IS DISTINCT FROM
               'Visa age price rules must not overlap for this combination.' THEN
                RAISE EXCEPTION '%: unexpected message on public.%: %',
                    p_label, p_table, v_message;
            END IF;
    END;

    EXECUTE format(
        'SELECT count(*) FROM public.%I WHERE service_id = $1',
        p_table
    ) INTO v_after USING p_service;

    IF v_after <> v_before THEN
        RAISE EXCEPTION '%: atomicity failed on public.% (before %, after %)',
            p_label, p_table, v_before, v_after;
    END IF;
END;
$fn$;

CREATE OR REPLACE FUNCTION pg_temp.assert_row_count(
    p_table text,
    p_service uuid,
    p_expected integer,
    p_label text
)
RETURNS void
LANGUAGE plpgsql
AS $fn$
DECLARE
    v_count integer;
BEGIN
    EXECUTE format(
        'SELECT count(*) FROM public.%I WHERE service_id = $1',
        p_table
    ) INTO v_count USING p_service;
    IF v_count <> p_expected THEN
        RAISE EXCEPTION '%: expected % rows in public.%, found %',
            p_label, p_expected, p_table, v_count;
    END IF;
END;
$fn$;

CREATE OR REPLACE FUNCTION pg_temp.reset_price_rules(
    p_table text,
    p_service uuid
)
RETURNS void
LANGUAGE plpgsql
AS $fn$
BEGIN
    EXECUTE format('DELETE FROM public.%I WHERE service_id = $1', p_table)
      USING p_service;
END;
$fn$;

DO $tests$
DECLARE
    v_service uuid;
    v_table text;
    v_statement text;
BEGIN
    SELECT service_id INTO v_service FROM _visa_overlap_fixture;

    FOREACH v_table IN ARRAY ARRAY[
        'visa_price_rules',
        'visa_pending_price_rules'
    ] LOOP
        -- E1: single-row INSERT overlaps committed row.
        PERFORM pg_temp.reset_price_rules(v_table, v_service);
        EXECUTE format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 0, 17, 1000, 2000)',
            v_table, v_service
        );
        v_statement := format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 10, 20, 1000, 2000)',
            v_table, v_service
        );
        PERFORM pg_temp.assert_overlap_rejected(v_table, v_service, v_statement, 'E1');

        -- E2: multi-row INSERT with mutually overlapping rows.
        PERFORM pg_temp.reset_price_rules(v_table, v_service);
        v_statement := format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 0, 17, 1000, 2000), (%L, ''visa'', ''standard'', ''single'', 10, 20, 1000, 2000)',
            v_table, v_service, v_service
        );
        PERFORM pg_temp.assert_overlap_rejected(v_table, v_service, v_statement, 'E2');

        -- E3: multi-row INSERT with duplicate identical ranges.
        PERFORM pg_temp.reset_price_rules(v_table, v_service);
        v_statement := format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 0, 17, 1000, 2000), (%L, ''visa'', ''standard'', ''single'', 0, 17, 1000, 2000)',
            v_table, v_service, v_service
        );
        PERFORM pg_temp.assert_overlap_rejected(v_table, v_service, v_statement, 'E3');

        -- E4: multi-row INSERT with contiguous non-overlapping ranges.
        PERFORM pg_temp.reset_price_rules(v_table, v_service);
        EXECUTE format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 0, 17, 1000, 2000), (%L, ''visa'', ''standard'', ''single'', 18, NULL, 1000, 2000)',
            v_table, v_service, v_service
        );
        PERFORM pg_temp.assert_row_count(v_table, v_service, 2, 'E4');

        -- E5: inclusive boundary overlap at age 18.
        PERFORM pg_temp.reset_price_rules(v_table, v_service);
        v_statement := format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 0, 18, 1000, 2000), (%L, ''visa'', ''standard'', ''single'', 18, NULL, 1000, 2000)',
            v_table, v_service, v_service
        );
        PERFORM pg_temp.assert_overlap_rejected(v_table, v_service, v_statement, 'E5');

        -- E6: multi-row INSERT where one row overlaps a committed row.
        PERFORM pg_temp.reset_price_rules(v_table, v_service);
        EXECUTE format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 0, 17, 1000, 2000)',
            v_table, v_service
        );
        v_statement := format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 18, NULL, 1000, 2000), (%L, ''visa'', ''standard'', ''single'', 17, 25, 1000, 2000)',
            v_table, v_service, v_service
        );
        PERFORM pg_temp.assert_overlap_rejected(v_table, v_service, v_statement, 'E6');

        -- E7: multi-row UPDATE makes two existing rows overlap.
        PERFORM pg_temp.reset_price_rules(v_table, v_service);
        EXECUTE format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 0, 17, 1000, 2000), (%L, ''visa'', ''standard'', ''single'', 18, NULL, 1000, 2000)',
            v_table, v_service, v_service
        );
        v_statement := format(
            'UPDATE public.%I SET max_age = CASE WHEN min_age = 0 THEN 20 ELSE max_age END WHERE service_id = %L AND processing_level = ''standard'' AND entry_type = ''single''',
            v_table, v_service
        );
        PERFORM pg_temp.assert_overlap_rejected(v_table, v_service, v_statement, 'E7');

        -- E8: independent combinations for the same service.
        PERFORM pg_temp.reset_price_rules(v_table, v_service);
        EXECUTE format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 0, 17, 1000, 2000), (%L, ''visa'', ''standard'', ''double'', 10, 20, 1000, 2000)',
            v_table, v_service, v_service
        );
        PERFORM pg_temp.assert_row_count(v_table, v_service, 2, 'E8');

        -- E10: multi-row INSERT overlapping an unbounded committed rule.
        PERFORM pg_temp.reset_price_rules(v_table, v_service);
        EXECUTE format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 0, NULL, 1000, 2000)',
            v_table, v_service
        );
        v_statement := format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 18, 30, 1000, 2000), (%L, ''visa'', ''standard'', ''single'', 31, 40, 1000, 2000)',
            v_table, v_service, v_service
        );
        PERFORM pg_temp.assert_overlap_rejected(v_table, v_service, v_statement, 'E10');

        -- E11: single-row UPDATE overlaps a different committed row.
        PERFORM pg_temp.reset_price_rules(v_table, v_service);
        EXECUTE format(
            'INSERT INTO public.%I (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 0, 17, 1000, 2000), (%L, ''visa'', ''standard'', ''single'', 18, NULL, 1000, 2000)',
            v_table, v_service, v_service
        );
        v_statement := format(
            'UPDATE public.%I SET min_age = 10 WHERE service_id = %L AND processing_level = ''standard'' AND entry_type = ''single'' AND min_age = 18',
            v_table, v_service
        );
        PERFORM pg_temp.assert_overlap_rejected(v_table, v_service, v_statement, 'E11');
    END LOOP;

    -- E9: cross-table isolation between effective and pending tables.
    PERFORM pg_temp.reset_price_rules('visa_price_rules', v_service);
    PERFORM pg_temp.reset_price_rules('visa_pending_price_rules', v_service);
    EXECUTE format(
        'INSERT INTO public.visa_price_rules (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 0, 17, 1000, 2000)',
        v_service
    );
    EXECUTE format(
        'INSERT INTO public.visa_pending_price_rules (service_id, service_type, processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents) VALUES (%L, ''visa'', ''standard'', ''single'', 10, 20, 1000, 2000)',
        v_service
    );
    PERFORM pg_temp.assert_row_count('visa_price_rules', v_service, 1, 'E9-effective');
    PERFORM pg_temp.assert_row_count('visa_pending_price_rules', v_service, 1, 'E9-pending');
END
$tests$;

-- Change this to COMMIT only in a disposable test database if fixture
-- inspection is needed; the default is full cleanup via ROLLBACK.
ROLLBACK;
