import "server-only";

import type { AdminRole } from "@/lib/auth/admin-roles";
import type { SupabaseAdminClient } from "@/lib/supabase/admin";

import {
  ENTRY_TYPES,
  type AgePriceRule,
  isEntryType,
  isProcessingTimeUnit,
  validateAgePriceRules,
  validateProcessingTime,
  validateVisaTravelFields,
} from "./pricing-rules";
import { canManageServices } from "./permissions";
import {
  sortDocumentCategories,
  validateRequirementDocumentTypeActivity,
} from "./document-library-rules";
import {
  isTravelerFieldType,
  requirementSnapshotsEqual,
  validateRequirementDraft,
  type ServiceRequirement,
} from "./requirement-rules";
import {
  buildRouteSummaries,
  filterRoutes,
  type RouteListingRecord,
  type RouteServiceRow,
} from "./route-rules";
import {
  createRouteSchema,
  createRouteServiceSchema,
  firstZodMessage,
  generalConfigSchema,
  processingConfigSchema,
  requirementsInputSchema,
  routeIdSchema,
  serviceIdSchema,
  zodFieldErrors,
} from "./schemas";
import {
  buildVisaPricingDisplay,
  type VisaPricingDisplay,
} from "./service-pricing-display";
import {
  computeTotalCents,
  filterServiceRows,
  isServiceType,
  parseUsdToCents,
  SERVICE_TYPE_LABELS,
  type ServiceFilters,
  type ServiceType,
} from "./service-rules";
import type {
  AppliedRequirementVersion,
  DigitalArrivalCardServiceListItem,
  DocumentCategoryOption,
  DocumentTypeOption,
  RouteActiveResult,
  RouteCreateResult,
  RouteServiceCreateResult,
  RouteWorkspaceState,
  RoutesListState,
  ServiceConfigValues,
  ServiceFormOptionsState,
  ServiceGeneralInput,
  ServiceListItem,
  ServiceMutationResult,
  ServiceOption,
  ServicePendingSections,
  ServicePriceRuleInput,
  ServiceProcessingInput,
  ServiceRequirementInput,
  ServiceWorkspaceData,
  ServiceWorkspaceState,
  ServicesListState,
  ServicesSummary,
  VisaConfigurationState,
  VisaPriceRuleInput,
  VisaServiceListItem,
  WorkspaceMutationResult,
} from "./types";
import {
  VISA_PROCESSING_LEVELS,
  combinationKey,
  isVisaProcessingDurationUnit,
  isVisaProcessingLevel,
  validateVisaCombinations,
  validateVisaConfiguration,
  validateVisaEntryOptions,
  validateVisaProcessingOptions,
  visaOperationsEqual,
  visaPriceRulesEqual,
  type VisaCombination,
  type VisaConfiguration,
  type VisaEntryOption,
  type VisaPriceRuleSet,
  type VisaProcessingOption,
} from "./visa-config-rules";

export type ServiceActor = {
  id: string;
  role: AdminRole;
};

type QueryError = { code?: string; message?: string } | null;
type RpcError = { code?: string; message?: string } | null;

