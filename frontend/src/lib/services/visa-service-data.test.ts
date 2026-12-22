import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SupabaseAdminClient } from "@/lib/supabase/admin";

import {
  discardInactivePendingChanges,
  loadServiceWorkspace,
  saveVisaCombinations,
  saveVisaEntryOptions,
  saveVisaPriceRules,
  saveVisaProcessingOptions,
  type ServiceActor,
} from "./service-data";
import type {
  VisaCombination,
  VisaEntryOption,
  VisaProcessingOption,
} from "./types";

type FakeRow = Record<string, unknown>;
type TableFixture = {
  rows?: FakeRow[];
  selectError?: { code: string };
};
type RecordedFilter = {
  op: "eq" | "in";
  column: string;
  value: unknown;
};
type RecordedQuery = {
  table: string;
  filters: RecordedFilter[];
  order?: { column: string; ascending: boolean };
  terminal?: "single" | "maybeSingle";
};
type FakeResult = {
  data: FakeRow[] | FakeRow | null;
  error: { code: string } | null;
};

const NOW_ISO = "2026-12-21T12:00:00.000Z";

class FakeQuery implements PromiseLike<FakeResult> {
  readonly record: RecordedQuery;
  private terminal: "single" | "maybeSingle" | null = null;

  constructor(
    private readonly client: FakeClient,
    table: string,
  ) {
    this.record = { table, filters: [] };
    client.queries.push(this.record);
  }

  select() {
    return this;
  }

  eq(column: string, value: unknown) {
    this.record.filters.push({ op: "eq", column, value });
    return this;
  }

  in(column: string, value: unknown[]) {
    this.record.filters.push({ op: "in", column, value });
    return this;
  }

  order(column: string, options: { ascending?: boolean } = {}) {
    this.record.order = { column, ascending: options.ascending ?? true };
    return this;
  }

  single() {
    this.terminal = "single";
    this.record.terminal = "single";
    return this;
  }

  maybeSingle() {
    this.terminal = "maybeSingle";
    this.record.terminal = "maybeSingle";
    return this;
  }

  private execute(): FakeResult {
    const fixture = this.client.tables[this.record.table] ?? { rows: [] };
    if (fixture.selectError) {
      return { data: null, error: fixture.selectError };
    }
    const rows = (fixture.rows ?? []).filter((row) =>
      this.record.filters.every((filter) => {
        if (filter.op === "eq") return row[filter.column] === filter.value;
        return (filter.value as unknown[]).includes(row[filter.column]);
      }),
    );
    if (this.record.order) {
      const { column, ascending } = this.record.order;
      rows.sort((left, right) => {
        const first = String(left[column] ?? "");
        const second = String(right[column] ?? "");
        return ascending
          ? first.localeCompare(second)
          : second.localeCompare(first);
      });
    }
    if (this.terminal === "single" || this.terminal === "maybeSingle") {
      const first = rows[0] ?? null;
      if (!first && this.terminal === "single") {
        return { data: null, error: { code: "PGRST116" } };
      }
      return { data: first, error: null };
    }
    return { data: rows, error: null };
  }

