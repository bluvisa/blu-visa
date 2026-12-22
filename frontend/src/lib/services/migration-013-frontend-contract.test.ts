import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const SRC_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

function collectSourceFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectSourceFiles(fullPath));
    } else if (
      /\.(ts|tsx)$/.test(entry.name) &&
      !/\.test\.(ts|tsx)$/.test(entry.name)
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

function readSource(relativePath: string): string {
  return readFileSync(path.join(SRC_DIR, relativePath), "utf8");
}

const SOURCE_FILES = collectSourceFiles(SRC_DIR).map((file) => ({
  path: file,
  relativePath: path.relative(SRC_DIR, file).replace(/\\/g, "/"),
  source: readFileSync(file, "utf8"),
}));

const RPC_PATTERN = /\.rpc\(\s*["']([a-z0-9_]+)["']/g;

function calledRpcs(): Array<{ file: string; name: string }> {
  const calls: Array<{ file: string; name: string }> = [];
  for (const file of SOURCE_FILES) {
    for (const match of file.source.matchAll(RPC_PATTERN)) {
      calls.push({ file: file.relativePath, name: match[1] });
    }
  }
  return calls;
}

function functionSource(source: string, name: string): string {
  const marker = `export async function ${name}(`;
  const start = source.indexOf(marker);
  expect(start, `${name} exists`).toBeGreaterThanOrEqual(0);
  const afterStart = source.slice(start + 1);
  const end = afterStart.indexOf("\nexport async function ");
  const nextFunction = afterStart.search(/\n(?:export )?(?:async )?function /);
  const boundary =
    end === -1
      ? nextFunction
      : nextFunction === -1
        ? end
        : Math.min(end, nextFunction);
  return boundary === -1
    ? source.slice(start)
    : source.slice(start, start + 1 + boundary);
}

const EXPECTED_RPCS = new Set([
  "admin_record_failed_login",
  "admin_record_successful_login",
  "document_category_create",
  "document_category_update",
  "document_category_set_active",
  "document_type_create",
  "document_type_update",
  "document_type_set_active",
  "route_create",
  "route_set_active",
  "service_create",
  "service_set_active",
  "service_save_config",
  "service_save_price_rules",
  "visa_save_processing_options",
  "visa_save_entry_options",
  "visa_save_combinations",
  "visa_save_price_rules",
  "service_save_requirement_draft",
  "service_apply_requirement_draft",
  "service_apply_pending_changes",
  "service_discard_inactive_pending_changes",
]);

describe("Migration 013 frontend RPC contract", () => {
  it("only calls audited RPCs with Migration 013-compatible names", () => {
    const calls = calledRpcs();
    expect(calls.length).toBeGreaterThan(0);
    for (const call of calls) {
      expect(
        EXPECTED_RPCS.has(call.name),
        `${call.file} calls unaudited RPC ${call.name}`,
      ).toBe(true);
    }
  });

  it("never references removed or superseded RPC names", () => {
    const forbidden = [
      "service_create_document_type",
      "visa_prepare_pending",
      "package_min_combined_service_fee",
      "visa_resolve_price",
    ];
    for (const rpc of forbidden) {
      for (const file of SOURCE_FILES) {
        expect(
          file.source.includes(rpc),
          `${file.relativePath} references removed/unaudited RPC ${rpc}`,
        ).toBe(false);
      }
    }
  });

  it("keeps service_create on the route-first Migration 013 signature", () => {
    const serviceData = readSource("lib/services/service-data.ts");
    const createService = functionSource(serviceData, "createRouteService");

    expect(createService).toContain('client.rpc("service_create"');
    for (const param of [
      "p_route_id",
      "p_service_type",
      "p_title_en",
      "p_actor_admin_id",
      "p_initial_government_fee_usd_cents",
      "p_initial_service_fee_usd_cents",
    ]) {
      expect(createService).toContain(param);
    }
    for (const oldParam of [
      "p_nationality_id",
      "p_destination_country_id",
      "p_government_fee_usd_cents",
      "p_service_fee_usd_cents",
    ]) {
      expect(createService).not.toContain(oldParam);
    }
  });

  it("keeps route and service management RPC parameter names exact", () => {
    const serviceData = readSource("lib/services/service-data.ts");
    const expectations: Array<[string, string[]]> = [
      [
        "createRoute",
        ["route_create", "p_nationality_id", "p_destination_country_id", "p_actor_admin_id"],
      ],
      [
        "setRouteActive",
        ["route_set_active", "p_route_id", "p_is_active", "p_actor_admin_id"],
      ],
      [
        "setServiceActive",
        ["service_set_active", "p_service_id", "p_is_active", "p_actor_admin_id"],
      ],
      [
        "saveGeneralConfig",
        ["service_save_config", "p_service_id", "p_patch", "p_actor_admin_id"],
      ],
      [
        "saveServicePriceRules",
        [
          "service_save_price_rules",
          "p_service_id",
          "p_rules",
          "p_actor_admin_id",
        ],
      ],
      [
        "saveVisaProcessingOptions",
        [
          "visa_save_processing_options",
          "p_service_id",
          "p_options",
          "p_actor_admin_id",
        ],
      ],
      [
        "saveVisaEntryOptions",
        ["visa_save_entry_options", "p_service_id", "p_options", "p_actor_admin_id"],
      ],
      [
        "saveVisaCombinations",
        [
          "visa_save_combinations",
          "p_service_id",
          "p_combinations",
          "p_actor_admin_id",
        ],
      ],
      [
        "saveVisaPriceRules",
        [
          "visa_save_price_rules",
          "p_service_id",
          "p_processing_level",
          "p_entry_type",
          "p_rules",
          "p_actor_admin_id",
        ],
      ],
      [
        "saveRequirementDraft",
        [
          "service_save_requirement_draft",
          "p_service_id",
          "p_requirements",
          "p_actor_admin_id",
        ],
      ],
      [
        "applyRequirementDraft",
        [
          "service_apply_requirement_draft",
          "p_service_id",
          "p_actor_admin_id",
        ],
      ],
      [
        "applyPendingChanges",
        [
          "service_apply_pending_changes",
          "p_service_id",
          "p_actor_admin_id",
        ],
      ],
      [
        "discardInactivePendingChanges",
        [
          "service_discard_inactive_pending_changes",
          "p_service_id",
          "p_actor_admin_id",
        ],
      ],
    ];

    for (const [fnName, tokens] of expectations) {
      const body = functionSource(serviceData, fnName);
      for (const token of tokens) {
        expect(body, `${fnName} uses ${token}`).toContain(token);
      }
    }
  });

  it("keeps document library and auth RPC parameter names exact", () => {
    const documentData = readSource("lib/services/document-library-data.ts");
    for (const token of [
      "document_category_create",
      "document_category_update",
      "document_category_set_active",
      "document_type_create",
      "document_type_update",
      "document_type_set_active",
    ]) {
      expect(documentData).toContain(`"${token}"`);
    }
    for (const token of [
      "p_key",
      "p_name_en",
      "p_name_ar",
      "p_category_key",
      "p_description_en",
      "p_description_ar",
      "p_icon",
      "p_is_active",
      "p_actor_admin_id",
    ]) {
      expect(documentData).toContain(`${token}:`);
    }

    const adminAccount = readSource("lib/auth/admin-account.ts");
    for (const token of [
      "admin_record_failed_login",
      "admin_record_successful_login",
      "p_admin_id",
      "p_max_attempts",
      "p_lock_minutes",
    ]) {
      expect(adminAccount).toContain(token);
    }
  });

  it("prevents obsolete frontend service actions and data models from returning", () => {
    const legacySymbols = [
      "updateServiceAction",
      "updateServiceSchema",
      "readServiceUpdateInput",
      "getServiceDetail",
      "ServiceFormState",
      "ServiceFieldErrors",
    ];
    for (const symbol of legacySymbols) {
      for (const file of SOURCE_FILES) {
        expect(
          file.source.includes(symbol),
          `${file.relativePath} references retired symbol ${symbol}`,
        ).toBe(false);
      }
    }
    const serviceData = readSource("lib/services/service-data.ts");
    expect(serviceData).not.toMatch(/\bupdateService\b/);
  });

  it("never allows Visa services to use legacy flat-fee pricing paths", () => {
    const serviceData = readSource("lib/services/service-data.ts");
    const toVisaStart = serviceData.indexOf("function toVisaListItem(");
    const toVisaEnd = serviceData.indexOf("\nfunction toDacListItem(", toVisaStart);
    expect(toVisaStart).toBeGreaterThanOrEqual(0);
    expect(toVisaEnd).toBeGreaterThan(toVisaStart);
    const toVisaListItem = serviceData.slice(toVisaStart, toVisaEnd);
    expect(toVisaListItem).not.toContain("government_fee_usd_cents");
    expect(toVisaListItem).not.toContain("service_fee_usd_cents");
    expect(toVisaListItem).not.toContain("service_price_rules");

    const savePriceRules = functionSource(serviceData, "saveServicePriceRules");
    expect(savePriceRules).toContain('service_type === "visa"');
    expect(savePriceRules).toContain("VISA_PRICING_RPC_MESSAGE");

    const servicesView = readSource(
      "components/admin/services/services-view.tsx",
    );
    expect(servicesView).toContain("VISA_PRICING_LABEL");
    expect(servicesView).not.toContain("service.governmentFeeUsdCents");
    expect(servicesView).not.toContain("service.serviceFeeUsdCents");
    expect(servicesView).not.toContain("service.totalUsdCents");

    const routeCard = readSource(
      "components/admin/routes/route-service-card.tsx",
    );
    expect(routeCard).toContain("VISA_PRICING_LABEL");
    expect(routeCard).not.toContain("service.governmentFeeUsdCents");
    expect(routeCard).not.toContain("service.serviceFeeUsdCents");
    expect(routeCard).not.toContain("service.totalUsdCents");
  });

  it("never allows Visa services to use legacy processing configuration", () => {
    const serviceData = readSource("lib/services/service-data.ts");
    const saveProcessing = functionSource(serviceData, "saveProcessingConfig");
    expect(saveProcessing).toContain('serviceType === "visa"');
    expect(saveProcessing).toContain('"digital_arrival_card"');
    expect(saveProcessing).not.toMatch(/visa_validity_days\s*:/);
    expect(saveProcessing).not.toMatch(/permitted_stay_days\s*:/);
    expect(saveProcessing).not.toMatch(/entry_type\s*:/);
    expect(saveProcessing).not.toContain("visaValidityDays: parsed.data");

    const processingTab = readSource(
      "components/admin/services/workspace/processing-tab.tsx",
    );
    expect(processingTab).not.toContain("visaValidityDays");
    expect(processingTab).not.toContain("permittedStayDays");
    expect(processingTab).not.toContain("entryType");
  });

  it("guards every normalized Visa save RPC against Digital Arrival Card services", () => {
    const serviceData = readSource("lib/services/service-data.ts");
    for (const fnName of [
      "saveVisaProcessingOptions",
      "saveVisaEntryOptions",
      "saveVisaCombinations",
      "saveVisaPriceRules",
    ]) {
      const body = functionSource(serviceData, fnName);
      expect(body, `${fnName} checks the stored service type`).toContain(
        "ensureVisaServiceForConfiguration",
      );
    }
    const guardStart = serviceData.indexOf(
      "async function ensureVisaServiceForConfiguration(",
    );
    const guardEnd = serviceData.indexOf("\nfunction visaGuardFailure(", guardStart);
    expect(guardStart).toBeGreaterThanOrEqual(0);
    expect(guardEnd).toBeGreaterThan(guardStart);
    const guard = serviceData.slice(guardStart, guardEnd);
    expect(guard).toContain('service_type?: string');
    expect(guard).toContain('!== "visa"');
    expect(guard).toContain("VISA_CONFIGURATION_ONLY_MESSAGE");
  });
});