type ServiceRow = {
  id: string;
  nationality_id: string;
  destination_country_id: string;
  service_type: string;
  government_fee_usd_cents: number;
  service_fee_usd_cents: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

type WorkspaceServiceRow = ServiceRow & {
  title_en: string;
  title_ar: string | null;
  description_en: string | null;
  description_ar: string | null;
  processing_time_min_days: number | null;
  processing_time_max_days: number | null;
  processing_time_unit: string | null;
  visa_validity_days: number | null;
  permitted_stay_days: number | null;
  entry_type: string | null;
  current_requirement_version_id: string | null;
};

type CountryRow = { id: string; name_en: string };
type OptionRow = { id: string; name_en: string; is_active?: boolean };

type PriceRuleRow = {
  service_id?: string;
  min_age: number;
  max_age: number | null;
  government_fee_usd_cents: number;
  service_fee_usd_cents: number;
};

type PendingConfigRow = {
  service_id: string;
  title_en: string;
  title_ar: string | null;
  description_en: string | null;
  description_ar: string | null;
  processing_time_min_days: number | null;
  processing_time_max_days: number | null;
  processing_time_unit: string | null;
  visa_validity_days: number | null;
  permitted_stay_days: number | null;
  entry_type: string | null;
};

type VisaProcessingOptionRow = {
  service_id: string;
  processing_level: string;
  is_enabled: boolean;
  processing_duration: number | null;
  processing_duration_unit: string | null;
};

type VisaEntryOptionRow = {
  service_id: string;
  entry_type: string;
  is_enabled: boolean;
  validity_days: number | null;
  permitted_stay_days: number | null;
};

type VisaCombinationRow = {
  service_id: string;
  processing_level: string;
  entry_type: string;
  is_enabled: boolean;
};

type VisaPriceRuleRow = {
  service_id: string;
  processing_level: string;
  entry_type: string;
  min_age: number;
  max_age: number | null;
  government_fee_usd_cents: number;
  service_fee_usd_cents: number;
};

type RequirementVersionRow = {
  id: string;
  version_number: number | null;
  status: string;
  applied_at: string | null;
  applied_by: string | null;
};

type RequirementRow = {
  id: string;
  version_id: string;
  requirement_key: string;
  category: string;
  name_en: string;
  name_ar: string | null;
  field_type: string | null;
  document_type_key: string | null;
  sharing_scope: string;
  allowed_formats: string[] | null;
  max_file_size_mb: number | null;
  max_file_count: number | null;
  display_order: number;
};

type ConditionRow = {
  requirement_id: string;
  condition_type: string;
  gender_value: string | null;
  age_value: number | null;
};

type OptionRowDb = {
  requirement_id: string;
  option_key: string;
  label_en: string;
  label_ar: string | null;
  display_order: number;
};

type DocumentTypeRow = {
  key: string;
  name_en: string;
  name_ar: string | null;
  category_key?: string | null;
  is_active?: boolean;
};

type DocumentCategoryRow = {
  key: string;
  name_en: string;
  name_ar: string | null;
  is_active: boolean;
};

const SERVICE_COLUMNS =
  "id, nationality_id, destination_country_id, service_type, government_fee_usd_cents, service_fee_usd_cents, is_active, created_at, updated_at";

// Migration 013 adds route_id to every service row.
type RouteDbRow = {
  id: string;
  nationality_id: string;
  destination_country_id: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

const ROUTE_COLUMNS =
  "id, nationality_id, destination_country_id, is_active, created_at, updated_at";

const WORKSPACE_SERVICE_COLUMNS =
  "id, nationality_id, destination_country_id, service_type, government_fee_usd_cents, service_fee_usd_cents, is_active, created_at, updated_at, title_en, title_ar, description_en, description_ar, processing_time_min_days, processing_time_max_days, processing_time_unit, visa_validity_days, permitted_stay_days, entry_type, current_requirement_version_id";

const PRICE_RULE_COLUMNS =
  "min_age, max_age, government_fee_usd_cents, service_fee_usd_cents";

const VISA_PROCESSING_OPTION_COLUMNS =
  "processing_level, is_enabled, processing_duration, processing_duration_unit";
const VISA_ENTRY_OPTION_COLUMNS =
  "entry_type, is_enabled, validity_days, permitted_stay_days";
const VISA_COMBINATION_COLUMNS =
  "processing_level, entry_type, is_enabled";
const VISA_PRICE_RULE_COLUMNS =
  "processing_level, entry_type, min_age, max_age, government_fee_usd_cents, service_fee_usd_cents";

const UNAVAILABLE_MESSAGE =
  "Services are unavailable right now. Please try again.";
const NOT_FOUND_MESSAGE = "Service not found.";
const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const DUPLICATE_MESSAGE =
  "A service already exists for this nationality, destination, and service type.";
const DUPLICATE_ROUTE_MESSAGE =
  "A route already exists for this nationality and destination.";
const ROUTE_NOT_FOUND_MESSAGE =
  "Route not found. Create the route before creating a service.";
const INACTIVE_ROUTE_MESSAGE =
  "Route is inactive. Activate the route before creating a service.";
const VISA_FEES_MESSAGE =
  "Visa pricing is configured per processing and entry combination; initial flat fees are not allowed for Visa services.";
const VISA_PRICING_RPC_MESSAGE =
  "Visa pricing is configured per processing and entry combination through visa_save_price_rules.";
const VISA_PROCESSING_CONFIG_MESSAGE =
  "Visa processing times, validity, stay, and entry type are configured through Visa processing options, entry options, and combinations.";
const VISA_CONFIGURATION_ONLY_MESSAGE =
  "Visa configuration applies only to Visa services.";
const PAIRED_FEES_MESSAGE = "Both initial fees must be provided together.";
const CHECK_FIELDS_MESSAGE = "Please check the highlighted fields.";
const UNAUTHORIZED_MESSAGE =
  "You do not have permission to manage services.";

// Error codes raised deliberately by the service management functions carry a
// safe, user-facing message. Anything else is logged and replaced with a
// generic message so database internals are never returned to the browser.
const SAFE_RPC_CODES = new Set([
  "22023",
  "23514",
  "23505",
  "23503",
  "P0002",
  "42501",
]);

function logQueryError(operation: string, error: QueryError): void {
  console.error(`[services] ${operation} failed: ${error?.code ?? "unknown"}`);
}

function unavailableSummary(): ServicesSummary {
  return { total: null, active: null, inactive: null };
}

function rpcMessage(
  operation: string,
  error: RpcError,
  fallback: string,
): string {
  if (error && error.code === "42501") return UNAUTHORIZED_MESSAGE;
  if (error && error.code === "P0002") {
    return error.message?.trim() || NOT_FOUND_MESSAGE;
  }
  if (
    error &&
    error.code &&
    SAFE_RPC_CODES.has(error.code) &&
    typeof error.message === "string" &&
    error.message.trim().length > 0
  ) {
    return error.message;
  }
  logQueryError(operation, error);
  return fallback;
}

function readRpcObject(data: unknown): Record<string, unknown> | null {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return data as Record<string, unknown>;
  }
  return null;
}

async function loadReferenceNames(
  client: SupabaseAdminClient,
  rows: readonly Pick<
    ServiceRow,
    "nationality_id" | "destination_country_id"
  >[],
): Promise<{ nationalities: Map<string, string>; countries: Map<string, string> } | null> {
  const nationalityIds = Array.from(
    new Set(rows.map((row) => row.nationality_id)),
  );
  const countryIds = Array.from(
    new Set(rows.map((row) => row.destination_country_id)),
  );

  const [nationalityResult, countryResult] = await Promise.all([
    nationalityIds.length > 0
      ? client
          .from("nationalities")
          .select("id, name_en")
          .in("id", nationalityIds)
      : Promise.resolve({ data: [], error: null }),
    countryIds.length > 0
      ? client.from("countries").select("id, name_en").in("id", countryIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (nationalityResult.error) {
    logQueryError("nationalities lookup", nationalityResult.error);
    return null;
  }
  if (countryResult.error) {
    logQueryError("countries lookup", countryResult.error);
    return null;
  }

  const nationalities = new Map<string, string>();
  for (const row of (nationalityResult.data ?? []) as CountryRow[]) {
    nationalities.set(row.id, row.name_en);
  }
  const countries = new Map<string, string>();
  for (const row of (countryResult.data ?? []) as CountryRow[]) {
    countries.set(row.id, row.name_en);
  }
  return { nationalities, countries };
}

function mapPriceRuleRow(row: PriceRuleRow): AgePriceRule {
  return {
    minAge: row.min_age,
    maxAge: row.max_age,
    governmentFeeUsdCents: row.government_fee_usd_cents,
    serviceFeeUsdCents: row.service_fee_usd_cents,
  };
}

function pickDisplayRule(rules: readonly AgePriceRule[]): AgePriceRule | null {
  if (rules.length === 0) return null;
  return [...rules].sort((left, right) => {
    const leftTotal = left.governmentFeeUsdCents + left.serviceFeeUsdCents;
    const rightTotal = right.governmentFeeUsdCents + right.serviceFeeUsdCents;
    if (leftTotal !== rightTotal) return leftTotal - rightTotal;
    return left.minAge - right.minAge;
  })[0];
}

function serviceBaseFields(
  row: ServiceRow,
  nationalities: Map<string, string>,
  countries: Map<string, string>,
) {
  return {
    id: row.id,
    nationalityId: row.nationality_id,
    nationalityName: nationalities.get(row.nationality_id) ?? "Unknown nationality",
    destinationCountryId: row.destination_country_id,
    destinationCountryName:
      countries.get(row.destination_country_id) ?? "Unknown country",
    isActive: row.is_active,
    updatedAt: row.updated_at,
  };
}

function toVisaListItem(
  row: ServiceRow,
  nationalities: Map<string, string>,
  countries: Map<string, string>,
  pricing: VisaPricingDisplay,
): VisaServiceListItem | null {
  if (row.service_type !== "visa") return null;
  return {
    ...serviceBaseFields(row, nationalities, countries),
    serviceType: "visa",
    pricing,
  };
}

function toDacListItem(
  row: ServiceRow,
  nationalities: Map<string, string>,
  countries: Map<string, string>,
  rules: readonly AgePriceRule[] = [],
): DigitalArrivalCardServiceListItem | null {
  if (row.service_type !== "digital_arrival_card") return null;
  const displayRule = pickDisplayRule(rules);
  const governmentFeeUsdCents =
    displayRule?.governmentFeeUsdCents ?? row.government_fee_usd_cents;
  const serviceFeeUsdCents =
    displayRule?.serviceFeeUsdCents ?? row.service_fee_usd_cents;
  return {
    ...serviceBaseFields(row, nationalities, countries),
    serviceType: "digital_arrival_card",
    pricing: {
      kind: "flat_fee",
      governmentFeeUsdCents,
      serviceFeeUsdCents,
      totalUsdCents: computeTotalCents(
        governmentFeeUsdCents,
        serviceFeeUsdCents,
      ),
    },
  };
}

function groupRowsByServiceId<T extends { service_id: string }>(
  data: unknown,
): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of (data ?? []) as T[]) {
    if (typeof row.service_id !== "string") continue;
    const list = grouped.get(row.service_id) ?? [];
    list.push(row);
    grouped.set(row.service_id, list);
  }
  return grouped;
}

async function loadEffectiveVisaConfigurations(
  client: SupabaseAdminClient,
  serviceIds: readonly string[],
): Promise<Map<string, VisaConfiguration> | null> {
  const configs = new Map<string, VisaConfiguration>();
  if (serviceIds.length === 0) return configs;

  const ids = [...serviceIds];
  const [
    processingResult,
    entryResult,
    combinationResult,
    priceRuleResult,
  ] = await Promise.all([
    client
      .from("visa_processing_options")
      .select(`service_id, ${VISA_PROCESSING_OPTION_COLUMNS}`)
      .in("service_id", ids),
    client
      .from("visa_entry_options")
      .select(`service_id, ${VISA_ENTRY_OPTION_COLUMNS}`)
      .in("service_id", ids),
    client
      .from("visa_combinations")
      .select(`service_id, ${VISA_COMBINATION_COLUMNS}`)
      .in("service_id", ids),
    client
      .from("visa_price_rules")
      .select(`service_id, ${VISA_PRICE_RULE_COLUMNS}`)
      .in("service_id", ids),
  ]);

  for (const [operation, result] of [
    ["visa processing options lookup", processingResult],
    ["visa entry options lookup", entryResult],
    ["visa combinations lookup", combinationResult],
    ["visa price rules lookup", priceRuleResult],
  ] as const) {
    if (result.error) {
      logQueryError(operation, result.error);
      return null;
    }
  }

  const processingByService = groupRowsByServiceId<VisaProcessingOptionRow>(
    processingResult.data,
  );
  const entryByService = groupRowsByServiceId<VisaEntryOptionRow>(
    entryResult.data,
  );
  const combinationsByService = groupRowsByServiceId<VisaCombinationRow>(
    combinationResult.data,
  );
  const priceRulesByService = groupRowsByServiceId<VisaPriceRuleRow>(
    priceRuleResult.data,
  );

  for (const serviceId of serviceIds) {
    const processingOptions = mapVisaProcessingOptionRows(
      processingByService.get(serviceId) ?? [],
    );
    const entryOptions = mapVisaEntryOptionRows(
      entryByService.get(serviceId) ?? [],
    );
    const combinations = mapVisaCombinationRows(
      combinationsByService.get(serviceId) ?? [],
    );
    const priceRules = mapVisaPriceRuleRows(
      priceRulesByService.get(serviceId) ?? [],
    );
    if (!processingOptions || !entryOptions || !combinations || !priceRules) {
      logQueryError("visa pricing display mapping", {
        code: "unexpected_response",
      });
      return null;
    }
    configs.set(
      serviceId,
      buildVisaConfiguration({
        processingOptions,
        entryOptions,
        combinations,
        priceRules,
      }),
    );
  }
  return configs;
}

async function loadVisaPricingDisplays(
  client: SupabaseAdminClient,
  serviceIds: readonly string[],
): Promise<Map<string, VisaPricingDisplay> | null> {
  const configs = await loadEffectiveVisaConfigurations(client, serviceIds);
  if (!configs) return null;
  const displays = new Map<string, VisaPricingDisplay>();
  for (const [serviceId, config] of configs) {
    displays.set(serviceId, buildVisaPricingDisplay(config));
  }
  return displays;
}

async function loadDacDisplayRules(
  client: SupabaseAdminClient,
  serviceIds: readonly string[],
): Promise<Map<string, AgePriceRule[]> | null> {
  const rulesByService = new Map<string, AgePriceRule[]>();
  if (serviceIds.length === 0) return rulesByService;
  const { data, error } = await client
    .from("service_price_rules")
    .select(`service_id, ${PRICE_RULE_COLUMNS}`)
    .in("service_id", [...serviceIds]);
  if (error) {
    logQueryError("service price rules lookup", error);
    return null;
  }
  for (const rule of (data ?? []) as PriceRuleRow[]) {
    if (!rule.service_id) continue;
    const list = rulesByService.get(rule.service_id) ?? [];
    list.push(mapPriceRuleRow(rule));
    rulesByService.set(rule.service_id, list);
  }
  return rulesByService;
}

// Loads the services catalog and summary counts. The full catalog is loaded
// once and filtered in memory; the catalog is small (route + two service
// types per nationality/destination pair) and this keeps search across
// nationality and destination names straightforward.
//
// Visa rows never read the legacy flat fee columns or service_price_rules:
// their display summarizes the normalized per-combination age pricing.
// Digital Arrival Card rows keep the existing display from the age price
// rules when present (lowest-priced age band), falling back to the legacy flat
// fee columns for rows without rules.
export async function loadServicesList(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  filters: ServiceFilters,
): Promise<ServicesListState> {
  if (!canManageServices(admin.role)) return { status: "forbidden" };
  if (!client) {
    return { status: "unavailable", summary: unavailableSummary() };
  }

  const { data, error } = await client
    .from("services")
    .select(SERVICE_COLUMNS)
    .order("updated_at", { ascending: false });

  if (error) {
    logQueryError("services list", error);
    return { status: "unavailable", summary: unavailableSummary() };
  }

  const rows = (data ?? []) as ServiceRow[];
  for (const row of rows) {
    if (!isServiceType(row.service_type)) {
      console.error("[services] unexpected service_type value in catalog");
      return { status: "unavailable", summary: unavailableSummary() };
    }
  }

  const names = await loadReferenceNames(client, rows);
  if (!names) {
    return { status: "unavailable", summary: unavailableSummary() };
  }

  const dacRows = rows.filter(
    (row) => row.service_type === "digital_arrival_card",
  );
  const visaRows = rows.filter((row) => row.service_type === "visa");
  const [rulesByService, visaPricingByService] = await Promise.all([
    loadDacDisplayRules(
      client,
      dacRows.map((row) => row.id),
    ),
    loadVisaPricingDisplays(
      client,
      visaRows.map((row) => row.id),
    ),
  ]);
  if (!rulesByService || !visaPricingByService) {
    return { status: "unavailable", summary: unavailableSummary() };
  }

  const items: ServiceListItem[] = [];
  for (const row of rows) {
    if (row.service_type === "visa") {
      const pricing = visaPricingByService.get(row.id);
      const item = pricing
        ? toVisaListItem(row, names.nationalities, names.countries, pricing)
        : null;
      if (!item) {
        console.error("[services] unexpected service_type value in catalog");
        return { status: "unavailable", summary: unavailableSummary() };
      }
      items.push(item);
    } else {
      const item = toDacListItem(
        row,
        names.nationalities,
        names.countries,
        rulesByService.get(row.id) ?? [],
      );
      if (!item) {
        console.error("[services] unexpected service_type value in catalog");
        return { status: "unavailable", summary: unavailableSummary() };
      }
      items.push(item);
    }
  }

  const active = items.filter((item) => item.isActive).length;
  const summary: ServicesSummary = {
    total: items.length,
    active,
    inactive: items.length - active,
  };

  return {
    status: "ready",
    summary,
    services: filterServiceRows(items, filters),
  };
}

export async function loadServiceFormOptions(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
): Promise<ServiceFormOptionsState> {
  if (!canManageServices(admin.role)) return { status: "forbidden" };
  if (!client) return { status: "unavailable" };

  const [nationalityResult, countryResult] = await Promise.all([
    client
      .from("nationalities")
      .select("id, name_en")
      .eq("is_active", true)
      .order("name_en", { ascending: true }),
    client
      .from("countries")
      .select("id, name_en")
      .eq("is_active", true)
      .order("name_en", { ascending: true }),
  ]);

  if (nationalityResult.error) {
    logQueryError("nationalities options", nationalityResult.error);
    return { status: "unavailable" };
  }
  if (countryResult.error) {
    logQueryError("countries options", countryResult.error);
    return { status: "unavailable" };
  }

  const nationalities: ServiceOption[] = (
    (nationalityResult.data ?? []) as OptionRow[]
  ).map((row) => ({ id: row.id, name: row.name_en }));
  const countries: ServiceOption[] = (
    (countryResult.data ?? []) as OptionRow[]
  ).map((row) => ({ id: row.id, name: row.name_en }));

  return { status: "ready", nationalities, countries };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

type RouteServiceDbRow = {
  id: string;
  route_id: string;
  nationality_id: string;
  destination_country_id: string;
  service_type: string;
  title_en: string;
  is_active: boolean;
  updated_at: string;
};

const ROUTE_SERVICE_COLUMNS =
  "id, route_id, nationality_id, destination_country_id, service_type, title_en, is_active, updated_at";

function toRouteServiceRow(
  row: RouteServiceDbRow,
  nationalityName: string,
  destinationCountryName: string,
  pricing: VisaPricingDisplay | null = null,
): RouteServiceRow | null {
  if (!isServiceType(row.service_type)) return null;
  return {
    id: row.id,
    routeId: row.route_id,
    nationalityId: row.nationality_id,
    nationalityName,
    destinationCountryId: row.destination_country_id,
    destinationCountryName,
    serviceType: row.service_type,
    titleEn: row.title_en,
    isActive: row.is_active,
    updatedAt: row.updated_at,
    pricing: row.service_type === "visa" ? pricing : null,
  };
}

async function loadActiveReferenceOptions(
  client: SupabaseAdminClient,
): Promise<{
  nationalities: ServiceOption[];
  countries: ServiceOption[];
} | null> {
  const [nationalityResult, countryResult] = await Promise.all([
    client
      .from("nationalities")
      .select("id, name_en")
      .eq("is_active", true)
      .order("name_en", { ascending: true }),
    client
      .from("countries")
      .select("id, name_en")
      .eq("is_active", true)
      .order("name_en", { ascending: true }),
  ]);

  if (nationalityResult.error) {
    logQueryError("nationalities options", nationalityResult.error);
    return null;
  }
  if (countryResult.error) {
    logQueryError("countries options", countryResult.error);
    return null;
  }

  return {
    nationalities: ((nationalityResult.data ?? []) as OptionRow[]).map(
      (row) => ({ id: row.id, name: row.name_en }),
    ),
    countries: ((countryResult.data ?? []) as OptionRow[]).map((row) => ({
      id: row.id,
      name: row.name_en,
    })),
  };
}

// Loads every stored route, including routes with zero services and inactive
// routes. Services are fetched separately by route_id and attached to their
// own route only.
export async function loadRoutesList(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  filters: Parameters<typeof filterRoutes>[1],
): Promise<RoutesListState> {
  if (!canManageServices(admin.role)) return { status: "forbidden" };
  if (!client) return { status: "unavailable" };

  const { data, error } = await client
    .from("routes")
    .select(ROUTE_COLUMNS)
    .order("updated_at", { ascending: false });

  if (error) {
    logQueryError("routes list", error);
    return { status: "unavailable" };
  }

  const routeRows = (data ?? []) as RouteDbRow[];
  const [names, options] = await Promise.all([
    loadReferenceNames(client, routeRows),
    loadActiveReferenceOptions(client),
  ]);
  if (!names || !options) return { status: "unavailable" };

  let serviceRows: RouteServiceDbRow[] = [];
  if (routeRows.length > 0) {
    const servicesResult = await client
      .from("services")
      .select(ROUTE_SERVICE_COLUMNS)
      .in(
        "route_id",
        routeRows.map((row) => row.id),
      );
    if (servicesResult.error) {
      logQueryError("routes list services", servicesResult.error);
      return { status: "unavailable" };
    }
    serviceRows = (servicesResult.data ?? []) as RouteServiceDbRow[];
  }

  const visaPricing = await loadVisaPricingDisplays(
    client,
    serviceRows
      .filter((row) => row.service_type === "visa")
      .map((row) => row.id),
  );
  if (!visaPricing) return { status: "unavailable" };

  const serviceRowsMapped: RouteServiceRow[] = [];
  for (const row of serviceRows) {
    const pricing =
      row.service_type === "visa" ? (visaPricing.get(row.id) ?? null) : null;
    if (row.service_type === "visa" && !pricing) {
      logQueryError("visa pricing display lookup", {
        code: "unexpected_response",
      });
      return { status: "unavailable" };
    }
    const mapped = toRouteServiceRow(
      row,
      names.nationalities.get(row.nationality_id) ?? "Unknown nationality",
      names.countries.get(row.destination_country_id) ?? "Unknown country",
      pricing,
    );
    if (!mapped) {
      console.error("[services] unexpected service_type value in routes list");
      return { status: "unavailable" };
    }
    serviceRowsMapped.push(mapped);
  }

  const routeRecords: RouteListingRecord[] = routeRows.map((row) => ({
    id: row.id,
    nationalityId: row.nationality_id,
    nationalityName:
      names.nationalities.get(row.nationality_id) ?? "Unknown nationality",
    destinationCountryId: row.destination_country_id,
    destinationCountryName:
      names.countries.get(row.destination_country_id) ?? "Unknown country",
    isActive: row.is_active,
    updatedAt: row.updated_at,
  }));

  const routes = filterRoutes(
    buildRouteSummaries(routeRecords, serviceRowsMapped),
    filters,
  );
  return {
    status: "ready",
    routes,
    nationalities: options.nationalities,
    countries: options.countries,
  };
}

// Loads the stored route identified by its nationality + destination pair and
// then loads its services by route_id.
export async function loadRouteWorkspace(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  nationalityId: string,
  destinationCountryId: string,
): Promise<RouteWorkspaceState> {
  if (!canManageServices(admin.role)) return { status: "forbidden" };
  if (!client) return { status: "unavailable" };
  if (
    !serviceIdSchema.safeParse({ serviceId: nationalityId }).success ||
    !serviceIdSchema.safeParse({ serviceId: destinationCountryId }).success
  ) {
    return { status: "not_found" };
  }

  const routeResult = await client
    .from("routes")
    .select(ROUTE_COLUMNS)
    .eq("nationality_id", nationalityId)
    .eq("destination_country_id", destinationCountryId)
    .maybeSingle();

  if (routeResult.error) {
    logQueryError("route lookup", routeResult.error);
    return { status: "unavailable" };
  }
  if (!routeResult.data) return { status: "not_found" };
  const route = routeResult.data as RouteDbRow;

  const [nationalityResult, countryResult, servicesResult] = await Promise.all([
    client
      .from("nationalities")
      .select("id, name_en")
      .eq("id", route.nationality_id)
      .maybeSingle(),
    client
      .from("countries")
      .select("id, name_en")
      .eq("id", route.destination_country_id)
      .maybeSingle(),
    client
      .from("services")
      .select(ROUTE_SERVICE_COLUMNS)
      .eq("route_id", route.id),
  ]);

  if (nationalityResult.error) {
    logQueryError("route nationality lookup", nationalityResult.error);
    return { status: "unavailable" };
  }
  if (countryResult.error) {
    logQueryError("route country lookup", countryResult.error);
    return { status: "unavailable" };
  }
  if (servicesResult.error) {
    logQueryError("route services lookup", servicesResult.error);
    return { status: "unavailable" };
  }
  if (!nationalityResult.data || !countryResult.data) {
    return { status: "not_found" };
  }

  const nationality = nationalityResult.data as CountryRow;
  const country = countryResult.data as CountryRow;
  const routeServiceRows = (servicesResult.data ?? []) as RouteServiceDbRow[];
  const visaPricing = await loadVisaPricingDisplays(
    client,
    routeServiceRows
      .filter((row) => row.service_type === "visa")
      .map((row) => row.id),
  );
  if (!visaPricing) return { status: "unavailable" };
  let visa: RouteServiceRow | null = null;
  let digitalArrivalCard: RouteServiceRow | null = null;
  for (const row of routeServiceRows) {
    const pricing =
      row.service_type === "visa" ? (visaPricing.get(row.id) ?? null) : null;
    if (row.service_type === "visa" && !pricing) {
      logQueryError("visa pricing display lookup", {
        code: "unexpected_response",
      });
      return { status: "unavailable" };
    }
    const mapped = toRouteServiceRow(
      row,
      nationality.name_en,
      country.name_en,
      pricing,
    );
    if (!mapped) return { status: "unavailable" };
    if (mapped.serviceType === "visa") visa = mapped;
    else digitalArrivalCard = mapped;
  }

  return {
    status: "ready",
    routeId: route.id,
    routeIsActive: route.is_active,
    nationalityId: route.nationality_id,
    nationalityName: nationality.name_en,
    destinationCountryId: route.destination_country_id,
    destinationCountryName: country.name_en,
    visa,
    digitalArrivalCard,
  };
}

// ---------------------------------------------------------------------------
// Service workspace loaders
// ---------------------------------------------------------------------------

function configFromRow(row: {
  title_en: string;
  title_ar: string | null;
  description_en: string | null;
  description_ar: string | null;
  processing_time_min_days: number | null;
  processing_time_max_days: number | null;
  processing_time_unit: string | null;
  visa_validity_days: number | null;
  permitted_stay_days: number | null;
  entry_type: string | null;
}): ServiceConfigValues {
  return {
    titleEn: row.title_en,
    titleAr: row.title_ar,
    descriptionEn: row.description_en,
    descriptionAr: row.description_ar,
    processingTimeMinDays: row.processing_time_min_days,
    processingTimeMaxDays: row.processing_time_max_days,
    processingTimeUnit: isProcessingTimeUnit(row.processing_time_unit)
      ? row.processing_time_unit
      : null,
    visaValidityDays: row.visa_validity_days,
    permittedStayDays: row.permitted_stay_days,
    entryType: isEntryType(row.entry_type) ? row.entry_type : null,
  };
}

function generalDiffers(
  left: ServiceConfigValues,
  right: ServiceConfigValues,
): boolean {
  return (
    left.titleEn !== right.titleEn ||
    (left.titleAr ?? null) !== (right.titleAr ?? null) ||
    (left.descriptionEn ?? null) !== (right.descriptionEn ?? null) ||
    (left.descriptionAr ?? null) !== (right.descriptionAr ?? null)
  );
}

function processingDiffers(
  left: ServiceConfigValues,
  right: ServiceConfigValues,
): boolean {
  return (
    left.processingTimeMinDays !== right.processingTimeMinDays ||
    left.processingTimeMaxDays !== right.processingTimeMaxDays ||
    left.processingTimeUnit !== right.processingTimeUnit ||
    left.visaValidityDays !== right.visaValidityDays ||
    left.permittedStayDays !== right.permittedStayDays ||
    left.entryType !== right.entryType
  );
}

function priceRulesEqual(
  left: readonly AgePriceRule[],
  right: readonly AgePriceRule[],
): boolean {
  if (left.length !== right.length) return false;
  const normalize = (rules: readonly AgePriceRule[]) =>
    [...rules]
      .sort((a, b) => a.minAge - b.minAge)
      .map((rule) => ({
        minAge: rule.minAge,
        maxAge: rule.maxAge,
        governmentFeeUsdCents: rule.governmentFeeUsdCents,
        serviceFeeUsdCents: rule.serviceFeeUsdCents,
      }));
  return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

function visaProcessingLevelOrder(level: string): number {
  const index = (VISA_PROCESSING_LEVELS as readonly string[]).indexOf(level);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

function visaEntryTypeOrder(entryType: string): number {
  const index = (ENTRY_TYPES as readonly string[]).indexOf(entryType);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

function mapVisaProcessingOptionRows(
  rows: readonly VisaProcessingOptionRow[],
): VisaProcessingOption[] | null {
  const options: VisaProcessingOption[] = [];
  for (const row of rows) {
    if (!isVisaProcessingLevel(row.processing_level)) return null;
    const unit = row.processing_duration_unit;
    if (unit !== null && !isVisaProcessingDurationUnit(unit)) return null;
    options.push({
      processingLevel: row.processing_level,
      isEnabled: row.is_enabled === true,
      processingDuration: row.processing_duration,
      processingDurationUnit: unit,
    });
  }
  return options;
}

function mapVisaEntryOptionRows(
  rows: readonly VisaEntryOptionRow[],
): VisaEntryOption[] | null {
  const options: VisaEntryOption[] = [];
  for (const row of rows) {
    if (!isEntryType(row.entry_type)) return null;
    options.push({
      entryType: row.entry_type,
      isEnabled: row.is_enabled === true,
      validityDays: row.validity_days,
      permittedStayDays: row.permitted_stay_days,
    });
  }
  return options;
}

function mapVisaCombinationRows(
  rows: readonly VisaCombinationRow[],
): VisaCombination[] | null {
  const combinations: VisaCombination[] = [];
  for (const row of rows) {
    if (
      !isVisaProcessingLevel(row.processing_level) ||
      !isEntryType(row.entry_type)
    ) {
      return null;
    }
    combinations.push({
      processingLevel: row.processing_level,
      entryType: row.entry_type,
      isEnabled: row.is_enabled === true,
    });
  }
  return combinations;
}

function mapVisaPriceRuleRows(
  rows: readonly VisaPriceRuleRow[],
): VisaPriceRuleSet[] | null {
  const groups = new Map<
    string,
    {
      processingLevel: VisaPriceRuleSet["processingLevel"];
      entryType: VisaPriceRuleSet["entryType"];
      rules: AgePriceRule[];
    }
  >();
  for (const row of rows) {
    if (
      !isVisaProcessingLevel(row.processing_level) ||
      !isEntryType(row.entry_type)
    ) {
      return null;
    }
    const key = combinationKey(row.processing_level, row.entry_type);
    let group = groups.get(key);
    if (!group) {
      group = {
        processingLevel: row.processing_level,
        entryType: row.entry_type,
        rules: [],
      };
      groups.set(key, group);
    }
    group.rules.push({
      minAge: row.min_age,
      maxAge: row.max_age,
      governmentFeeUsdCents: row.government_fee_usd_cents,
      serviceFeeUsdCents: row.service_fee_usd_cents,
    });
  }
  return [...groups.values()].map((group) => ({
    ...group,
    rules: [...group.rules].sort((left, right) => left.minAge - right.minAge),
  }));
}

function buildVisaConfiguration(input: {
  processingOptions: readonly VisaProcessingOption[];
  entryOptions: readonly VisaEntryOption[];
  combinations: readonly VisaCombination[];
  priceRules: readonly VisaPriceRuleSet[];
}): VisaConfiguration {
  return {
    processingOptions: [...input.processingOptions].sort(
      (left, right) =>
        visaProcessingLevelOrder(left.processingLevel) -
        visaProcessingLevelOrder(right.processingLevel),
    ),
    entryOptions: [...input.entryOptions].sort(
      (left, right) =>
        visaEntryTypeOrder(left.entryType) - visaEntryTypeOrder(right.entryType),
    ),
    combinations: [...input.combinations].sort(
      (left, right) =>
        visaProcessingLevelOrder(left.processingLevel) -
          visaProcessingLevelOrder(right.processingLevel) ||
        visaEntryTypeOrder(left.entryType) - visaEntryTypeOrder(right.entryType),
    ),
    priceRules: [...input.priceRules].sort(
      (left, right) =>
        visaProcessingLevelOrder(left.processingLevel) -
          visaProcessingLevelOrder(right.processingLevel) ||
        visaEntryTypeOrder(left.entryType) - visaEntryTypeOrder(right.entryType),
    ),
  };
}

function dacConfigReadyForApply(
  config: ServiceConfigValues,
  priceRules: readonly AgePriceRule[],
): boolean {
  if (config.titleEn.trim().length === 0) return false;
  const processing = validateProcessingTime({
    minDays: config.processingTimeMinDays,
    maxDays: config.processingTimeMaxDays,
    unit: config.processingTimeUnit,
  });
  if (!processing.ok) return false;
  const travel = validateVisaTravelFields("digital_arrival_card", {
    visaValidityDays: config.visaValidityDays,
    permittedStayDays: config.permittedStayDays,
    entryType: config.entryType,
  });
  if (!travel.ok) return false;
  return validateAgePriceRules(priceRules).ok;
}

function mapRequirements(
  requirementRows: readonly RequirementRow[],
  conditionRows: readonly ConditionRow[],
  optionRows: readonly OptionRowDb[],
): ServiceRequirement[] {
  const conditionsByRequirement = new Map<string, ServiceRequirement["conditions"]>();
  for (const row of conditionRows) {
    const list = conditionsByRequirement.get(row.requirement_id) ?? [];
    if (row.condition_type === "gender") {
      if (row.gender_value === "male" || row.gender_value === "female") {
        list.push({ type: "gender", gender: row.gender_value });
      }
    } else if (row.condition_type === "min_age" || row.condition_type === "max_age") {
      if (typeof row.age_value === "number" && row.age_value >= 0) {
        list.push({ type: row.condition_type, age: row.age_value });
      }
    }
    conditionsByRequirement.set(row.requirement_id, list);
  }

  const optionsByRequirement = new Map<string, ServiceRequirement["options"]>();
  for (const row of optionRows) {
    const list = optionsByRequirement.get(row.requirement_id) ?? [];
    list.push({
      key: row.option_key,
      labelEn: row.label_en,
      labelAr: row.label_ar,
      displayOrder: row.display_order,
    });
    optionsByRequirement.set(row.requirement_id, list);
  }

  return [...requirementRows]
    .sort(
      (a, b) =>
        a.display_order - b.display_order ||
        a.requirement_key.localeCompare(b.requirement_key),
    )
    .map((row) => {
      const conditions = conditionsByRequirement.get(row.id) ?? [];
      conditions.sort((a, b) => a.type.localeCompare(b.type));
      const options = optionsByRequirement.get(row.id) ?? [];
      options.sort(
        (a, b) =>
          (a.displayOrder ?? 0) - (b.displayOrder ?? 0) ||
          a.key.localeCompare(b.key),
      );
      return {
        key: row.requirement_key,
        category: row.category === "document" ? "document" : "traveler_information",
        nameEn: row.name_en,
        nameAr: row.name_ar,
        fieldType: isTravelerFieldType(row.field_type) ? row.field_type : null,
        documentTypeKey: row.document_type_key,
        sharingScope: row.sharing_scope === "shared" ? "shared" : "service_specific",
        allowedFormats: Array.isArray(row.allowed_formats)
          ? row.allowed_formats
          : [],
        maxFileSizeMb: row.max_file_size_mb,
        maxFileCount: row.max_file_count,
        displayOrder: row.display_order,
        conditions,
        options,
      };
    });
}

async function loadVersionRequirements(
  client: SupabaseAdminClient,
  versionId: string,
): Promise<ServiceRequirement[] | null> {
  const { data: requirementData, error: requirementError } = await client
    .from("service_requirements")
    .select(
      "id, version_id, requirement_key, category, name_en, name_ar, field_type, document_type_key, sharing_scope, allowed_formats, max_file_size_mb, max_file_count, display_order",
    )
    .eq("version_id", versionId);

  if (requirementError) {
    logQueryError("service requirements lookup", requirementError);
    return null;
  }
  const requirementRows = (requirementData ?? []) as RequirementRow[];
  if (requirementRows.length === 0) return [];

  const requirementIds = requirementRows.map((row) => row.id);
  const [conditionResult, optionResult] = await Promise.all([
    client
      .from("requirement_conditions")
      .select("requirement_id, condition_type, gender_value, age_value")
      .in("requirement_id", requirementIds),
    client
      .from("requirement_options")
      .select("requirement_id, option_key, label_en, label_ar, display_order")
      .in("requirement_id", requirementIds),
  ]);

  if (conditionResult.error) {
    logQueryError("requirement conditions lookup", conditionResult.error);
    return null;
  }
  if (optionResult.error) {
    logQueryError("requirement options lookup", optionResult.error);
    return null;
  }

  return mapRequirements(
    requirementRows,
    (conditionResult.data ?? []) as ConditionRow[],
    (optionResult.data ?? []) as OptionRowDb[],
  );
}

export async function loadServiceWorkspace(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
): Promise<ServiceWorkspaceState> {
  if (!canManageServices(admin.role)) return { status: "forbidden" };
  if (!client) return { status: "unavailable" };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { status: "not_found" };
  }

  const { data: serviceData, error: serviceError } = await client
    .from("services")
    .select(WORKSPACE_SERVICE_COLUMNS)
    .eq("id", serviceId)
    .maybeSingle();

  if (serviceError) {
    logQueryError("service workspace lookup", serviceError);
    return { status: "unavailable" };
  }
  if (!serviceData) return { status: "not_found" };
  const serviceRow = serviceData as WorkspaceServiceRow;
  if (!isServiceType(serviceRow.service_type)) return { status: "unavailable" };

  const [
    names,
    pendingConfigResult,
    draftVersionResult,
    documentTypesResult,
    documentCategoriesResult,
  ] = await Promise.all([
    loadReferenceNames(client, [serviceRow]),
    client
      .from("service_pending_configs")
      .select(
        "service_id, title_en, title_ar, description_en, description_ar, processing_time_min_days, processing_time_max_days, processing_time_unit, visa_validity_days, permitted_stay_days, entry_type",
      )
      .eq("service_id", serviceId)
      .maybeSingle(),
    client
      .from("service_requirement_versions")
      .select("id, version_number, status, applied_at, applied_by")
      .eq("service_id", serviceId)
      .eq("status", "draft")
      .maybeSingle(),
    client
      .from("requirement_document_types")
      .select("key, name_en, name_ar, category_key, is_active")
      .order("name_en", { ascending: true }),
    client
      .from("document_categories")
      .select("key, name_en, name_ar, is_active")
      .order("key", { ascending: true }),
  ]);

  if (!names) return { status: "unavailable" };
  if (pendingConfigResult.error) {
    logQueryError("pending config lookup", pendingConfigResult.error);
    return { status: "unavailable" };
  }
  if (draftVersionResult.error) {
    logQueryError("draft requirement version lookup", draftVersionResult.error);
    return { status: "unavailable" };
  }
  if (documentTypesResult.error) {
    logQueryError("document types lookup", documentTypesResult.error);
    return { status: "unavailable" };
  }
  if (documentCategoriesResult.error) {
    logQueryError(
      "document categories lookup",
      documentCategoriesResult.error,
    );
    return { status: "unavailable" };
  }

  const isVisa = serviceRow.service_type === "visa";
  let effectivePriceRules: AgePriceRule[] = [];
  let pendingPriceRules: AgePriceRule[] | null = null;
  let visaConfig: VisaConfigurationState | null = null;
  let branchPendingExists = false;
  let visaApplyConfigurationReady = false;

  if (isVisa) {
    // Visa configuration is normalized: effective rows are live, pending rows
    // are the seeded candidate for active services. Legacy service_price_rules
    // are never read for Visa services.
    const [
      effectiveProcessingResult,
      pendingProcessingResult,
      effectiveEntryResult,
      pendingEntryResult,
      effectiveCombinationResult,
      pendingCombinationResult,
      effectiveVisaPriceRulesResult,
      pendingVisaPriceRulesResult,
      pendingStateResult,
    ] = await Promise.all([
      client
        .from("visa_processing_options")
        .select(VISA_PROCESSING_OPTION_COLUMNS)
        .eq("service_id", serviceId),
      client
        .from("visa_pending_processing_options")
        .select(VISA_PROCESSING_OPTION_COLUMNS)
        .eq("service_id", serviceId),
      client
        .from("visa_entry_options")
        .select(VISA_ENTRY_OPTION_COLUMNS)
        .eq("service_id", serviceId),
      client
        .from("visa_pending_entry_options")
        .select(VISA_ENTRY_OPTION_COLUMNS)
        .eq("service_id", serviceId),
      client
        .from("visa_combinations")
        .select(VISA_COMBINATION_COLUMNS)
        .eq("service_id", serviceId),
      client
        .from("visa_pending_combinations")
        .select(VISA_COMBINATION_COLUMNS)
        .eq("service_id", serviceId),
      client
        .from("visa_price_rules")
        .select(VISA_PRICE_RULE_COLUMNS)
        .eq("service_id", serviceId)
        .order("min_age", { ascending: true }),
      client
        .from("visa_pending_price_rules")
        .select(VISA_PRICE_RULE_COLUMNS)
        .eq("service_id", serviceId)
        .order("min_age", { ascending: true }),
      client
        .from("visa_pending_config_state")
        .select("service_id")
        .eq("service_id", serviceId)
        .maybeSingle(),
    ]);

    for (const [operation, result] of [
      ["effective visa processing options lookup", effectiveProcessingResult],
      ["pending visa processing options lookup", pendingProcessingResult],
      ["effective visa entry options lookup", effectiveEntryResult],
      ["pending visa entry options lookup", pendingEntryResult],
      ["effective visa combinations lookup", effectiveCombinationResult],
      ["pending visa combinations lookup", pendingCombinationResult],
      ["effective visa price rules lookup", effectiveVisaPriceRulesResult],
      ["pending visa price rules lookup", pendingVisaPriceRulesResult],
      ["visa pending config state lookup", pendingStateResult],
    ] as const) {
      if (result.error) {
        logQueryError(operation, result.error);
        return { status: "unavailable" };
      }
    }

    const effectiveProcessing = mapVisaProcessingOptionRows(
      (effectiveProcessingResult.data ?? []) as VisaProcessingOptionRow[],
    );
    const pendingProcessing = mapVisaProcessingOptionRows(
      (pendingProcessingResult.data ?? []) as VisaProcessingOptionRow[],
    );
    const effectiveEntry = mapVisaEntryOptionRows(
      (effectiveEntryResult.data ?? []) as VisaEntryOptionRow[],
    );
    const pendingEntry = mapVisaEntryOptionRows(
      (pendingEntryResult.data ?? []) as VisaEntryOptionRow[],
    );
    const effectiveCombinations = mapVisaCombinationRows(
      (effectiveCombinationResult.data ?? []) as VisaCombinationRow[],
    );
    const pendingCombinations = mapVisaCombinationRows(
      (pendingCombinationResult.data ?? []) as VisaCombinationRow[],
    );
    const effectiveVisaPriceRules = mapVisaPriceRuleRows(
      (effectiveVisaPriceRulesResult.data ?? []) as VisaPriceRuleRow[],
    );
    const pendingVisaPriceRules = mapVisaPriceRuleRows(
      (pendingVisaPriceRulesResult.data ?? []) as VisaPriceRuleRow[],
    );

    if (
      !effectiveProcessing ||
      !pendingProcessing ||
      !effectiveEntry ||
      !pendingEntry ||
      !effectiveCombinations ||
      !pendingCombinations ||
      !effectiveVisaPriceRules ||
      !pendingVisaPriceRules
    ) {
      logQueryError("visa configuration mapping", {
        code: "unexpected_response",
      });
      return { status: "unavailable" };
    }

    const effectiveVisaConfig = buildVisaConfiguration({
      processingOptions: effectiveProcessing,
      entryOptions: effectiveEntry,
      combinations: effectiveCombinations,
      priceRules: effectiveVisaPriceRules,
    });

    const pendingHasRows =
      pendingProcessing.length > 0 ||
      pendingEntry.length > 0 ||
      pendingCombinations.length > 0 ||
      pendingVisaPriceRules.length > 0;
    const pendingConfigStateExists =
      pendingStateResult.data !== null && pendingStateResult.data !== undefined;
    const pendingVisaConfig =
      pendingConfigStateExists || pendingHasRows
        ? buildVisaConfiguration({
            processingOptions: pendingProcessing,
            entryOptions: pendingEntry,
            combinations: pendingCombinations,
            priceRules: pendingVisaPriceRules,
          })
        : null;

    const effectiveValidation = validateVisaConfiguration(effectiveVisaConfig);
    const pendingValidation = pendingVisaConfig
      ? validateVisaConfiguration(pendingVisaConfig)
      : null;
    const pendingDiffers = pendingVisaConfig
      ? !(
          visaOperationsEqual(effectiveVisaConfig, pendingVisaConfig) &&
          visaPriceRulesEqual(effectiveVisaConfig, pendingVisaConfig)
        )
      : false;

    visaConfig = {
      effective: effectiveVisaConfig,
      pending: pendingVisaConfig,
      pendingConfigStateExists,
      hasPendingChanges: pendingConfigStateExists || pendingHasRows,
      pendingDiffersFromEffective: pendingDiffers,
      effectiveComplete: effectiveValidation.ok,
      effectiveValidationErrors: effectiveValidation.errors,
      pendingComplete: pendingValidation ? pendingValidation.ok : false,
      pendingValidationErrors: pendingValidation
        ? pendingValidation.errors
        : [],
    };
    branchPendingExists = pendingConfigStateExists || pendingHasRows;

    const pendingRowsWithoutState = pendingHasRows && !pendingConfigStateExists;
    const candidateComplete = pendingConfigStateExists
      ? (pendingValidation?.ok ?? false)
      : effectiveValidation.ok;
    visaApplyConfigurationReady = !pendingRowsWithoutState && candidateComplete;
  } else {
    const [effectiveRulesResult, pendingRulesResult] = await Promise.all([
      client
        .from("service_price_rules")
        .select(PRICE_RULE_COLUMNS)
        .eq("service_id", serviceId)
        .order("min_age", { ascending: true }),
      client
        .from("service_pending_price_rules")
        .select(PRICE_RULE_COLUMNS)
        .eq("service_id", serviceId)
        .order("min_age", { ascending: true }),
    ]);

    if (effectiveRulesResult.error) {
      logQueryError(
        "effective price rules lookup",
        effectiveRulesResult.error,
      );
      return { status: "unavailable" };
    }
    if (pendingRulesResult.error) {
      logQueryError("pending price rules lookup", pendingRulesResult.error);
      return { status: "unavailable" };
    }

    effectivePriceRules = (
      (effectiveRulesResult.data ?? []) as PriceRuleRow[]
    ).map(mapPriceRuleRow);
    const pendingPriceRows = (pendingRulesResult.data ?? []) as PriceRuleRow[];
    pendingPriceRules =
      pendingPriceRows.length > 0 ? pendingPriceRows.map(mapPriceRuleRow) : null;
    branchPendingExists = pendingPriceRules !== null;
  }

  const draftVersion = (draftVersionResult.data ?? null) as RequirementVersionRow | null;
  const draftRequirements = draftVersion
    ? await loadVersionRequirements(client, draftVersion.id)
    : [];
  if (draftRequirements === null) return { status: "unavailable" };

  let appliedVersion: AppliedRequirementVersion | null = null;
  if (serviceRow.current_requirement_version_id) {
    const { data: appliedData, error: appliedError } = await client
      .from("service_requirement_versions")
      .select("id, version_number, status, applied_at, applied_by")
      .eq("id", serviceRow.current_requirement_version_id)
      .maybeSingle();
    if (appliedError) {
      logQueryError("applied requirement version lookup", appliedError);
      return { status: "unavailable" };
    }
    if (appliedData) {
      const appliedRow = appliedData as RequirementVersionRow;
      const appliedRequirements = await loadVersionRequirements(
        client,
        appliedRow.id,
      );
      if (appliedRequirements === null) return { status: "unavailable" };
      appliedVersion = {
        id: appliedRow.id,
        versionNumber: appliedRow.version_number ?? 1,
        appliedAt: appliedRow.applied_at ?? "",
        appliedBy: appliedRow.applied_by,
        requirements: appliedRequirements,
      };
    }
  }

  const effectiveConfig = configFromRow(serviceRow);
  const pendingRow = (pendingConfigResult.data ?? null) as PendingConfigRow | null;
  const pendingConfig = pendingRow ? configFromRow(pendingRow) : null;

  const requirementDraftDiffers = appliedVersion
    ? !requirementSnapshotsEqual(draftRequirements, appliedVersion.requirements)
    : draftRequirements.length > 0;

  const pendingSections: ServicePendingSections =
    isVisa && visaConfig
      ? {
          general: pendingConfig
            ? generalDiffers(pendingConfig, effectiveConfig)
            : false,
          processing: visaConfig.pending
            ? !visaOperationsEqual(visaConfig.effective, visaConfig.pending)
            : false,
          pricing: visaConfig.pending
            ? !visaPriceRulesEqual(visaConfig.effective, visaConfig.pending)
            : false,
          requirements: requirementDraftDiffers,
        }
      : {
          general: pendingConfig
            ? generalDiffers(pendingConfig, effectiveConfig)
            : false,
          processing: pendingConfig
            ? processingDiffers(pendingConfig, effectiveConfig)
            : false,
          pricing:
            pendingPriceRules !== null &&
            !priceRulesEqual(pendingPriceRules, effectivePriceRules),
          requirements: requirementDraftDiffers,
        };

  const hasPendingChanges =
    pendingConfig !== null || branchPendingExists || requirementDraftDiffers;

  const pendingRecoveryRequired =
    !serviceRow.is_active &&
    (pendingConfig !== null || branchPendingExists);

  const candidateGeneralConfig = pendingConfig ?? effectiveConfig;
  const candidatePriceRules = pendingPriceRules ?? effectivePriceRules;
  const applyPendingReady =
    serviceRow.is_active &&
    draftVersion !== null &&
    (isVisa
      ? visaApplyConfigurationReady &&
        candidateGeneralConfig.titleEn.trim().length > 0
      : dacConfigReadyForApply(candidateGeneralConfig, candidatePriceRules));

  const documentTypes: DocumentTypeOption[] = (
    (documentTypesResult.data ?? []) as DocumentTypeRow[]
  ).map((row) => ({
    key: row.key,
    nameEn: row.name_en,
    nameAr: row.name_ar,
    categoryKey: row.category_key ?? "other_documents",
    isActive: row.is_active !== false,
  }));

  const documentCategories: DocumentCategoryOption[] = sortDocumentCategories(
    ((documentCategoriesResult.data ?? []) as DocumentCategoryRow[]).map(
      (row) => ({
        key: row.key,
        nameEn: row.name_en,
        nameAr: row.name_ar ?? null,
        isActive: row.is_active === true,
      }),
    ),
  );

  const data: ServiceWorkspaceData = {
    id: serviceRow.id,
    nationalityId: serviceRow.nationality_id,
    nationalityName:
      names.nationalities.get(serviceRow.nationality_id) ?? "Unknown nationality",
    destinationCountryId: serviceRow.destination_country_id,
    destinationCountryName:
      names.countries.get(serviceRow.destination_country_id) ?? "Unknown country",
    serviceType: serviceRow.service_type,
    isActive: serviceRow.is_active,
    createdAt: serviceRow.created_at,
    updatedAt: serviceRow.updated_at,
    effectiveConfig,
    effectivePriceRules,
    pendingConfig,
    pendingPriceRules,
    requirementDraft: draftRequirements,
    appliedRequirementVersion: appliedVersion,
    requirementDraftDiffers,
    documentTypes,
    documentCategories,
    hasPendingChanges,
    pendingSections,
    visaConfig,
    pendingRecoveryRequired,
    applyPendingReady,
  };

  return { status: "ready", service: data };
}

// ---------------------------------------------------------------------------
// Mutations (transactional RPCs with database-side role checks and logging)
// ---------------------------------------------------------------------------

async function loadActiveReferenceName(
  client: SupabaseAdminClient,
  table: "nationalities" | "countries",
  id: string,
): Promise<
  | { ok: true; active: boolean; name: string | null }
  | { ok: false }
> {
  const { data, error } = await client
    .from(table)
    .select("id, name_en, is_active")
    .eq("id", id)
    .maybeSingle();

  if (error) {
    logQueryError(`${table} validation`, error);
    return { ok: false };
  }
  if (!data) return { ok: true, active: false, name: null };
  const row = data as { name_en: string; is_active: boolean };
  return { ok: true, active: row.is_active, name: row.name_en };
}

function defaultTitle(
  serviceType: ServiceType,
  nationalityName: string | null,
  destinationName: string | null,
): string {
  const title = `${SERVICE_TYPE_LABELS[serviceType]} — ${
    nationalityName ?? "Unknown nationality"
  } to ${destinationName ?? "Unknown destination"}`;
  return title.slice(0, 200);
}

export async function createRoute(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  input: {
    nationalityId: string;
    destinationCountryId: string;
  },
): Promise<RouteCreateResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };

  const parsed = createRouteSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: CHECK_FIELDS_MESSAGE,
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }
  const data = parsed.data;

  const [nationality, country] = await Promise.all([
    loadActiveReferenceName(client, "nationalities", data.nationalityId),
    loadActiveReferenceName(client, "countries", data.destinationCountryId),
  ]);
  if (!nationality.ok || !country.ok) {
    return { ok: false, message: UNAVAILABLE_MESSAGE };
  }

  const fieldErrors: Record<string, string> = {};
  if (!nationality.active) {
    fieldErrors.nationalityId = "Select an active nationality.";
  }
  if (!country.active) {
    fieldErrors.destinationCountryId = "Select an active destination country.";
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, message: CHECK_FIELDS_MESSAGE, fieldErrors };
  }

  // Pre-check duplicates for a clear form error; the database unique
  // constraint and route_create remain authoritative.
  const { data: existing, error: existingError } = await client
    .from("routes")
    .select("id")
    .eq("nationality_id", data.nationalityId)
    .eq("destination_country_id", data.destinationCountryId)
    .maybeSingle();
  if (existingError) {
    logQueryError("route duplicate lookup", existingError);
    return { ok: false, message: UNAVAILABLE_MESSAGE };
  }
  if (existing) {
    return { ok: false, message: DUPLICATE_ROUTE_MESSAGE };
  }

  const { data: created, error } = await client.rpc("route_create", {
    p_nationality_id: data.nationalityId,
    p_destination_country_id: data.destinationCountryId,
    p_actor_admin_id: admin.id,
  });

  if (error) {
    if (error.code === "23505") {
      return { ok: false, message: DUPLICATE_ROUTE_MESSAGE };
    }
    const message = rpcMessage("create route", error, GENERIC_MESSAGE);
    if (error.code === "22023") {
      const referencedErrors: Record<string, string> = {};
      if (message.toLowerCase().includes("nationality")) {
        referencedErrors.nationalityId = message;
      }
      if (message.toLowerCase().includes("country")) {
        referencedErrors.destinationCountryId = message;
      }
      if (Object.keys(referencedErrors).length > 0) {
        return {
          ok: false,
          message: CHECK_FIELDS_MESSAGE,
          fieldErrors: referencedErrors,
        };
      }
    }
    return { ok: false, message };
  }

  if (typeof created !== "string" || created.length === 0) {
    logQueryError("create route", { code: "unexpected_response" });
    return { ok: false, message: GENERIC_MESSAGE };
  }

  return {
    ok: true,
    routeId: created,
    nationalityId: data.nationalityId,
    destinationCountryId: data.destinationCountryId,
    message: "Route created.",
  };
}

export async function setRouteActive(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  input: { routeId: string; isActive: boolean },
): Promise<RouteActiveResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };

  const idCheck = routeIdSchema.safeParse({ routeId: input.routeId });
  if (!idCheck.success) {
    return { ok: false, message: "Route not found." };
  }
  const routeId = idCheck.data.routeId;

  const { data, error } = await client.rpc("route_set_active", {
    p_route_id: routeId,
    p_is_active: input.isActive,
    p_actor_admin_id: admin.id,
  });

  if (error) {
    return {
      ok: false,
      message: rpcMessage("route status update", error, GENERIC_MESSAGE),
    };
  }

  const result = readRpcObject(data);
  const message =
    typeof result?.message === "string"
      ? result.message
      : input.isActive
        ? "Route activated."
        : "Route deactivated.";
  return { ok: true, routeId, message };
}

