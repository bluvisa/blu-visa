-- ============================================================================
-- Migration 013 preflight verification (READ-ONLY)
--
-- Purpose: inspect the live Supabase database before manually applying
-- database/migrations/013_routes_visa_configuration_document_library.sql.
--
-- STRICTLY READ-ONLY:
--   * One SELECT statement. No INSERT, UPDATE, DELETE, TRUNCATE, CREATE,
--     ALTER, DROP, GRANT, REVOKE, SET, CALL, DO, or temp tables.
--   * Only catalog views/functions and SELECTs are used.
--   * No locks are taken beyond normal SELECT/ACCESS SHARE.
--
-- Run as postgres in the Supabase SQL Editor. Execute the whole statement at
-- once. If a required baseline table/function is missing, the query will raise
-- an error and change nothing; send the error text together with any rows
-- returned before the error (if the editor shows them).
--
-- Assumes migrations 003-005 and 011-012 are applied as documented, but does
-- not assume the live schema is otherwise identical to the repository baseline.
-- ============================================================================

WITH
target AS (
    SELECT '43af79e5-57d5-4ffb-9358-8edd1b5f91ce'::uuid AS service_id
),

-- ----------------------------------------------------------------------------
-- Expected baseline objects (migrations 003-012)
-- ----------------------------------------------------------------------------
base_tables(name) AS (
    VALUES
        ('countries'), ('currencies'), ('nationalities'), ('destinations'),
        ('admin_users'), ('activity_log'),
        ('services'), ('packages'), ('package_items'),
        ('service_price_rules'), ('service_pending_price_rules'),
        ('service_pending_configs'), ('requirement_document_types'),
        ('service_requirement_versions'), ('service_requirements'),
        ('requirement_conditions'), ('requirement_options')
),

expected_columns(tbl, col) AS (
    VALUES
        ('countries','id'), ('countries','iso2'), ('countries','iso3'),
        ('countries','name_en'), ('countries','name_ar'), ('countries','is_active'),
        ('currencies','id'), ('currencies','code'), ('currencies','name'), ('currencies','is_active'),
        ('nationalities','id'), ('nationalities','country_id'), ('nationalities','code'),
        ('nationalities','name_en'), ('nationalities','is_active'),
        ('destinations','id'), ('destinations','country_id'), ('destinations','slug'), ('destinations','is_active'),
        ('admin_users','id'), ('admin_users','email'), ('admin_users','full_name'),
        ('admin_users','role'), ('admin_users','is_active'), ('admin_users','disabled_at'),
        ('admin_users','failed_login_count'), ('admin_users','locked_until'),
        ('admin_users','last_activity_at'), ('admin_users','created_at'), ('admin_users','updated_at'),
        ('activity_log','id'), ('activity_log','occurred_at'), ('activity_log','actor_type'),
        ('activity_log','actor_admin_id'), ('activity_log','action'), ('activity_log','entity_type'),
        ('activity_log','entity_id'), ('activity_log','reason'), ('activity_log','before_data'), ('activity_log','after_data'),
        ('services','id'), ('services','nationality_id'), ('services','destination_country_id'),
        ('services','service_type'), ('services','government_fee_usd_cents'),
        ('services','service_fee_usd_cents'), ('services','is_active'),
        ('services','created_at'), ('services','updated_at'),
        ('services','title_en'), ('services','title_ar'), ('services','description_en'),
        ('services','description_ar'), ('services','processing_time_min_days'),
        ('services','processing_time_max_days'), ('services','processing_time_unit'),
        ('services','visa_validity_days'), ('services','permitted_stay_days'),
        ('services','entry_type'), ('services','current_requirement_version_id'),
        ('packages','id'), ('packages','nationality_id'), ('packages','destination_country_id'),
        ('packages','slug'), ('packages','name_en'), ('packages','name_ar'),
        ('packages','service_fee_usd_cents'), ('packages','is_active'),
        ('packages','created_at'), ('packages','updated_at'),
        ('package_items','package_id'), ('package_items','service_id'),
        ('package_items','nationality_id'), ('package_items','destination_country_id'),
        ('package_items','created_at'),
        ('service_price_rules','id'), ('service_price_rules','service_id'),
        ('service_price_rules','min_age'), ('service_price_rules','max_age'),
        ('service_price_rules','government_fee_usd_cents'), ('service_price_rules','service_fee_usd_cents'),
        ('service_price_rules','created_at'), ('service_price_rules','updated_at'),
        ('service_pending_price_rules','id'), ('service_pending_price_rules','service_id'),
        ('service_pending_price_rules','min_age'), ('service_pending_price_rules','max_age'),
        ('service_pending_price_rules','government_fee_usd_cents'), ('service_pending_price_rules','service_fee_usd_cents'),
        ('service_pending_price_rules','created_at'), ('service_pending_price_rules','updated_at'),
        ('service_pending_configs','service_id'), ('service_pending_configs','title_en'),
        ('service_pending_configs','title_ar'), ('service_pending_configs','description_en'),
        ('service_pending_configs','description_ar'), ('service_pending_configs','processing_time_min_days'),
        ('service_pending_configs','processing_time_max_days'), ('service_pending_configs','processing_time_unit'),
        ('service_pending_configs','visa_validity_days'), ('service_pending_configs','permitted_stay_days'),
        ('service_pending_configs','entry_type'), ('service_pending_configs','created_at'), ('service_pending_configs','updated_at'),
        ('requirement_document_types','key'), ('requirement_document_types','name_en'),
        ('requirement_document_types','name_ar'), ('requirement_document_types','is_active'),
        ('requirement_document_types','created_at'), ('requirement_document_types','updated_at'),
        ('service_requirement_versions','id'), ('service_requirement_versions','service_id'),
        ('service_requirement_versions','version_number'), ('service_requirement_versions','status'),
        ('service_requirement_versions','applied_at'), ('service_requirement_versions','applied_by'),
        ('service_requirement_versions','created_at'), ('service_requirement_versions','updated_at'),
        ('service_requirements','id'), ('service_requirements','version_id'),
        ('service_requirements','requirement_key'), ('service_requirements','category'),
        ('service_requirements','name_en'), ('service_requirements','name_ar'),
        ('service_requirements','field_type'), ('service_requirements','document_type_key'),
        ('service_requirements','sharing_scope'), ('service_requirements','allowed_formats'),
        ('service_requirements','max_file_size_mb'), ('service_requirements','max_file_count'),
        ('service_requirements','display_order'), ('service_requirements','created_at'),
        ('requirement_conditions','id'), ('requirement_conditions','requirement_id'),
        ('requirement_conditions','condition_type'), ('requirement_conditions','gender_value'),
        ('requirement_conditions','age_value'), ('requirement_conditions','created_at'),
        ('requirement_options','id'), ('requirement_options','requirement_id'),
        ('requirement_options','option_key'), ('requirement_options','label_en'),
        ('requirement_options','label_ar'), ('requirement_options','display_order'),
        ('requirement_options','created_at')
),

expected_constraints(name, tbl) AS (
    VALUES
        ('services_pkey','services'),
        ('services_route_type_key','services'),
        ('services_id_route_key','services'),
        ('services_nationality_id_fkey','services'),
        ('services_destination_country_id_fkey','services'),
        ('services_service_type_check','services'),
        ('services_government_fee_check','services'),
        ('services_service_fee_check','services'),
        ('services_title_en_not_blank_check','services'),
        ('services_digital_arrival_card_travel_fields_check','services'),
        ('services_current_requirement_version_fkey','services'),
        ('packages_pkey','packages'),
        ('packages_slug_key','packages'),
        ('packages_id_route_key','packages'),
        ('packages_nationality_id_fkey','packages'),
        ('packages_destination_country_id_fkey','packages'),
        ('packages_service_fee_check','packages'),
        ('package_items_pkey','package_items'),
        ('package_items_package_route_fkey','package_items'),
        ('package_items_service_route_fkey','package_items'),
        ('service_price_rules_pkey','service_price_rules'),
        ('service_price_rules_service_id_fkey','service_price_rules'),
        ('service_price_rules_min_age_check','service_price_rules'),
        ('service_price_rules_max_age_check','service_price_rules'),
        ('service_pending_price_rules_pkey','service_pending_price_rules'),
        ('service_pending_price_rules_service_id_fkey','service_pending_price_rules'),
        ('service_pending_configs_pkey','service_pending_configs'),
        ('service_pending_configs_service_id_fkey','service_pending_configs'),
        ('requirement_document_types_pkey','requirement_document_types'),
        ('requirement_document_types_key_format_check','requirement_document_types'),
        ('service_requirement_versions_pkey','service_requirement_versions'),
        ('service_requirement_versions_service_id_fkey','service_requirement_versions'),
        ('service_requirement_versions_applied_by_fkey','service_requirement_versions'),
        ('service_requirement_versions_id_service_key','service_requirement_versions'),
        ('service_requirement_versions_status_check','service_requirement_versions'),
        ('service_requirement_versions_state_check','service_requirement_versions'),
        ('service_requirements_pkey','service_requirements'),
        ('service_requirements_version_id_fkey','service_requirements'),
        ('service_requirements_document_type_key_fkey','service_requirements'),
        ('service_requirements_version_key_unique','service_requirements'),
        ('requirement_conditions_pkey','requirement_conditions'),
        ('requirement_conditions_requirement_id_fkey','requirement_conditions'),
        ('requirement_conditions_requirement_type_unique','requirement_conditions'),
        ('requirement_options_pkey','requirement_options'),
        ('requirement_options_requirement_id_fkey','requirement_options'),
        ('requirement_options_requirement_key_unique','requirement_options')
),