  then<TResult1 = FakeResult, TResult2 = never>(
    onfulfilled?:
      | ((value: FakeResult) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?:
      | ((reason: unknown) => TResult2 | PromiseLike<TResult2>)
      | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

type RpcHandler = (
  args: Record<string, unknown>,
) => { data: unknown; error: { code?: string; message?: string } | null };
type RecordedRpc = { fn: string; args: Record<string, unknown> };

class FakeClient {
  queries: RecordedQuery[] = [];
  rpcCalls: RecordedRpc[] = [];
  tables: Record<string, TableFixture>;

  constructor(
    tables: Record<string, TableFixture>,
    private readonly rpcHandlers: Record<string, RpcHandler> = {},
  ) {
    this.tables = tables;
  }

  rpc(fn: string, args: Record<string, unknown> = {}) {
    this.rpcCalls.push({ fn, args });
    const handler = this.rpcHandlers[fn];
    if (!handler) {
      return Promise.resolve({
        data: null,
        error: { code: "P0002", message: `No fake handler for ${fn}` },
      });
    }
    return Promise.resolve(handler(args));
  }

  from(table: string) {
    return new FakeQuery(this, table);
  }
}

function asClient(client: FakeClient): SupabaseAdminClient {
  return client as unknown as SupabaseAdminClient;
}

const NAT_SA = "11111111-1111-4111-8111-111111111111";
const C_TH = "44444444-4444-4444-8444-444444444444";
const ROUTE_ID = "11111111-aaaa-4aaa-8aaa-111111111111";
const SERVICE_ID = "77777777-7777-4777-8777-777777777777";
const INACTIVE_SERVICE_ID = "88888888-8888-4888-8888-888888888888";
const VISA_SERVICE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const SUPER: ServiceActor = { id: "admin-super", role: "super_admin" };
const OPS: ServiceActor = { id: "admin-ops", role: "operations_admin" };
const SALES: ServiceActor = { id: "admin-sales", role: "sales_admin" };
const MARKETING: ServiceActor = { id: "admin-marketing", role: "marketing_admin" };

const NATIONALITIES: FakeRow[] = [
  { id: NAT_SA, name_en: "Saudi Arabian", is_active: true },
];
const COUNTRIES: FakeRow[] = [
  { id: C_TH, name_en: "Thailand", is_active: true },
];

function serviceRow(overrides: FakeRow = {}): FakeRow {
  return {
    id: SERVICE_ID,
    route_id: ROUTE_ID,
    nationality_id: NAT_SA,
    destination_country_id: C_TH,
    service_type: "visa",
    title_en: "Visa — Saudi Arabian to Thailand",
    title_ar: null,
    description_en: "Description",
    description_ar: null,
    processing_time_min_days: null,
    processing_time_max_days: null,
    processing_time_unit: null,
    visa_validity_days: null,
    permitted_stay_days: null,
    entry_type: null,
    government_fee_usd_cents: 0,
    service_fee_usd_cents: 0,
    is_active: true,
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: NOW_ISO,
    current_requirement_version_id: null,
    ...overrides,
  };
}

function baseTables(
  overrides: Record<string, TableFixture> = {},
): Record<string, TableFixture> {
  return {
    services: {
      rows: [
        serviceRow(),
        serviceRow({ id: VISA_SERVICE_ID }),
        serviceRow({ id: INACTIVE_SERVICE_ID, is_active: false }),
      ],
    },
    nationalities: { rows: NATIONALITIES },
    countries: { rows: COUNTRIES },
    requirement_document_types: { rows: [] },
    ...overrides,
  };
}

function createClient(
  tables: Record<string, TableFixture> = baseTables(),
  rpcHandlers: Record<string, RpcHandler> = {},
): FakeClient {
  return new FakeClient(tables, rpcHandlers);
}

function rpcCallsFor(client: FakeClient, fn: string): RecordedRpc[] {
  return client.rpcCalls.filter((call) => call.fn === fn);
}

afterEach(() => {
  vi.restoreAllMocks();
});

const EFFECTIVE_PROCESSING: FakeRow[] = [
  {
    service_id: SERVICE_ID,
    service_type: "visa",
    processing_level: "standard",
    is_enabled: true,
    processing_duration: 5,
    processing_duration_unit: "business_days",
  },
  {
    service_id: SERVICE_ID,
    service_type: "visa",
    processing_level: "express",
    is_enabled: false,
    processing_duration: null,
    processing_duration_unit: null,
  },
  {
    service_id: SERVICE_ID,
    service_type: "visa",
    processing_level: "priority",
    is_enabled: false,
    processing_duration: null,
    processing_duration_unit: null,
  },
];

const EFFECTIVE_ENTRY: FakeRow[] = [
  {
    service_id: SERVICE_ID,
    service_type: "visa",
    entry_type: "single",
    is_enabled: true,
    validity_days: 90,
    permitted_stay_days: 30,
  },
  {
    service_id: SERVICE_ID,
    service_type: "visa",
    entry_type: "double",
    is_enabled: false,
    validity_days: null,
    permitted_stay_days: null,
  },
  {
    service_id: SERVICE_ID,
    service_type: "visa",
    entry_type: "multiple",
    is_enabled: false,
    validity_days: null,
    permitted_stay_days: null,
  },
];

const EFFECTIVE_COMBINATIONS: FakeRow[] = [
  {
    service_id: SERVICE_ID,
    service_type: "visa",
    processing_level: "standard",
    entry_type: "single",
    is_enabled: true,
  },
];

const EFFECTIVE_PRICE_RULES: FakeRow[] = [
  {
    id: "visa-rule-1",
    service_id: SERVICE_ID,
    service_type: "visa",
    processing_level: "standard",
    entry_type: "single",
    min_age: 0,
    max_age: null,
    government_fee_usd_cents: 1000,
    service_fee_usd_cents: 500,
  },
];

function effectiveVisaTables(): Record<string, TableFixture> {
  return {
    visa_processing_options: { rows: EFFECTIVE_PROCESSING },
    visa_entry_options: { rows: EFFECTIVE_ENTRY },
    visa_combinations: { rows: EFFECTIVE_COMBINATIONS },
    visa_price_rules: { rows: EFFECTIVE_PRICE_RULES },
  };
}

describe("Visa normalized configuration loading", () => {
  it("loads effective Visa configuration from normalized tables", async () => {
    const client = createClient(
      baseTables({ ...effectiveVisaTables() }),
    );
    const state = await loadServiceWorkspace(
      SUPER,
      asClient(client),
      SERVICE_ID,
    );
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    const service = state.service;
    expect(service.effectivePriceRules).toEqual([]);
    expect(service.pendingPriceRules).toBeNull();
    expect(service.visaConfig).toEqual({
      effective: {
        processingOptions: [
          {
            processingLevel: "standard",
            isEnabled: true,
            processingDuration: 5,
            processingDurationUnit: "business_days",
          },
          {
            processingLevel: "express",
            isEnabled: false,
            processingDuration: null,
            processingDurationUnit: null,
          },
          {
            processingLevel: "priority",
            isEnabled: false,
            processingDuration: null,
            processingDurationUnit: null,
          },
        ],
        entryOptions: [
          {
            entryType: "single",
            isEnabled: true,
            validityDays: 90,
            permittedStayDays: 30,
          },
          {
            entryType: "double",
            isEnabled: false,
            validityDays: null,
            permittedStayDays: null,
          },
          {
            entryType: "multiple",
            isEnabled: false,
            validityDays: null,
            permittedStayDays: null,
          },
        ],
        combinations: [
          {
            processingLevel: "standard",
            entryType: "single",
            isEnabled: true,
          },
        ],
        priceRules: [
          {
            processingLevel: "standard",
            entryType: "single",
            rules: [
              {
                minAge: 0,
                maxAge: null,
                governmentFeeUsdCents: 1000,
                serviceFeeUsdCents: 500,
              },
            ],
          },
        ],
      },
      pending: null,
      pendingConfigStateExists: false,
      hasPendingChanges: false,
      pendingDiffersFromEffective: false,
      effectiveComplete: true,
      effectiveValidationErrors: [],
      pendingComplete: false,
      pendingValidationErrors: [],
    });
    expect(service.hasPendingChanges).toBe(false);
    expect(service.pendingRecoveryRequired).toBe(false);
    expect(service.applyPendingReady).toBe(false);
    expect(service.pendingSections).toEqual({
      general: false,
      processing: false,
      pricing: false,
      requirements: false,
    });

    const tables = new Set(client.queries.map((query) => query.table));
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
      "service_pending_configs",
    ]) {
      expect(tables.has(table)).toBe(true);
    }
    expect(tables.has("service_price_rules")).toBe(false);
    expect(tables.has("service_pending_price_rules")).toBe(false);
    expect(
      client.queries.find((query) => query.table === "visa_processing_options")
        ?.filters,
    ).toContainEqual({
      op: "eq",
      column: "service_id",
      value: SERVICE_ID,
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("loads pending Visa configuration with the pending state marker", async () => {
    const client = createClient(
      baseTables({
        ...effectiveVisaTables(),
        service_pending_configs: {
          rows: [
            {
              service_id: SERVICE_ID,
              title_en: "Pending Visa title",
              title_ar: null,
              description_en: "Updated description",
              description_ar: null,
              processing_time_min_days: null,
              processing_time_max_days: null,
              processing_time_unit: null,
              visa_validity_days: null,
              permitted_stay_days: null,
              entry_type: null,
            },
          ],
        },
        visa_pending_processing_options: {
          rows: [
            {
              service_id: SERVICE_ID,
              service_type: "visa",
              processing_level: "standard",
              is_enabled: true,
              processing_duration: 3,
              processing_duration_unit: "calendar_days",
            },
            {
              service_id: SERVICE_ID,
              service_type: "visa",
              processing_level: "express",
              is_enabled: true,
              processing_duration: 24,
              processing_duration_unit: "hours",
            },
            {
              service_id: SERVICE_ID,
              service_type: "visa",
              processing_level: "priority",
              is_enabled: false,
              processing_duration: null,
              processing_duration_unit: null,
            },
          ],
        },
        visa_pending_entry_options: {
          rows: [
            {
              service_id: SERVICE_ID,
              service_type: "visa",
              entry_type: "single",
              is_enabled: true,
              validity_days: 90,
              permitted_stay_days: 30,
            },
            {
              service_id: SERVICE_ID,
              service_type: "visa",
              entry_type: "multiple",
              is_enabled: true,
              validity_days: 180,
              permitted_stay_days: 60,
            },
            {
              service_id: SERVICE_ID,
              service_type: "visa",
              entry_type: "double",
              is_enabled: false,
              validity_days: null,
              permitted_stay_days: null,
            },
          ],
        },
        visa_pending_combinations: {
          rows: [
            {
              service_id: SERVICE_ID,
              service_type: "visa",
              processing_level: "standard",
              entry_type: "single",
              is_enabled: true,
            },
            {
              service_id: SERVICE_ID,
              service_type: "visa",
              processing_level: "express",
              entry_type: "single",
              is_enabled: true,
            },
          ],
        },
        visa_pending_price_rules: {
          rows: [
            {
              id: "visa-pending-rule-1",
              service_id: SERVICE_ID,
              service_type: "visa",
              processing_level: "standard",
              entry_type: "single",
              min_age: 0,
              max_age: null,
              government_fee_usd_cents: 1100,
              service_fee_usd_cents: 600,
            },
            {
              id: "visa-pending-rule-2",
              service_id: SERVICE_ID,
              service_type: "visa",
              processing_level: "express",
              entry_type: "single",
              min_age: 0,
              max_age: null,
              government_fee_usd_cents: 1500,
              service_fee_usd_cents: 800,
            },
          ],
        },
        visa_pending_config_state: {
          rows: [
            {
              service_id: SERVICE_ID,
              service_type: "visa",
              created_at: NOW_ISO,
            },
          ],
        },
        service_requirement_versions: {
          rows: [
            {
              id: "draft-visa",
              service_id: SERVICE_ID,
              version_number: null,
              status: "draft",
              applied_at: null,
              applied_by: null,
            },
          ],
        },
        service_requirements: { rows: [] },
        requirement_conditions: { rows: [] },
        requirement_options: { rows: [] },
      }),
    );

    const state = await loadServiceWorkspace(
      OPS,
      asClient(client),
      SERVICE_ID,
    );
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    const service = state.service;
    const visa = service.visaConfig;
    expect(visa).not.toBeNull();
    if (!visa) return;
    expect(visa.effectiveComplete).toBe(true);
    expect(visa.pendingConfigStateExists).toBe(true);
    expect(visa.hasPendingChanges).toBe(true);
    expect(visa.pendingDiffersFromEffective).toBe(true);
    expect(visa.pendingComplete).toBe(true);
    expect(visa.pendingValidationErrors).toEqual([]);
    expect(visa.pending?.processingOptions).toEqual([
      {
        processingLevel: "standard",
        isEnabled: true,
        processingDuration: 3,
        processingDurationUnit: "calendar_days",
      },
      {
        processingLevel: "express",
        isEnabled: true,
        processingDuration: 24,
        processingDurationUnit: "hours",
      },
      {
        processingLevel: "priority",
        isEnabled: false,
        processingDuration: null,
        processingDurationUnit: null,
      },
    ]);
    expect(visa.pending?.entryOptions.map((option) => option.entryType)).toEqual(
      ["single", "double", "multiple"],
    );
    expect(visa.pending?.combinations).toEqual([
      {
        processingLevel: "standard",
        entryType: "single",
        isEnabled: true,
      },
      {
        processingLevel: "express",
        entryType: "single",
        isEnabled: true,
      },
    ]);
    expect(visa.pending?.priceRules).toEqual([
      {
        processingLevel: "standard",
        entryType: "single",
        rules: [
          {
            minAge: 0,
            maxAge: null,
            governmentFeeUsdCents: 1100,
            serviceFeeUsdCents: 600,
          },
        ],
      },
      {
        processingLevel: "express",
        entryType: "single",
        rules: [
          {
            minAge: 0,
            maxAge: null,
            governmentFeeUsdCents: 1500,
            serviceFeeUsdCents: 800,
          },
        ],
      },
    ]);
    expect(service.pendingConfig).toMatchObject({
      titleEn: "Pending Visa title",
      descriptionEn: "Updated description",
    });
    expect(service.pendingSections).toEqual({
      general: true,
      processing: true,
      pricing: true,
      requirements: false,
    });
    expect(service.hasPendingChanges).toBe(true);
    expect(service.pendingRecoveryRequired).toBe(false);
    expect(service.applyPendingReady).toBe(true);
    expect(client.rpcCalls).toEqual([]);
  });

  it("loads a Visa service with no configuration yet", async () => {
    const client = createClient(
      baseTables({
        services: { rows: [serviceRow({ is_active: false })] },
      }),
    );
    const state = await loadServiceWorkspace(
      SUPER,
      asClient(client),
      SERVICE_ID,
    );
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    const visa = state.service.visaConfig;
    expect(visa).not.toBeNull();
    if (!visa) return;
    expect(visa.effective).toEqual({
      processingOptions: [],
      entryOptions: [],
      combinations: [],
      priceRules: [],
    });
    expect(visa.pending).toBeNull();
    expect(visa.pendingConfigStateExists).toBe(false);
    expect(visa.hasPendingChanges).toBe(false);
    expect(visa.pendingDiffersFromEffective).toBe(false);
    expect(visa.effectiveComplete).toBe(false);
    expect(visa.effectiveValidationErrors).toContain(
      "Enable at least one processing level with a duration and unit.",
    );
    expect(visa.pendingComplete).toBe(false);
    expect(visa.pendingValidationErrors).toEqual([]);
    expect(state.service.pendingRecoveryRequired).toBe(false);
    expect(state.service.applyPendingReady).toBe(false);
  });

  it("flags residual pending rows on an inactive Visa service for recovery", async () => {
    const client = createClient(
      baseTables({
        services: {
          rows: [
            serviceRow({ id: INACTIVE_SERVICE_ID, is_active: false }),
          ],
        },
        visa_pending_processing_options: {
          rows: [
            {
              service_id: INACTIVE_SERVICE_ID,
              service_type: "visa",
              processing_level: "standard",
              is_enabled: true,
              processing_duration: 5,
              processing_duration_unit: "business_days",
            },
          ],
        },
        visa_pending_entry_options: {
          rows: [
            {
              service_id: INACTIVE_SERVICE_ID,
              service_type: "visa",
              entry_type: "single",
              is_enabled: true,
              validity_days: 90,
              permitted_stay_days: 30,
            },
          ],
        },
        visa_pending_combinations: {
          rows: [
            {
              service_id: INACTIVE_SERVICE_ID,
              service_type: "visa",
              processing_level: "standard",
              entry_type: "single",
              is_enabled: true,
            },
          ],
        },
        visa_pending_price_rules: {
          rows: [
            {
              id: "residual-rule",
              service_id: INACTIVE_SERVICE_ID,
              service_type: "visa",
              processing_level: "standard",
              entry_type: "single",
              min_age: 0,
              max_age: null,
              government_fee_usd_cents: 1000,
              service_fee_usd_cents: 500,
            },
          ],
        },
      }),
    );
    const state = await loadServiceWorkspace(
      SUPER,
      asClient(client),
      INACTIVE_SERVICE_ID,
    );
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    expect(state.service.visaConfig?.pending).not.toBeNull();
    expect(state.service.visaConfig?.pendingConfigStateExists).toBe(false);
    expect(state.service.visaConfig?.hasPendingChanges).toBe(true);
    expect(state.service.hasPendingChanges).toBe(true);
    expect(state.service.pendingRecoveryRequired).toBe(true);
    expect(state.service.applyPendingReady).toBe(false);
  });

  it("flags residual pending rows on an inactive DAC service for recovery", async () => {
    const client = createClient(
      baseTables({
        services: {
          rows: [
            serviceRow({
              service_type: "digital_arrival_card",
              is_active: false,
            }),
          ],
        },
        service_pending_price_rules: {
          rows: [
            {
              service_id: SERVICE_ID,
              min_age: 0,
              max_age: null,
              government_fee_usd_cents: 1000,
              service_fee_usd_cents: 500,
            },
          ],
        },
      }),
    );
    const state = await loadServiceWorkspace(
      SUPER,
      asClient(client),
      SERVICE_ID,
    );
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    expect(state.service.visaConfig).toBeNull();
    expect(state.service.pendingRecoveryRequired).toBe(true);
    expect(state.service.hasPendingChanges).toBe(true);
    expect(state.service.applyPendingReady).toBe(false);
  });

  it("loads DAC pricing from service_price_rules without Visa tables", async () => {
    const client = createClient(
      baseTables({
        services: {
          rows: [
            serviceRow({
              service_type: "digital_arrival_card",
              is_active: true,
              processing_time_min_days: 1,
              processing_time_max_days: 2,
              processing_time_unit: "calendar_days",
            }),
          ],
        },
        service_price_rules: {
          rows: [
            {
              service_id: SERVICE_ID,
              min_age: 0,
              max_age: null,
              government_fee_usd_cents: 1000,
              service_fee_usd_cents: 500,
            },
          ],
        },
        service_requirement_versions: {
          rows: [
            {
              id: "draft-dac",
              service_id: SERVICE_ID,
              version_number: null,
              status: "draft",
              applied_at: null,
              applied_by: null,
            },
          ],
        },
        service_requirements: { rows: [] },
        requirement_conditions: { rows: [] },
        requirement_options: { rows: [] },
      }),
    );
    const state = await loadServiceWorkspace(
      SUPER,
      asClient(client),
      SERVICE_ID,
    );
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    expect(state.service.visaConfig).toBeNull();
    expect(state.service.effectivePriceRules).toEqual([
      {
        minAge: 0,
        maxAge: null,
        governmentFeeUsdCents: 1000,
        serviceFeeUsdCents: 500,
      },
    ]);
    expect(state.service.applyPendingReady).toBe(true);
    const tables = new Set(client.queries.map((query) => query.table));
    expect(tables.has("service_price_rules")).toBe(true);
    expect(tables.has("service_pending_price_rules")).toBe(true);
    expect(tables.has("visa_processing_options")).toBe(false);
    expect(tables.has("visa_pending_config_state")).toBe(false);
  });

  it("returns unavailable when a Visa configuration lookup fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const client = createClient(
      baseTables({
        ...effectiveVisaTables(),
        visa_pending_price_rules: {
          rows: [],
          selectError: { code: "08006" },
        },
      }),
    );
    expect(
      await loadServiceWorkspace(SUPER, asClient(client), SERVICE_ID),
    ).toEqual({ status: "unavailable" });
    expect(errorSpy).toHaveBeenCalled();
  });

  it("returns unavailable when expected Visa rows contain invalid values", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = createClient(
      baseTables({
        visa_processing_options: {
          rows: [
            {
              service_id: SERVICE_ID,
              service_type: "visa",
              processing_level: "super_fast",
              is_enabled: true,
              processing_duration: 1,
              processing_duration_unit: "hours",
            },
          ],
        },
      }),
    );
    expect(
      await loadServiceWorkspace(SUPER, asClient(client), SERVICE_ID),
    ).toEqual({ status: "unavailable" });
  });
});

const VALID_PROCESSING: VisaProcessingOption[] = [
  {
    processingLevel: "standard",
    isEnabled: true,
    processingDuration: 5,
    processingDurationUnit: "business_days",
  },
  {
    processingLevel: "express",
    isEnabled: false,
    processingDuration: null,
    processingDurationUnit: null,
  },
];

const VALID_ENTRY: VisaEntryOption[] = [
  {
    entryType: "single",
    isEnabled: true,
    validityDays: 90,
    permittedStayDays: 30,
  },
  {
    entryType: "multiple",
    isEnabled: false,
    validityDays: null,
    permittedStayDays: null,
  },
];

const VALID_COMBINATIONS: VisaCombination[] = [
  {
    processingLevel: "standard",
    entryType: "single",
    isEnabled: true,
  },
];

describe("Visa configuration save wrappers", () => {
  it("saves processing options through visa_save_processing_options", async () => {
    const client = createClient(baseTables(), {
      visa_save_processing_options: () => ({
        data: { mode: "pending", option_count: 2 },
        error: null,
      }),
    });
    const result = await saveVisaProcessingOptions(
      OPS,
      asClient(client),
      VISA_SERVICE_ID,
      VALID_PROCESSING,
    );
    expect(result).toMatchObject({ ok: true, mode: "pending" });
    expect(
      rpcCallsFor(client, "visa_save_processing_options")[0]?.args,
    ).toEqual({
      p_service_id: VISA_SERVICE_ID,
      p_options: [
        {
          processing_level: "standard",
          is_enabled: true,
          processing_duration: 5,
          processing_duration_unit: "business_days",
        },
        {
          processing_level: "express",
          is_enabled: false,
          processing_duration: null,
          processing_duration_unit: null,
        },
      ],
      p_actor_admin_id: OPS.id,
    });
    expect(client.rpcCalls.map((call) => call.fn)).toEqual([
      "visa_save_processing_options",
    ]);
  });

  it("rejects malformed processing options before the RPC", async () => {
    const client = createClient();
    const duplicate = await saveVisaProcessingOptions(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      [VALID_PROCESSING[0], VALID_PROCESSING[0]],
    );
    expect(duplicate).toMatchObject({
      ok: false,
      fieldErrors: { options: 'Duplicate processing level "standard".' },
    });

    const missingDuration = await saveVisaProcessingOptions(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      [
        {
          processingLevel: "standard",
          isEnabled: true,
          processingDuration: null,
          processingDurationUnit: "business_days",
        },
      ],
    );
    expect(missingDuration.ok).toBe(false);
    if (!missingDuration.ok) {
      expect(missingDuration.fieldErrors?.options).toContain(
        "processing duration",
      );
    }
    expect(client.rpcCalls).toEqual([]);
  });

  it("saves entry options through visa_save_entry_options", async () => {
    const client = createClient(baseTables(), {
      visa_save_entry_options: () => ({
        data: { mode: "effective", option_count: 2 },
        error: null,
      }),
    });
    const result = await saveVisaEntryOptions(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      VALID_ENTRY,
    );
    expect(result).toMatchObject({ ok: true, mode: "effective" });
    expect(rpcCallsFor(client, "visa_save_entry_options")[0]?.args).toEqual({
      p_service_id: VISA_SERVICE_ID,
      p_options: [
        {
          entry_type: "single",
          is_enabled: true,
          validity_days: 90,
          permitted_stay_days: 30,
        },
        {
          entry_type: "multiple",
          is_enabled: false,
          validity_days: null,
          permitted_stay_days: null,
        },
      ],
      p_actor_admin_id: SUPER.id,
    });
  });

  it("rejects enabled entry options without validity and stay", async () => {
    const client = createClient();
    const result = await saveVisaEntryOptions(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      [
        {
          entryType: "single",
          isEnabled: true,
          validityDays: 90,
          permittedStayDays: null,
        },
      ],
    );
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: { options: expect.stringContaining("permitted stay") },
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("saves combinations through visa_save_combinations", async () => {
    const client = createClient(baseTables(), {
      visa_save_combinations: () => ({
        data: { mode: "pending", combination_count: 1 },
        error: null,
      }),
    });
    const result = await saveVisaCombinations(
      OPS,
      asClient(client),
      VISA_SERVICE_ID,
      VALID_COMBINATIONS,
    );
    expect(result).toMatchObject({ ok: true, mode: "pending" });
    expect(rpcCallsFor(client, "visa_save_combinations")[0]?.args).toEqual({
      p_service_id: VISA_SERVICE_ID,
      p_combinations: [
        {
          processing_level: "standard",
          entry_type: "single",
          is_enabled: true,
        },
      ],
      p_actor_admin_id: OPS.id,
    });
  });

  it("rejects duplicate combinations before the RPC", async () => {
    const client = createClient();
    const result = await saveVisaCombinations(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      [VALID_COMBINATIONS[0], VALID_COMBINATIONS[0]],
    );
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: {
        combinations: "Duplicate combination standard:single.",
      },
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("saves Visa price rules through visa_save_price_rules with exact parameters", async () => {
    const client = createClient(baseTables(), {
      visa_save_price_rules: () => ({
        data: { mode: "pending", rule_count: 2 },
        error: null,
      }),
    });
    const result = await saveVisaPriceRules(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      "standard",
      "single",
      [
        { minAge: 18, maxAge: null, governmentFee: "85", serviceFee: "45.5" },
        { minAge: 0, maxAge: 17, governmentFee: "50", serviceFee: "20" },
      ],
    );
    expect(result).toMatchObject({ ok: true, mode: "pending" });
    expect(rpcCallsFor(client, "visa_save_price_rules")[0]?.args).toEqual({
      p_service_id: VISA_SERVICE_ID,
      p_processing_level: "standard",
      p_entry_type: "single",
      p_rules: [
        {
          min_age: 0,
          max_age: 17,
          government_fee_usd_cents: 5000,
          service_fee_usd_cents: 2000,
        },
        {
          min_age: 18,
          max_age: null,
          government_fee_usd_cents: 8500,
          service_fee_usd_cents: 4550,
        },
      ],
      p_actor_admin_id: SUPER.id,
    });
    expect(rpcCallsFor(client, "service_save_price_rules")).toEqual([]);
  });

  it("rejects invalid Visa price rule inputs before the RPC", async () => {
    const client = createClient();
    const invalidLevel = await saveVisaPriceRules(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      "super_fast",
      "single",
      [{ minAge: 0, maxAge: null, governmentFee: "10", serviceFee: "5" }],
    );
    expect(invalidLevel).toMatchObject({
      ok: false,
      fieldErrors: { processingLevel: "Select a valid processing level." },
    });

    const invalidEntry = await saveVisaPriceRules(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      "standard",
      "triple",
      [{ minAge: 0, maxAge: null, governmentFee: "10", serviceFee: "5" }],
    );
    expect(invalidEntry).toMatchObject({
      ok: false,
      fieldErrors: { entryType: "Select a valid entry type." },
    });

    const overlapping = await saveVisaPriceRules(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      "standard",
      "single",
      [
        { minAge: 0, maxAge: 18, governmentFee: "10", serviceFee: "5" },
        { minAge: 18, maxAge: null, governmentFee: "10", serviceFee: "5" },
      ],
    );
    expect(overlapping.ok).toBe(false);
    if (!overlapping.ok) {
      expect(overlapping.fieldErrors?.rules).toMatch(/overlap/i);
    }

    const malformed = await saveVisaPriceRules(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      "standard",
      "single",
      [{ minAge: 0, maxAge: null, governmentFee: "12.345", serviceFee: "5" }],
    );
    expect(malformed).toMatchObject({
      ok: false,
      fieldErrors: {
        "rules.0.governmentFee": "Enter at most two decimal places.",
      },
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("surfaces safe RPC errors and hides unexpected database details", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const safeMessage = "Enabled processing levels need a duration and unit.";
    const safeClient = createClient(baseTables(), {
      visa_save_processing_options: () => ({
        data: null,
        error: { code: "23514", message: safeMessage },
      }),
    });
    const safe = await saveVisaProcessingOptions(
      SUPER,
      asClient(safeClient),
      VISA_SERVICE_ID,
      VALID_PROCESSING,
    );
    expect(safe).toMatchObject({ ok: false, message: safeMessage });

    const failingClient = createClient(baseTables(), {
      visa_save_processing_options: () => ({
        data: null,
        error: { code: "08006", message: "secret internal detail" },
      }),
      visa_save_entry_options: () => ({
        data: null,
        error: { code: "08006", message: "secret internal detail" },
      }),
      visa_save_combinations: () => ({
        data: null,
        error: { code: "08006", message: "secret internal detail" },
      }),
      visa_save_price_rules: () => ({
        data: null,
        error: { code: "08006", message: "secret internal detail" },
      }),
      service_discard_inactive_pending_changes: () => ({
        data: null,
        error: { code: "08006", message: "secret internal detail" },
      }),
    });
    const failures = await Promise.all([
      saveVisaProcessingOptions(
        SUPER,
        asClient(failingClient),
        VISA_SERVICE_ID,
        VALID_PROCESSING,
      ),
      saveVisaEntryOptions(
        SUPER,
        asClient(failingClient),
        VISA_SERVICE_ID,
        VALID_ENTRY,
      ),
      saveVisaCombinations(
        SUPER,
        asClient(failingClient),
        VISA_SERVICE_ID,
        VALID_COMBINATIONS,
      ),
      saveVisaPriceRules(
        SUPER,
        asClient(failingClient),
        VISA_SERVICE_ID,
        "standard",
        "single",
        [{ minAge: 0, maxAge: null, governmentFee: "10", serviceFee: "5" }],
      ),
      discardInactivePendingChanges(
        SUPER,
        asClient(failingClient),
        VISA_SERVICE_ID,
      ),
    ]);
    for (const failure of failures) {
      expect(failure).toMatchObject({
        ok: false,
        message: "Something went wrong. Please try again.",
      });
    }
    expect(errorSpy).toHaveBeenCalled();
  });

  it("rejects Digital Arrival Card services before any normalized Visa RPC", async () => {
    const dacClient = createClient(
      baseTables({
        services: {
          rows: [serviceRow({ service_type: "digital_arrival_card" })],
        },
      }),
      {
        visa_save_processing_options: () => ({
          data: { mode: "effective" },
          error: null,
        }),
        visa_save_entry_options: () => ({
          data: { mode: "effective" },
          error: null,
        }),
        visa_save_combinations: () => ({
          data: { mode: "effective" },
          error: null,
        }),
        visa_save_price_rules: () => ({
          data: { mode: "effective" },
          error: null,
        }),
      },
    );
    const results = await Promise.all([
      saveVisaProcessingOptions(
        SUPER,
        asClient(dacClient),
        SERVICE_ID,
        VALID_PROCESSING,
      ),
      saveVisaEntryOptions(
        SUPER,
        asClient(dacClient),
        SERVICE_ID,
        VALID_ENTRY,
      ),
      saveVisaCombinations(
        SUPER,
        asClient(dacClient),
        SERVICE_ID,
        VALID_COMBINATIONS,
      ),
      saveVisaPriceRules(
        SUPER,
        asClient(dacClient),
        SERVICE_ID,
        "standard",
        "single",
        [{ minAge: 0, maxAge: null, governmentFee: "10", serviceFee: "5" }],
      ),
    ]);
    for (const result of results) {
      expect(result).toMatchObject({
        ok: false,
        message: "Visa configuration applies only to Visa services.",
      });
    }
    expect(dacClient.rpcCalls).toEqual([]);
  });

  it("never calls obsolete Visa pricing RPCs or prepare-pending", async () => {
    const client = createClient(baseTables(), {
      visa_save_processing_options: () => ({
        data: { mode: "effective", option_count: 2 },
        error: null,
      }),
      visa_save_entry_options: () => ({
        data: { mode: "effective", option_count: 2 },
        error: null,
      }),
      visa_save_combinations: () => ({
        data: { mode: "effective", combination_count: 1 },
        error: null,
      }),
      visa_save_price_rules: () => ({
        data: { mode: "effective", rule_count: 1 },
        error: null,
      }),
    });
    await saveVisaProcessingOptions(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      VALID_PROCESSING,
    );
    await saveVisaEntryOptions(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      VALID_ENTRY,
    );
    await saveVisaCombinations(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      VALID_COMBINATIONS,
    );
    await saveVisaPriceRules(
      SUPER,
      asClient(client),
      VISA_SERVICE_ID,
      "standard",
      "single",
      [{ minAge: 0, maxAge: null, governmentFee: "10", serviceFee: "5" }],
    );

    expect(client.rpcCalls.map((call) => call.fn)).toEqual([
      "visa_save_processing_options",
      "visa_save_entry_options",
      "visa_save_combinations",
      "visa_save_price_rules",
    ]);
    expect(
      client.rpcCalls.some(
        (call) =>
          call.fn === "service_save_price_rules" ||
          call.fn === "visa_prepare_pending",
      ),
    ).toBe(false);
  });

  it("discards inactive pending changes through the recovery RPC", async () => {
    const client = createClient(baseTables(), {
      service_discard_inactive_pending_changes: () => ({
        data: { discarded: true, discarded_rows: 4 },
        error: null,
      }),
    });
    const result = await discardInactivePendingChanges(
      OPS,
      asClient(client),
      INACTIVE_SERVICE_ID,
    );
    expect(result).toMatchObject({
      ok: true,
      discarded: true,
      discardedRows: 4,
      message: "Pending changes discarded.",
    });
    expect(
      rpcCallsFor(client, "service_discard_inactive_pending_changes")[0]?.args,
    ).toEqual({
      p_service_id: INACTIVE_SERVICE_ID,
      p_actor_admin_id: OPS.id,
    });

    const emptyClient = createClient(baseTables(), {
      service_discard_inactive_pending_changes: () => ({
        data: { discarded: false, discarded_rows: 0 },
        error: null,
      }),
    });
    expect(
      await discardInactivePendingChanges(
        SUPER,
        asClient(emptyClient),
        INACTIVE_SERVICE_ID,
      ),
    ).toMatchObject({
      ok: true,
      discarded: false,
      discardedRows: 0,
      message: "No pending changes to discard.",
    });
  });

  it("surfaces recovery RPC validation errors", async () => {
    const message =
      "Pending changes can only be discarded for an inactive service.";
    const client = createClient(baseTables(), {
      service_discard_inactive_pending_changes: () => ({
        data: null,
        error: { code: "23514", message },
      }),
    });
    expect(
      await discardInactivePendingChanges(
        SUPER,
        asClient(client),
        SERVICE_ID,
      ),
    ).toEqual({ ok: false, message });
  });

  it("denies unauthorized roles and malformed ids before any query or RPC", async () => {
    for (const admin of [SALES, MARKETING]) {
      const client = createClient();
      expect(
        await saveVisaProcessingOptions(
          admin,
          asClient(client),
          VISA_SERVICE_ID,
          VALID_PROCESSING,
        ),
      ).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(
        await saveVisaEntryOptions(
          admin,
          asClient(client),
          VISA_SERVICE_ID,
          VALID_ENTRY,
        ),
      ).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(
        await saveVisaCombinations(
          admin,
          asClient(client),
          VISA_SERVICE_ID,
          VALID_COMBINATIONS,
        ),
      ).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(
        await saveVisaPriceRules(
          admin,
          asClient(client),
          VISA_SERVICE_ID,
          "standard",
          "single",
          [{ minAge: 0, maxAge: null, governmentFee: "10", serviceFee: "5" }],
        ),
      ).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(
        await discardInactivePendingChanges(
          admin,
          asClient(client),
          INACTIVE_SERVICE_ID,
        ),
      ).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(client.queries).toEqual([]);
      expect(client.rpcCalls).toEqual([]);
    }

    const malformedClient = createClient();
    expect(
      await saveVisaProcessingOptions(
        SUPER,
        asClient(malformedClient),
        "not-a-uuid",
        VALID_PROCESSING,
      ),
    ).toEqual({ ok: false, message: "Service not found." });
    expect(
      await saveVisaEntryOptions(
        SUPER,
        asClient(malformedClient),
        "not-a-uuid",
        VALID_ENTRY,
      ),
    ).toEqual({ ok: false, message: "Service not found." });
    expect(
      await saveVisaCombinations(
        SUPER,
        asClient(malformedClient),
        "not-a-uuid",
        VALID_COMBINATIONS,
      ),
    ).toEqual({ ok: false, message: "Service not found." });
    expect(
      await saveVisaPriceRules(
        SUPER,
        asClient(malformedClient),
        "not-a-uuid",
        "standard",
        "single",
        [{ minAge: 0, maxAge: null, governmentFee: "10", serviceFee: "5" }],
      ),
    ).toEqual({ ok: false, message: "Service not found." });
    expect(
      await discardInactivePendingChanges(
        SUPER,
        asClient(malformedClient),
        "not-a-uuid",
      ),
    ).toEqual({ ok: false, message: "Service not found." });
    expect(malformedClient.rpcCalls).toEqual([]);
  });
});