export async function createRouteService(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  input: {
    routeId: string;
    serviceType: string;
    titleEn?: string;
    governmentFee?: string;
    serviceFee?: string;
  },
): Promise<RouteServiceCreateResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };

  const parsed = createRouteServiceSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: CHECK_FIELDS_MESSAGE,
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }
  const data = parsed.data;

  // Optional initial flat pricing applies only to Digital Arrival Card
  // services. Visa pricing is configured per processing/entry combination.
  const rawGovernment = (input.governmentFee ?? "").trim();
  const rawService = (input.serviceFee ?? "").trim();
  const hasGovernment = rawGovernment.length > 0;
  const hasService = rawService.length > 0;
  let governmentCents: number | null = null;
  let serviceCents: number | null = null;

  if (data.serviceType === "visa") {
    if (hasGovernment || hasService) {
      return {
        ok: false,
        message: VISA_FEES_MESSAGE,
        fieldErrors: {
          governmentFee: VISA_FEES_MESSAGE,
          serviceFee: VISA_FEES_MESSAGE,
        },
      };
    }
  } else if (hasGovernment || hasService) {
    if (!hasGovernment || !hasService) {
      const fieldErrors: Record<string, string> = {};
      if (!hasGovernment) fieldErrors.governmentFee = PAIRED_FEES_MESSAGE;
      if (!hasService) fieldErrors.serviceFee = PAIRED_FEES_MESSAGE;
      return {
        ok: false,
        message: PAIRED_FEES_MESSAGE,
        fieldErrors,
      };
    }
    const government = parseUsdToCents(rawGovernment);
    const service = parseUsdToCents(rawService);
    const fieldErrors: Record<string, string> = {};
    if (!government.ok) fieldErrors.governmentFee = government.error;
    if (!service.ok) fieldErrors.serviceFee = service.error;
    if (!government.ok || !service.ok) {
      return {
        ok: false,
        message: CHECK_FIELDS_MESSAGE,
        fieldErrors,
      };
    }
    governmentCents = government.cents;
    serviceCents = service.cents;
  }

  const { data: routeData, error: routeError } = await client
    .from("routes")
    .select("id, nationality_id, destination_country_id, is_active")
    .eq("id", data.routeId)
    .maybeSingle();

  if (routeError) {
    logQueryError("route lookup for service creation", routeError);
    return { ok: false, message: UNAVAILABLE_MESSAGE };
  }
  if (!routeData) {
    return { ok: false, message: ROUTE_NOT_FOUND_MESSAGE };
  }
  const route = routeData as {
    id: string;
    nationality_id: string;
    destination_country_id: string;
    is_active: boolean;
  };
  if (!route.is_active) {
    return { ok: false, message: INACTIVE_ROUTE_MESSAGE };
  }

  // Pre-check duplicate service types for this route; the unique
  // (route_id, service_type) constraint remains authoritative.
  const { data: existingService, error: existingError } = await client
    .from("services")
    .select("id")
    .eq("route_id", route.id)
    .eq("service_type", data.serviceType)
    .maybeSingle();
  if (existingError) {
    logQueryError("route service duplicate lookup", existingError);
    return { ok: false, message: UNAVAILABLE_MESSAGE };
  }
  if (existingService) {
    return {
      ok: false,
      message: DUPLICATE_MESSAGE,
      fieldErrors: { serviceType: DUPLICATE_MESSAGE },
    };
  }

  const names = await loadReferenceNames(client, [route]);
  if (!names) return { ok: false, message: UNAVAILABLE_MESSAGE };

  const titleEn =
    data.titleEn.length > 0
      ? data.titleEn
      : defaultTitle(
          data.serviceType,
          names.nationalities.get(route.nationality_id) ?? null,
          names.countries.get(route.destination_country_id) ?? null,
        );

  const rpcArgs: Record<string, unknown> = {
    p_route_id: route.id,
    p_service_type: data.serviceType,
    p_title_en: titleEn,
    p_actor_admin_id: admin.id,
  };
  if (governmentCents !== null && serviceCents !== null) {
    rpcArgs.p_initial_government_fee_usd_cents = governmentCents;
    rpcArgs.p_initial_service_fee_usd_cents = serviceCents;
  }

  const { data: created, error } = await client.rpc("service_create", rpcArgs);

  if (error) {
    if (error.code === "23505") {
      return {
        ok: false,
        message: DUPLICATE_MESSAGE,
        fieldErrors: { serviceType: DUPLICATE_MESSAGE },
      };
    }
    const message = rpcMessage("create route service", error, GENERIC_MESSAGE);
    if (error.code === "23514") {
      if (
        message.includes("Visa pricing") ||
        message.includes("initial fees") ||
        message.includes("USD amount")
      ) {
        return {
          ok: false,
          message:
            message.includes("USD amount") ? CHECK_FIELDS_MESSAGE : message,
          fieldErrors: {
            governmentFee: message,
            serviceFee: message,
          },
        };
      }
      return { ok: false, message };
    }
    if (error.code === "22023") {
      const fieldErrors: Record<string, string> = {};
      if (message.toLowerCase().includes("title")) {
        fieldErrors.titleEn = message;
      } else if (message.toLowerCase().includes("service type")) {
        fieldErrors.serviceType = message;
      } else if (message.toLowerCase().includes("route")) {
        fieldErrors.routeId = message;
      }
      if (Object.keys(fieldErrors).length > 0) {
        return { ok: false, message: CHECK_FIELDS_MESSAGE, fieldErrors };
      }
      return { ok: false, message };
    }
    return { ok: false, message };
  }

  if (typeof created !== "string" || created.length === 0) {
    logQueryError("create route service", { code: "unexpected_response" });
    return { ok: false, message: GENERIC_MESSAGE };
  }

  return {
    ok: true,
    serviceId: created,
    message: "Service created. It is inactive until you activate it.",
  };
}