expected_indexes(name, tbl) AS (
    VALUES
        ('admin_users_email_lower_key','admin_users'),
        ('services_destination_country_id_idx','services'),
        ('packages_route_idx','packages'),
        ('packages_destination_country_id_idx','packages'),
        ('package_items_service_id_idx','package_items'),
        ('service_price_rules_service_id_idx','service_price_rules'),
        ('service_pending_price_rules_service_id_idx','service_pending_price_rules'),
        ('service_requirement_versions_service_version_key','service_requirement_versions'),
        ('service_requirement_versions_one_draft_key','service_requirement_versions'),
        ('service_requirement_versions_service_status_idx','service_requirement_versions'),
        ('service_requirements_version_id_idx','service_requirements'),
        ('requirement_conditions_requirement_id_idx','requirement_conditions'),
        ('requirement_options_requirement_id_idx','requirement_options'),
        ('services_current_requirement_version_idx','services')
),

-- Required functions from migrations 003, 004, 011, 012.
-- expected_result NULL means the result type is intentionally not compared.
expected_functions(signature, label, expected_result) AS (
    VALUES
        ('public.set_updated_at()', '003 set_updated_at', 'trigger'::text),
        ('public.activity_log_block_change()', '004 activity_log_block_change', 'trigger'::text),
        ('public.admin_record_failed_login(uuid, integer, integer)', '011 admin_record_failed_login', NULL::text),
        ('public.admin_record_successful_login(uuid)', '011 admin_record_successful_login', 'boolean'::text),
        ('public.service_price_rules_prevent_overlap()', '012 service_price_rules_prevent_overlap', 'trigger'::text),
        ('public.service_pending_price_rules_prevent_overlap()', '012 service_pending_price_rules_prevent_overlap', 'trigger'::text),
        ('public.service_requirement_versions_guard()', '012 service_requirement_versions_guard', 'trigger'::text),
        ('public.service_requirements_guard()', '012 service_requirements_guard', 'trigger'::text),
        ('public.requirement_child_guard()', '012 requirement_child_guard', 'trigger'::text),
        ('public.service_assert_manager(uuid)', '012 service_assert_manager', 'void'::text),
        ('public.service_log_activity(uuid, text, uuid, jsonb, jsonb)', '012 service_log_activity', 'void'::text),
        ('public.service_validate_price_rules(jsonb)', '012 service_validate_price_rules', 'void'::text),
        ('public.package_min_combined_service_fee(uuid, uuid, jsonb)', '012 package_min_combined_service_fee (old)', 'integer'::text),
        ('public.service_check_active_packages(uuid, jsonb)', '012 service_check_active_packages', 'void'::text),
        ('public.service_requirement_version_snapshot(uuid)', '012 service_requirement_version_snapshot', 'jsonb'::text),
        ('public.service_create(uuid, uuid, varchar, varchar, uuid, integer, integer)', '012 service_create (old)', 'uuid'::text),
        ('public.service_save_config(uuid, jsonb, uuid)', '012 service_save_config', 'jsonb'::text),
        ('public.service_save_price_rules(uuid, jsonb, uuid)', '012 service_save_price_rules', 'jsonb'::text),
        ('public.service_save_requirement_draft(uuid, jsonb, uuid)', '012 service_save_requirement_draft', 'jsonb'::text),
        ('public.service_apply_requirement_draft_locked(uuid, uuid)', '012 service_apply_requirement_draft_locked', 'jsonb'::text),
        ('public.service_apply_requirement_draft(uuid, uuid)', '012 service_apply_requirement_draft', 'jsonb'::text),
        ('public.service_apply_pending_changes(uuid, uuid)', '012 service_apply_pending_changes', 'jsonb'::text),
        ('public.service_set_active(uuid, boolean, uuid)', '012 service_set_active', 'jsonb'::text),
        ('public.service_create_document_type(varchar, varchar, varchar, uuid)', '012 service_create_document_type (old)', 'void'::text)
),

-- Functions redefined by 013 with CREATE OR REPLACE. Live argument names and
-- result types must match or the statement fails.
replace_compat(signature, expected_argnames, expected_result) AS (
    VALUES
        ('public.service_apply_requirement_draft_locked(uuid, uuid)',
         ARRAY['p_service_id','p_actor_admin_id'], 'jsonb'::text),
        ('public.service_check_active_packages(uuid, jsonb)',
         ARRAY['p_service_id','p_override_rules'], 'void'::text),
        ('public.service_save_config(uuid, jsonb, uuid)',
         ARRAY['p_service_id','p_patch','p_actor_admin_id'], 'jsonb'::text),
        ('public.service_save_price_rules(uuid, jsonb, uuid)',
         ARRAY['p_service_id','p_rules','p_actor_admin_id'], 'jsonb'::text),
        ('public.service_apply_pending_changes(uuid, uuid)',
         ARRAY['p_service_id','p_actor_admin_id'], 'jsonb'::text),
        ('public.service_set_active(uuid, boolean, uuid)',
         ARRAY['p_service_id','p_is_active','p_actor_admin_id'], 'jsonb'::text)
),

obsolete_functions(signature, label, expected_presence) AS (
    VALUES
        ('public.service_create(uuid, uuid, varchar, varchar, uuid, integer, integer)', '012 service_create (013 drops)', 'PRESENT'),
        ('public.service_create_document_type(varchar, varchar, varchar, uuid)', '012 service_create_document_type (013 drops)', 'PRESENT'),
        ('public.package_min_combined_service_fee(uuid, uuid, jsonb)', '012 package_min_combined_service_fee 3-arg (013 drops)', 'PRESENT'),
        ('public.visa_prepare_pending(uuid)', 'obsolete visa_prepare_pending 1-arg (013 DROP IF EXISTS)', 'ABSENT')
),

-- Objects that 013 creates. Any existing object with these names is a conflict
-- (or evidence of drift / a partially applied 013).
target_tables(name) AS (
    VALUES
        ('routes'), ('visa_processing_options'), ('visa_pending_processing_options'),
        ('visa_entry_options'), ('visa_pending_entry_options'),
        ('visa_combinations'), ('visa_pending_combinations'),
        ('visa_price_rules'), ('visa_pending_price_rules'), ('visa_pending_config_state'),
        ('document_categories')
),

target_columns(tbl, col) AS (
    VALUES
        ('services','route_id'), ('packages','route_id'),
        ('requirement_document_types','category_key'),
        ('requirement_document_types','description_en'),
        ('requirement_document_types','description_ar'),
        ('requirement_document_types','icon')
),

conflict_relation_names(name) AS (
    VALUES
        -- new tables
        ('routes'), ('visa_processing_options'), ('visa_pending_processing_options'),
        ('visa_entry_options'), ('visa_pending_entry_options'),
        ('visa_combinations'), ('visa_pending_combinations'),
        ('visa_price_rules'), ('visa_pending_price_rules'), ('visa_pending_config_state'),
        ('document_categories'),
        -- new standalone indexes
        ('packages_route_id_idx'), ('requirement_document_types_category_idx'),
        ('routes_destination_country_id_idx'), ('routes_is_active_idx'),
        ('services_route_id_idx'), ('visa_pending_price_rules_combination_idx'),
        ('visa_price_rules_combination_idx'),
        -- new primary-key / unique-constraint relations
        ('routes_pkey'), ('routes_nationality_destination_key'), ('routes_id_route_key'),
        ('services_id_service_type_key'), ('services_route_service_type_key'),
        ('visa_processing_options_pkey'), ('visa_pending_processing_options_pkey'),
        ('visa_entry_options_pkey'), ('visa_pending_entry_options_pkey'),
        ('visa_combinations_pkey'), ('visa_pending_combinations_pkey'),
        ('visa_price_rules_pkey'), ('visa_pending_price_rules_pkey'),
        ('visa_pending_config_state_pkey'), ('document_categories_pkey')
),

conflict_constraints(name, tbl) AS (
    VALUES
        ('services_route_id_fkey','services'),
        ('services_route_service_type_key','services'),
        ('services_id_service_type_key','services'),
        ('packages_route_id_fkey','packages'),
        ('requirement_document_types_category_key_fkey','requirement_document_types')
),

