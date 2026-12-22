-- ============================================================================
-- Migration 013 postflight security verification (STRICTLY READ-ONLY)
--
-- Purpose: verify the security posture of the live Supabase database after
-- manually applying
--   database/migrations/013_routes_visa_configuration_document_library.sql
-- as postgres in the Supabase SQL Editor.
--
-- READ-ONLY GUARANTEE:
--   * One SELECT statement made only of CTEs and SELECTs against pg_catalog
--     views/functions and catalog tables. No INSERT, UPDATE, DELETE, TRUNCATE,
--     CREATE, ALTER, DROP, GRANT, REVOKE, SET, CALL, DO, temp tables, or
--     write-side functions are executed.
--   * No data tables are modified; the only non-catalog relations inspected are
--     catalog-style metadata views (pg_class, pg_proc, pg_policy, etc.).
--
-- HOW TO RUN:
--   Run the entire script at once in the Supabase SQL Editor as postgres after
--   Migration 013 has been applied and committed. Send back all returned rows.
--
-- OUTPUT:
--   section | check_id | status | details
--   status is exactly PASS, FAIL, or INFO.
--
-- INTERPRETATION GUIDE:
--   * PASS  = check matched Migration 013's intended security definition.
--   * FAIL  = mismatch or unexpected privilege/object. A FAIL is a BLOCKING
--             finding for final admin-panel testing until reviewed/fixed.
--   * INFO  = context or audit listing; not a failure by itself (inspect it for
--             drift outside Migration 013's scope).
--   * 99_SUMMARY reports the blocking FAIL count and lists every FAIL row.
--   * Intentional exceptions that are NOT errors:
--       - service_role has BYPASSRLS (Supabase platform design). It is reported
--         as INFO only and is never marked FAIL.
--       - countries, currencies, nationalities, and destinations intentionally
--         retain public (anon + authenticated) SELECT read access via one
--         SELECT RLS policy and SELECT-only table privileges. Migration 013
--         does not change them; the script verifies that access is preserved
--         and that nothing broader was added.
--       - Pre-existing platform-managed SECURITY DEFINER function
--         public.rls_auto_enable() may appear in the informational SECURITY
--         DEFINER listing. It was not introduced by Migration 013.
--   * Catalog table visibility: pg_proc / pg_class metadata is readable by
--     postgres; no row data from application tables is read.
--
-- EXPECTED OBJECTS (derived from Migration 013):
--   * New tables: routes, visa_processing_options,
--     visa_pending_processing_options, visa_entry_options,
--     visa_pending_entry_options, visa_combinations, visa_pending_combinations,
--     visa_price_rules, visa_pending_price_rules, visa_pending_config_state,
--     document_categories.
--   * Materially changed existing tables: requirement_document_types, services,
--     packages, service_requirement_versions, service_requirements,
--     requirement_conditions, requirement_options.
--   * 41 functions created/replaced by 013 + 6 pre-existing 012 helper/RPC
--     functions whose privileges 013 re-asserts = 47 checked function
--     signatures (12 trigger-only, 35 backend service_role RPCs/helpers).
--   * Only service_apply_requirement_draft_locked(uuid, uuid) is SECURITY
--     DEFINER, owned by postgres, search_path = public, pg_temp.
--
-- KNOWN LIMITATIONS:
--   * This is a static catalog verification. It does not execute application
--     RPCs, does not prove runtime behavior, and does not verify data contents.
--   * Expectations are taken from the repository migration file. If the live
--     database was changed by other migrations or manual DDL, the broad audit
--     checks will report it as a finding for review.
--   * The script cannot prove which role originally applied Migration 013;
--     it verifies resulting object ownership (expected postgres).
--   * Supabase migration-history table contents are not part of this check.
-- ============================================================================

WITH
-- ----------------------------------------------------------------------------
-- Expected scope lists
-- ----------------------------------------------------------------------------
rls_scope_tables(tbl, change_type) AS (
    VALUES
        ('routes', 'new_013'),
        ('visa_processing_options', 'new_013'),
        ('visa_pending_processing_options', 'new_013'),
        ('visa_entry_options', 'new_013'),
        ('visa_pending_entry_options', 'new_013'),
        ('visa_combinations', 'new_013'),
        ('visa_pending_combinations', 'new_013'),
        ('visa_price_rules', 'new_013'),
        ('visa_pending_price_rules', 'new_013'),
        ('visa_pending_config_state', 'new_013'),
        ('document_categories', 'new_013'),
        ('requirement_document_types', 'materially_changed_013'),
        ('services', 'materially_changed_013'),
        ('packages', 'materially_changed_013'),
        ('service_requirement_versions', 'materially_changed_013'),
        ('service_requirements', 'materially_changed_013'),
        ('requirement_conditions', 'materially_changed_013'),
        ('requirement_options', 'materially_changed_013')
),

grant_scope_tables(tbl) AS (
    VALUES
        ('routes'),
        ('visa_processing_options'),
        ('visa_pending_processing_options'),
        ('visa_entry_options'),
        ('visa_pending_entry_options'),
        ('visa_combinations'),
        ('visa_pending_combinations'),
        ('visa_price_rules'),
        ('visa_pending_price_rules'),
        ('visa_pending_config_state'),
        ('document_categories'),
        ('requirement_document_types')
),

reference_tables(tbl) AS (
    VALUES
        ('countries'),
        ('currencies'),
        ('nationalities'),
        ('destinations')
),

expected_service_role_table_privs(tbl, expected_privs) AS (
    VALUES
        -- Routes: create and update only; no physical deletion.
        ('routes', ARRAY['INSERT','SELECT','UPDATE']::text[]),
        -- Document library: add and update only; never delete.
        ('document_categories', ARRAY['INSERT','SELECT','UPDATE']::text[]),
        ('requirement_document_types', ARRAY['INSERT','SELECT','UPDATE']::text[]),
        -- Visa effective and pending configuration: backend manages swaps.
        ('visa_processing_options', ARRAY['DELETE','INSERT','SELECT','UPDATE']::text[]),
        ('visa_pending_processing_options', ARRAY['DELETE','INSERT','SELECT','UPDATE']::text[]),
        ('visa_entry_options', ARRAY['DELETE','INSERT','SELECT','UPDATE']::text[]),
        ('visa_pending_entry_options', ARRAY['DELETE','INSERT','SELECT','UPDATE']::text[]),
        ('visa_combinations', ARRAY['DELETE','INSERT','SELECT','UPDATE']::text[]),
        ('visa_pending_combinations', ARRAY['DELETE','INSERT','SELECT','UPDATE']::text[]),
        ('visa_price_rules', ARRAY['DELETE','INSERT','SELECT','UPDATE']::text[]),
        ('visa_pending_price_rules', ARRAY['DELETE','INSERT','SELECT','UPDATE']::text[]),
        ('visa_pending_config_state', ARRAY['DELETE','INSERT','SELECT','UPDATE']::text[])
),

expected_columns(tbl, col, expected_type, expected_not_null) AS (
    VALUES
        ('services', 'route_id', 'uuid', true),
        ('packages', 'route_id', 'uuid', true),
        ('requirement_document_types', 'category_key', 'character varying(60)', true),
        ('requirement_document_types', 'description_en', 'text', false),
        ('requirement_document_types', 'description_ar', 'text', false),
        ('requirement_document_types', 'icon', 'character varying(100)', false)
),

expected_constraints(tbl, constraint_name, contype, delete_action) AS (
    VALUES
        -- routes
        ('routes', 'routes_pkey', 'p', NULL::text),
        ('routes', 'routes_nationality_destination_key', 'u', NULL::text),
        ('routes', 'routes_id_route_key', 'u', NULL::text),
        ('routes', 'routes_nationality_id_fkey', 'f', 'r'),
        ('routes', 'routes_destination_country_id_fkey', 'f', 'r'),
        -- services additions
        ('services', 'services_route_id_fkey', 'f', 'r'),
        ('services', 'services_route_service_type_key', 'u', NULL::text),
        ('services', 'services_id_service_type_key', 'u', NULL::text),
        -- packages addition
        ('packages', 'packages_route_id_fkey', 'f', 'r'),
        -- visa_processing_options
        ('visa_processing_options', 'visa_processing_options_pkey', 'p', NULL::text),
        ('visa_processing_options', 'visa_processing_options_service_fkey', 'f', 'r'),
        ('visa_processing_options', 'visa_processing_options_service_type_check', 'c', NULL::text),
        ('visa_processing_options', 'visa_processing_options_level_check', 'c', NULL::text),
        ('visa_processing_options', 'visa_processing_options_duration_check', 'c', NULL::text),
        ('visa_processing_options', 'visa_processing_options_unit_check', 'c', NULL::text),
        ('visa_processing_options', 'visa_processing_options_enabled_shape_check', 'c', NULL::text),
        -- visa_pending_processing_options
        ('visa_pending_processing_options', 'visa_pending_processing_options_pkey', 'p', NULL::text),
        ('visa_pending_processing_options', 'visa_pending_processing_options_service_fkey', 'f', 'r'),
        ('visa_pending_processing_options', 'visa_pending_processing_options_service_type_check', 'c', NULL::text),
        ('visa_pending_processing_options', 'visa_pending_processing_options_level_check', 'c', NULL::text),
        ('visa_pending_processing_options', 'visa_pending_processing_options_duration_check', 'c', NULL::text),
        ('visa_pending_processing_options', 'visa_pending_processing_options_unit_check', 'c', NULL::text),
        ('visa_pending_processing_options', 'visa_pending_processing_options_enabled_shape_check', 'c', NULL::text),
        -- visa_entry_options
        ('visa_entry_options', 'visa_entry_options_pkey', 'p', NULL::text),
        ('visa_entry_options', 'visa_entry_options_service_fkey', 'f', 'r'),
        ('visa_entry_options', 'visa_entry_options_service_type_check', 'c', NULL::text),
        ('visa_entry_options', 'visa_entry_options_entry_type_check', 'c', NULL::text),
        ('visa_entry_options', 'visa_entry_options_validity_check', 'c', NULL::text),
        ('visa_entry_options', 'visa_entry_options_stay_check', 'c', NULL::text),
        ('visa_entry_options', 'visa_entry_options_enabled_shape_check', 'c', NULL::text),
        -- visa_pending_entry_options
        ('visa_pending_entry_options', 'visa_pending_entry_options_pkey', 'p', NULL::text),
        ('visa_pending_entry_options', 'visa_pending_entry_options_service_fkey', 'f', 'r'),
        ('visa_pending_entry_options', 'visa_pending_entry_options_service_type_check', 'c', NULL::text),
        ('visa_pending_entry_options', 'visa_pending_entry_options_entry_type_check', 'c', NULL::text),
        ('visa_pending_entry_options', 'visa_pending_entry_options_validity_check', 'c', NULL::text),
        ('visa_pending_entry_options', 'visa_pending_entry_options_stay_check', 'c', NULL::text),
        ('visa_pending_entry_options', 'visa_pending_entry_options_enabled_shape_check', 'c', NULL::text),
        -- visa_combinations
        ('visa_combinations', 'visa_combinations_pkey', 'p', NULL::text),
        ('visa_combinations', 'visa_combinations_service_fkey', 'f', 'r'),
        ('visa_combinations', 'visa_combinations_processing_fkey', 'f', 'r'),
        ('visa_combinations', 'visa_combinations_entry_fkey', 'f', 'r'),
        ('visa_combinations', 'visa_combinations_service_type_check', 'c', NULL::text),
        ('visa_combinations', 'visa_combinations_processing_level_check', 'c', NULL::text),
        ('visa_combinations', 'visa_combinations_entry_type_check', 'c', NULL::text),
        -- visa_pending_combinations
        ('visa_pending_combinations', 'visa_pending_combinations_pkey', 'p', NULL::text),
        ('visa_pending_combinations', 'visa_pending_combinations_service_fkey', 'f', 'r'),
        ('visa_pending_combinations', 'visa_pending_combinations_processing_fkey', 'f', 'r'),
        ('visa_pending_combinations', 'visa_pending_combinations_entry_fkey', 'f', 'r'),
        ('visa_pending_combinations', 'visa_pending_combinations_service_type_check', 'c', NULL::text),
        ('visa_pending_combinations', 'visa_pending_combinations_processing_level_check', 'c', NULL::text),
        ('visa_pending_combinations', 'visa_pending_combinations_entry_type_check', 'c', NULL::text),
        -- visa_price_rules
        ('visa_price_rules', 'visa_price_rules_pkey', 'p', NULL::text),
        ('visa_price_rules', 'visa_price_rules_service_fkey', 'f', 'r'),
        ('visa_price_rules', 'visa_price_rules_combination_fkey', 'f', 'r'),
        ('visa_price_rules', 'visa_price_rules_service_type_check', 'c', NULL::text),
        ('visa_price_rules', 'visa_price_rules_processing_level_check', 'c', NULL::text),
        ('visa_price_rules', 'visa_price_rules_entry_type_check', 'c', NULL::text),
        ('visa_price_rules', 'visa_price_rules_min_age_check', 'c', NULL::text),
        ('visa_price_rules', 'visa_price_rules_max_age_check', 'c', NULL::text),
        ('visa_price_rules', 'visa_price_rules_government_fee_check', 'c', NULL::text),
        ('visa_price_rules', 'visa_price_rules_service_fee_check', 'c', NULL::text),
        -- visa_pending_price_rules
        ('visa_pending_price_rules', 'visa_pending_price_rules_pkey', 'p', NULL::text),
        ('visa_pending_price_rules', 'visa_pending_price_rules_service_fkey', 'f', 'r'),
        ('visa_pending_price_rules', 'visa_pending_price_rules_combination_fkey', 'f', 'r'),
        ('visa_pending_price_rules', 'visa_pending_price_rules_service_type_check', 'c', NULL::text),
        ('visa_pending_price_rules', 'visa_pending_price_rules_processing_level_check', 'c', NULL::text),
        ('visa_pending_price_rules', 'visa_pending_price_rules_entry_type_check', 'c', NULL::text),
        ('visa_pending_price_rules', 'visa_pending_price_rules_min_age_check', 'c', NULL::text),
        ('visa_pending_price_rules', 'visa_pending_price_rules_max_age_check', 'c', NULL::text),
        ('visa_pending_price_rules', 'visa_pending_price_rules_government_fee_check', 'c', NULL::text),
        ('visa_pending_price_rules', 'visa_pending_price_rules_service_fee_check', 'c', NULL::text),
        -- visa_pending_config_state
        ('visa_pending_config_state', 'visa_pending_config_state_pkey', 'p', NULL::text),
        ('visa_pending_config_state', 'visa_pending_config_state_service_fkey', 'f', 'r'),
        ('visa_pending_config_state', 'visa_pending_config_state_service_type_check', 'c', NULL::text),
        -- document_categories
        ('document_categories', 'document_categories_pkey', 'p', NULL::text),
        ('document_categories', 'document_categories_key_format_check', 'c', NULL::text),
        ('document_categories', 'document_categories_name_en_check', 'c', NULL::text),
        -- requirement_document_types addition
        ('requirement_document_types', 'requirement_document_types_category_key_fkey', 'f', 'r')
),

expected_indexes(idx_name, tbl, cols, expected_unique) AS (
    VALUES
        ('routes_destination_country_id_idx', 'routes', ARRAY['destination_country_id']::text[], false),
        ('routes_is_active_idx', 'routes', ARRAY['is_active']::text[], false),
        ('services_route_id_idx', 'services', ARRAY['route_id']::text[], false),
        ('packages_route_id_idx', 'packages', ARRAY['route_id']::text[], false),
        ('visa_price_rules_combination_idx', 'visa_price_rules',
         ARRAY['service_id','processing_level','entry_type']::text[], false),
        ('visa_pending_price_rules_combination_idx', 'visa_pending_price_rules',
         ARRAY['service_id','processing_level','entry_type']::text[], false),
        ('requirement_document_types_category_idx', 'requirement_document_types',
         ARRAY['category_key']::text[], false)
),

expected_triggers(trigger_name, tbl, function_name, expected_tgtype, expects_new_transition) AS (
    VALUES
        -- tgtype bits: ROW=1, BEFORE=2, INSERT=4, DELETE=8, UPDATE=16, INSTEAD=64.
        -- BEFORE UPDATE ROW = 19; BEFORE DELETE ROW = 11;
        -- BEFORE INSERT OR UPDATE OR DELETE ROW = 31;
        -- BEFORE INSERT OR UPDATE ROW = 23; BEFORE UPDATE OR DELETE ROW = 27;
        -- AFTER INSERT STATEMENT = 4; AFTER UPDATE STATEMENT = 16.
        ('set_routes_updated_at', 'routes', 'set_updated_at', 19, false),
        ('routes_guard_trg', 'routes', 'routes_guard', 11, false),
        ('service_requirement_versions_guard_trg', 'service_requirement_versions',
         'service_requirement_versions_guard', 31, false),
        ('service_requirements_guard_trg', 'service_requirements',
         'service_requirements_guard', 31, false),
        ('requirement_conditions_guard_trg', 'requirement_conditions',
         'requirement_child_guard', 31, false),
        ('requirement_options_guard_trg', 'requirement_options',
         'requirement_child_guard', 31, false),
        ('services_current_requirement_version_guard_trg', 'services',
         'services_current_requirement_version_guard', 23, false),
        ('visa_combinations_enabled_options_guard_trg', 'visa_combinations',
         'visa_combinations_enabled_options_guard', 23, false),
        ('visa_pending_combinations_enabled_options_guard_trg', 'visa_pending_combinations',
         'visa_combinations_enabled_options_guard', 23, false),
        ('visa_processing_options_combinations_guard_trg', 'visa_processing_options',
         'visa_option_combinations_guard', 19, false),
        ('visa_pending_processing_options_combinations_guard_trg', 'visa_pending_processing_options',
         'visa_option_combinations_guard', 19, false),
        ('visa_entry_options_combinations_guard_trg', 'visa_entry_options',
         'visa_option_combinations_guard', 19, false),
        ('visa_pending_entry_options_combinations_guard_trg', 'visa_pending_entry_options',
         'visa_option_combinations_guard', 19, false),
        ('set_visa_processing_options_updated_at', 'visa_processing_options', 'set_updated_at', 19, false),
        ('set_visa_pending_processing_options_updated_at', 'visa_pending_processing_options', 'set_updated_at', 19, false),
        ('set_visa_entry_options_updated_at', 'visa_entry_options', 'set_updated_at', 19, false),
        ('set_visa_pending_entry_options_updated_at', 'visa_pending_entry_options', 'set_updated_at', 19, false),
        ('set_visa_combinations_updated_at', 'visa_combinations', 'set_updated_at', 19, false),
        ('set_visa_pending_combinations_updated_at', 'visa_pending_combinations', 'set_updated_at', 19, false),
        ('set_visa_price_rules_updated_at', 'visa_price_rules', 'set_updated_at', 19, false),
        ('set_visa_pending_price_rules_updated_at', 'visa_pending_price_rules', 'set_updated_at', 19, false),
        ('visa_price_rules_prevent_overlap_trg', 'visa_price_rules',
         'visa_price_rules_prevent_overlap', 4, true),
        ('visa_price_rules_prevent_overlap_update_trg', 'visa_price_rules',
         'visa_price_rules_prevent_overlap', 16, true),
        ('visa_pending_price_rules_prevent_overlap_trg', 'visa_pending_price_rules',
         'visa_pending_price_rules_prevent_overlap', 4, true),
        ('visa_pending_price_rules_prevent_overlap_update_trg', 'visa_pending_price_rules',
         'visa_pending_price_rules_prevent_overlap', 16, true),
        ('set_document_categories_updated_at', 'document_categories', 'set_updated_at', 19, false),
        ('document_categories_guard_trg', 'document_categories', 'document_categories_guard', 27, false),
        ('requirement_document_types_guard_trg', 'requirement_document_types',
         'requirement_document_types_guard', 31, false),
        ('service_requirements_document_type_guard_trg', 'service_requirements',
         'service_requirements_document_type_guard', 23, false)
),

expected_functions(signature, function_kind, expected_result, expected_security_definer, expected_search_path) AS (
    VALUES
        -- Trigger-only functions created/replaced by Migration 013.
        ('public.service_requirement_versions_guard()', 'trigger', 'trigger', false, 'public,pg_temp'),
        ('public.service_requirements_guard()', 'trigger', 'trigger', false, 'public,pg_temp'),
        ('public.requirement_child_guard()', 'trigger', 'trigger', false, 'public,pg_temp'),
        ('public.services_current_requirement_version_guard()', 'trigger', 'trigger', false, 'public,pg_temp'),
        ('public.routes_guard()', 'trigger', 'trigger', false, 'public,pg_temp'),
        ('public.visa_combinations_enabled_options_guard()', 'trigger', 'trigger', false, 'public,pg_temp'),
        ('public.visa_option_combinations_guard()', 'trigger', 'trigger', false, 'public,pg_temp'),
        ('public.visa_price_rules_prevent_overlap()', 'trigger', 'trigger', false, 'public,pg_temp'),
        ('public.visa_pending_price_rules_prevent_overlap()', 'trigger', 'trigger', false, 'public,pg_temp'),
        ('public.document_categories_guard()', 'trigger', 'trigger', false, 'public,pg_temp'),
        ('public.requirement_document_types_guard()', 'trigger', 'trigger', false, 'public,pg_temp'),
        ('public.service_requirements_document_type_guard()', 'trigger', 'trigger', false, 'public,pg_temp'),
        -- Backend RPCs/helpers created/replaced by Migration 013.
        ('public.service_validate_requirement_document_types(uuid)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.service_apply_requirement_draft_locked(uuid, uuid)', 'backend', 'jsonb', true, 'public,pg_temp'),
        ('public.admin_log_activity(uuid, text, text, uuid, jsonb, jsonb)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.route_create(uuid, uuid, uuid)', 'backend', 'uuid', false, 'public,pg_temp'),
        ('public.route_set_active(uuid, boolean, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.visa_prepare_pending(uuid, uuid)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.service_discard_inactive_pending_changes(uuid, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.visa_validate_configuration(uuid, boolean)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.price_rules_min_combined_service_fee(jsonb, jsonb)', 'backend', 'bigint', false, 'public,pg_temp'),
        ('public.package_min_combined_service_fee(uuid, boolean, uuid, jsonb)', 'backend', 'bigint', false, 'public,pg_temp'),
        ('public.visa_check_active_packages(uuid, boolean)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.service_check_active_packages(uuid, jsonb)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.service_create(uuid, varchar, varchar, uuid, integer, integer)', 'backend', 'uuid', false, 'public,pg_temp'),
        ('public.service_save_config(uuid, jsonb, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.service_save_price_rules(uuid, jsonb, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.visa_save_processing_options(uuid, jsonb, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.visa_save_entry_options(uuid, jsonb, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.visa_save_combinations(uuid, jsonb, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.visa_save_price_rules(uuid, varchar, varchar, jsonb, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.visa_resolve_price(uuid, varchar, varchar, date, date)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.service_apply_pending_changes(uuid, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.service_set_active(uuid, boolean, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.package_validate(uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.document_category_create(varchar, varchar, varchar, uuid)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.document_category_update(varchar, varchar, varchar, uuid)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.document_category_set_active(varchar, boolean, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.document_type_create(varchar, varchar, varchar, varchar, text, text, varchar, uuid)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.document_type_update(varchar, varchar, varchar, varchar, text, text, varchar, uuid)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.document_type_set_active(varchar, boolean, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        -- Pre-existing Migration 012 helper/RPC signatures whose privileges
        -- Migration 013 re-asserts (revoke from PUBLIC/anon/authenticated,
        -- grant EXECUTE to service_role). Their creation is in Migration 012.
        ('public.service_assert_manager(uuid)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.service_log_activity(uuid, text, uuid, jsonb, jsonb)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.service_validate_price_rules(jsonb)', 'backend', 'void', false, 'public,pg_temp'),
        ('public.service_requirement_version_snapshot(uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.service_save_requirement_draft(uuid, jsonb, uuid)', 'backend', 'jsonb', false, 'public,pg_temp'),
        ('public.service_apply_requirement_draft(uuid, uuid)', 'backend', 'jsonb', false, 'public,pg_temp')
),

obsolete_signatures(signature, description) AS (
    VALUES
        ('public.service_create(uuid, uuid, varchar, varchar, uuid, integer, integer)',
         'Migration 012 service_create(uuid, uuid, varchar, varchar, uuid, integer, integer) was dropped and replaced by the route-first 6-argument signature.'),
        ('public.service_create_document_type(varchar, varchar, varchar, uuid)',
         'Migration 012 service_create_document_type(varchar, varchar, varchar, uuid) was dropped and superseded by document_type_* RPCs.'),
        ('public.package_min_combined_service_fee(uuid, uuid, jsonb)',
         'Migration 012 3-argument package_min_combined_service_fee was dropped and replaced by the 4-argument signature.'),
        ('public.visa_prepare_pending(uuid)',
         'Obsolete 1-argument visa_prepare_pending was dropped and replaced by visa_prepare_pending(uuid, uuid).')
),

replaced_names(proname, allowed_signature) AS (
    VALUES
        ('service_create', 'public.service_create(uuid, varchar, varchar, uuid, integer, integer)'),
        ('package_min_combined_service_fee', 'public.package_min_combined_service_fee(uuid, boolean, uuid, jsonb)'),
        ('visa_prepare_pending', 'public.visa_prepare_pending(uuid, uuid)'),
        ('service_create_document_type', NULL::text)
),

-- ----------------------------------------------------------------------------
-- Catalog snapshots
-- ----------------------------------------------------------------------------
table_acl AS (
    SELECT
        c.oid AS relid,
        c.relname AS tbl,
        c.relkind,
        pg_get_userbyid(c.relowner) AS owner,
        COALESCE((
            SELECT array_agg(DISTINCT a.privilege_type ORDER BY a.privilege_type)
            FROM aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) AS a
            JOIN pg_roles r ON r.oid = a.grantee
            WHERE r.rolname = 'anon'
        ), ARRAY[]::text[]) AS anon_privs,
        COALESCE((
            SELECT array_agg(DISTINCT a.privilege_type ORDER BY a.privilege_type)
            FROM aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) AS a
            JOIN pg_roles r ON r.oid = a.grantee
            WHERE r.rolname = 'authenticated'
        ), ARRAY[]::text[]) AS authenticated_privs,
        COALESCE((
            SELECT array_agg(DISTINCT a.privilege_type ORDER BY a.privilege_type)
            FROM aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) AS a
            JOIN pg_roles r ON r.oid = a.grantee
            WHERE r.rolname = 'service_role'
        ), ARRAY[]::text[]) AS service_role_privs,
        COALESCE((
            SELECT array_agg(DISTINCT a.privilege_type ORDER BY a.privilege_type)
            FROM aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) AS a
            WHERE a.grantee = 0
        ), ARRAY[]::text[]) AS public_privs
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
),