export async function setServiceActive(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  input: { serviceId: string; isActive: boolean },
): Promise<ServiceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };

  const idCheck = serviceIdSchema.safeParse({ serviceId: input.serviceId });
  if (!idCheck.success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }
  const serviceId = idCheck.data.serviceId;

  const { data, error } = await client.rpc("service_set_active", {
    p_service_id: serviceId,
    p_is_active: input.isActive,
    p_actor_admin_id: admin.id,
  });

  if (error) {
    return {
      ok: false,
      message: rpcMessage("service status update", error, GENERIC_MESSAGE),
    };
  }

  const result = readRpcObject(data);
  const message =
    typeof result?.message === "string"
      ? result.message
      : input.isActive
        ? "Service activated."
        : "Service deactivated.";
  return { ok: true, serviceId, message };
}

function buildConfigPatch(
  patch: Record<string, unknown>,
): Record<string, unknown> {
  return patch;
}

export async function saveGeneralConfig(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
  input: ServiceGeneralInput,
): Promise<WorkspaceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }
  const parsed = generalConfigSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: firstZodMessage(parsed.error, CHECK_FIELDS_MESSAGE),
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }

  const { data, error } = await client.rpc("service_save_config", {
    p_service_id: serviceId,
    p_patch: buildConfigPatch({
      title_en: parsed.data.titleEn,
      title_ar: parsed.data.titleAr,
      description_en: parsed.data.descriptionEn,
      description_ar: parsed.data.descriptionAr,
    }),
    p_actor_admin_id: admin.id,
  });

  if (error) {
    const message = rpcMessage("save general config", error, GENERIC_MESSAGE);
    if (error.code === "22023" && message.toLowerCase().includes("title")) {
      return {
        ok: false,
        message,
        fieldErrors: { titleEn: message },
      };
    }
    return { ok: false, message };
  }

  const result = readRpcObject(data);
  const mode = result?.mode === "pending" ? "pending" : "effective";
  return {
    ok: true,
    mode,
    message:
      mode === "pending"
        ? "Saved as pending changes."
        : "General information saved.",
  };
}