new_function_signatures(signature) AS (
    VALUES
        ('public.services_current_requirement_version_guard()'),
        ('public.routes_guard()'),
        ('public.visa_combinations_enabled_options_guard()'),
        ('public.visa_option_combinations_guard()'),
        ('public.visa_price_rules_prevent_overlap()'),
        ('public.visa_pending_price_rules_prevent_overlap()'),
        ('public.document_categories_guard()'),
        ('public.requirement_document_types_guard()'),
        ('public.service_requirements_document_type_guard()'),
        ('public.service_validate_requirement_document_types(uuid)'),
        ('public.admin_log_activity(uuid, text, text, uuid, jsonb, jsonb)'),
        ('public.route_create(uuid, uuid, uuid)'),
        ('public.route_set_active(uuid, boolean, uuid)'),
        ('public.visa_prepare_pending(uuid, uuid)'),
        ('public.service_discard_inactive_pending_changes(uuid, uuid)'),
        ('public.visa_validate_configuration(uuid, boolean)'),
        ('public.price_rules_min_combined_service_fee(jsonb, jsonb)'),
        ('public.package_min_combined_service_fee(uuid, boolean, uuid, jsonb)'),
        ('public.visa_check_active_packages(uuid, boolean)'),
        ('public.service_create(uuid, varchar, varchar, uuid, integer, integer)'),
        ('public.visa_save_processing_options(uuid, jsonb, uuid)'),
        ('public.visa_save_entry_options(uuid, jsonb, uuid)'),
        ('public.visa_save_combinations(uuid, jsonb, uuid)'),
        ('public.visa_save_price_rules(uuid, varchar, varchar, jsonb, uuid)'),
        ('public.visa_resolve_price(uuid, varchar, varchar, date, date)'),
        ('public.package_validate(uuid)'),
        ('public.document_category_create(varchar, varchar, varchar, uuid)'),
        ('public.document_category_update(varchar, varchar, varchar, uuid)'),
        ('public.document_category_set_active(varchar, boolean, uuid)'),
        ('public.document_type_create(varchar, varchar, varchar, varchar, text, text, varchar, uuid)'),
        ('public.document_type_update(varchar, varchar, varchar, varchar, text, text, varchar, uuid)'),
        ('public.document_type_set_active(varchar, boolean, uuid)')
),

migration_013_function_names(name) AS (
    VALUES
        ('service_requirement_versions_guard'), ('service_requirements_guard'),
        ('requirement_child_guard'), ('services_current_requirement_version_guard'),
        ('routes_guard'), ('visa_combinations_enabled_options_guard'),
        ('visa_option_combinations_guard'), ('visa_price_rules_prevent_overlap'),
        ('visa_pending_price_rules_prevent_overlap'), ('document_categories_guard'),
        ('requirement_document_types_guard'), ('service_requirements_document_type_guard'),
        ('service_validate_requirement_document_types'), ('service_apply_requirement_draft_locked'),
        ('admin_log_activity'), ('route_create'), ('route_set_active'),
        ('visa_prepare_pending'), ('service_discard_inactive_pending_changes'),
        ('visa_validate_configuration'), ('price_rules_min_combined_service_fee'),
        ('package_min_combined_service_fee'), ('visa_check_active_packages'),
        ('service_check_active_packages'), ('service_create'), ('service_save_config'),
        ('service_save_price_rules'), ('visa_save_processing_options'),
        ('visa_save_entry_options'), ('visa_save_combinations'), ('visa_save_price_rules'),
        ('visa_resolve_price'), ('service_apply_pending_changes'), ('service_set_active'),
        ('package_validate'), ('document_category_create'), ('document_category_update'),
        ('document_category_set_active'), ('document_type_create'), ('document_type_update'),
        ('document_type_set_active')
),

expected_triggers(name, tbl) AS (
    VALUES
        ('set_countries_updated_at','countries'),
        ('set_currencies_updated_at','currencies'),
        ('set_nationalities_updated_at','nationalities'),
        ('set_destinations_updated_at','destinations'),
        ('set_admin_users_updated_at','admin_users'),
        ('activity_log_no_update_delete','activity_log'),
        ('activity_log_no_truncate','activity_log'),
        ('set_services_updated_at','services'),
        ('set_packages_updated_at','packages'),
        ('set_service_price_rules_updated_at','service_price_rules'),
        ('set_service_pending_price_rules_updated_at','service_pending_price_rules'),
        ('service_price_rules_prevent_overlap_trg','service_price_rules'),
        ('service_pending_price_rules_prevent_overlap_trg','service_pending_price_rules'),
        ('set_service_pending_configs_updated_at','service_pending_configs'),
        ('set_requirement_document_types_updated_at','requirement_document_types'),
        ('set_service_requirement_versions_updated_at','service_requirement_versions'),
        ('service_requirement_versions_guard_trg','service_requirement_versions'),
        ('service_requirements_guard_trg','service_requirements'),
        ('requirement_conditions_guard_trg','requirement_conditions'),
        ('requirement_options_guard_trg','requirement_options')
),

trigger_names_013(name) AS (
    VALUES
        ('document_categories_guard_trg'), ('requirement_conditions_guard_trg'),
        ('requirement_document_types_guard_trg'), ('requirement_options_guard_trg'),
        ('routes_guard_trg'), ('service_requirement_versions_guard_trg'),
        ('service_requirements_document_type_guard_trg'), ('service_requirements_guard_trg'),
        ('services_current_requirement_version_guard_trg'),
        ('set_document_categories_updated_at'), ('set_routes_updated_at'),
        ('set_visa_combinations_updated_at'), ('set_visa_entry_options_updated_at'),
        ('set_visa_pending_combinations_updated_at'), ('set_visa_pending_entry_options_updated_at'),
        ('set_visa_pending_price_rules_updated_at'), ('set_visa_pending_processing_options_updated_at'),
        ('set_visa_price_rules_updated_at'), ('set_visa_processing_options_updated_at'),
        ('visa_combinations_enabled_options_guard_trg'),
        ('visa_entry_options_combinations_guard_trg'),
        ('visa_pending_combinations_enabled_options_guard_trg'),
        ('visa_pending_entry_options_combinations_guard_trg'),
        ('visa_pending_price_rules_prevent_overlap_trg'),
        ('visa_pending_price_rules_prevent_overlap_update_trg'),
        ('visa_pending_processing_options_combinations_guard_trg'),
        ('visa_price_rules_prevent_overlap_trg'),
        ('visa_price_rules_prevent_overlap_update_trg'),
        ('visa_processing_options_combinations_guard_trg')
),

expected_service_role_privs(tbl, privilege) AS (
    VALUES
        ('services','SELECT'), ('services','INSERT'), ('services','UPDATE'),
        ('packages','SELECT'), ('packages','INSERT'), ('packages','UPDATE'),
        ('package_items','SELECT'), ('package_items','INSERT'), ('package_items','DELETE'),
        ('admin_users','SELECT'), ('admin_users','INSERT'), ('admin_users','UPDATE'),
        ('activity_log','SELECT'), ('activity_log','INSERT'),
        ('nationalities','SELECT'), ('countries','SELECT'),
        ('service_price_rules','SELECT'), ('service_price_rules','INSERT'),
        ('service_price_rules','UPDATE'), ('service_price_rules','DELETE'),
        ('service_pending_price_rules','SELECT'), ('service_pending_price_rules','INSERT'),
        ('service_pending_price_rules','UPDATE'), ('service_pending_price_rules','DELETE'),
        ('service_pending_configs','SELECT'), ('service_pending_configs','INSERT'),
        ('service_pending_configs','UPDATE'), ('service_pending_configs','DELETE'),
        ('requirement_document_types','SELECT'), ('requirement_document_types','INSERT'),
        ('requirement_document_types','UPDATE'),
        ('service_requirement_versions','SELECT'), ('service_requirement_versions','INSERT'),
        ('service_requirement_versions','UPDATE'), ('service_requirement_versions','DELETE'),
        ('service_requirements','SELECT'), ('service_requirements','INSERT'),
        ('service_requirements','UPDATE'), ('service_requirements','DELETE'),
        ('requirement_conditions','SELECT'), ('requirement_conditions','INSERT'),
        ('requirement_conditions','UPDATE'), ('requirement_conditions','DELETE'),
        ('requirement_options','SELECT'), ('requirement_options','INSERT'),
        ('requirement_options','UPDATE'), ('requirement_options','DELETE')
),

-- ----------------------------------------------------------------------------
-- Computed checks
-- ----------------------------------------------------------------------------
missing_baseline_cols AS (
    SELECT e.tbl, e.col
    FROM expected_columns e
    LEFT JOIN pg_class c
      ON c.oid = to_regclass('public.' || e.tbl)::oid
    LEFT JOIN pg_attribute a
      ON a.attrelid = c.oid
     AND a.attname = e.col
     AND a.attnum > 0
     AND NOT a.attisdropped
    WHERE a.attnum IS NULL
),

existing_target_cols AS (
    SELECT tc.tbl, tc.col
    FROM target_columns tc
    JOIN pg_class c
      ON c.oid = to_regclass('public.' || tc.tbl)::oid
    JOIN pg_attribute a
      ON a.attrelid = c.oid
     AND a.attname = tc.col
     AND a.attnum > 0
     AND NOT a.attisdropped
),

existing_target_relations AS (
    SELECT c.relname, c.relkind, pg_get_userbyid(c.relowner) AS obj_owner
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname IN (SELECT name FROM conflict_relation_names)
),