policies_detailed AS (
    SELECT
        c.relname AS tbl,
        pol.polname,
        pol.polcmd,
        pol.polpermissive,
        ARRAY(
            SELECT CASE WHEN u.r = 0 THEN 'PUBLIC' ELSE pr.rolname END
            FROM unnest(pol.polroles) AS u(r)
            LEFT JOIN pg_roles pr ON pr.oid = u.r
            ORDER BY CASE WHEN u.r = 0 THEN 'PUBLIC' ELSE pr.rolname END
        ) AS role_names,
        EXISTS (
            SELECT 1 FROM unnest(pol.polroles) AS u(r)
            JOIN pg_roles pr ON pr.oid = u.r
            WHERE pr.rolname = 'anon'
        ) AS has_anon,
        EXISTS (
            SELECT 1 FROM unnest(pol.polroles) AS u(r)
            JOIN pg_roles pr ON pr.oid = u.r
            WHERE pr.rolname = 'authenticated'
        ) AS has_auth,
        EXISTS (
            SELECT 1 FROM unnest(pol.polroles) AS u(r)
            WHERE u.r = 0
        ) AS has_public,
        NOT EXISTS (
            SELECT 1
            FROM unnest(pol.polroles) AS u(r)
            LEFT JOIN pg_roles pr ON pr.oid = u.r
            WHERE NOT (COALESCE(pr.rolname, '') IN ('anon', 'authenticated'))
        ) AS only_anon_auth,
        pg_get_expr(pol.polqual, pol.polrelid) AS using_expr,
        pg_get_expr(pol.polwithcheck, pol.polrelid) AS with_check_expr
    FROM pg_policy pol
    JOIN pg_class c ON c.oid = pol.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
),