export async function saveProcessingConfig(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
  serviceType: ServiceType,
  input: ServiceProcessingInput,
): Promise<WorkspaceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }

  // Legacy DAC processing configuration. Migration 013 rejects Visa
  // processing/travel fields on service_save_config, so Visa services must
  // never reach this RPC through this path.
  if (serviceType === "visa") {
    return {
      ok: false,
      message: VISA_PROCESSING_CONFIG_MESSAGE,
      fieldErrors: { processing: VISA_PROCESSING_CONFIG_MESSAGE },
    };
  }

  const parsed = processingConfigSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: firstZodMessage(parsed.error, CHECK_FIELDS_MESSAGE),
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }

  if (
    parsed.data.visaValidityDays !== null ||
    parsed.data.permittedStayDays !== null ||
    parsed.data.entryType !== ""
  ) {
    return {
      ok: false,
      message:
        "Visa-specific travel fields are not allowed for Digital Arrival Card services.",
      fieldErrors: {
        visaValidityDays:
          "Visa-specific travel fields are not allowed for Digital Arrival Card services.",
      },
    };
  }

  const serviceResult = await client
    .from("services")
    .select("id, service_type")
    .eq("id", serviceId)
    .maybeSingle();
  if (serviceResult.error) {
    logQueryError("processing config service lookup", serviceResult.error);
    return { ok: false, message: UNAVAILABLE_MESSAGE };
  }
  if (!serviceResult.data) return { ok: false, message: NOT_FOUND_MESSAGE };
  if (
    (serviceResult.data as { service_type?: string }).service_type !==
    "digital_arrival_card"
  ) {
    return {
      ok: false,
      message: VISA_PROCESSING_CONFIG_MESSAGE,
      fieldErrors: { processing: VISA_PROCESSING_CONFIG_MESSAGE },
    };
  }

  const { data, error } = await client.rpc("service_save_config", {
    p_service_id: serviceId,
    p_patch: buildConfigPatch({
      processing_time_min_days: parsed.data.processingTimeMinDays,
      processing_time_max_days: parsed.data.processingTimeMaxDays,
      processing_time_unit: parsed.data.processingTimeUnit,
    }),
    p_actor_admin_id: admin.id,
  });

  if (error) {
    const message = rpcMessage("save processing config", error, GENERIC_MESSAGE);
    if (error.code === "23514") {
      return {
        ok: false,
        message,
        fieldErrors: { processing: message },
      };
    }
    return { ok: false, message };
  }

  const result = readRpcObject(data);
  const mode = result?.mode === "pending" ? "pending" : "effective";
  return {
    ok: true,
    mode,
    message:
      mode === "pending"
        ? "Saved as pending changes."
        : "Processing and travel details saved.",
  };
}