existing_conflict_constraints AS (
    SELECT cc.tbl, cc.name
    FROM conflict_constraints cc
    JOIN pg_constraint con
      ON con.conname = cc.name
     AND con.conrelid = to_regclass('public.' || cc.tbl)::oid
),

existing_new_functions AS (
    SELECT n.signature, p.oid::regprocedure::text AS actual_signature
    FROM new_function_signatures n
    JOIN pg_proc p ON p.oid = to_regprocedure(n.signature)::oid
),

expected_function_check AS (
    SELECT
        e.signature,
        e.label,
        e.expected_result,
        p.oid,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE pg_get_userbyid(p.proowner) END AS fn_owner,
        p.prosecdef,
        p.proconfig,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE pg_get_function_identity_arguments(p.oid) END AS identity_args,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE pg_get_function_result(p.oid) END AS actual_result,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE has_function_privilege('service_role', p.oid, 'EXECUTE') END AS service_role_exec,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE has_function_privilege('anon', p.oid, 'EXECUTE') END AS anon_exec,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE has_function_privilege('authenticated', p.oid, 'EXECUTE') END AS authenticated_exec
    FROM expected_functions e
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(e.signature)::oid
),

replace_check AS (
    SELECT
        r.signature,
        r.expected_argnames,
        r.expected_result,
        p.oid,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE pg_get_userbyid(p.proowner) END AS fn_owner,
        p.prosecdef,
        p.proargnames,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE pg_get_function_result(p.oid) END AS actual_result
    FROM replace_compat r
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(r.signature)::oid
),

obsolete_check AS (
    SELECT
        o.signature,
        o.label,
        o.expected_presence,
        p.oid,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE pg_get_userbyid(p.proowner) END AS fn_owner,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE pg_get_function_identity_arguments(p.oid) END AS identity_args
    FROM obsolete_functions o
    LEFT JOIN pg_proc p ON p.oid = to_regprocedure(o.signature)::oid
),

expected_trigger_check AS (
    SELECT
        e.name,
        e.tbl,
        t.oid IS NOT NULL AS trigger_exists,
        t.tgenabled,
        CASE WHEN p.oid IS NULL THEN NULL
             ELSE p.oid::regprocedure::text END AS function_name
    FROM expected_triggers e
    LEFT JOIN pg_trigger t
      ON t.tgname = e.name
     AND t.tgrelid = to_regclass('public.' || e.tbl)::oid
     AND NOT t.tgisinternal
    LEFT JOIN pg_proc p ON p.oid = t.tgfoid
),

service_role_priv_check AS (
    SELECT
        e.tbl,
        e.privilege,
        c.oid,
        CASE
            WHEN c.oid IS NULL THEN 'TABLE_MISSING'
            WHEN has_table_privilege('service_role', c.oid, e.privilege) THEN 'OK'
            ELSE 'MISSING'
        END AS status
    FROM expected_service_role_privs e
    LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || e.tbl)::oid
),

package_anomalies AS (
    SELECT
        p.id,
        p.slug,
        p.name_en,
        p.is_active,
        count(pi.service_id) AS item_count,
        count(pi.service_id) FILTER (WHERE s.service_type = 'visa') AS visa_count,
        count(pi.service_id) FILTER (WHERE s.service_type = 'digital_arrival_card') AS dac_count,
        count(pi.service_id) FILTER (WHERE s.id IS NOT NULL AND NOT s.is_active) AS inactive_service_count,
        count(pi.service_id) FILTER (WHERE s.id IS NULL) AS missing_service_count,
        count(pi.service_id) FILTER (
            WHERE pi.nationality_id <> p.nationality_id
               OR pi.destination_country_id <> p.destination_country_id
        ) AS package_route_mismatch_count
    FROM public.packages p
    LEFT JOIN public.package_items pi ON pi.package_id = p.id
    LEFT JOIN public.services s ON s.id = pi.service_id
    GROUP BY p.id, p.slug, p.name_en, p.is_active
),

service_requirement_summary AS (
    SELECT
        s.id AS service_id,
        s.service_type,
        s.is_active,
        s.current_requirement_version_id,
        (SELECT count(*) FROM public.service_requirement_versions v
          WHERE v.service_id = s.id AND v.status = 'draft') AS draft_count,
        (SELECT count(*) FROM public.service_requirement_versions v
          WHERE v.service_id = s.id AND v.status = 'applied') AS applied_count,
        (SELECT count(*) FROM public.service_requirements r
          WHERE r.version_id = s.current_requirement_version_id) AS current_version_requirement_count
    FROM public.services s
),

invalid_current_pointers AS (
    SELECT
        s.id AS service_id,
        s.service_type,
        s.is_active,
        s.current_requirement_version_id,
        v.service_id AS version_service_id,
        v.status AS version_status,
        v.version_number
    FROM public.services s
    LEFT JOIN public.service_requirement_versions v
      ON v.id = s.current_requirement_version_id
    WHERE s.current_requirement_version_id IS NOT NULL
      AND (
          v.id IS NULL
          OR v.service_id <> s.id
          OR v.status <> 'applied'
      )
),

zero_requirement_applied_versions AS (
    SELECT v.id, v.service_id, v.version_number, v.applied_at
    FROM public.service_requirement_versions v
    WHERE v.status = 'applied'
      AND NOT EXISTS (
          SELECT 1 FROM public.service_requirements r WHERE r.version_id = v.id
      )
)

-- ----------------------------------------------------------------------------
-- Single result set: section, check_name, status, details
-- ----------------------------------------------------------------------------
SELECT '00_CONTEXT'::text AS section,
       'database_and_session'::text AS check_name,
       'INFO'::text AS status,
       jsonb_build_object(
           'database', current_database(),
           'current_user', current_user,
           'session_user', session_user,
           'server_version', current_setting('server_version'),
           'server_version_num', current_setting('server_version_num'),
           'search_path', current_setting('search_path'),
           'transaction_read_only', current_setting('transaction_read_only'),
           'statement_timestamp', statement_timestamp(),
           'auth_users_exists', to_regclass('auth.users') IS NOT NULL,
           'gen_random_uuid_exists', to_regprocedure('pg_catalog.gen_random_uuid()') IS NOT NULL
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
                   'inherit', rolinherit,
                   'create_db', rolcreatedb,
                   'create_role', rolcreaterole
               ) ORDER BY rolname)
               FROM pg_roles
               WHERE rolname IN ('postgres','anon','authenticated','service_role','supabase_admin','authenticator')
           ), '[]'::jsonb),
           'public_schema_usage', COALESCE((
               SELECT jsonb_object_agg(rolname, has_schema_privilege(rolname::text, 'public', 'USAGE'))
               FROM pg_roles
               WHERE rolname IN ('postgres','anon','authenticated','service_role')
           ), '{}'::jsonb),
           'public_schema_create', COALESCE((
               SELECT jsonb_object_agg(rolname, has_schema_privilege(rolname::text, 'public', 'CREATE'))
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
SELECT '00_CONTEXT', 'supabase_migration_history', 'INFO',
       jsonb_build_object(
           'schema_migrations_table_exists',
               to_regclass('supabase_migrations.schema_migrations') IS NOT NULL
       )

-- ----------------------------------------------------------------------------
-- 1. Required tables / columns / constraints / conflicts
-- ----------------------------------------------------------------------------
UNION ALL
SELECT '01_SCHEMA', 'baseline_table_' || b.name,
       CASE
           WHEN c.oid IS NULL THEN 'MISSING_TABLE'
           WHEN c.relkind NOT IN ('r', 'p') THEN 'WRONG_RELKIND'
           WHEN pg_get_userbyid(c.relowner) <> 'postgres' THEN 'OWNER_NOT_POSTGRES'
           ELSE 'OK'
       END,
       jsonb_build_object(
           'table', b.name,
           'relkind', c.relkind,
           'owner', CASE WHEN c.oid IS NULL THEN NULL ELSE pg_get_userbyid(c.relowner) END,
           'rls_enabled', c.relrowsecurity,
           'force_rls', c.relforcerowsecurity
       )
FROM base_tables b
LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || b.name)::oid

UNION ALL
SELECT '01_SCHEMA', 'baseline_columns',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'MISSING_COLUMNS' END,
       jsonb_build_object(
           'expected_column_count', (SELECT count(*) FROM expected_columns),
           'missing', COALESCE(jsonb_agg(jsonb_build_object(
               'table', tbl, 'column', col
           ) ORDER BY tbl, col), '[]'::jsonb)
       )
FROM missing_baseline_cols

UNION ALL
SELECT '01_SCHEMA', 'target_columns_must_be_absent',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'CONFLICT_COLUMN_EXISTS' END,
       jsonb_build_object(
           'existing', COALESCE(jsonb_agg(jsonb_build_object(
               'table', tbl, 'column', col
           ) ORDER BY tbl, col), '[]'::jsonb)
       )
FROM existing_target_cols

UNION ALL
SELECT '01_SCHEMA', 'target_relations_must_be_absent',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'CONFLICT_RELATION_EXISTS' END,
       jsonb_build_object(
           'existing', COALESCE(jsonb_agg(jsonb_build_object(
               'name', relname, 'relkind', relkind, 'owner', obj_owner
           ) ORDER BY relname), '[]'::jsonb)
       )
FROM existing_target_relations

UNION ALL
SELECT '01_SCHEMA', 'target_constraints_must_be_absent',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'CONFLICT_CONSTRAINT_EXISTS' END,
       jsonb_build_object(
           'existing', COALESCE(jsonb_agg(jsonb_build_object(
               'table', tbl, 'constraint', name
           ) ORDER BY tbl, name), '[]'::jsonb)
       )
FROM existing_conflict_constraints

UNION ALL
SELECT '01_SCHEMA', 'baseline_constraints',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'MISSING_CONSTRAINTS' END,
       jsonb_build_object(
           'expected_count', (SELECT count(*) FROM expected_constraints),
           'missing', COALESCE(jsonb_agg(jsonb_build_object(
               'table', e.tbl, 'constraint', e.name
           ) ORDER BY e.tbl, e.name), '[]'::jsonb)
       )
FROM expected_constraints e
LEFT JOIN pg_constraint con
  ON con.conname = e.name
 AND con.conrelid = to_regclass('public.' || e.tbl)::oid
WHERE con.oid IS NULL

UNION ALL
SELECT '01_SCHEMA', 'baseline_indexes',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'MISSING_INDEXES' END,
       jsonb_build_object(
           'expected_count', (SELECT count(*) FROM expected_indexes),
           'missing', COALESCE(jsonb_agg(jsonb_build_object(
               'table', e.tbl, 'index', e.name
           ) ORDER BY e.tbl, e.name), '[]'::jsonb)
       )
FROM expected_indexes e
LEFT JOIN pg_class c
  ON c.relname = e.name
 AND c.relnamespace = 'public'::regnamespace
 AND c.relkind = 'i'
WHERE c.oid IS NULL

UNION ALL
SELECT '01_SCHEMA', 'key_table_columns', 'INFO',
       COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
               'table', c.relname,
               'column', a.attname,
               'type', format_type(a.atttypid, a.atttypmod),
               'not_null', a.attnotnull,
               'default', pg_get_expr(ad.adbin, ad.adrelid)
           ) ORDER BY c.relname, a.attnum)
           FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace
           JOIN pg_attribute a
             ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
           LEFT JOIN pg_attrdef ad
             ON ad.adrelid = c.oid AND ad.adnum = a.attnum
           WHERE n.nspname = 'public'
             AND c.relkind IN ('r', 'p')
             AND c.relname IN (
                 'services','packages','package_items','requirement_document_types',
                 'service_requirement_versions','service_requirements',
                 'requirement_conditions','requirement_options','admin_users','activity_log'
             )
       ), '[]'::jsonb)

