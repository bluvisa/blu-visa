import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const MIGRATION_PATH = new URL(
  "../../../../database/migrations/013_routes_visa_configuration_document_library.sql",
  import.meta.url,
);
const SERVICE_DOCS_PATH = new URL(
  "../../../../docs/database/service-management.md",
  import.meta.url,
);
const MIGRATION_012_PATH = new URL(
  "../../../../database/migrations/012_service_management.sql",
  import.meta.url,
);

const sql = readFileSync(MIGRATION_PATH, "utf8");
const serviceDocs = readFileSync(SERVICE_DOCS_PATH, "utf8");
const sql012 = readFileSync(MIGRATION_012_PATH, "utf8");

const TEST_SERVICE_ID = "43af79e5-57d5-4ffb-9358-8edd1b5f91ce";

function bodyFrom(source: string, name: string): string {
  const start = source.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  expect(start, `function ${name} exists`).toBeGreaterThanOrEqual(0);
  const end = source.indexOf("\n$fn$;", start);
  expect(end, `function ${name} ends`).toBeGreaterThan(start);
  return source.slice(start, end);
}

function functionBody(name: string): string {
  return bodyFrom(sql, name);
}

describe("Migration 013 static SQL checks", () => {
  it("is wrapped in one transaction", () => {
    expect(sql).toContain("\nBEGIN;\n");
    expect(sql).toContain("\nCOMMIT;\n");
    expect(sql.trimEnd().endsWith("-- -----------------------------------------------------------------------------")).toBe(
      true,
    );
  });

  it("guards execution as postgres and checks dependencies", () => {
    expect(sql).toContain("current_user <> 'postgres'");
    expect(sql).toContain("to_regprocedure('public.service_assert_manager(uuid)')");
    expect(sql).toContain("to_regprocedure('public.service_validate_price_rules(jsonb)')");
  });

  it("protects packages before removing only the exact test Visa service", () => {
    expect(sql).toContain(`v_test_service_id uuid := '${TEST_SERVICE_ID}'::uuid;`);
    expect(sql).toContain("Migration 013 aborted: test service % is referenced by one or more packages; no cleanup was performed.");
    expect(sql).toContain("JOIN public.packages p ON p.id = pi.package_id");
    expect(sql).toContain("DELETE FROM public.services\n     WHERE id = v_test_service_id;");
    expect(sql).not.toContain("DELETE FROM public.package_items\n     WHERE service_id = v_test_service_id;");
    expect(sql).toContain("DELETE FROM public.service_price_rules\n     WHERE service_id = v_test_service_id;");
    expect(sql).toContain("DELETE FROM public.service_pending_price_rules\n     WHERE service_id = v_test_service_id;");
    expect(sql).toContain("DELETE FROM public.service_pending_configs\n     WHERE service_id = v_test_service_id;");

    // No broad deletes of real catalog rows.
    expect(sql).not.toMatch(/DELETE FROM public\.services\s+WHERE\s+(?!id = v_test_service_id)/);
    expect(sql).not.toMatch(/DELETE FROM public\.packages\b/);
    expect(sql).not.toMatch(/DELETE FROM public\.package_items\b/);
    expect(sql).not.toMatch(/DELETE FROM public\.routes\b/);
    expect(sql).not.toMatch(/DELETE FROM public\.document_categories\b/);
    expect(sql).not.toMatch(/DELETE FROM public\.requirement_document_types\b/);
    expect(sql).not.toMatch(/DELETE FROM public\.activity_log\b/);
    expect(sql).not.toMatch(/DELETE FROM public\.admin_users\b/);

    // The test service ID appears only in the cleanup guard, cleanup variable,
    // and verification comment, never as a backfill source.
    const occurrences = sql.split(TEST_SERVICE_ID).length - 1;
    expect(occurrences).toBe(3);
    expect(sql).toContain("WHERE id = '43af79e5-57d5-4ffb-9358-8edd1b5f91ce';");
  });

  it("validates requirement document types at apply time and through pending changes", () => {
    const apply = functionBody("service_apply_requirement_draft_locked");
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.service_validate_requirement_document_types(");
    const validationCall = apply.indexOf(
      "PERFORM public.service_validate_requirement_document_types(v_draft_id);",
    );
    const immutableInsert = apply.indexOf(
      "INSERT INTO public.service_requirement_versions (",
    );
    expect(validationCall).toBeGreaterThanOrEqual(0);
    expect(immutableInsert).toBeGreaterThan(validationCall);
    const pending = functionBody("service_apply_pending_changes");
    expect(pending).toContain("PERFORM public.service_validate_requirement_document_types(v_draft_id);");
    expect(sql).toContain("dt.key IS NULL");
    expect(sql).toContain("OR NOT dt.is_active");
  });

  it("keeps route activity independent while blocking inactive-route availability", () => {
    const routeSetActive = functionBody("route_set_active");
    expect(routeSetActive).toContain("UPDATE public.routes SET is_active = p_is_active");
    expect(routeSetActive).not.toContain("UPDATE public.services");
    expect(routeSetActive).not.toContain("DELETE FROM public.services");

    const resolve = functionBody("visa_resolve_price");
    expect(resolve).toContain("The service route is not active.");
    expect(resolve).toContain("WHERE r.id = v_service.route_id");
    expect(resolve).toContain("AND r.is_active");

    const validatePackage = functionBody("package_validate");
    expect(validatePackage).toContain("The package route is not active.");
    expect(validatePackage).toContain("WHERE r.id = v_package.route_id");
    expect(validatePackage).toContain("AND r.is_active");

    const setServiceActive = functionBody("service_set_active");
    expect(setServiceActive).toContain("Activate the route before activating its service.");
  });

  it("does not invent default Visa options, combinations, or prices", () => {
    const firstFunction = sql.indexOf("CREATE OR REPLACE FUNCTION public.admin_log_activity(");
    expect(firstFunction).toBeGreaterThan(0);
    const topLevelSql = sql.slice(0, firstFunction);
    expect(topLevelSql).not.toMatch(/INSERT INTO public\.visa_(processing_options|pending_processing_options|entry_options|pending_entry_options|combinations|pending_combinations|price_rules|pending_price_rules)/);
    expect(topLevelSql).not.toMatch(/INSERT INTO public\.visa_pending_config_state/);
  });

  it("creates the routes table with uniqueness and route consistency constraints", () => {
    expect(sql).toContain("CREATE TABLE public.routes (");
    expect(sql).toContain("CONSTRAINT routes_nationality_destination_key");
    expect(sql).toContain("UNIQUE (nationality_id, destination_country_id)");
    expect(sql).toContain("CONSTRAINT routes_id_route_key");
    expect(sql).toContain("CONSTRAINT services_route_id_fkey");
    expect(sql).toContain("REFERENCES public.routes (id, nationality_id, destination_country_id)");
    expect(sql).toContain("CONSTRAINT packages_route_id_fkey");
    expect(sql).toContain("CONSTRAINT services_route_service_type_key");
    expect(sql).toContain("UNIQUE (route_id, service_type)");
    expect(sql).toContain("CREATE TRIGGER routes_guard_trg");
  });

  it("creates normalized Visa configuration tables with effective and pending pairs", () => {
    for (const table of [
      "visa_processing_options",
      "visa_pending_processing_options",
      "visa_entry_options",
      "visa_pending_entry_options",
      "visa_combinations",
      "visa_pending_combinations",
      "visa_price_rules",
      "visa_pending_price_rules",
      "visa_pending_config_state",
    ]) {
      expect(sql).toContain(`CREATE TABLE public.${table} (`);
    }
    expect(sql).toContain("CHECK (processing_level IN ('standard', 'express', 'priority'))");
    expect(sql).toContain("CHECK (processing_duration_unit IS NULL");
    expect(sql).toContain("'hours', 'calendar_days', 'business_days'");
    expect(sql).toContain("CHECK (entry_type IN ('single', 'double', 'multiple'))");
    expect(sql).toContain("government_fee_usd_cents integer      NOT NULL");
    expect(sql).toContain("service_fee_usd_cents    integer      NOT NULL");
    expect(sql).toContain("CONSTRAINT visa_price_rules_combination_fkey");
    expect(sql).toContain("CONSTRAINT visa_combinations_processing_fkey");
    expect(sql).toContain("CONSTRAINT visa_combinations_entry_fkey");
    expect(sql).toContain("CREATE TRIGGER visa_price_rules_prevent_overlap_trg");
    expect(sql).toContain("CREATE TRIGGER visa_pending_price_rules_prevent_overlap_trg");
  });

  it("keeps Digital Arrival Card pricing on service_price_rules", () => {
    const saveDac = functionBody("service_save_price_rules");
    expect(saveDac).toContain("service_price_rules");
    expect(saveDac).toContain("service_pending_price_rules");
    expect(saveDac).toContain("Visa pricing is configured per processing and entry combination");
  });

  it("validates package pricing across every purchasable combination and age boundary", () => {
    const minCombined = functionBody("price_rules_min_combined_service_fee");
    expect(minCombined).toContain("(v_elem->>'max_age')::integer + 1");
    expect(minCombined).toContain("PERFORM public.service_validate_price_rules(p_left_rules)");
    expect(minCombined).toContain("PERFORM public.service_validate_price_rules(p_right_rules)");

    const packageMin = functionBody("package_min_combined_service_fee");
    expect(packageMin).toContain("v_total_count <> 2 OR v_visa_count <> 1 OR v_dac_count <> 1");
    expect(packageMin).toContain("public.price_rules_min_combined_service_fee(v_visa_rules, v_dac_rules)");
    expect(packageMin).toContain("visa_%scombinations");

    const validatePackage = functionBody("package_validate");
    expect(validatePackage).toContain("s.route_id <> v_package.route_id");
    expect(validatePackage).toContain("Both services in the package must be active.");
    expect(validatePackage).toContain("PERFORM public.visa_validate_configuration(v_visa_service_id, false)");
    expect(validatePackage).toContain("public.package_min_combined_service_fee(");
  });

  it("creates the document library with the six seeded categories", () => {
    expect(sql).toContain("CREATE TABLE public.document_categories (");
    for (const [key, nameEn] of [
      ["identity_documents", "Identity Documents"],
      ["travel_documents", "Travel Documents"],
      ["financial_documents", "Financial Documents"],
      ["accommodation_documents", "Accommodation Documents"],
      ["employment_documents", "Employment Documents"],
      ["other_documents", "Other Documents"],
    ]) {
      expect(sql).toContain(`('${key}', '${nameEn}'`);
    }
    expect(sql).toContain("ADD COLUMN category_key varchar(60)");
    expect(sql).toContain("ADD COLUMN description_en text");
    expect(sql).toContain("ADD COLUMN description_ar text");
    expect(sql).toContain("ADD COLUMN icon varchar(100)");
    expect(sql).toContain("WHEN 'passport' THEN 'identity_documents'");
    expect(sql).toContain("WHEN 'flight_ticket' THEN 'travel_documents'");
    expect(sql).toContain("WHEN 'hotel_reservation' THEN 'accommodation_documents'");
    expect(sql).toContain("CREATE TRIGGER document_categories_guard_trg");
    expect(sql).toContain("CREATE TRIGGER requirement_document_types_guard_trg");
    expect(sql).toContain("CREATE TRIGGER service_requirements_document_type_guard_trg");
  });

  it("enables RLS, revokes direct access, and grants backend-only privileges", () => {
    for (const table of [
      "routes",
      "visa_processing_options",
      "visa_pending_processing_options",
      "visa_entry_options",
      "visa_pending_entry_options",
      "visa_combinations",
      "visa_pending_combinations",
      "visa_price_rules",
      "visa_pending_price_rules",
      "visa_pending_config_state",
      "document_categories",
      "requirement_document_types",
    ]) {
      expect(sql).toContain(`ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;`);
    }
    expect(sql).toContain("FROM anon, authenticated, service_role;");
    expect(sql).toContain("GRANT SELECT, INSERT, UPDATE ON TABLE public.routes TO service_role;");
    expect(sql).toContain("GRANT SELECT, INSERT, UPDATE ON TABLE public.document_categories TO service_role;");
    expect(sql).toContain("GRANT SELECT, INSERT, UPDATE ON TABLE public.requirement_document_types TO service_role;");
    expect(sql).not.toMatch(/GRANT [^;]*DELETE[^;]*ON TABLE public\.routes/);
    expect(sql).not.toMatch(/GRANT [^;]*DELETE[^;]*ON TABLE public\.document_categories/);
    expect(sql).not.toMatch(/GRANT [^;]*DELETE[^;]*ON TABLE public\.requirement_document_types/);
  });

  it("uses service_assert_manager in every management RPC and logs through activity_log", () => {
    for (const name of [
      "route_create",
      "route_set_active",
      "service_create",
      "service_save_config",
      "service_save_price_rules",
      "visa_save_processing_options",
      "visa_save_entry_options",
      "visa_save_combinations",
      "visa_save_price_rules",
      "service_apply_pending_changes",
      "service_set_active",
      "service_discard_inactive_pending_changes",
      "document_category_create",
      "document_category_update",
      "document_category_set_active",
      "document_type_create",
      "document_type_update",
      "document_type_set_active",
    ]) {
      const body = functionBody(name);
      expect(body, `${name} checks the acting manager`).toContain(
        "PERFORM public.service_assert_manager(p_actor_admin_id);",
      );
      expect(body, `${name} logs activity`).toMatch(
        /service_log_activity|admin_log_activity/,
      );
    }
    expect(functionBody("visa_resolve_price")).not.toContain("service_assert_manager");
  });

  it("drops obsolete entry points and grants new functions only to service_role", () => {
    expect(sql).toContain(
      "DROP FUNCTION IF EXISTS public.service_create(uuid, uuid, varchar, varchar, uuid, integer, integer);",
    );
    expect(sql).toContain(
      "DROP FUNCTION IF EXISTS public.service_create_document_type(varchar, varchar, varchar, uuid);",
    );
    expect(sql).toContain(
      "DROP FUNCTION IF EXISTS public.package_min_combined_service_fee(uuid, uuid, jsonb);",
    );
    for (const signature of [
      "public.route_create(uuid, uuid, uuid)",
      "public.route_set_active(uuid, boolean, uuid)",
      "public.service_create(uuid, varchar, varchar, uuid, integer, integer)",
      "public.visa_prepare_pending(uuid, uuid)",
      "public.service_discard_inactive_pending_changes(uuid, uuid)",
      "public.visa_save_processing_options(uuid, jsonb, uuid)",
      "public.visa_save_entry_options(uuid, jsonb, uuid)",
      "public.visa_save_combinations(uuid, jsonb, uuid)",
      "public.visa_save_price_rules(uuid, varchar, varchar, jsonb, uuid)",
      "public.visa_resolve_price(uuid, varchar, varchar, date, date)",
      "public.package_validate(uuid)",
      "public.document_category_create(varchar, varchar, varchar, uuid)",
      "public.document_category_update(varchar, varchar, varchar, uuid)",
      "public.document_category_set_active(varchar, boolean, uuid)",
      "public.document_type_create(varchar, varchar, varchar, varchar, text, text, varchar, uuid)",
      "public.document_type_update(varchar, varchar, varchar, varchar, text, text, varchar, uuid)",
      "public.document_type_set_active(varchar, boolean, uuid)",
    ]) {
      expect(sql).toContain(`REVOKE ALL ON FUNCTION ${signature} FROM PUBLIC, anon, authenticated;`);
      expect(sql).toContain(`GRANT EXECUTE ON FUNCTION ${signature} TO service_role;`);
    }
  });

  it("keeps pending Visa changes separate from effective rows until Apply Changes", () => {
    const saveProcessing = functionBody("visa_save_processing_options");
    expect(saveProcessing).toContain("PERFORM public.visa_prepare_pending(p_service_id, p_actor_admin_id);");
    expect(saveProcessing).toContain("INSERT INTO public.visa_pending_processing_options");

    const apply = functionBody("service_apply_pending_changes");
    expect(apply).toContain("PERFORM public.visa_validate_configuration(p_service_id, true);");
    expect(apply).toContain("DELETE FROM public.visa_price_rules WHERE service_id = p_service_id;");
    expect(apply).toContain("INSERT INTO public.visa_processing_options");
    expect(apply).toContain("FROM public.visa_pending_processing_options");
    expect(apply).toContain("DELETE FROM public.visa_pending_config_state WHERE service_id = p_service_id;");
    expect(apply).not.toContain("\nCOMMIT;");
    expect(apply).not.toContain("\nROLLBACK;");

    const setActive = functionBody("service_set_active");
    expect(setActive).toContain("PERFORM public.visa_validate_configuration(p_service_id, false);");
    expect(setActive).toContain("Apply pending changes before activating.");
  });

  it("protects applied requirement versions and definitions from direct INSERTs while allowing official apply", () => {
    const versionsGuard = functionBody("service_requirement_versions_guard");
    expect(versionsGuard).toContain("IF TG_OP = 'INSERT' THEN");
    expect(versionsGuard).toContain("NEW.status = 'applied' AND current_user <> 'postgres'");
    expect(versionsGuard).toContain("Applied requirement versions are immutable.");
    expect(versionsGuard).not.toContain("SECURITY DEFINER");

    const requirementsGuard = functionBody("service_requirements_guard");
    expect(requirementsGuard).toContain("IF TG_OP = 'INSERT' THEN");
    expect(requirementsGuard).toContain("WHERE v.id = NEW.version_id AND v.status = 'applied'");
    expect(requirementsGuard).toContain("current_user <> 'postgres'");
    expect(requirementsGuard).toContain("Applied requirement definitions are immutable.");
    expect(requirementsGuard).not.toContain("SECURITY DEFINER");

    const childGuard = functionBody("requirement_child_guard");
    expect(childGuard).toContain("WHERE r.id = NEW.requirement_id AND v.status = 'applied'");
    expect(childGuard).toContain("current_user <> 'postgres'");
    expect(childGuard).toContain("Applied requirement definitions are immutable.");
    expect(childGuard).not.toContain("SECURITY DEFINER");

    // Existing trigger names are preserved (013 cleanup disables these same
    // names) and extended to reject direct INSERTs as well.
    for (const [table, trigger] of [
      ["service_requirement_versions", "service_requirement_versions_guard_trg"],
      ["service_requirements", "service_requirements_guard_trg"],
      ["requirement_conditions", "requirement_conditions_guard_trg"],
      ["requirement_options", "requirement_options_guard_trg"],
    ]) {
      expect(sql).toContain(`DROP TRIGGER IF EXISTS ${trigger} ON public.${table};`);
      expect(sql).toContain(
        `CREATE TRIGGER ${trigger}\n    BEFORE INSERT OR UPDATE OR DELETE ON public.${table}`,
      );
      expect(sql).toContain(`ALTER TABLE public.${table}\n    DISABLE TRIGGER ${trigger};`);
      expect(sql).toContain(`ALTER TABLE public.${table}\n    ENABLE TRIGGER ${trigger};`);
    }

    // The official apply workflow is SECURITY DEFINER owned by postgres and is
    // verified during the migration. Draft saving remains an invoker function.
    const apply = functionBody("service_apply_requirement_draft_locked");
    expect(apply).toContain("SECURITY DEFINER");
    expect(apply).toContain("PERFORM public.service_assert_manager(p_actor_admin_id);");
    expect(apply).toContain("INSERT INTO public.service_requirement_versions (");
    expect(apply).toContain("SET current_requirement_version_id = v_new_id");
    expect(sql).toContain("DO $apply_security_check$");
    expect(sql).toContain(
      "p.oid = 'public.service_apply_requirement_draft_locked(uuid, uuid)'::regprocedure",
    );
    expect(sql).toContain("v_owner IS DISTINCT FROM 'postgres' OR NOT COALESCE(v_secdef, false)");

    const saveDraft = bodyFrom(sql012, "service_save_requirement_draft");
    expect(saveDraft).not.toContain("SECURITY DEFINER");
    expect(saveDraft).toContain("FROM public.service_requirement_versions\n     WHERE service_id = p_service_id AND status = 'draft'");

    // Trigger functions are not SECURITY DEFINER and have no execute grants.
    for (const fn of [
      "service_requirement_versions_guard",
      "service_requirements_guard",
      "requirement_child_guard",
      "services_current_requirement_version_guard",
      "visa_combinations_enabled_options_guard",
      "visa_option_combinations_guard",
    ]) {
      expect(sql).toContain(
        `REVOKE ALL ON FUNCTION public.${fn}() FROM PUBLIC, anon, authenticated, service_role;`,
      );
    }
  });

  it("protects services.current_requirement_version_id and requires an applied version of the same service", () => {
    const guard = functionBody("services_current_requirement_version_guard");
    expect(guard).toContain(
      "NEW.current_requirement_version_id IS NOT DISTINCT FROM OLD.current_requirement_version_id",
    );
    expect(guard).toContain(
      "Only the requirement apply workflow can change the current requirement version.",
    );
    expect(guard).toContain("current_user <> 'postgres'");
    expect(guard).toContain("FROM public.service_requirement_versions v");
    expect(guard).toContain("IF v_service_id <> NEW.id THEN");
    expect(guard).toContain("The current requirement version must belong to the same service.");
    expect(guard).toContain("IF v_status <> 'applied' THEN");
    expect(guard).toContain("The current requirement version must be an applied version.");
    expect(guard).not.toContain("SECURITY DEFINER");
    expect(sql).toContain(
      "CREATE TRIGGER services_current_requirement_version_guard_trg\n    BEFORE INSERT OR UPDATE ON public.services",
    );
    // Cleanup runs as postgres and may clear the pointer; the guard allows null.
    expect(guard).toContain("IF NEW.current_requirement_version_id IS NULL THEN");
    expect(sql).toContain("SET current_requirement_version_id = NULL");
  });

  it("rejects enabled Visa combinations that reference disabled options in effective and pending tables", () => {
    const comboGuard = functionBody("visa_combinations_enabled_options_guard");
    expect(comboGuard).toContain("FROM public.visa_processing_options p");
    expect(comboGuard).toContain("FROM public.visa_pending_processing_options p");
    expect(comboGuard).toContain("FROM public.visa_entry_options e");
    expect(comboGuard).toContain("FROM public.visa_pending_entry_options e");
    expect(comboGuard).toContain("AND p.is_enabled");
    expect(comboGuard).toContain("AND e.is_enabled");
    expect(comboGuard).toContain(
      "Enabled Visa combinations must reference enabled processing and entry options.",
    );
    expect(sql).toContain(
      "CREATE TRIGGER visa_combinations_enabled_options_guard_trg\n    BEFORE INSERT OR UPDATE ON public.visa_combinations",
    );
    expect(sql).toContain(
      "CREATE TRIGGER visa_pending_combinations_enabled_options_guard_trg\n    BEFORE INSERT OR UPDATE ON public.visa_pending_combinations",
    );

    const optionGuard = functionBody("visa_option_combinations_guard");
    expect(optionGuard).toContain("OLD.is_enabled AND NOT NEW.is_enabled");
    expect(optionGuard).toContain(
      "Disable dependent Visa combinations before disabling this processing level.",
    );
    expect(optionGuard).toContain(
      "Disable dependent Visa combinations before disabling this entry type.",
    );
    for (const table of [
      "visa_processing_options",
      "visa_pending_processing_options",
      "visa_entry_options",
      "visa_pending_entry_options",
    ]) {
      expect(sql).toContain(
        `CREATE TRIGGER ${table}_combinations_guard_trg\n    BEFORE UPDATE ON public.${table}`,
      );
    }

    const validate = functionBody("visa_validate_configuration");
    expect(validate).toContain("p.service_id IS NULL");
    expect(validate).toContain("OR NOT p.is_enabled");
    expect(validate).toContain("OR NOT e.is_enabled");
    expect(validate).toContain(
      "Enabled Visa combinations must reference enabled processing and entry options.",
    );
    expect(validate).toContain("FROM public.visa_%scombinations c");
    expect(validate).toContain("v_prefix, v_prefix, v_prefix");
  });

  it("keeps Visa price resolution aligned with enabled-option validity rules", () => {
    const resolve = functionBody("visa_resolve_price");
    expect(resolve).toContain("OR NOT v_processing.is_enabled");
    expect(resolve).toContain("OR NOT v_entry.is_enabled");
    expect(resolve).toContain("IF NOT FOUND OR NOT v_combination.is_enabled THEN");
  });

  it("hardens visa_prepare_pending with authorization, validation, and locking", () => {
    const prepare = functionBody("visa_prepare_pending");
    expect(prepare).toContain("p_service_id uuid,\n    p_actor_admin_id uuid");
    const auth = prepare.indexOf("PERFORM public.service_assert_manager(p_actor_admin_id);");
    const lock = prepare.indexOf(
      "SELECT * INTO v_service\n      FROM public.services\n     WHERE id = p_service_id\n     FOR UPDATE;",
    );
    const exists = prepare.indexOf("IF NOT FOUND THEN");
    const type = prepare.indexOf("IF v_service.service_type <> 'visa' THEN");
    const active = prepare.indexOf("IF NOT v_service.is_active THEN");
    const firstDelete = prepare.indexOf("DELETE FROM public.visa_pending_price_rules");
    const firstInsert = prepare.indexOf("INSERT INTO public.visa_pending_processing_options");
    expect(auth).toBeGreaterThanOrEqual(0);
    expect(lock).toBeGreaterThan(auth);
    expect(exists).toBeGreaterThan(lock);
    expect(type).toBeGreaterThan(exists);
    expect(active).toBeGreaterThan(type);
    expect(firstDelete).toBeGreaterThan(active);
    expect(firstInsert).toBeGreaterThan(firstDelete);
    expect(prepare).toContain("Only active services use pending changes.");
    expect(prepare).toContain("FOR UPDATE;");

    for (const name of [
      "visa_save_processing_options",
      "visa_save_entry_options",
      "visa_save_combinations",
      "visa_save_price_rules",
    ]) {
      expect(functionBody(name)).toContain(
        "PERFORM public.visa_prepare_pending(p_service_id, p_actor_admin_id);",
      );
    }
    for (const name of [
      "visa_save_processing_options",
      "visa_save_entry_options",
      "visa_save_combinations",
      "visa_save_price_rules",
      "service_apply_pending_changes",
      "service_set_active",
    ]) {
      expect(functionBody(name)).not.toContain("visa_prepare_pending(p_service_id);");
    }

    expect(sql).toContain("DROP FUNCTION IF EXISTS public.visa_prepare_pending(uuid);");
    expect(sql).not.toContain("FUNCTION public.visa_prepare_pending(uuid)");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.visa_prepare_pending(uuid, uuid) FROM PUBLIC, anon, authenticated;",
    );
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.visa_prepare_pending(uuid, uuid) TO service_role;",
    );
  });

  it("provides a scoped recovery path for residual pending state on inactive services", () => {
    const recovery = functionBody("service_discard_inactive_pending_changes");
    expect(recovery).toContain("PERFORM public.service_assert_manager(p_actor_admin_id);");
    expect(recovery).toContain("WHERE id = p_service_id\n     FOR UPDATE;");
    expect(recovery).toContain("IF v_service.is_active THEN");
    expect(recovery).toContain(
      "RAISE EXCEPTION 'Pending changes can only be discarded for an inactive service.'",
    );
    for (const table of [
      "visa_pending_price_rules",
      "visa_pending_combinations",
      "visa_pending_entry_options",
      "visa_pending_processing_options",
      "visa_pending_config_state",
      "service_pending_price_rules",
      "service_pending_configs",
    ]) {
      expect(recovery).toContain(`DELETE FROM public.${table}\n     WHERE service_id = p_service_id;`);
    }
    for (const table of [
      "visa_price_rules",
      "visa_combinations",
      "visa_entry_options",
      "visa_processing_options",
      "service_price_rules",
      "services",
    ]) {
      expect(recovery).not.toContain(`DELETE FROM public.${table}\n`);
    }
    expect(recovery).not.toContain("UPDATE public.services");
    expect(recovery).not.toContain("INSERT INTO public.services");
    expect(recovery).toContain("PERFORM public.service_log_activity(");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.service_discard_inactive_pending_changes(uuid, uuid) FROM PUBLIC, anon, authenticated;",
    );
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.service_discard_inactive_pending_changes(uuid, uuid) TO service_role;",
    );
  });

  it("documents that clean-up aborts before touching packages", () => {
    expect(serviceDocs).toContain(
      "If the exact test service is referenced by a package (`package_items`), Migration 013 aborts before any cleanup or trigger-state change.",
    );
    expect(serviceDocs).toContain("It never deletes or modifies `packages` or `package_items`");
    expect(serviceDocs).not.toContain("`package_items` links)");
    expect(sql).toContain(
      "Migration 013 aborted: test service % is referenced by one or more packages; no cleanup was performed.",
    );
    expect(sql).toContain("Package rows and package_items are never");
    const cleanupGuard = sql.indexOf("DO $cleanup_guard$");
    const firstDisable = sql.indexOf("DISABLE TRIGGER service_requirement_versions_guard_trg");
    expect(cleanupGuard).toBeGreaterThan(0);
    expect(firstDisable).toBeGreaterThan(cleanupGuard);
  });
});