fn_check AS (
    SELECT
        e.signature,
        e.function_kind,
        e.expected_result,
        e.expected_security_definer,
        e.expected_search_path,
        p.oid,
        CASE WHEN p.oid IS NULL THEN NULL ELSE pg_get_userbyid(p.proowner) END AS owner,
        p.prosecdef,
        CASE WHEN p.oid IS NULL THEN NULL ELSE pg_get_function_result(p.oid) END AS actual_result,
        p.proconfig,
        CASE WHEN p.oid IS NULL THEN NULL ELSE EXISTS (
            SELECT 1
            FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) AS cfg
            WHERE lower(btrim(split_part(cfg, '=', 1))) = 'search_path'
              AND lower(regexp_replace(split_part(cfg, '=', 2), '[[:space:]]+', '', 'g')) = e.expected_search_path
        ) END AS search_path_ok,
        CASE WHEN p.oid IS NULL THEN NULL ELSE EXISTS (
            SELECT 1
            FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) AS cfg
            WHERE lower(btrim(split_part(cfg, '=', 1))) = 'search_path'
        ) END AS has_search_path_setting
    FROM expected_functions e
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(e.signature)::oid
),

fn_priv_check AS (
    SELECT
        e.signature,
        e.function_kind,
        p.oid,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE has_function_privilege('service_role', p.oid, 'EXECUTE') END AS service_role_exec,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE has_function_privilege('anon', p.oid, 'EXECUTE') END AS anon_exec,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE has_function_privilege('authenticated', p.oid, 'EXECUTE') END AS authenticated_exec,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE EXISTS (
                 SELECT 1
                 FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS a
                 WHERE a.grantee = 0
                   AND a.privilege_type = 'EXECUTE'
             ) END AS public_direct_exec,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE COALESCE((
                 SELECT array_agg(DISTINCT x.grantee_name ORDER BY x.grantee_name)
                 FROM (
                     SELECT
                         CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE r.rolname END AS grantee_name
                     FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS a
                     LEFT JOIN pg_roles r ON r.oid = a.grantee
                     WHERE a.privilege_type = 'EXECUTE'
                       AND a.grantee <> p.proowner
                 ) AS x
                 WHERE NOT (e.function_kind = 'backend' AND x.grantee_name = 'service_role')
             ), ARRAY[]::text[]) END AS unexpected_grantees
    FROM expected_functions e
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(e.signature)::oid
),