-- ----------------------------------------------------------------------------
-- 2. Functions, signatures, ownership, security
-- ----------------------------------------------------------------------------
UNION ALL
SELECT '02_FUNCTIONS', 'expected_function_' || label,
       CASE
           WHEN oid IS NULL THEN 'MISSING_FUNCTION'
           WHEN fn_owner <> 'postgres' THEN 'OWNER_NOT_POSTGRES'
           WHEN expected_result IS NOT NULL AND actual_result <> expected_result THEN 'RESULT_MISMATCH'
           ELSE 'OK'
       END,
       jsonb_build_object(
           'signature', signature,
           'identity_arguments', identity_args,
           'result', actual_result,
           'expected_result', expected_result,
           'owner', fn_owner,
           'security_definer', prosecdef,
           'proconfig', proconfig,
           'service_role_execute', service_role_exec,
           'anon_execute', anon_exec,
           'authenticated_execute', authenticated_exec
       )
FROM expected_function_check

UNION ALL
SELECT '02_FUNCTIONS', 'replace_compatibility_' || signature,
       CASE
           WHEN oid IS NULL THEN 'MISSING_FUNCTION'
           WHEN fn_owner <> 'postgres' THEN 'OWNER_NOT_POSTGRES'
           WHEN proargnames IS DISTINCT FROM expected_argnames THEN 'ARGNAME_MISMATCH'
           WHEN actual_result <> expected_result THEN 'RESULT_MISMATCH'
           ELSE 'OK'
       END,
       jsonb_build_object(
           'signature', signature,
           'actual_argnames', proargnames,
           'expected_argnames', expected_argnames,
           'actual_result', actual_result,
           'expected_result', expected_result,
           'owner', fn_owner,
           'security_definer_before_013', prosecdef
       )
FROM replace_check

UNION ALL
SELECT '02_FUNCTIONS', 'obsolete_function_' || label,
       CASE
           WHEN oid IS NULL AND expected_presence = 'PRESENT' THEN 'MISSING_EXPECTED_FUNCTION'
           WHEN oid IS NOT NULL AND expected_presence = 'ABSENT' THEN 'PRESENT_INFO'
           WHEN oid IS NOT NULL AND fn_owner <> 'postgres' THEN 'OWNER_NOT_POSTGRES'
           ELSE 'OK'
       END,
       jsonb_build_object(
           'signature', signature,
           'identity_arguments', identity_args,
           'present', oid IS NOT NULL,
           'expected_presence', expected_presence,
           'owner', fn_owner
       )
FROM obsolete_check

UNION ALL
SELECT '02_FUNCTIONS', 'new_only_functions_must_be_absent',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'ALREADY_EXISTS' END,
       jsonb_build_object(
           'existing', COALESCE(jsonb_agg(jsonb_build_object(
               'expected_new_signature', signature,
               'actual_function', actual_signature
           ) ORDER BY signature), '[]'::jsonb)
       )
FROM existing_new_functions

UNION ALL
SELECT '02_FUNCTIONS', 'dependent_objects_on_drop_targets',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'DEPENDENCIES_EXIST' END,
       jsonb_build_object(
           'dependencies', COALESCE(jsonb_agg(jsonb_build_object(
               'dependent', pg_describe_object(d.classid, d.objid, d.objsubid),
               'references', pg_describe_object(d.refclassid, d.refobjid, d.refobjsubid),
               'deptype', d.deptype
           )), '[]'::jsonb)
       )
FROM pg_depend d
WHERE d.refclassid = 'pg_proc'::regclass
  AND d.refobjid IN (
      SELECT to_regprocedure(x)::oid
      FROM unnest(ARRAY[
          'public.service_create(uuid, uuid, varchar, varchar, uuid, integer, integer)',
          'public.service_create_document_type(varchar, varchar, varchar, uuid)',
          'public.package_min_combined_service_fee(uuid, uuid, jsonb)',
          'public.visa_prepare_pending(uuid)'
      ]) AS x
      WHERE to_regprocedure(x) IS NOT NULL
  )

UNION ALL
SELECT '02_FUNCTIONS', 'bodies_referencing_obsolete_entrypoints', 'INFO',
       jsonb_build_object(
           'functions', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'function', p.oid::regprocedure::text,
                   'matched_text', CASE
                       WHEN p.prosrc LIKE '%service_create_document_type%' THEN 'service_create_document_type'
                       WHEN p.prosrc LIKE '%package_min_combined_service_fee%' THEN 'package_min_combined_service_fee'
                       WHEN p.prosrc LIKE '%visa_prepare_pending%' THEN 'visa_prepare_pending'
                       ELSE 'service_create('
                   END
               ) ORDER BY p.oid::regprocedure::text)
               FROM pg_proc p
               JOIN pg_namespace n ON n.oid = p.pronamespace
               WHERE n.nspname = 'public'
                 AND NOT EXISTS (
                     SELECT 1 FROM migration_013_function_names m WHERE m.name = p.proname
                 )
                 AND p.proname NOT IN (
                     'service_create_document_type','package_min_combined_service_fee','visa_prepare_pending'
                 )
                 AND (
                     p.prosrc LIKE '%service_create_document_type%'
                     OR p.prosrc LIKE '%package_min_combined_service_fee%'
                     OR p.prosrc LIKE '%visa_prepare_pending%'
                     OR p.prosrc LIKE '%service_create(%'
                 )
           ), '[]'::jsonb)
       )

UNION ALL
SELECT '02_FUNCTIONS', 'all_public_functions_with_013_names', 'INFO',
       COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
               'function', p.oid::regprocedure::text,
               'owner', pg_get_userbyid(p.proowner),
               'security_definer', p.prosecdef,
               'result', pg_get_function_result(p.oid),
               'proconfig', p.proconfig
           ) ORDER BY p.oid::regprocedure::text)
           FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public'
             AND p.proname IN (SELECT name FROM migration_013_function_names)
       ), '[]'::jsonb)

UNION ALL
SELECT '02_FUNCTIONS', 'security_definer_functions_in_public', 'INFO',
       COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
               'function', p.oid::regprocedure::text,
               'owner', pg_get_userbyid(p.proowner),
               'result', pg_get_function_result(p.oid),
               'service_role_execute', has_function_privilege('service_role', p.oid, 'EXECUTE'),
               'anon_execute', has_function_privilege('anon', p.oid, 'EXECUTE'),
               'authenticated_execute', has_function_privilege('authenticated', p.oid, 'EXECUTE')
           ) ORDER BY p.oid::regprocedure::text)
           FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
           WHERE n.nspname = 'public'
             AND p.prosecdef
       ), '[]'::jsonb)