type ConvertedPriceRules =
  | { ok: true; rules: AgePriceRule[] }
  | { ok: false; message: string; fieldErrors: Record<string, string> };

function convertPriceRuleInputs(
  rules: readonly ServicePriceRuleInput[],
): ConvertedPriceRules {
  const fieldErrors: Record<string, string> = {};
  const converted: (AgePriceRule | null)[] = rules.map((rule, index) => {
    const government = parseUsdToCents(rule.governmentFee);
    if (!government.ok) {
      fieldErrors[`rules.${index}.governmentFee`] = government.error;
    }
    const service = parseUsdToCents(rule.serviceFee);
    if (!service.ok) {
      fieldErrors[`rules.${index}.serviceFee`] = service.error;
    }
    if (!government.ok || !service.ok) return null;
    return {
      minAge: rule.minAge,
      maxAge: rule.maxAge,
      governmentFeeUsdCents: government.cents,
      serviceFeeUsdCents: service.cents,
    };
  });

  if (Object.keys(fieldErrors).length > 0 || converted.some((rule) => !rule)) {
    return {
      ok: false,
      message: "Please check the highlighted price fields.",
      fieldErrors,
    };
  }

  const validated = validateAgePriceRules(converted as AgePriceRule[]);
  if (!validated.ok) {
    const message = validated.errors[0] ?? "Please check the age price rules.";
    return {
      ok: false,
      message,
      fieldErrors: { rules: message },
    };
  }

  return { ok: true, rules: converted as AgePriceRule[] };
}