constraint_check AS (
    SELECT
        e.tbl,
        e.constraint_name,
        e.contype AS expected_type,
        e.delete_action AS expected_delete_action,
        con.contype::text AS actual_type,
        con.confdeltype::text AS actual_delete_action,
        con.convalidated AS is_validated,
        CASE
            WHEN con.oid IS NULL THEN 'MISSING'
            WHEN con.contype <> e.contype THEN 'WRONG_TYPE'
            WHEN NOT con.convalidated THEN 'NOT_VALIDATED'
            WHEN e.contype = 'f' AND e.delete_action IS NOT NULL
                 AND COALESCE(con.confdeltype::text, '') <> e.delete_action THEN 'WRONG_DELETE_ACTION'
            ELSE NULL
        END AS problem
    FROM expected_constraints e
    LEFT JOIN pg_constraint con
      ON con.conname = e.constraint_name
     AND con.conrelid = to_regclass('public.' || e.tbl)::oid
),

index_check AS (
    SELECT
        e.idx_name,
        e.tbl,
        e.cols AS expected_cols,
        e.expected_unique,
        c.oid AS idx_oid,
        ix.indrelid,
        ix.indisvalid,
        ix.indisready,
        ix.indisunique,
        CASE WHEN ix.indexrelid IS NULL THEN NULL
             ELSE ARRAY(
                 SELECT a.attname::text
                 FROM unnest(ix.indkey::smallint[]) WITH ORDINALITY AS k(attnum, ord)
                 JOIN pg_attribute a
                   ON a.attrelid = ix.indrelid
                  AND a.attnum = k.attnum
                 ORDER BY k.ord
             )
        END AS actual_cols
    FROM expected_indexes e
    LEFT JOIN pg_class c
      ON c.relname = e.idx_name
     AND c.relnamespace = 'public'::regnamespace
     AND c.relkind = 'i'
    LEFT JOIN pg_index ix ON ix.indexrelid = c.oid
),

trigger_check AS (
    SELECT
        e.trigger_name,
        e.tbl,
        e.function_name,
        e.expected_tgtype,
        e.expects_new_transition,
        t.oid AS trigger_oid,
        t.tgtype,
        t.tgenabled,
        t.tgnewtable,
        pn.nspname AS fn_schema,
        p.proname AS fn_name
    FROM expected_triggers e
    LEFT JOIN pg_trigger t
      ON t.tgname = e.trigger_name
     AND t.tgrelid = to_regclass('public.' || e.tbl)::oid
     AND NOT t.tgisinternal
    LEFT JOIN pg_proc p ON p.oid = t.tgfoid
    LEFT JOIN pg_namespace pn ON pn.oid = p.pronamespace
),