UNION ALL
SELECT '02_FUNCTIONS', 'explicit_execute_grants_to_public_anon_authenticated', 'INFO',
       COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
               'function', p.oid::regprocedure::text,
               'grantee', CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE r.rolname END
           ) ORDER BY p.oid::regprocedure::text,
                      CASE WHEN a.grantee = 0 THEN 'PUBLIC' ELSE r.rolname END)
           FROM pg_proc p
           JOIN pg_namespace n ON n.oid = p.pronamespace
           CROSS JOIN LATERAL aclexplode(COALESCE(p.proacl, acldefault('f', p.proowner))) a
           LEFT JOIN pg_roles r ON r.oid = a.grantee
           WHERE n.nspname = 'public'
             AND a.privilege_type = 'EXECUTE'
             AND (a.grantee = 0 OR r.rolname IN ('anon', 'authenticated'))
       ), '[]'::jsonb)

-- ----------------------------------------------------------------------------
-- 3. RLS, policies, table privileges
-- ----------------------------------------------------------------------------
UNION ALL
SELECT '03_RLS', 'table_rls',
       CASE
           WHEN pg_get_userbyid(c.relowner) <> 'postgres' THEN 'OWNER_NOT_POSTGRES'
           WHEN c.relforcerowsecurity THEN 'FORCE_RLS_ENABLED_REVIEW'
           WHEN NOT c.relrowsecurity THEN 'RLS_DISABLED_REVIEW'
           ELSE 'OK'
       END,
       jsonb_build_object(
           'table', c.relname,
           'owner', CASE WHEN c.oid IS NULL THEN NULL ELSE pg_get_userbyid(c.relowner) END,
           'rls_enabled', c.relrowsecurity,
           'force_rls', c.relforcerowsecurity,
           'policy_count', (SELECT count(*) FROM pg_policy p WHERE p.polrelid = c.oid)
       )
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')

UNION ALL
SELECT '03_RLS', 'policies_in_public', 'INFO',
       jsonb_build_object(
           'policies', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'table', c.relname,
                   'policy', pol.polname,
                   'permissive', pol.polpermissive,
                   'command', pol.polcmd,
                   'roles', ARRAY(
                       SELECT COALESCE(pr.rolname, 'PUBLIC')
                       FROM unnest(pol.polroles) AS u(role_oid)
                       LEFT JOIN pg_roles pr ON pr.oid = u.role_oid
                   ),
                   'using_expression', pg_get_expr(pol.polqual, pol.polrelid),
                   'with_check_expression', pg_get_expr(pol.polwithcheck, pol.polrelid)
               ) ORDER BY c.relname, pol.polname)
               FROM pg_policy pol
               JOIN pg_class c ON c.oid = pol.polrelid
               JOIN pg_namespace n ON n.oid = c.relnamespace
               WHERE n.nspname = 'public'
           ), '[]'::jsonb)
       )

UNION ALL
SELECT '04_PRIVILEGES', 'service_role_required_privileges',
       CASE WHEN count(*) FILTER (WHERE status <> 'OK') = 0 THEN 'OK' ELSE 'MISSING_PRIVILEGES' END,
       jsonb_build_object(
           'checked', (SELECT count(*) FROM expected_service_role_privs),
           'missing', COALESCE(jsonb_agg(jsonb_build_object(
               'table', tbl, 'privilege', privilege, 'status', status
           ) ORDER BY tbl, privilege) FILTER (WHERE status <> 'OK'), '[]'::jsonb)
       )
FROM service_role_priv_check

UNION ALL
SELECT '04_PRIVILEGES', 'service_role_table_privileges', 'INFO',
       COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
               'table', relname, 'privileges', privileges
           ) ORDER BY relname)
           FROM (
               SELECT c.relname,
                      string_agg(DISTINCT a.privilege_type, ',' ORDER BY a.privilege_type) AS privileges
               FROM pg_class c
               JOIN pg_namespace n ON n.oid = c.relnamespace
               CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
               JOIN pg_roles r ON r.oid = a.grantee
               WHERE n.nspname = 'public'
                 AND c.relkind IN ('r', 'p')
                 AND r.rolname = 'service_role'
               GROUP BY c.relname
           ) x
       ), '[]'::jsonb)

UNION ALL
SELECT '04_PRIVILEGES', 'unexpected_anon_authenticated_table_grants',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'REVIEW_GRANTS' END,
       jsonb_build_object(
           'grants', COALESCE(jsonb_agg(jsonb_build_object(
               'table', relname, 'role', rolname, 'privilege', privilege_type
           ) ORDER BY relname, rolname, privilege_type), '[]'::jsonb)
       )
FROM (
    SELECT c.relname, r.rolname, a.privilege_type
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN LATERAL aclexplode(COALESCE(c.relacl, acldefault('r', c.relowner))) a
    JOIN pg_roles r ON r.oid = a.grantee
    WHERE n.nspname = 'public'
      AND c.relkind IN ('r', 'p')
      AND r.rolname IN ('anon', 'authenticated')
      AND NOT (
          c.relname IN ('countries', 'currencies', 'nationalities', 'destinations')
          AND a.privilege_type = 'SELECT'
      )
) x

UNION ALL
SELECT '04_PRIVILEGES', 'default_privileges_public', 'INFO',
       jsonb_build_object(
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

-- ----------------------------------------------------------------------------
-- 4. Triggers
-- ----------------------------------------------------------------------------
UNION ALL
SELECT '03_TRIGGERS', 'expected_trigger_' || e.name || '_on_' || e.tbl,
       CASE
           WHEN NOT trigger_exists THEN 'MISSING_TRIGGER'
           WHEN tgenabled <> 'O' THEN 'NOT_ENABLED'
           ELSE 'OK'
       END,
       jsonb_build_object(
           'table', tbl,
           'trigger', name,
           'enabled_state', tgenabled,
           'function', function_name
       )
FROM expected_trigger_check e

UNION ALL
SELECT '03_TRIGGERS', 'existing_triggers_with_013_names', 'INFO',
       jsonb_build_object(
           'triggers', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'table', c.relname,
                   'trigger', t.tgname,
                   'enabled_state', t.tgenabled,
                   'function', p.oid::regprocedure::text
               ) ORDER BY c.relname, t.tgname)
               FROM pg_trigger t
               JOIN pg_class c ON c.oid = t.tgrelid
               JOIN pg_namespace n ON n.oid = c.relnamespace
               LEFT JOIN pg_proc p ON p.oid = t.tgfoid
               WHERE n.nspname = 'public'
                 AND NOT t.tgisinternal
                 AND t.tgname IN (SELECT name FROM trigger_names_013)
           ), '[]'::jsonb)
       )

UNION ALL
SELECT '03_TRIGGERS', 'unexpected_triggers_on_affected_tables',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'REVIEW_TRIGGERS' END,
       jsonb_build_object(
           'triggers', COALESCE(jsonb_agg(jsonb_build_object(
               'table', relname,
               'trigger', tgname,
               'enabled_state', tgenabled,
               'function', function_name
           ) ORDER BY relname, tgname), '[]'::jsonb)
       )
FROM (
    SELECT c.relname, t.tgname, t.tgenabled, p.oid::regprocedure::text AS function_name
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    LEFT JOIN pg_proc p ON p.oid = t.tgfoid
    WHERE n.nspname = 'public'
      AND NOT t.tgisinternal
      AND c.relname IN (
          'services','packages','requirement_document_types',
          'service_requirement_versions','service_requirements',
          'requirement_conditions','requirement_options'
      )
      AND NOT EXISTS (
          SELECT 1 FROM expected_triggers e
          WHERE e.name = t.tgname AND e.tbl = c.relname
      )
) x

-- ----------------------------------------------------------------------------
-- 5. Test service cleanup guard
-- ----------------------------------------------------------------------------
UNION ALL
SELECT '05_TEST_SERVICE', 'test_service_row',
       CASE WHEN EXISTS (
           SELECT 1 FROM public.services s CROSS JOIN target t WHERE s.id = t.service_id
       ) THEN 'EXISTS' ELSE 'ABSENT' END,
       COALESCE((
           SELECT to_jsonb(s)
           FROM public.services s CROSS JOIN target t
           WHERE s.id = t.service_id
       ), 'null'::jsonb)