function toPriceRulePayload(rules: readonly AgePriceRule[]) {
  return rules
    .slice()
    .sort((a, b) => a.minAge - b.minAge)
    .map((rule) => ({
      min_age: rule.minAge,
      max_age: rule.maxAge,
      government_fee_usd_cents: rule.governmentFeeUsdCents,
      service_fee_usd_cents: rule.serviceFeeUsdCents,
    }));
}

export async function saveServicePriceRules(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
  rules: readonly ServicePriceRuleInput[],
): Promise<WorkspaceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }
  if (!Array.isArray(rules) || rules.length === 0) {
    return {
      ok: false,
      message: "Add at least one age price rule.",
      fieldErrors: { rules: "Add at least one age price rule." },
    };
  }

  const converted = convertPriceRuleInputs(rules);
  if (!converted.ok) {
    return {
      ok: false,
      message: converted.message,
      fieldErrors: converted.fieldErrors,
    };
  }

  // Legacy service_price_rules remain the Digital Arrival Card pricing model.
  // Migration 013 rejects Visa services here; refuse before calling the RPC.
  const serviceResult = await client
    .from("services")
    .select("id, service_type")
    .eq("id", serviceId)
    .maybeSingle();
  if (serviceResult.error) {
    logQueryError("service price rules service lookup", serviceResult.error);
    return { ok: false, message: UNAVAILABLE_MESSAGE };
  }
  if (!serviceResult.data) return { ok: false, message: NOT_FOUND_MESSAGE };
  if ((serviceResult.data as { service_type?: string }).service_type === "visa") {
    return {
      ok: false,
      message: VISA_PRICING_RPC_MESSAGE,
      fieldErrors: { rules: VISA_PRICING_RPC_MESSAGE },
    };
  }

  const { data, error } = await client.rpc("service_save_price_rules", {
    p_service_id: serviceId,
    p_rules: toPriceRulePayload(converted.rules),
    p_actor_admin_id: admin.id,
  });

  if (error) {
    const message = rpcMessage("save price rules", error, GENERIC_MESSAGE);
    return {
      ok: false,
      message,
      fieldErrors: { rules: message },
    };
  }

  const result = readRpcObject(data);
  const mode = result?.mode === "pending" ? "pending" : "effective";
  return {
    ok: true,
    mode,
    message:
      mode === "pending"
        ? "Price changes saved as pending changes."
        : "Pricing saved.",
  };
}

// ---------------------------------------------------------------------------
// Normalized Visa configuration save wrappers (Migration 013)
// ---------------------------------------------------------------------------

type VisaServiceGuardResult =
  | { ok: true }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

async function ensureVisaServiceForConfiguration(
  client: SupabaseAdminClient,
  serviceId: string,
  fieldKey: string,
): Promise<VisaServiceGuardResult> {
  const { data, error } = await client
    .from("services")
    .select("id, service_type")
    .eq("id", serviceId)
    .maybeSingle();
  if (error) {
    logQueryError("visa configuration service lookup", error);
    return { ok: false, message: UNAVAILABLE_MESSAGE };
  }
  if (!data) return { ok: false, message: NOT_FOUND_MESSAGE };
  if ((data as { service_type?: string }).service_type !== "visa") {
    return {
      ok: false,
      message: VISA_CONFIGURATION_ONLY_MESSAGE,
      fieldErrors: { [fieldKey]: VISA_CONFIGURATION_ONLY_MESSAGE },
    };
  }
  return { ok: true };
}

function visaGuardFailure(
  guard: Extract<VisaServiceGuardResult, { ok: false }>,
): WorkspaceMutationResult {
  return guard.fieldErrors
    ? { ok: false, message: guard.message, fieldErrors: guard.fieldErrors }
    : { ok: false, message: guard.message };
}

export async function saveVisaProcessingOptions(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
  options: readonly VisaProcessingOption[],
): Promise<WorkspaceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }
  if (!Array.isArray(options)) {
    return {
      ok: false,
      message: "Processing options must be a list.",
      fieldErrors: { options: "Processing options must be a list." },
    };
  }

  const validation = validateVisaProcessingOptions(options);
  if (!validation.ok) {
    const message =
      validation.errors[0] ?? "Please check the processing options.";
    return { ok: false, message, fieldErrors: { options: message } };
  }

  const guard = await ensureVisaServiceForConfiguration(
    client,
    serviceId,
    "options",
  );
  if (!guard.ok) return visaGuardFailure(guard);

  const payload = [...options]
    .sort(
      (left, right) =>
        visaProcessingLevelOrder(left.processingLevel) -
        visaProcessingLevelOrder(right.processingLevel),
    )
    .map((option) => ({
      processing_level: option.processingLevel,
      is_enabled: option.isEnabled,
      processing_duration: option.processingDuration ?? null,
      processing_duration_unit: option.processingDurationUnit ?? null,
    }));

  const { data, error } = await client.rpc(
    "visa_save_processing_options",
    {
      p_service_id: serviceId,
      p_options: payload,
      p_actor_admin_id: admin.id,
    },
  );

  if (error) {
    const message = rpcMessage(
      "save visa processing options",
      error,
      GENERIC_MESSAGE,
    );
    return { ok: false, message, fieldErrors: { options: message } };
  }

  const result = readRpcObject(data);
  const mode = result?.mode === "pending" ? "pending" : "effective";
  return {
    ok: true,
    mode,
    message:
      mode === "pending"
        ? "Processing options saved as pending changes."
        : "Processing options saved.",
  };
}