-- ----------------------------------------------------------------------------
-- All checks
-- ----------------------------------------------------------------------------
results AS (
    -- 00_CONTEXT ------------------------------------------------------------
    SELECT '00_CONTEXT'::text AS section,
           'session'::text AS check_id,
           'INFO'::text AS status,
           jsonb_build_object(
               'database', current_database(),
               'current_user', current_user,
               'session_user', session_user,
               'server_version', current_setting('server_version'),
               'server_version_num', current_setting('server_version_num'),
               'search_path', current_setting('search_path'),
               'transaction_read_only', current_setting('transaction_read_only'),
               'statement_timestamp', statement_timestamp()
           ) AS details

    UNION ALL
    SELECT '00_CONTEXT', 'roles', 'INFO',
           jsonb_build_object(
               'roles', COALESCE((
                   SELECT jsonb_agg(jsonb_build_object(
                       'role', rolname,
                       'superuser', rolsuper,
                       'bypassrls', rolbypassrls,
                       'can_login', rolcanlogin,
                       'inherit', rolinherit
                   ) ORDER BY rolname)
                   FROM pg_roles
                   WHERE rolname IN ('postgres','anon','authenticated','service_role','supabase_admin','authenticator')
               ), '[]'::jsonb),
               'service_role_bypassrls_note',
                   'service_role BYPASSRLS is intentional Supabase platform configuration and is not flagged as a finding.',
               'public_schema_privileges', COALESCE((
                   SELECT jsonb_object_agg(
                       rolname,
                       jsonb_build_object(
                           'usage', has_schema_privilege(rolname::text, 'public', 'USAGE'),
                           'create', has_schema_privilege(rolname::text, 'public', 'CREATE')
                       )
                   )
                   FROM pg_roles
                   WHERE rolname IN ('postgres','anon','authenticated','service_role')
               ), '{}'::jsonb)
           )

    UNION ALL
    SELECT '00_CONTEXT', 'extensions', 'INFO',
           jsonb_build_object(
               'extensions', COALESCE((
                   SELECT jsonb_agg(jsonb_build_object(
                       'name', e.extname, 'version', e.extversion, 'schema', n.nspname
                   ) ORDER BY e.extname)
                   FROM pg_extension e
                   JOIN pg_namespace n ON n.oid = e.extnamespace
               ), '[]'::jsonb)
           )

    UNION ALL
    SELECT '00_CONTEXT', 'default_privileges_public', 'INFO',
           jsonb_build_object(
               'note',
                   'Default privileges affect future objects only. Migration 013 explicitly revokes default table grants on its tables; any residual grant is caught by the table privilege checks.',
               'defaults', COALESCE((
                   SELECT jsonb_agg(jsonb_build_object(
                       'for_role', pg_get_userbyid(d.defaclrole),
                       'object_type', d.defaclobjtype,
                       'acl', d.defaclacl::text
                   ) ORDER BY pg_get_userbyid(d.defaclrole), d.defaclobjtype)
                   FROM pg_default_acl d
                   JOIN pg_namespace n ON n.oid = d.defaclnamespace
                   WHERE n.nspname = 'public'
               ), '[]'::jsonb)
           )

    -- 01_RLS ----------------------------------------------------------------
    UNION ALL
    SELECT '01_RLS'::text,
           'rls_' || t.tbl,
           CASE
               WHEN c.oid IS NULL THEN 'FAIL'
               WHEN c.relkind NOT IN ('r', 'p') THEN 'FAIL'
               WHEN pg_get_userbyid(c.relowner) <> 'postgres' THEN 'FAIL'
               WHEN NOT c.relrowsecurity THEN 'FAIL'
               ELSE 'PASS'
           END,
           jsonb_build_object(
               'table', t.tbl,
               'change_type', t.change_type,
               'exists', c.oid IS NOT NULL,
               'relkind', c.relkind,
               'owner', CASE WHEN c.oid IS NULL THEN NULL ELSE pg_get_userbyid(c.relowner) END,
               'rls_enabled', COALESCE(c.relrowsecurity, false),
               'force_rls', COALESCE(c.relforcerowsecurity, false),
               'policy_count', COALESCE((
                   SELECT count(*) FROM pg_policy pol WHERE pol.polrelid = c.oid
               ), 0)
           )
    FROM rls_scope_tables t
    LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || t.tbl)::oid

    -- 02_POLICIES -----------------------------------------------------------
    UNION ALL
    SELECT '02_POLICIES'::text,
           'no_policies_on_' || t.tbl,
           CASE
               WHEN c.oid IS NULL THEN 'FAIL'
               WHEN (SELECT count(*) FROM policies_detailed pd WHERE pd.tbl = t.tbl) = 0 THEN 'PASS'
               ELSE 'FAIL'
           END,
           jsonb_build_object(
               'table', t.tbl,
               'policy_count', (SELECT count(*) FROM policies_detailed pd WHERE pd.tbl = t.tbl),
               'policies', COALESCE((
                   SELECT jsonb_agg(jsonb_build_object(
                       'policy', pd.polname,
                       'command', pd.polcmd,
                       'roles', pd.role_names,
                       'permissive', pd.polpermissive,
                       'using_expression', pd.using_expr,
                       'with_check_expression', pd.with_check_expr
                   ) ORDER BY pd.polname)
                   FROM policies_detailed pd
                   WHERE pd.tbl = t.tbl
               ), '[]'::jsonb)
           )
    FROM rls_scope_tables t
    LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || t.tbl)::oid

    UNION ALL
    SELECT '02_POLICIES',
           'unexpected_anon_auth_policies_outside_reference_tables',
           CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END,
           jsonb_build_object(
               'description',
                   'No policy outside the four public reference tables may apply to anon, authenticated, or PUBLIC.',
               'violations', COALESCE(jsonb_agg(jsonb_build_object(
                   'table', pd.tbl,
                   'policy', pd.polname,
                   'command', pd.polcmd,
                   'roles', pd.role_names,
                   'permissive', pd.polpermissive,
                   'using_expression', pd.using_expr,
                   'with_check_expression', pd.with_check_expr
               ) ORDER BY pd.tbl, pd.polname), '[]'::jsonb)
           )
    FROM policies_detailed pd
    WHERE pd.tbl NOT IN (SELECT tbl FROM reference_tables)
      AND (pd.has_anon OR pd.has_auth OR pd.has_public)

    UNION ALL
    SELECT '02_POLICIES',
           'reference_public_read_policy_' || r.tbl,
           CASE
               WHEN c.oid IS NULL THEN 'FAIL'
               WHEN EXISTS (
                   SELECT 1 FROM policies_detailed pd
                   WHERE pd.tbl = r.tbl
                     AND pd.polcmd = 'r'
                     AND pd.polpermissive
                     AND pd.has_anon
                     AND pd.has_auth
                     AND pd.only_anon_auth
               )
               AND NOT EXISTS (
                   SELECT 1 FROM policies_detailed pd
                   WHERE pd.tbl = r.tbl
                     AND (
                         pd.polcmd <> 'r'
                         OR NOT pd.polpermissive
                         OR NOT pd.only_anon_auth
                         OR pd.has_public
                     )
               )
               THEN 'PASS'
               ELSE 'FAIL'
           END,
           jsonb_build_object(
               'table', r.tbl,
               'expectation',
                   'Pre-existing public SELECT policy for anon and authenticated is preserved; no broader or non-SELECT policy was added.',
               'policies', COALESCE((
                   SELECT jsonb_agg(jsonb_build_object(
                       'policy', pd.polname,
                       'command', pd.polcmd,
                       'roles', pd.role_names,
                       'permissive', pd.polpermissive
                   ) ORDER BY pd.polname)
                   FROM policies_detailed pd
                   WHERE pd.tbl = r.tbl
               ), '[]'::jsonb)
           )
    FROM reference_tables r
    LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || r.tbl)::oid

    UNION ALL
    SELECT '02_POLICIES', 'all_public_policies_info', 'INFO',
           jsonb_build_object(
               'policies', COALESCE((
                   SELECT jsonb_agg(jsonb_build_object(
                       'table', pd.tbl,
                       'policy', pd.polname,
                       'command', pd.polcmd,
                       'roles', pd.role_names,
                       'permissive', pd.polpermissive
                   ) ORDER BY pd.tbl, pd.polname)
                   FROM policies_detailed pd
               ), '[]'::jsonb)
           )

    -- 03_ANON_AUTH_PRIVILEGES -----------------------------------------------
    UNION ALL
    SELECT '03_ANON_AUTH_PRIVILEGES'::text,
           'no_anon_auth_public_grants_' || g.tbl,
           CASE
               WHEN ta.relid IS NULL THEN 'FAIL'
               WHEN cardinality(COALESCE(ta.anon_privs, ARRAY[]::text[])) = 0
                AND cardinality(COALESCE(ta.authenticated_privs, ARRAY[]::text[])) = 0
                AND cardinality(COALESCE(ta.public_privs, ARRAY[]::text[])) = 0 THEN 'PASS'
               ELSE 'FAIL'
           END,
           jsonb_build_object(
               'table', g.tbl,
               'exists', ta.relid IS NOT NULL,
               'anon_privileges', COALESCE(ta.anon_privs, ARRAY[]::text[]),
               'authenticated_privileges', COALESCE(ta.authenticated_privs, ARRAY[]::text[]),
               'public_privileges', COALESCE(ta.public_privs, ARRAY[]::text[])
           )
    FROM grant_scope_tables g
    LEFT JOIN table_acl ta ON ta.tbl = g.tbl

    UNION ALL
    SELECT '03_ANON_AUTH_PRIVILEGES',
           'reference_public_read_privilege_' || r.tbl,
           CASE
               WHEN ta.relid IS NULL THEN 'FAIL'
               WHEN ta.anon_privs = ARRAY['SELECT']::text[]
                AND ta.authenticated_privs = ARRAY['SELECT']::text[]
                AND cardinality(ta.public_privs) = 0 THEN 'PASS'
               ELSE 'FAIL'
           END,
           jsonb_build_object(
               'table', r.tbl,
               'expected_anon', ARRAY['SELECT']::text[],
               'actual_anon', COALESCE(ta.anon_privs, ARRAY[]::text[]),
               'expected_authenticated', ARRAY['SELECT']::text[],
               'actual_authenticated', COALESCE(ta.authenticated_privs, ARRAY[]::text[]),
               'actual_public', COALESCE(ta.public_privs, ARRAY[]::text[]),
               'note', 'Legitimate pre-existing public read access to reference data is preserved.'
           )
    FROM reference_tables r
    LEFT JOIN table_acl ta ON ta.tbl = r.tbl

    UNION ALL
    SELECT '03_ANON_AUTH_PRIVILEGES',
           'unexpected_anon_auth_table_privileges_all_public',
           CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END,
           jsonb_build_object(
               'allowed_exception',
                   'Only countries, currencies, nationalities, and destinations may grant SELECT to anon and authenticated; nothing else and no PUBLIC table privilege.',
               'violations', COALESCE(jsonb_agg(jsonb_build_object(
                   'table', ta.tbl,
                   'anon_privileges', ta.anon_privs,
                   'authenticated_privileges', ta.authenticated_privs,
                   'public_privileges', ta.public_privs
               ) ORDER BY ta.tbl), '[]'::jsonb)
           )
    FROM table_acl ta
    WHERE (
               cardinality(ta.anon_privs) > 0
            OR cardinality(ta.authenticated_privs) > 0
            OR cardinality(ta.public_privs) > 0
           )
      AND NOT (
               ta.tbl IN (SELECT tbl FROM reference_tables)
           AND ta.anon_privs = ARRAY['SELECT']::text[]
           AND ta.authenticated_privs = ARRAY['SELECT']::text[]
           AND cardinality(ta.public_privs) = 0
           )

    UNION ALL
    SELECT '03_ANON_AUTH_PRIVILEGES', 'public_table_privileges_info', 'INFO',
           jsonb_build_object(
               'tables', COALESCE((
                   SELECT jsonb_agg(jsonb_build_object(
                       'table', ta.tbl,
                       'anon', ta.anon_privs,
                       'authenticated', ta.authenticated_privs,
                       'service_role', ta.service_role_privs,
                       'public', ta.public_privs
                   ) ORDER BY ta.tbl)
                   FROM table_acl ta
               ), '[]'::jsonb)
           )

    -- 04_SERVICE_ROLE_PRIVILEGES --------------------------------------------
    UNION ALL
    SELECT '04_SERVICE_ROLE_PRIVILEGES'::text,
           'exact_service_role_privileges_' || e.tbl,
           CASE
               WHEN ta.relid IS NULL THEN 'FAIL'
               WHEN ta.owner IS DISTINCT FROM 'postgres' THEN 'FAIL'
               WHEN coalesce(ta.service_role_privs, ARRAY[]::text[]) = e.expected_privs THEN 'PASS'
               ELSE 'FAIL'
           END,
           jsonb_build_object(
               'table', e.tbl,
               'exists', ta.relid IS NOT NULL,
               'owner', ta.owner,
               'expected', e.expected_privs,
               'actual', COALESCE(ta.service_role_privs, ARRAY[]::text[]),
               'missing', ARRAY(
                   SELECT v FROM unnest(e.expected_privs) AS x(v)
                   EXCEPT
                   SELECT v FROM unnest(COALESCE(ta.service_role_privs, ARRAY[]::text[])) AS y(v)
               ),
               'extra', ARRAY(
                   SELECT v FROM unnest(COALESCE(ta.service_role_privs, ARRAY[]::text[])) AS x(v)
                   EXCEPT
                   SELECT v FROM unnest(e.expected_privs) AS y(v)
               )
           )
    FROM expected_service_role_table_privs e
    LEFT JOIN table_acl ta ON ta.tbl = e.tbl

    -- 05_FUNCTIONS ----------------------------------------------------------
    UNION ALL
    SELECT '05_FUNCTIONS'::text,
           'function_' || fc.signature,
           CASE
               WHEN fc.oid IS NULL THEN 'FAIL'
               WHEN fc.owner <> 'postgres' THEN 'FAIL'
               WHEN fc.actual_result <> fc.expected_result THEN 'FAIL'
               WHEN COALESCE(fc.prosecdef, false) <> fc.expected_security_definer THEN 'FAIL'
               WHEN NOT COALESCE(fc.search_path_ok, false) THEN 'FAIL'
               ELSE 'PASS'
           END,
           jsonb_build_object(
               'signature', fc.signature,
               'kind', fc.function_kind,
               'exists', fc.oid IS NOT NULL,
               'owner', fc.owner,
               'actual_result', fc.actual_result,
               'expected_result', fc.expected_result,
               'security_definer', fc.prosecdef,
               'expected_security_definer', fc.expected_security_definer,
               'proconfig', fc.proconfig,
               'has_search_path_setting', fc.has_search_path_setting,
               'search_path_matches', fc.search_path_ok,
               'expected_search_path', fc.expected_search_path
           )
    FROM fn_check fc

    UNION ALL
    SELECT '05_FUNCTIONS',
           'baseline_set_updated_at_search_path',
           CASE
               WHEN p.oid IS NULL THEN 'FAIL'
               WHEN pg_get_userbyid(p.proowner) <> 'postgres' THEN 'FAIL'
               WHEN EXISTS (
                   SELECT 1
                   FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) AS cfg
                   WHERE lower(btrim(split_part(cfg, '=', 1))) = 'search_path'
                     AND lower(regexp_replace(split_part(cfg, '=', 2), '[[:space:]]+', '', 'g')) = 'pg_catalog'
               ) THEN 'PASS'
               ELSE 'FAIL'
           END,
           jsonb_build_object(
               'signature', 'public.set_updated_at()',
               'owner', CASE WHEN p.oid IS NULL THEN NULL ELSE pg_get_userbyid(p.proowner) END,
               'proconfig', p.proconfig,
               'expected_search_path', 'pg_catalog',
               'note', 'Baseline Migration 003 trigger function used by Migration 013 updated_at triggers.'
           )
    FROM (SELECT to_regprocedure('public.set_updated_at()')::oid AS oid) x
    LEFT JOIN pg_proc p ON p.oid = x.oid

    UNION ALL
    SELECT '05_FUNCTIONS',
           'all_013_function_search_paths',
           CASE
               WHEN count(*) FILTER (WHERE oid IS NULL) = 0
                AND count(*) FILTER (WHERE oid IS NOT NULL AND NOT COALESCE(search_path_ok, false)) = 0 THEN 'PASS'
               ELSE 'FAIL'
           END,
           jsonb_build_object(
               'checked', count(*),
               'missing_functions', COALESCE(jsonb_agg(signature ORDER BY signature) FILTER (WHERE oid IS NULL), '[]'::jsonb),
               'search_path_mismatches', COALESCE(
                   jsonb_agg(signature ORDER BY signature)
                   FILTER (WHERE oid IS NOT NULL AND NOT COALESCE(search_path_ok, false)),
                   '[]'::jsonb)
           )
    FROM fn_check

    -- 06_SECURITY_DEFINER ---------------------------------------------------
    UNION ALL
    SELECT '06_SECURITY_DEFINER'::text,
           'service_apply_requirement_draft_locked',
           CASE
               WHEN p.oid IS NULL THEN 'FAIL'
               WHEN pg_get_userbyid(p.proowner) IS DISTINCT FROM 'postgres' THEN 'FAIL'
               WHEN NOT COALESCE(p.prosecdef, false) THEN 'FAIL'
               WHEN NOT EXISTS (
                   SELECT 1
                   FROM unnest(COALESCE(p.proconfig, ARRAY[]::text[])) AS cfg
                   WHERE lower(btrim(split_part(cfg, '=', 1))) = 'search_path'
                     AND lower(regexp_replace(split_part(cfg, '=', 2), '[[:space:]]+', '', 'g')) = 'public,pg_temp'
               ) THEN 'FAIL'
               WHEN pg_get_function_result(p.oid) <> 'jsonb' THEN 'FAIL'
               ELSE 'PASS'
           END,
           jsonb_build_object(
               'signature', 'public.service_apply_requirement_draft_locked(uuid, uuid)',
               'exists', p.oid IS NOT NULL,
               'owner', CASE WHEN p.oid IS NULL THEN NULL ELSE pg_get_userbyid(p.proowner) END,
               'security_definer', p.prosecdef,
               'proconfig', p.proconfig,
               'search_path_expected', 'public, pg_temp',
               'result', CASE WHEN p.oid IS NULL THEN NULL ELSE pg_get_function_result(p.oid) END,
               'execute_service_role',
                   CASE WHEN p.oid IS NULL THEN NULL ELSE has_function_privilege('service_role', p.oid, 'EXECUTE') END,
               'execute_anon',
                   CASE WHEN p.oid IS NULL THEN NULL ELSE has_function_privilege('anon', p.oid, 'EXECUTE') END,
               'execute_authenticated',
                   CASE WHEN p.oid IS NULL THEN NULL ELSE has_function_privilege('authenticated', p.oid, 'EXECUTE') END
           )
    FROM (SELECT to_regprocedure('public.service_apply_requirement_draft_locked(uuid, uuid)')::oid AS oid) x
    LEFT JOIN pg_proc p ON p.oid = x.oid

    UNION ALL
    SELECT '06_SECURITY_DEFINER',
           'no_unexpected_security_definer_in_013_functions',
           CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END,
           jsonb_build_object(
               'expected_security_definer_function',
                   'public.service_apply_requirement_draft_locked(uuid, uuid)',
               'unexpected_security_definer_functions', COALESCE(jsonb_agg(jsonb_build_object(
                   'signature', signature,
                   'owner', owner,
                   'result', actual_result
               ) ORDER BY signature), '[]'::jsonb)
           )
    FROM fn_check
    WHERE oid IS NOT NULL
      AND COALESCE(prosecdef, false)
      AND signature <> 'public.service_apply_requirement_draft_locked(uuid, uuid)'

    UNION ALL
    SELECT '06_SECURITY_DEFINER',
           'all_public_security_definer_functions_info',
           'INFO',
           jsonb_build_object(
               'note',
                   'Pre-existing platform functions (for example rls_auto_enable) may appear here and were not introduced by Migration 013. Only the checks above for the 47 Migration 013 function signatures are blocking.',
               'functions', COALESCE((
                   SELECT jsonb_agg(jsonb_build_object(
                       'function', p.oid::regprocedure::text,
                       'owner', pg_get_userbyid(p.proowner),
                       'result', pg_get_function_result(p.oid),
                       'proconfig', p.proconfig,
                       'is_013_expected_function', EXISTS (
                           SELECT 1 FROM expected_functions e
                           WHERE to_regprocedure(e.signature)::oid = p.oid
                       ),
                       'execute_service_role', has_function_privilege('service_role', p.oid, 'EXECUTE'),
                       'execute_anon', has_function_privilege('anon', p.oid, 'EXECUTE'),
                       'execute_authenticated', has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   ) ORDER BY p.oid::regprocedure::text)
                   FROM pg_proc p
                   JOIN pg_namespace n ON n.oid = p.pronamespace
                   WHERE n.nspname = 'public'
                     AND p.prosecdef
               ), '[]'::jsonb)
           )

    -- 07_FUNCTION_PRIVILEGES ------------------------------------------------
    UNION ALL
    SELECT '07_FUNCTION_PRIVILEGES'::text,
           'exec_privileges_' || fp.signature,
           CASE
               WHEN fp.oid IS NULL THEN 'FAIL'
               WHEN COALESCE(fp.service_role_exec, false) <> (fp.function_kind = 'backend') THEN 'FAIL'
               WHEN COALESCE(fp.anon_exec, false)
                 OR COALESCE(fp.authenticated_exec, false)
                 OR COALESCE(fp.public_direct_exec, false) THEN 'FAIL'
               WHEN cardinality(COALESCE(fp.unexpected_grantees, ARRAY[]::text[])) > 0 THEN 'FAIL'
               ELSE 'PASS'
           END,
           jsonb_build_object(
               'signature', fp.signature,
               'kind', fp.function_kind,
               'exists', fp.oid IS NOT NULL,
               'expected_service_role_execute', (fp.function_kind = 'backend'),
               'service_role_execute', fp.service_role_exec,
               'anon_execute', fp.anon_exec,
               'authenticated_execute', fp.authenticated_exec,
               'public_direct_execute', fp.public_direct_exec,
               'unexpected_execute_grantees', COALESCE(fp.unexpected_grantees, ARRAY[]::text[])
           )
    FROM fn_priv_check fp

    UNION ALL
    SELECT '07_FUNCTION_PRIVILEGES',
           'all_013_function_grants_match',
           CASE
               WHEN count(*) FILTER (WHERE oid IS NULL) = 0
                AND count(*) FILTER (
                    WHERE oid IS NOT NULL
                      AND (
                          COALESCE(service_role_exec, false) <> (function_kind = 'backend')
                          OR COALESCE(anon_exec, false)
                          OR COALESCE(authenticated_exec, false)
                          OR COALESCE(public_direct_exec, false)
                          OR cardinality(COALESCE(unexpected_grantees, ARRAY[]::text[])) > 0
                      )
                ) = 0 THEN 'PASS'
               ELSE 'FAIL'
           END,
           jsonb_build_object(
               'checked', count(*),
               'missing_functions', COALESCE(jsonb_agg(signature ORDER BY signature) FILTER (WHERE oid IS NULL), '[]'::jsonb),
               'failing_functions', COALESCE(
                   jsonb_agg(signature ORDER BY signature)
                   FILTER (
                       WHERE oid IS NOT NULL
                         AND (
                             COALESCE(service_role_exec, false) <> (function_kind = 'backend')
                             OR COALESCE(anon_exec, false)
                             OR COALESCE(authenticated_exec, false)
                             OR COALESCE(public_direct_exec, false)
                             OR cardinality(COALESCE(unexpected_grantees, ARRAY[]::text[])) > 0
                         )
                   ),
                   '[]'::jsonb)
           )
    FROM fn_priv_check

    UNION ALL
    SELECT '07_FUNCTION_PRIVILEGES',
           'public_functions_executable_by_anon_auth_public_info',
           'INFO',
           jsonb_build_object(
               'note',
                   'Informational audit of all public-schema functions. Only the 47 Migration 013 function checks above are blocking; pre-existing platform functions may appear here.',
               'functions', COALESCE((
                   SELECT jsonb_agg(jsonb_build_object(
                       'function', p.oid::regprocedure::text,
                       'owner', pg_get_userbyid(p.proowner),
                       'security_definer', p.prosecdef,
                       'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
                       'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE'),
                       'public_direct_execute', EXISTS (
                           SELECT 1
                           FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS a
                           WHERE a.grantee = 0
                             AND a.privilege_type = 'EXECUTE'
                       )
                   ) ORDER BY p.oid::regprocedure::text)
                   FROM pg_proc p
                   JOIN pg_namespace n ON n.oid = p.pronamespace
                   WHERE n.nspname = 'public'
                     AND (
                         has_function_privilege('anon', p.oid, 'EXECUTE')
                         OR has_function_privilege('authenticated', p.oid, 'EXECUTE')
                         OR EXISTS (
                             SELECT 1
                             FROM aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) AS a
                             WHERE a.grantee = 0
                               AND a.privilege_type = 'EXECUTE'
                         )
                     )
               ), '[]'::jsonb)
           )

    -- 08_OBSOLETE_SIGNATURES ------------------------------------------------
    UNION ALL
    SELECT '08_OBSOLETE_SIGNATURES'::text,
           'obsolete_absent_' || o.signature,
           CASE WHEN to_regprocedure(o.signature) IS NULL THEN 'PASS' ELSE 'FAIL' END,
           jsonb_build_object(
               'signature', o.signature,
               'description', o.description,
               'present', to_regprocedure(o.signature) IS NOT NULL
           )
    FROM obsolete_signatures o

    UNION ALL
    SELECT '08_OBSOLETE_SIGNATURES',
           'no_unexpected_overloads_for_replaced_names',
           CASE WHEN count(*) = 0 THEN 'PASS' ELSE 'FAIL' END,
           jsonb_build_object(
               'description', 'Only the Migration 013 replacement signature may exist for each replaced RPC name.',
               'unexpected_overloads', COALESCE(jsonb_agg(jsonb_build_object(
                   'name', p.proname,
                   'signature', p.oid::regprocedure::text
               ) ORDER BY p.proname, p.oid::regprocedure::text), '[]'::jsonb)
           )
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN replaced_names rn ON rn.proname = p.proname
    WHERE n.nspname = 'public'
      AND (
          rn.allowed_signature IS NULL
          OR to_regprocedure(rn.allowed_signature) IS NULL
          OR p.oid <> to_regprocedure(rn.allowed_signature)::oid
      )

    UNION ALL
    SELECT '08_OBSOLETE_SIGNATURES',
           'current_overloads_for_replaced_names_info',
           'INFO',
           jsonb_build_object(
               'functions', COALESCE((
                   SELECT jsonb_agg(jsonb_build_object(
                       'name', p.proname,
                       'signature', p.oid::regprocedure::text,
                       'owner', pg_get_userbyid(p.proowner),
                       'security_definer', p.prosecdef
                   ) ORDER BY p.proname, p.oid::regprocedure::text)
                   FROM pg_proc p
                   JOIN pg_namespace n ON n.oid = p.pronamespace
                   WHERE n.nspname = 'public'
                     AND p.proname IN (
                         'service_create',
                         'service_create_document_type',
                         'package_min_combined_service_fee',
                         'visa_prepare_pending'
                     )
               ), '[]'::jsonb)
           )

    -- 09_COLUMNS ------------------------------------------------------------
    UNION ALL
    SELECT '09_COLUMNS'::text,
           'column_' || e.tbl || '.' || e.col,
           CASE
               WHEN a.attname IS NULL THEN 'FAIL'
               WHEN format_type(a.atttypid, a.atttypmod) <> e.expected_type THEN 'FAIL'
               WHEN a.attnotnull <> e.expected_not_null THEN 'FAIL'
               ELSE 'PASS'
           END,
           jsonb_build_object(
               'table', e.tbl,
               'column', e.col,
               'exists', a.attname IS NOT NULL,
               'expected_type', e.expected_type,
               'actual_type', CASE WHEN a.attname IS NULL THEN NULL ELSE format_type(a.atttypid, a.atttypmod) END,
               'expected_not_null', e.expected_not_null,
               'actual_not_null', a.attnotnull
           )
    FROM expected_columns e
    LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || e.tbl)::oid
    LEFT JOIN pg_attribute a
      ON a.attrelid = c.oid
     AND a.attname = e.col
     AND a.attnum > 0
     AND NOT a.attisdropped

    -- 10_CONSTRAINTS --------------------------------------------------------
    UNION ALL
    SELECT '10_CONSTRAINTS'::text,
           'constraints_' || cc.tbl,
           CASE WHEN count(*) FILTER (WHERE cc.problem IS NOT NULL) = 0 THEN 'PASS' ELSE 'FAIL' END,
           jsonb_build_object(
               'table', cc.tbl,
               'expected_count', count(*),
               'issues', COALESCE(jsonb_agg(jsonb_build_object(
                   'constraint', cc.constraint_name,
                   'problem', cc.problem,
                   'expected_type', cc.expected_type,
                   'actual_type', cc.actual_type,
                   'expected_delete_action', cc.expected_delete_action,
                   'actual_delete_action', cc.actual_delete_action,
                   'is_validated', cc.is_validated
               ) ORDER BY cc.constraint_name) FILTER (WHERE cc.problem IS NOT NULL), '[]'::jsonb)
           )
    FROM constraint_check cc
    GROUP BY cc.tbl

    -- 11_INDEXES ------------------------------------------------------------
    UNION ALL
    SELECT '11_INDEXES'::text,
           'index_' || ic.idx_name,
           CASE
               WHEN ic.idx_oid IS NULL THEN 'FAIL'
               WHEN ic.indrelid IS DISTINCT FROM to_regclass('public.' || ic.tbl)::oid THEN 'FAIL'
               WHEN ic.actual_cols IS DISTINCT FROM ic.expected_cols THEN 'FAIL'
               WHEN ic.indisvalid IS DISTINCT FROM true OR ic.indisready IS DISTINCT FROM true THEN 'FAIL'
               WHEN ic.indisunique IS DISTINCT FROM ic.expected_unique THEN 'FAIL'
               ELSE 'PASS'
           END,
           jsonb_build_object(
               'index', ic.idx_name,
               'table', ic.tbl,
               'exists', ic.idx_oid IS NOT NULL,
               'expected_columns', ic.expected_cols,
               'actual_columns', ic.actual_cols,
               'is_valid', ic.indisvalid,
               'is_ready', ic.indisready,
               'is_unique', ic.indisunique,
               'expected_unique', ic.expected_unique
           )
    FROM index_check ic

    -- 12_TRIGGERS -----------------------------------------------------------
    UNION ALL
    SELECT '12_TRIGGERS'::text,
           'trigger_' || tc.tbl || '.' || tc.trigger_name,
           CASE
               WHEN tc.trigger_oid IS NULL THEN 'FAIL'
               WHEN tc.tgenabled <> 'O' THEN 'FAIL'
               WHEN tc.tgtype::integer IS DISTINCT FROM tc.expected_tgtype THEN 'FAIL'
               WHEN tc.fn_schema IS DISTINCT FROM 'public' OR tc.fn_name IS DISTINCT FROM tc.function_name THEN 'FAIL'
               WHEN ((COALESCE(tc.tgnewtable::text, '') <> '')) IS DISTINCT FROM tc.expects_new_transition THEN 'FAIL'
               ELSE 'PASS'
           END,
           jsonb_build_object(
               'table', tc.tbl,
               'trigger', tc.trigger_name,
               'exists', tc.trigger_oid IS NOT NULL,
               'expected_function', 'public.' || tc.function_name || '()',
               'actual_function', CASE WHEN tc.fn_schema IS NULL THEN NULL ELSE tc.fn_schema || '.' || tc.fn_name || '()' END,
               'enabled_state', tc.tgenabled,
               'expected_tgtype', tc.expected_tgtype,
               'actual_tgtype', tc.tgtype,
               'expected_transition_table', tc.expects_new_transition,
               'has_new_transition_table', COALESCE(tc.tgnewtable::text, '') <> ''
           )
    FROM trigger_check tc
)

SELECT section, check_id, status, details
FROM (
    SELECT section, check_id, status, details
    FROM results

    UNION ALL

    SELECT '99_SUMMARY'::text,
           'overall'::text,
           CASE WHEN count(*) FILTER (WHERE status = 'FAIL') = 0 THEN 'PASS' ELSE 'FAIL' END,
           jsonb_build_object(
               'total_checks', count(*),
               'pass_count', count(*) FILTER (WHERE status = 'PASS'),
               'fail_count', count(*) FILTER (WHERE status = 'FAIL'),
               'info_count', count(*) FILTER (WHERE status = 'INFO'),
               'blocking_for_final_testing',
                   count(*) FILTER (WHERE status = 'FAIL') = 0,
               'blocking_checks', COALESCE(
                   jsonb_agg(section || ' / ' || check_id ORDER BY section, check_id)
                   FILTER (WHERE status = 'FAIL'),
                   '[]'::jsonb
               ),
               'run_as_postgres', current_user = 'postgres',
               'current_user', current_user
           )
    FROM results
) AS final_result
ORDER BY section, check_id;