UNION ALL
SELECT '05_TEST_SERVICE', 'test_service_package_references',
       CASE WHEN (
           SELECT count(*)
           FROM public.package_items pi CROSS JOIN target t
           WHERE pi.service_id = t.service_id
       ) = 0 THEN 'GUARD_PASSES' ELSE 'GUARD_ABORTS' END,
       jsonb_build_object(
           'package_item_reference_count', (
               SELECT count(*)
               FROM public.package_items pi CROSS JOIN target t
               WHERE pi.service_id = t.service_id
           ),
           'references', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'package_id', p.id,
                   'package_slug', p.slug,
                   'package_name_en', p.name_en,
                   'package_is_active', p.is_active,
                   'package_item', to_jsonb(pi)
               ) ORDER BY p.id)
               FROM public.package_items pi
               JOIN public.packages p ON p.id = pi.package_id
               CROSS JOIN target t
               WHERE pi.service_id = t.service_id
           ), '[]'::jsonb)
       )

UNION ALL
SELECT '05_TEST_SERVICE', 'test_service_dependent_counts', 'INFO',
       jsonb_build_object(
           'requirement_versions', (
               SELECT count(*) FROM public.service_requirement_versions v CROSS JOIN target t
               WHERE v.service_id = t.service_id
           ),
           'applied_versions', (
               SELECT count(*) FROM public.service_requirement_versions v CROSS JOIN target t
               WHERE v.service_id = t.service_id AND v.status = 'applied'
           ),
           'draft_versions', (
               SELECT count(*) FROM public.service_requirement_versions v CROSS JOIN target t
               WHERE v.service_id = t.service_id AND v.status = 'draft'
           ),
           'service_requirements', (
               SELECT count(*)
               FROM public.service_requirements r
               JOIN public.service_requirement_versions v ON v.id = r.version_id
               CROSS JOIN target t
               WHERE v.service_id = t.service_id
           ),
           'requirement_conditions', (
               SELECT count(*)
               FROM public.requirement_conditions c
               JOIN public.service_requirements r ON r.id = c.requirement_id
               JOIN public.service_requirement_versions v ON v.id = r.version_id
               CROSS JOIN target t
               WHERE v.service_id = t.service_id
           ),
           'requirement_options', (
               SELECT count(*)
               FROM public.requirement_options o
               JOIN public.service_requirements r ON r.id = o.requirement_id
               JOIN public.service_requirement_versions v ON v.id = r.version_id
               CROSS JOIN target t
               WHERE v.service_id = t.service_id
           ),
           'service_pending_configs', (
               SELECT count(*) FROM public.service_pending_configs x CROSS JOIN target t
               WHERE x.service_id = t.service_id
           ),
           'service_pending_price_rules', (
               SELECT count(*) FROM public.service_pending_price_rules x CROSS JOIN target t
               WHERE x.service_id = t.service_id
           ),
           'service_price_rules', (
               SELECT count(*) FROM public.service_price_rules x CROSS JOIN target t
               WHERE x.service_id = t.service_id
           ),
           'activity_log_entity_rows', (
               SELECT count(*) FROM public.activity_log a
               WHERE a.entity_id = (SELECT service_id FROM target)
           ),
           'activity_log_test_service_removed_rows', (
               SELECT count(*) FROM public.activity_log a
               WHERE a.action = 'test_service_removed'
                 AND a.entity_id = (SELECT service_id FROM target)
           )
       )

UNION ALL
SELECT '05_TEST_SERVICE', 'foreign_keys_referencing_services', 'INFO',
       jsonb_build_object(
           'foreign_keys', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'referencing_table', conrelid::regclass::text,
                   'constraint', conname,
                   'delete_action', CASE confdeltype
                       WHEN 'a' THEN 'NO ACTION'
                       WHEN 'r' THEN 'RESTRICT'
                       WHEN 'c' THEN 'CASCADE'
                       WHEN 'n' THEN 'SET NULL'
                       WHEN 'd' THEN 'SET DEFAULT'
                       ELSE confdeltype
                   END
               ) ORDER BY conrelid::regclass::text, conname)
               FROM pg_constraint
               WHERE contype = 'f'
                 AND confrelid = to_regclass('public.services')::oid
           ), '[]'::jsonb)
       )

-- ----------------------------------------------------------------------------
-- 6. Existing services / packages / package_items data
-- ----------------------------------------------------------------------------
UNION ALL
SELECT '06_DATA', 'services_summary', 'INFO',
       jsonb_build_object(
           'total', (SELECT count(*) FROM public.services),
           'visa', (SELECT count(*) FROM public.services WHERE service_type = 'visa'),
           'digital_arrival_card',
               (SELECT count(*) FROM public.services WHERE service_type = 'digital_arrival_card'),
           'active_total', (SELECT count(*) FROM public.services WHERE is_active),
           'active_visa',
               (SELECT count(*) FROM public.services WHERE service_type = 'visa' AND is_active),
           'active_digital_arrival_card',
               (SELECT count(*) FROM public.services
                 WHERE service_type = 'digital_arrival_card' AND is_active),
           'inactive_total', (SELECT count(*) FROM public.services WHERE NOT is_active),
           'with_current_requirement_pointer',
               (SELECT count(*) FROM public.services WHERE current_requirement_version_id IS NOT NULL),
           'active_visa_in_active_package', (
               SELECT count(DISTINCT s.id)
               FROM public.services s
               JOIN public.package_items pi ON pi.service_id = s.id
               JOIN public.packages p ON p.id = pi.package_id
               WHERE s.service_type = 'visa' AND s.is_active AND p.is_active
           ),
           'services_truncated', (SELECT count(*) FROM public.services) > 200,
           'services', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'id', x.id,
                   'service_type', x.service_type,
                   'title_en', x.title_en,
                   'is_active', x.is_active,
                   'nationality_id', x.nationality_id,
                   'destination_country_id', x.destination_country_id,
                   'current_requirement_version_id', x.current_requirement_version_id,
                   'legacy_government_fee_usd_cents', x.government_fee_usd_cents,
                   'legacy_service_fee_usd_cents', x.service_fee_usd_cents,
                   'legacy_service_price_rule_count', (
                       SELECT count(*) FROM public.service_price_rules r WHERE r.service_id = x.id
                   ),
                   'package_item_count', (
                       SELECT count(*) FROM public.package_items pi WHERE pi.service_id = x.id
                   ),
                   'created_at', x.created_at,
                   'updated_at', x.updated_at
               ) ORDER BY x.created_at, x.id)
               FROM (
                   SELECT * FROM public.services ORDER BY created_at, id LIMIT 200
               ) x
           ), '[]'::jsonb)
       )

UNION ALL
SELECT '06_DATA', 'packages_summary', 'INFO',
       jsonb_build_object(
           'total', (SELECT count(*) FROM public.packages),
           'active', (SELECT count(*) FROM public.packages WHERE is_active),
           'inactive', (SELECT count(*) FROM public.packages WHERE NOT is_active),
           'package_items_total', (SELECT count(*) FROM public.package_items),
           'packages_truncated', (SELECT count(*) FROM public.packages) > 200,
           'packages', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'id', x.id,
                   'slug', x.slug,
                   'name_en', x.name_en,
                   'is_active', x.is_active,
                   'nationality_id', x.nationality_id,
                   'destination_country_id', x.destination_country_id,
                   'service_fee_usd_cents', x.service_fee_usd_cents,
                   'item_count', (
                       SELECT count(*) FROM public.package_items pi WHERE pi.package_id = x.id
                   ),
                   'service_types', COALESCE((
                       SELECT jsonb_agg(s2.service_type ORDER BY s2.service_type)
                       FROM public.package_items pi
                       JOIN public.services s2 ON s2.id = pi.service_id
                       WHERE pi.package_id = x.id
                   ), '[]'::jsonb)
               ) ORDER BY x.created_at, x.id)
               FROM (
                   SELECT * FROM public.packages ORDER BY created_at, id LIMIT 200
               ) x
           ), '[]'::jsonb)
       )

UNION ALL
SELECT '06_DATA', 'package_composition_anomalies',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'REVIEW_PACKAGES' END,
       jsonb_build_object(
           'anomaly_count', count(*),
           'anomalies', COALESCE(jsonb_agg(jsonb_build_object(
               'package_id', id,
               'slug', slug,
               'name_en', name_en,
               'is_active', is_active,
               'item_count', item_count,
               'visa_count', visa_count,
               'dac_count', dac_count,
               'inactive_service_count', inactive_service_count,
               'missing_service_count', missing_service_count,
               'package_route_mismatch_count', package_route_mismatch_count
           ) ORDER BY slug), '[]'::jsonb)
       )
FROM package_anomalies
WHERE item_count <> 2
   OR visa_count <> 1
   OR dac_count <> 1
   OR inactive_service_count > 0
   OR missing_service_count > 0
   OR package_route_mismatch_count > 0