export async function saveVisaEntryOptions(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
  options: readonly VisaEntryOption[],
): Promise<WorkspaceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }
  if (!Array.isArray(options)) {
    return {
      ok: false,
      message: "Entry options must be a list.",
      fieldErrors: { options: "Entry options must be a list." },
    };
  }

  const validation = validateVisaEntryOptions(options);
  if (!validation.ok) {
    const message = validation.errors[0] ?? "Please check the entry options.";
    return { ok: false, message, fieldErrors: { options: message } };
  }

  const guard = await ensureVisaServiceForConfiguration(
    client,
    serviceId,
    "options",
  );
  if (!guard.ok) return visaGuardFailure(guard);

  const payload = [...options]
    .sort(
      (left, right) =>
        visaEntryTypeOrder(left.entryType) - visaEntryTypeOrder(right.entryType),
    )
    .map((option) => ({
      entry_type: option.entryType,
      is_enabled: option.isEnabled,
      validity_days: option.validityDays ?? null,
      permitted_stay_days: option.permittedStayDays ?? null,
    }));

  const { data, error } = await client.rpc("visa_save_entry_options", {
    p_service_id: serviceId,
    p_options: payload,
    p_actor_admin_id: admin.id,
  });

  if (error) {
    const message = rpcMessage(
      "save visa entry options",
      error,
      GENERIC_MESSAGE,
    );
    return { ok: false, message, fieldErrors: { options: message } };
  }

  const result = readRpcObject(data);
  const mode = result?.mode === "pending" ? "pending" : "effective";
  return {
    ok: true,
    mode,
    message:
      mode === "pending"
        ? "Entry options saved as pending changes."
        : "Entry options saved.",
  };
}

export async function saveVisaCombinations(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
  combinations: readonly VisaCombination[],
): Promise<WorkspaceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }
  if (!Array.isArray(combinations)) {
    return {
      ok: false,
      message: "Valid combinations must be a list.",
      fieldErrors: { combinations: "Valid combinations must be a list." },
    };
  }

  const validation = validateVisaCombinations(combinations);
  if (!validation.ok) {
    const message =
      validation.errors[0] ?? "Please check the valid combinations.";
    return { ok: false, message, fieldErrors: { combinations: message } };
  }

  const guard = await ensureVisaServiceForConfiguration(
    client,
    serviceId,
    "combinations",
  );
  if (!guard.ok) return visaGuardFailure(guard);

  const payload = [...combinations]
    .sort(
      (left, right) =>
        visaProcessingLevelOrder(left.processingLevel) -
          visaProcessingLevelOrder(right.processingLevel) ||
        visaEntryTypeOrder(left.entryType) - visaEntryTypeOrder(right.entryType),
    )
    .map((combination) => ({
      processing_level: combination.processingLevel,
      entry_type: combination.entryType,
      is_enabled: combination.isEnabled,
    }));

  const { data, error } = await client.rpc("visa_save_combinations", {
    p_service_id: serviceId,
    p_combinations: payload,
    p_actor_admin_id: admin.id,
  });

  if (error) {
    const message = rpcMessage(
      "save visa combinations",
      error,
      GENERIC_MESSAGE,
    );
    return { ok: false, message, fieldErrors: { combinations: message } };
  }

  const result = readRpcObject(data);
  const mode = result?.mode === "pending" ? "pending" : "effective";
  return {
    ok: true,
    mode,
    message:
      mode === "pending"
        ? "Combinations saved as pending changes."
        : "Combinations saved.",
  };
}

export async function saveVisaPriceRules(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
  processingLevel: string,
  entryType: string,
  rules: readonly VisaPriceRuleInput[],
): Promise<WorkspaceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }
  if (!isVisaProcessingLevel(processingLevel)) {
    const message = "Select a valid processing level.";
    return { ok: false, message, fieldErrors: { processingLevel: message } };
  }
  if (!isEntryType(entryType)) {
    const message = "Select a valid entry type.";
    return { ok: false, message, fieldErrors: { entryType: message } };
  }
  if (!Array.isArray(rules) || rules.length === 0) {
    return {
      ok: false,
      message: "Add at least one age price rule.",
      fieldErrors: { rules: "Add at least one age price rule." },
    };
  }

  const converted = convertPriceRuleInputs(rules);
  if (!converted.ok) {
    return {
      ok: false,
      message: converted.message,
      fieldErrors: converted.fieldErrors,
    };
  }

  const guard = await ensureVisaServiceForConfiguration(
    client,
    serviceId,
    "rules",
  );
  if (!guard.ok) return visaGuardFailure(guard);

  const { data, error } = await client.rpc("visa_save_price_rules", {
    p_service_id: serviceId,
    p_processing_level: processingLevel,
    p_entry_type: entryType,
    p_rules: toPriceRulePayload(converted.rules),
    p_actor_admin_id: admin.id,
  });

  if (error) {
    const message = rpcMessage(
      "save visa price rules",
      error,
      GENERIC_MESSAGE,
    );
    return { ok: false, message, fieldErrors: { rules: message } };
  }

  const result = readRpcObject(data);
  const mode = result?.mode === "pending" ? "pending" : "effective";
  return {
    ok: true,
    mode,
    message:
      mode === "pending"
        ? "Visa price changes saved as pending changes."
        : "Visa pricing saved.",
  };
}

function toRequirementPayload(requirement: ServiceRequirementInput) {
  const isDocument = requirement.category === "document";
  return {
    key: requirement.key,
    category: requirement.category,
    name_en: requirement.nameEn,
    name_ar: requirement.nameAr,
    field_type: isDocument ? null : requirement.fieldType,
    document_type_key: isDocument ? requirement.documentTypeKey : null,
    sharing_scope: requirement.sharingScope,
    allowed_formats: isDocument ? requirement.allowedFormats : null,
    max_file_size_mb: isDocument ? requirement.maxFileSizeMb : null,
    max_file_count: isDocument ? requirement.maxFileCount : null,
    display_order: requirement.displayOrder,
    conditions: requirement.conditions.map((condition) =>
      condition.type === "gender"
        ? { type: "gender", gender: condition.gender }
        : { type: condition.type, age: condition.age },
    ),
    options: requirement.options.map((option, index) => ({
      key: option.key,
      label_en: option.labelEn,
      label_ar: option.labelAr,
      display_order: option.displayOrder ?? index,
    })),
  };
}

export async function saveRequirementDraft(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
  requirements: readonly ServiceRequirementInput[],
): Promise<WorkspaceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }

  const parsed = requirementsInputSchema.safeParse(requirements);
  if (!parsed.success) {
    return {
      ok: false,
      message: firstZodMessage(parsed.error, CHECK_FIELDS_MESSAGE),
      fieldErrors: zodFieldErrors(parsed.error),
    };
  }
  const parsedRequirements = parsed.data as unknown as ServiceRequirementInput[];

  const documentTypesResult = await client
    .from("requirement_document_types")
    .select("key, is_active");
  if (documentTypesResult.error) {
    logQueryError("document types lookup", documentTypesResult.error);
    return { ok: false, message: UNAVAILABLE_MESSAGE };
  }
  const documentTypeRows = (documentTypesResult.data ?? []) as {
    key: string;
    is_active?: boolean;
  }[];
  const documentTypeKeys = documentTypeRows.map((row) => row.key);

  const validation = validateRequirementDraft(
    parsedRequirements as unknown as ServiceRequirement[],
    documentTypeKeys,
  );
  const activityValidation = validateRequirementDocumentTypeActivity(
    parsedRequirements as unknown as ServiceRequirement[],
    documentTypeRows.map((row) => ({
      key: row.key,
      isActive: row.is_active !== false,
    })),
  );
  const validationErrors = [
    ...validation.errors,
    ...activityValidation.errors,
  ];
  if (validationErrors.length > 0) {
    const fieldErrors: Record<string, string> = {};
    for (const error of validationErrors) {
      const prefix =
        typeof error.index === "number" ? `requirements.${error.index}` : "requirements";
      const key = error.field ? `${prefix}.${error.field}` : prefix;
      if (!(key in fieldErrors)) fieldErrors[key] = error.message;
    }
    return {
      ok: false,
      message: validationErrors[0]?.message ?? CHECK_FIELDS_MESSAGE,
      fieldErrors,
    };
  }

  const { data, error } = await client.rpc("service_save_requirement_draft", {
    p_service_id: serviceId,
    p_requirements: parsedRequirements.map(toRequirementPayload),
    p_actor_admin_id: admin.id,
  });

  if (error) {
    return {
      ok: false,
      message: rpcMessage("save requirement draft", error, GENERIC_MESSAGE),
    };
  }

  const result = readRpcObject(data);
  return {
    ok: true,
    mode: "effective",
    message:
      typeof result?.requirement_count === "number"
        ? `Requirement working copy saved (${result.requirement_count} requirement${
            result.requirement_count === 1 ? "" : "s"
          }).`
        : "Requirement working copy saved.",
  };
}

export async function applyRequirementDraft(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
): Promise<WorkspaceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }

  const { data, error } = await client.rpc("service_apply_requirement_draft", {
    p_service_id: serviceId,
    p_actor_admin_id: admin.id,
  });

  if (error) {
    return {
      ok: false,
      message: rpcMessage("apply requirement draft", error, GENERIC_MESSAGE),
    };
  }

  const result = readRpcObject(data);
  if (result?.applied === false) {
    return {
      ok: true,
      applied: false,
      message:
        typeof result.message === "string"
          ? result.message
          : "No requirement changes to apply.",
    };
  }
  return {
    ok: true,
    applied: true,
    message:
      typeof result?.version_number === "number"
        ? `Requirement version ${result.version_number} applied.`
        : "Requirement changes applied.",
  };
}

export async function applyPendingChanges(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
): Promise<WorkspaceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }

  const { data, error } = await client.rpc("service_apply_pending_changes", {
    p_service_id: serviceId,
    p_actor_admin_id: admin.id,
  });

  if (error) {
    return {
      ok: false,
      message: rpcMessage("apply pending changes", error, GENERIC_MESSAGE),
    };
  }

  const result = readRpcObject(data);
  return {
    ok: true,
    applied: result?.applied !== false,
    message: "Pending changes applied.",
  };
}

// Safe recovery path for residual pending rows left on an inactive service.
// The database only deletes pending rows for this service and never changes
// effective configuration or the services row.
export async function discardInactivePendingChanges(
  admin: ServiceActor,
  client: SupabaseAdminClient | null,
  serviceId: string,
): Promise<WorkspaceMutationResult> {
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
  if (!serviceIdSchema.safeParse({ serviceId }).success) {
    return { ok: false, message: NOT_FOUND_MESSAGE };
  }

  const { data, error } = await client.rpc(
    "service_discard_inactive_pending_changes",
    {
      p_service_id: serviceId,
      p_actor_admin_id: admin.id,
    },
  );

  if (error) {
    return {
      ok: false,
      message: rpcMessage(
        "discard inactive pending changes",
        error,
        GENERIC_MESSAGE,
      ),
    };
  }

  const result = readRpcObject(data);
  const discarded = result?.discarded === true;
  const discardedRows =
    typeof result?.discarded_rows === "number"
      ? result.discarded_rows
      : 0;
  return {
    ok: true,
    discarded,
    discardedRows,
    message: discarded
      ? "Pending changes discarded."
      : "No pending changes to discard.",
  };
}