UNION ALL
SELECT '06_DATA', 'backfill_and_constraint_assumptions',
       CASE
           WHEN (
               SELECT count(*) FROM public.services s
               LEFT JOIN public.nationalities n ON n.id = s.nationality_id
               LEFT JOIN public.countries c ON c.id = s.destination_country_id
               WHERE s.nationality_id IS NULL
                  OR s.destination_country_id IS NULL
                  OR n.id IS NULL
                  OR c.id IS NULL
                  OR s.service_type NOT IN ('visa', 'digital_arrival_card')
           ) > 0
           OR (
               SELECT count(*) FROM (
                   SELECT 1 FROM public.services
                   GROUP BY nationality_id, destination_country_id, service_type
                   HAVING count(*) > 1
               ) d
           ) > 0
           OR (
               SELECT count(*) FROM public.packages p
               LEFT JOIN public.nationalities n ON n.id = p.nationality_id
               LEFT JOIN public.countries c ON c.id = p.destination_country_id
               WHERE p.nationality_id IS NULL
                  OR p.destination_country_id IS NULL
                  OR n.id IS NULL
                  OR c.id IS NULL
           ) > 0
           OR (
               SELECT count(*) FROM public.package_items pi
               JOIN public.services s ON s.id = pi.service_id
               WHERE s.nationality_id <> pi.nationality_id
                  OR s.destination_country_id <> pi.destination_country_id
           ) > 0
           OR (
               SELECT count(*) FROM public.package_items pi
               JOIN public.packages p ON p.id = pi.package_id
               WHERE p.nationality_id <> pi.nationality_id
                  OR p.destination_country_id <> pi.destination_country_id
           ) > 0
           THEN 'ANOMALY'
           ELSE 'OK'
       END,
       jsonb_build_object(
           'services_bad_route_or_type', (
               SELECT count(*) FROM public.services s
               LEFT JOIN public.nationalities n ON n.id = s.nationality_id
               LEFT JOIN public.countries c ON c.id = s.destination_country_id
               WHERE s.nationality_id IS NULL
                  OR s.destination_country_id IS NULL
                  OR n.id IS NULL
                  OR c.id IS NULL
                  OR s.service_type NOT IN ('visa', 'digital_arrival_card')
           ),
           'duplicate_service_pair_type_groups', (
               SELECT count(*) FROM (
                   SELECT 1 FROM public.services
                   GROUP BY nationality_id, destination_country_id, service_type
                   HAVING count(*) > 1
               ) d
           ),
           'packages_bad_route_reference', (
               SELECT count(*) FROM public.packages p
               LEFT JOIN public.nationalities n ON n.id = p.nationality_id
               LEFT JOIN public.countries c ON c.id = p.destination_country_id
               WHERE p.nationality_id IS NULL
                  OR p.destination_country_id IS NULL
                  OR n.id IS NULL
                  OR c.id IS NULL
           ),
           'package_items_service_route_mismatch', (
               SELECT count(*) FROM public.package_items pi
               JOIN public.services s ON s.id = pi.service_id
               WHERE s.nationality_id <> pi.nationality_id
                  OR s.destination_country_id <> pi.destination_country_id
           ),
           'package_items_package_route_mismatch', (
               SELECT count(*) FROM public.package_items pi
               JOIN public.packages p ON p.id = pi.package_id
               WHERE p.nationality_id <> pi.nationality_id
                  OR p.destination_country_id <> pi.destination_country_id
           ),
           'distinct_route_pairs_for_backfill', (
               SELECT count(*) FROM (
                   SELECT nationality_id, destination_country_id FROM public.services
                   UNION
                   SELECT nationality_id, destination_country_id FROM public.packages
               ) p
           )
       )

-- ----------------------------------------------------------------------------
-- 7. Requirement versions and current pointers
-- ----------------------------------------------------------------------------
UNION ALL
SELECT '07_REQUIREMENTS', 'requirement_versions_summary', 'INFO',
       jsonb_build_object(
           'versions_total', (SELECT count(*) FROM public.service_requirement_versions),
           'draft_versions',
               (SELECT count(*) FROM public.service_requirement_versions WHERE status = 'draft'),
           'applied_versions',
               (SELECT count(*) FROM public.service_requirement_versions WHERE status = 'applied'),
           'services_total', (SELECT count(*) FROM public.services),
           'services_with_current_pointer',
               (SELECT count(*) FROM public.services WHERE current_requirement_version_id IS NOT NULL),
           'services_with_multiple_drafts', (
               SELECT count(*) FROM (
                   SELECT service_id FROM public.service_requirement_versions
                   WHERE status = 'draft'
                   GROUP BY service_id
                   HAVING count(*) > 1
               ) d
           ),
           'applied_versions_with_zero_requirements', (
               SELECT count(*) FROM zero_requirement_applied_versions
           ),
           'invalid_current_pointer_count', (
               SELECT count(*) FROM invalid_current_pointers
           ),
           'test_service_versions', (
               SELECT count(*) FROM public.service_requirement_versions v CROSS JOIN target t
               WHERE v.service_id = t.service_id
           )
       )

UNION ALL
SELECT '07_REQUIREMENTS', 'requirement_versions_by_service', 'INFO',
       jsonb_build_object(
           'services_truncated',
               (SELECT count(*) FROM public.services) > 200,
           'services', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'service_id', service_id,
                   'service_type', service_type,
                   'is_active', is_active,
                   'current_requirement_version_id', current_requirement_version_id,
                   'draft_count', draft_count,
                   'applied_count', applied_count,
                   'current_version_requirement_count', current_version_requirement_count
               ) ORDER BY service_id)
               FROM (
                   SELECT * FROM service_requirement_summary ORDER BY service_id LIMIT 200
               ) x
           ), '[]'::jsonb)
       )

UNION ALL
SELECT '07_REQUIREMENTS', 'invalid_current_requirement_pointers',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'ANOMALY' END,
       jsonb_build_object(
           'pointers', COALESCE(jsonb_agg(jsonb_build_object(
               'service_id', service_id,
               'service_type', service_type,
               'is_active', is_active,
               'current_requirement_version_id', current_requirement_version_id,
               'version_service_id', version_service_id,
               'version_status', version_status,
               'version_number', version_number
           ) ORDER BY service_id), '[]'::jsonb)
       )
FROM invalid_current_pointers

UNION ALL
SELECT '07_REQUIREMENTS', 'applied_versions_with_zero_requirements',
       CASE WHEN count(*) = 0 THEN 'OK' ELSE 'INFO' END,
       jsonb_build_object(
           'versions', COALESCE(jsonb_agg(jsonb_build_object(
               'version_id', id,
               'service_id', service_id,
               'version_number', version_number,
               'applied_at', applied_at
           ) ORDER BY service_id, version_number), '[]'::jsonb)
       )
FROM zero_requirement_applied_versions

-- ----------------------------------------------------------------------------
-- 8. Document library baseline
-- ----------------------------------------------------------------------------
UNION ALL
SELECT '08_DOCUMENT_LIBRARY', 'requirement_document_types_existing', 'INFO',
       jsonb_build_object(
           'count', (SELECT count(*) FROM public.requirement_document_types),
           'active_count',
               (SELECT count(*) FROM public.requirement_document_types WHERE is_active),
           'rows', COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                   'key', key,
                   'name_en', name_en,
                   'name_ar', name_ar,
                   'is_active', is_active,
                   'created_at', created_at,
                   'updated_at', updated_at
               ) ORDER BY key)
               FROM public.requirement_document_types
           ), '[]'::jsonb)
       )

-- ----------------------------------------------------------------------------
-- 9. Post-013 functional readiness signals
-- ----------------------------------------------------------------------------
UNION ALL
SELECT '09_DATA', 'legacy_price_rules_for_visa_services', 'INFO',
       jsonb_build_object(
           'visa_services_with_service_price_rules', (
               SELECT count(DISTINCT s.id)
               FROM public.services s
               JOIN public.service_price_rules r ON r.service_id = s.id
               WHERE s.service_type = 'visa'
           ),
           'visa_service_price_rule_rows', (
               SELECT count(*)
               FROM public.service_price_rules r
               JOIN public.services s ON s.id = r.service_id
               WHERE s.service_type = 'visa'
           ),
           'total_service_price_rules', (SELECT count(*) FROM public.service_price_rules),
           'total_service_pending_price_rules',
               (SELECT count(*) FROM public.service_pending_price_rules)
       )

UNION ALL
SELECT '09_DATA', 'active_visa_services_need_013_configuration',
       CASE WHEN count(*) = 0 THEN 'NONE' ELSE 'ATTENTION' END,
       jsonb_build_object(
           'count', count(*),
           'services', COALESCE(jsonb_agg(jsonb_build_object(
               'id', id,
               'title_en', title_en,
               'nationality_id', nationality_id,
               'destination_country_id', destination_country_id,
               'in_active_package', in_active_package
           ) ORDER BY id), '[]'::jsonb)
       )
FROM (
    SELECT s.id, s.title_en, s.nationality_id, s.destination_country_id,
           EXISTS (
               SELECT 1
               FROM public.package_items pi
               JOIN public.packages p ON p.id = pi.package_id
               WHERE pi.service_id = s.id AND p.is_active
           ) AS in_active_package
    FROM public.services s
    WHERE s.service_type = 'visa' AND s.is_active
) x

UNION ALL
SELECT '09_DATA', 'activity_log_summary', 'INFO',
       jsonb_build_object(
           'total_rows', (SELECT count(*) FROM public.activity_log),
           'test_service_removed_rows', (
               SELECT count(*) FROM public.activity_log WHERE action = 'test_service_removed'
           ),
           'last_occurred_at', (SELECT max(occurred_at) FROM public.activity_log)
       );
