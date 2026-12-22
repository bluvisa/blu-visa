import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SupabaseAdminClient } from "@/lib/supabase/admin";

import {
  applyPendingChanges,
  applyRequirementDraft,
  createRoute,
  createRouteService,
  loadRouteWorkspace,
  loadRoutesList,
  loadServiceFormOptions,
  loadServicesList,
  loadServiceWorkspace,
  saveGeneralConfig,
  saveProcessingConfig,
  saveRequirementDraft,
  saveServicePriceRules,
  setRouteActive,
  setServiceActive,
  type ServiceActor,
} from "./service-data";
import { EMPTY_ROUTE_FILTERS } from "./route-rules";
import { EMPTY_SERVICE_FILTERS } from "./service-rules";
import type { ServiceRequirementInput } from "./types";

type FakeRow = Record<string, unknown>;
type TableFixture = {
  rows?: FakeRow[];
  selectError?: { code: string };
  insertError?: { code: string };
  updateError?: { code: string };
};
type RecordedFilter = {
  op: "eq" | "in";
  column: string;
  value: unknown;
};
type RecordedQuery = {
  table: string;
  op: "select" | "insert" | "update";
  columns?: string;
  filters: RecordedFilter[];
  order?: { column: string; ascending: boolean };
  payload?: FakeRow;
  terminal?: "single" | "maybeSingle";
};
type FakeResult = {
  data: FakeRow[] | FakeRow | null;
  error: { code: string } | null;
};
type Terminal = "single" | "maybeSingle" | null;

const NOW_ISO = "2026-12-19T12:00:00.000Z";

class FakeQuery implements PromiseLike<FakeResult> {
  readonly record: RecordedQuery;
  private op: "select" | "insert" | "update" = "select";
  private terminal: Terminal = null;
  private payload: FakeRow | undefined;

  constructor(
    private readonly client: FakeClient,
    table: string,
  ) {
    this.record = { table, op: "select", filters: [] };
    client.queries.push(this.record);
  }

  select(columns?: string) {
    if (this.op === "select") this.record.columns = columns;
    return this;
  }

  insert(payload: FakeRow) {
    this.op = "insert";
    this.record.op = "insert";
    this.payload = payload;
    this.record.payload = payload;
    return this;
  }

  update(payload: FakeRow) {
    this.op = "update";
    this.record.op = "update";
    this.payload = payload;
    this.record.payload = payload;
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

  delete() {
    throw new Error("Physical deletion must never be attempted");
  }

  private matches(row: FakeRow): boolean {
    return this.record.filters.every((filter) => {
      if (filter.op === "eq") return row[filter.column] === filter.value;
      return (filter.value as unknown[]).includes(row[filter.column]);
    });
  }

  private respond(rows: FakeRow[], error: { code: string } | null): FakeResult {
    if (error) return { data: null, error };
    if (this.terminal === "single" || this.terminal === "maybeSingle") {
      const first = rows[0] ?? null;
      if (!first && this.terminal === "single") {
        return { data: null, error: { code: "PGRST116" } };
      }
      return { data: first, error: null };
    }
    return { data: rows, error: null };
  }

  private execute(): FakeResult {
    const fixture = this.client.tables[this.record.table] ?? { rows: [] };
    const rows = fixture.rows ?? [];

    if (this.op === "insert") {
      if (fixture.insertError) {
        return { data: null, error: fixture.insertError };
      }
      const inserted: FakeRow = {
        id: this.client.nextId(),
        created_at: NOW_ISO,
        updated_at: NOW_ISO,
        ...this.payload,
      };
      fixture.rows = [...rows, inserted];
      this.client.tables[this.record.table] = fixture;
      return this.respond([inserted], null);
    }

    if (this.op === "update") {
      if (fixture.updateError) {
        return { data: null, error: fixture.updateError };
      }
      const updated: FakeRow[] = [];
      fixture.rows = rows.map((row) => {
        if (!this.matches(row)) return row;
        const next = { ...row, ...this.payload, updated_at: NOW_ISO };
        updated.push(next);
        return next;
      });
      this.client.tables[this.record.table] = fixture;
      return this.respond(updated, null);
    }

    if (fixture.selectError) {
      return { data: null, error: fixture.selectError };
    }
    let selected = rows.filter((row) => this.matches(row));
    if (this.record.order) {
      const { column, ascending } = this.record.order;
      selected = [...selected].sort((a, b) => {
        const left = String(a[column] ?? "");
        const right = String(b[column] ?? "");
        return ascending
          ? left.localeCompare(right)
          : right.localeCompare(left);
      });
    }
    return this.respond(selected, null);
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
  rpcHandlers: Record<string, RpcHandler>;
  private idCounter = 0;

  constructor(
    tables: Record<string, TableFixture>,
    rpcHandlers: Record<string, RpcHandler> = {},
  ) {
    this.tables = Object.fromEntries(
      Object.entries(tables).map(([table, fixture]) => [
        table,
        {
          ...fixture,
          rows: (fixture.rows ?? []).map((row) => ({ ...row })),
        },
      ]),
    );
    this.rpcHandlers = rpcHandlers;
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

  nextId(): string {
    this.idCounter += 1;
    return `99999999-9999-4999-8999-${String(this.idCounter).padStart(12, "0")}`;
  }

  from(table: string) {
    return new FakeQuery(this, table);
  }
}

const NAT_SA = "11111111-1111-4111-8111-111111111111";
const NAT_EG = "22222222-2222-4222-8222-222222222222";
const NAT_INACTIVE = "33333333-3333-4333-8333-333333333333";
const C_TH = "44444444-4444-4444-8444-444444444444";
const C_MY = "55555555-5555-4555-8555-555555555555";
const C_INACTIVE = "66666666-6666-4666-8666-666666666666";

const S1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const S2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const S3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const S4 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const UNKNOWN_ID = "99999999-9999-4999-8999-999999999999";

const R1 = "11111111-aaaa-4aaa-8aaa-111111111111";
const R2 = "22222222-bbbb-4bbb-8bbb-222222222222";
const R3 = "33333333-cccc-4ccc-8ccc-333333333333";
const R_EMPTY = "44444444-dddd-4ddd-8ddd-444444444444";

const P1 = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
const P2 = "ffffffff-ffff-4fff-8fff-ffffffffffff";
const P3 = "12121212-1212-4212-8212-121212121212";
const P4 = "14141414-1414-4414-8414-141414141414";

const NATIONALITIES: FakeRow[] = [
  { id: NAT_SA, name_en: "Saudi Arabian", is_active: true },
  { id: NAT_EG, name_en: "Egyptian", is_active: true },
  { id: NAT_INACTIVE, name_en: "Inactive Example", is_active: false },
];

const COUNTRIES: FakeRow[] = [
  { id: C_TH, name_en: "Thailand", is_active: true },
  { id: C_MY, name_en: "Malaysia", is_active: true },
  { id: C_INACTIVE, name_en: "Inactive Country", is_active: false },
];

function serviceRow(overrides: FakeRow): FakeRow {
  return {
    route_id: R1,
    nationality_id: NAT_SA,
    destination_country_id: C_TH,
    service_type: "visa",
    title_en: "Visa — Saudi Arabian to Thailand",
    government_fee_usd_cents: 8000,
    service_fee_usd_cents: 4000,
    is_active: true,
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-19T10:00:00.000Z",
    ...overrides,
  };
}

const ROUTES: FakeRow[] = [
  {
    id: R1,
    nationality_id: NAT_SA,
    destination_country_id: C_TH,
    is_active: true,
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-19T10:00:00.000Z",
  },
  {
    id: R2,
    nationality_id: NAT_EG,
    destination_country_id: C_MY,
    is_active: true,
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-17T10:00:00.000Z",
  },
  // Inactive route with zero services.
  {
    id: R3,
    nationality_id: NAT_SA,
    destination_country_id: C_MY,
    is_active: false,
    created_at: "2026-12-01T10:00:00.000Z",
    updated_at: "2026-12-15T10:00:00.000Z",
  },
];

const ACTIVE_EMPTY_ROUTE: FakeRow = {
  id: R_EMPTY,
  nationality_id: NAT_EG,
  destination_country_id: C_TH,
  is_active: true,
  created_at: "2026-12-01T10:00:00.000Z",
  updated_at: "2026-12-01T10:00:00.000Z",
};

const SERVICES: FakeRow[] = [
  serviceRow({ id: S1 }),
  serviceRow({
    id: S2,
    service_type: "digital_arrival_card",
    government_fee_usd_cents: 1000,
    service_fee_usd_cents: 1000,
    updated_at: "2026-12-18T10:00:00.000Z",
  }),
  serviceRow({
    id: S3,
    route_id: R2,
    nationality_id: NAT_EG,
    destination_country_id: C_MY,
    government_fee_usd_cents: 9000,
    service_fee_usd_cents: 5000,
    is_active: false,
    updated_at: "2026-12-17T10:00:00.000Z",
  }),
  serviceRow({
    id: S4,
    route_id: R2,
    nationality_id: NAT_EG,
    destination_country_id: C_MY,
    service_type: "digital_arrival_card",
    government_fee_usd_cents: 500,
    service_fee_usd_cents: 500,
    updated_at: "2026-12-16T10:00:00.000Z",
  }),
];

const PACKAGES: FakeRow[] = [
  {
    id: P1,
    nationality_id: NAT_SA,
    destination_country_id: C_TH,
    name_en: "Thailand Arrival Bundle",
    is_active: true,
    service_fee_usd_cents: 4500,
  },
  {
    id: P2,
    nationality_id: NAT_EG,
    destination_country_id: C_MY,
    name_en: "Draft Package",
    is_active: false,
    service_fee_usd_cents: 9000,
  },
  {
    id: P3,
    nationality_id: NAT_EG,
    destination_country_id: C_MY,
    name_en: "Malaysia Express",
    is_active: true,
    service_fee_usd_cents: 500,
  },
  {
    id: P4,
    nationality_id: NAT_SA,
    destination_country_id: C_TH,
    name_en: "Thailand Express",
    is_active: true,
    service_fee_usd_cents: 4500,
  },
];

const PACKAGE_ITEMS: FakeRow[] = [
  { package_id: P1, service_id: S1 },
  { package_id: P1, service_id: S2 },
  { package_id: P2, service_id: S3 },
  { package_id: P3, service_id: S3 },
  { package_id: P4, service_id: S1 },
  { package_id: P4, service_id: S2 },
];

const VISA_PROCESSING_OPTIONS: FakeRow[] = [
  {
    service_id: S1,
    processing_level: "standard",
    is_enabled: true,
    processing_duration: 5,
    processing_duration_unit: "business_days",
  },
  {
    service_id: S3,
    processing_level: "standard",
    is_enabled: true,
    processing_duration: 7,
    processing_duration_unit: "calendar_days",
  },
];

const VISA_ENTRY_OPTIONS: FakeRow[] = [
  {
    service_id: S1,
    entry_type: "single",
    is_enabled: true,
    validity_days: 90,
    permitted_stay_days: 30,
  },
  {
    service_id: S3,
    entry_type: "single",
    is_enabled: true,
    validity_days: 90,
    permitted_stay_days: 30,
  },
];

const VISA_COMBINATIONS: FakeRow[] = [
  {
    service_id: S1,
    processing_level: "standard",
    entry_type: "single",
    is_enabled: true,
  },
  {
    service_id: S3,
    processing_level: "standard",
    entry_type: "single",
    is_enabled: true,
  },
];

const VISA_PRICE_RULES: FakeRow[] = [
  {
    service_id: S1,
    processing_level: "standard",
    entry_type: "single",
    min_age: 0,
    max_age: null,
    government_fee_usd_cents: 8500,
    service_fee_usd_cents: 4500,
  },
];

function createClient(
  overrides: Partial<Record<string, TableFixture>> = {},
  rpcHandlers: Record<string, RpcHandler> = {},
): FakeClient {
  return new FakeClient(
    {
      routes: { rows: ROUTES },
      services: { rows: SERVICES },
      nationalities: { rows: NATIONALITIES },
      countries: { rows: COUNTRIES },
      packages: { rows: PACKAGES },
      package_items: { rows: PACKAGE_ITEMS },
      visa_processing_options: { rows: VISA_PROCESSING_OPTIONS },
      visa_entry_options: { rows: VISA_ENTRY_OPTIONS },
      visa_combinations: { rows: VISA_COMBINATIONS },
      visa_price_rules: { rows: VISA_PRICE_RULES },
      activity_log: { rows: [] },
      ...overrides,
    },
    rpcHandlers,
  );
}

function asClient(client: FakeClient): SupabaseAdminClient {
  return client as unknown as SupabaseAdminClient;
}

const SUPER: ServiceActor = { id: "admin-super", role: "super_admin" };
const OPS: ServiceActor = { id: "admin-ops", role: "operations_admin" };
const SALES: ServiceActor = { id: "admin-sales", role: "sales_admin" };
const MARKETING: ServiceActor = { id: "admin-marketing", role: "marketing_admin" };

function queriesFor(
  client: FakeClient,
  table: string,
  op?: RecordedQuery["op"],
): RecordedQuery[] {
  return client.queries.filter(
    (query) => query.table === table && (!op || query.op === op),
  );
}

function expectNoDeletes(client: FakeClient): void {
  for (const query of client.queries) {
    expect(query.op).not.toBe("delete" as never);
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("services list access and data", () => {
  it("lets Super Admin and Operations Admin load the catalog with real counts", async () => {
    for (const admin of [SUPER, OPS]) {
      const client = createClient();
      const state = await loadServicesList(
        admin,
        asClient(client),
        EMPTY_SERVICE_FILTERS,
      );
      expect(state.status).toBe("ready");
      if (state.status !== "ready") continue;
      expect(state.summary).toEqual({ total: 4, active: 3, inactive: 1 });
      expect(state.services.map((item) => item.id)).toEqual([
        S1,
        S2,
        S3,
        S4,
      ]);
      expect(state.services[0]).toEqual({
        id: S1,
        nationalityId: NAT_SA,
        nationalityName: "Saudi Arabian",
        destinationCountryId: C_TH,
        destinationCountryName: "Thailand",
        serviceType: "visa",
        pricing: {
          kind: "visa_per_combination",
          enabledCombinationCount: 1,
          pricedCombinationCount: 1,
          pricingComplete: true,
        },
        isActive: true,
        updatedAt: "2026-12-19T10:00:00.000Z",
      });
      expect(state.services[1]).toEqual({
        id: S2,
        nationalityId: NAT_SA,
        nationalityName: "Saudi Arabian",
        destinationCountryId: C_TH,
        destinationCountryName: "Thailand",
        serviceType: "digital_arrival_card",
        pricing: {
          kind: "flat_fee",
          governmentFeeUsdCents: 1000,
          serviceFeeUsdCents: 1000,
          totalUsdCents: 2000,
        },
        isActive: true,
        updatedAt: "2026-12-18T10:00:00.000Z",
      });
      expect(state.services[2]).toMatchObject({
        nationalityName: "Egyptian",
        destinationCountryName: "Malaysia",
        serviceType: "visa",
        pricing: {
          kind: "visa_per_combination",
          enabledCombinationCount: 1,
          pricedCombinationCount: 0,
          pricingComplete: false,
        },
        isActive: false,
      });
    }
  });

  it("never reads Visa pricing from service_price_rules or legacy flat columns", async () => {
    const client = createClient({
      services: { rows: [serviceRow({ id: S1 })] },
      visa_processing_options: {
        rows: [VISA_PROCESSING_OPTIONS[0]],
      },
      visa_entry_options: { rows: [VISA_ENTRY_OPTIONS[0]] },
      visa_combinations: { rows: [VISA_COMBINATIONS[0]] },
      visa_price_rules: { rows: [] },
    });
    const state = await loadServicesList(
      SUPER,
      asClient(client),
      EMPTY_SERVICE_FILTERS,
    );
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    expect(state.services[0]).toMatchObject({
      serviceType: "visa",
      pricing: {
        kind: "visa_per_combination",
        enabledCombinationCount: 1,
        pricedCombinationCount: 0,
        pricingComplete: false,
      },
    });
    const tables = new Set(client.queries.map((query) => query.table));
    expect(tables.has("service_price_rules")).toBe(false);
    expect(tables.has("visa_processing_options")).toBe(true);
    expect(tables.has("visa_price_rules")).toBe(true);
  });

  it("loads Digital Arrival Card display pricing only from service_price_rules", async () => {
    const client = createClient({
      services: {
        rows: [
          serviceRow({
            id: S2,
            service_type: "digital_arrival_card",
            government_fee_usd_cents: 1000,
            service_fee_usd_cents: 1000,
          }),
        ],
      },
      service_price_rules: {
        rows: [
          {
            service_id: S2,
            min_age: 0,
            max_age: null,
            government_fee_usd_cents: 1200,
            service_fee_usd_cents: 300,
          },
        ],
      },
    });
    const state = await loadServicesList(
      SUPER,
      asClient(client),
      EMPTY_SERVICE_FILTERS,
    );
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    expect(state.services[0]).toMatchObject({
      serviceType: "digital_arrival_card",
      pricing: {
        kind: "flat_fee",
        governmentFeeUsdCents: 1200,
        serviceFeeUsdCents: 300,
        totalUsdCents: 1500,
      },
    });
    const tables = new Set(client.queries.map((query) => query.table));
    expect(tables.has("service_price_rules")).toBe(true);
    expect(tables.has("visa_processing_options")).toBe(false);
    expect(tables.has("visa_price_rules")).toBe(false);
  });

  it("denies Sales Admin and Marketing Admin before any query", async () => {
    for (const admin of [SALES, MARKETING]) {
      const client = createClient();
      const state = await loadServicesList(
        admin,
        asClient(client),
        EMPTY_SERVICE_FILTERS,
      );
      expect(state).toEqual({ status: "forbidden" });
      expect(client.queries).toEqual([]);
    }
  });

  it("returns an unavailable state instead of zero when the services query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const client = createClient({ services: { selectError: { code: "42501" } } });
    const state = await loadServicesList(
      SUPER,
      asClient(client),
      EMPTY_SERVICE_FILTERS,
    );
    expect(state).toEqual({
      status: "unavailable",
      summary: { total: null, active: null, inactive: null },
    });
    expect(errorSpy).toHaveBeenCalled();
  });

  it("returns an unavailable state when a reference lookup fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = createClient({
      countries: { rows: COUNTRIES, selectError: { code: "42P01" } },
    });
    const state = await loadServicesList(
      SUPER,
      asClient(client),
      EMPTY_SERVICE_FILTERS,
    );
    expect(state.status).toBe("unavailable");
    if (state.status === "unavailable") {
      expect(state.summary).toEqual({
        total: null,
        active: null,
        inactive: null,
      });
    }
  });

  it("returns a real zero summary and an empty list when the catalog has no rows", async () => {
    const client = createClient({ services: { rows: [] } });
    const state = await loadServicesList(
      SUPER,
      asClient(client),
      EMPTY_SERVICE_FILTERS,
    );
    expect(state).toEqual({
      status: "ready",
      summary: { total: 0, active: 0, inactive: 0 },
      services: [],
    });
  });

  it("fails closed when no server client is available", async () => {
    const state = await loadServicesList(
      SUPER,
      null,
      EMPTY_SERVICE_FILTERS,
    );
    expect(state).toEqual({
      status: "unavailable",
      summary: { total: null, active: null, inactive: null },
    });
  });

  it("applies search, type, and status filters against the loaded catalog", async () => {
    const client = createClient();
    const ready = async (filters: typeof EMPTY_SERVICE_FILTERS) => {
      const state = await loadServicesList(SUPER, asClient(client), filters);
      if (state.status !== "ready") throw new Error("expected ready");
      return {
        ids: state.services.map((item) => item.id),
        summary: state.summary,
      };
    };

    expect(
      await ready({ query: "saudi", serviceType: "", status: "" }),
    ).toEqual({ ids: [S1, S2], summary: { total: 4, active: 3, inactive: 1 } });

    expect(
      await ready({ query: "Malaysia", serviceType: "", status: "" }),
    ).toMatchObject({ ids: [S3, S4] });

    expect(
      await ready({
        query: "",
        serviceType: "digital_arrival_card",
        status: "",
      }),
    ).toMatchObject({ ids: [S2, S4] });

    expect(
      await ready({ query: "", serviceType: "", status: "inactive" }),
    ).toMatchObject({ ids: [S3] });

    expect(
      await ready({ query: "saudi", serviceType: "visa", status: "active" }),
    ).toMatchObject({ ids: [S1] });

    expect(
      await ready({ query: "no-such-place", serviceType: "", status: "" }),
    ).toEqual({
      ids: [],
      summary: { total: 4, active: 3, inactive: 1 },
    });
  });
});

describe("service reference data", () => {
  it("loads only active nationalities and countries for the create form", async () => {
    const client = createClient();
    const state = await loadServiceFormOptions(OPS, asClient(client));
    expect(state).toEqual({
      status: "ready",
      nationalities: [
        { id: NAT_EG, name: "Egyptian" },
        { id: NAT_SA, name: "Saudi Arabian" },
      ],
      countries: [
        { id: C_MY, name: "Malaysia" },
        { id: C_TH, name: "Thailand" },
      ],
    });
    for (const query of client.queries) {
      expect(query.filters).toContainEqual({
        op: "eq",
        column: "is_active",
        value: true,
      });
    }
    expect(client.queries.map((query) => query.table).sort()).toEqual([
      "countries",
      "nationalities",
    ]);
  });

  it("denies form options to unauthorized roles before any query", async () => {
    for (const admin of [SALES, MARKETING]) {
      const optionsClient = createClient();
      expect(
        await loadServiceFormOptions(admin, asClient(optionsClient)),
      ).toEqual({ status: "forbidden" });
      expect(optionsClient.queries).toEqual([]);
    }
  });

  it("returns unavailable when form options cannot be loaded", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = createClient({
      nationalities: { selectError: { code: "42501" } },
    });
    expect(
      await loadServiceFormOptions(SUPER, asClient(client)),
    ).toEqual({ status: "unavailable" });
  });
});

const RPC_SERVICE_ID = "99999999-9999-4999-8999-999999999999";
const RPC_ROUTE_ID = "99999999-9999-4999-8999-999999999998";
const WORKSPACE_SERVICE = "77777777-7777-4777-8777-777777777777";

function rpcCallsFor(client: FakeClient, fn: string): RecordedRpc[] {
  return client.rpcCalls.filter((call) => call.fn === fn);
}

function activeEmptyRouteClient(
  rpcHandlers: Record<string, RpcHandler> = {},
): FakeClient {
  return createClient(
    { routes: { rows: [ACTIVE_EMPTY_ROUTE] }, services: { rows: [] } },
    rpcHandlers,
  );
}

describe("createRoute", () => {
  it("creates a route with route_create and returns its identity", async () => {
    for (const admin of [SUPER, OPS]) {
      const client = createClient(
        {},
        { route_create: () => ({ data: RPC_ROUTE_ID, error: null }) },
      );
      const result = await createRoute(admin, asClient(client), {
        nationalityId: NAT_EG,
        destinationCountryId: C_TH,
      });
      expect(result).toEqual({
        ok: true,
        routeId: RPC_ROUTE_ID,
        nationalityId: NAT_EG,
        destinationCountryId: C_TH,
        message: "Route created.",
      });
      const calls = rpcCallsFor(client, "route_create");
      expect(calls).toHaveLength(1);
      expect(calls[0]?.args).toEqual({
        p_nationality_id: NAT_EG,
        p_destination_country_id: C_TH,
        p_actor_admin_id: admin.id,
      });
      expectNoDeletes(client);
    }
  });

  it("prevents duplicate route creation before the RPC", async () => {
    const client = createClient();
    const result = await createRoute(SUPER, asClient(client), {
      nationalityId: NAT_SA,
      destinationCountryId: C_TH,
    });
    expect(result).toEqual({
      ok: false,
      message: "A route already exists for this nationality and destination.",
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("maps a database duplicate error to a clear message", async () => {
    const client = createClient(
      {},
      {
        route_create: () => ({
          data: null,
          error: { code: "23505", message: "duplicate key value" },
        }),
      },
    );
    const result = await createRoute(SUPER, asClient(client), {
      nationalityId: NAT_EG,
      destinationCountryId: C_TH,
    });
    expect(result).toEqual({
      ok: false,
      message: "A route already exists for this nationality and destination.",
    });
  });

  it("validates required fields and active reference data before the RPC", async () => {
    const invalidClient = createClient();
    const invalid = await createRoute(SUPER, asClient(invalidClient), {
      nationalityId: "",
      destinationCountryId: "",
    });
    expect(invalid).toMatchObject({
      ok: false,
      message: "Please check the highlighted fields.",
      fieldErrors: {
        nationalityId: "Select an applicant nationality.",
        destinationCountryId: "Select a destination country.",
      },
    });
    expect(invalidClient.queries).toEqual([]);
    expect(invalidClient.rpcCalls).toEqual([]);

    const inactiveClient = createClient();
    const inactive = await createRoute(SUPER, asClient(inactiveClient), {
      nationalityId: NAT_INACTIVE,
      destinationCountryId: C_INACTIVE,
    });
    expect(inactive).toMatchObject({
      ok: false,
      fieldErrors: {
        nationalityId: "Select an active nationality.",
        destinationCountryId: "Select an active destination country.",
      },
    });
    expect(inactiveClient.rpcCalls).toEqual([]);
  });

  it("surfaces RPC validation errors", async () => {
    const client = createClient(
      {},
      {
        route_create: () => ({
          data: null,
          error: {
            code: "22023",
            message: "Select an active destination country.",
          },
        }),
      },
    );
    const result = await createRoute(SUPER, asClient(client), {
      nationalityId: NAT_EG,
      destinationCountryId: C_TH,
    });
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: {
        destinationCountryId: "Select an active destination country.",
      },
    });
  });

  it("handles unexpected database failures without exposing details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = createClient(
      {},
      {
        route_create: () => ({
          data: null,
          error: { code: "08006", message: "secret internal detail" },
        }),
      },
    );
    expect(
      await createRoute(SUPER, asClient(client), {
        nationalityId: NAT_EG,
        destinationCountryId: C_TH,
      }),
    ).toEqual({
      ok: false,
      message: "Something went wrong. Please try again.",
    });
  });

  it("denies Sales Admin and Marketing Admin before any query", async () => {
    for (const admin of [SALES, MARKETING]) {
      const client = createClient();
      const result = await createRoute(admin, asClient(client), {
        nationalityId: NAT_EG,
        destinationCountryId: C_TH,
      });
      expect(result).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(client.queries).toEqual([]);
      expect(client.rpcCalls).toEqual([]);
    }
  });
});

describe("setRouteActive", () => {
  it("activates and deactivates through route_set_active", async () => {
    const client = createClient(
      {},
      {
        route_set_active: (args) => ({
          data: {
            changed: true,
            message:
              args.p_is_active === true
                ? "Route activated."
                : "Route deactivated.",
          },
          error: null,
        }),
      },
    );
    expect(
      await setRouteActive(OPS, asClient(client), {
        routeId: R3,
        isActive: true,
      }),
    ).toEqual({
      ok: true,
      routeId: R3,
      message: "Route activated.",
    });
    expect(
      await setRouteActive(SUPER, asClient(client), {
        routeId: R1,
        isActive: false,
      }),
    ).toEqual({
      ok: true,
      routeId: R1,
      message: "Route deactivated.",
    });
    expect(rpcCallsFor(client, "route_set_active")).toEqual([
      {
        fn: "route_set_active",
        args: { p_route_id: R3, p_is_active: true, p_actor_admin_id: OPS.id },
      },
      {
        fn: "route_set_active",
        args: {
          p_route_id: R1,
          p_is_active: false,
          p_actor_admin_id: SUPER.id,
        },
      },
    ]);
    expectNoDeletes(client);
  });

  it("returns the idempotent message from the RPC", async () => {
    const client = createClient(
      {},
      {
        route_set_active: () => ({
          data: { changed: false, message: "Route is already inactive." },
          error: null,
        }),
      },
    );
    expect(
      await setRouteActive(SUPER, asClient(client), {
        routeId: R3,
        isActive: false,
      }),
    ).toEqual({
      ok: true,
      routeId: R3,
      message: "Route is already inactive.",
    });
  });

  it("maps forbidden and missing-route RPC errors", async () => {
    const forbiddenClient = createClient(
      {},
      {
        route_set_active: () => ({
          data: null,
          error: { code: "42501", message: "forbidden" },
        }),
      },
    );
    expect(
      await setRouteActive(SUPER, asClient(forbiddenClient), {
        routeId: R1,
        isActive: true,
      }),
    ).toEqual({
      ok: false,
      message: "You do not have permission to manage services.",
    });
    const missingClient = createClient(
      {},
      {
        route_set_active: () => ({
          data: null,
          error: { code: "P0002", message: "Route not found." },
        }),
      },
    );
    expect(
      await setRouteActive(SUPER, asClient(missingClient), {
        routeId: UNKNOWN_ID,
        isActive: true,
      }),
    ).toEqual({ ok: false, message: "Route not found." });
  });

  it("rejects malformed ids before any RPC call", async () => {
    const client = createClient();
    expect(
      await setRouteActive(SUPER, asClient(client), {
        routeId: "bad",
        isActive: true,
      }),
    ).toEqual({ ok: false, message: "Route not found." });
    expect(client.rpcCalls).toEqual([]);
  });

  it("denies Sales Admin and Marketing Admin before any query", async () => {
    for (const admin of [SALES, MARKETING]) {
      const client = createClient();
      expect(
        await setRouteActive(admin, asClient(client), {
          routeId: R1,
          isActive: false,
        }),
      ).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(client.rpcCalls).toEqual([]);
    }
  });
});

describe("setServiceActive", () => {
  it("activates and deactivates through the validated RPC", async () => {
    const client = createClient(
      {},
      {
        service_set_active: (args) => ({
          data: {
            changed: true,
            message:
              args.p_is_active === true
                ? "Service activated."
                : "Service deactivated.",
          },
          error: null,
        }),
      },
    );
    const activated = await setServiceActive(OPS, asClient(client), {
      serviceId: S3,
      isActive: true,
    });
    expect(activated).toEqual({
      ok: true,
      serviceId: S3,
      message: "Service activated.",
    });
    const deactivated = await setServiceActive(SUPER, asClient(client), {
      serviceId: S1,
      isActive: false,
    });
    expect(deactivated).toEqual({
      ok: true,
      serviceId: S1,
      message: "Service deactivated.",
    });
    expect(rpcCallsFor(client, "service_set_active")).toEqual([
      {
        fn: "service_set_active",
        args: { p_service_id: S3, p_is_active: true, p_actor_admin_id: OPS.id },
      },
      {
        fn: "service_set_active",
        args: {
          p_service_id: S1,
          p_is_active: false,
          p_actor_admin_id: SUPER.id,
        },
      },
    ]);
    expectNoDeletes(client);
  });

  it("returns the idempotent message from the RPC", async () => {
    const client = createClient(
      {},
      {
        service_set_active: () => ({
          data: { changed: false, message: "Service is already inactive." },
          error: null,
        }),
      },
    );
    expect(
      await setServiceActive(SUPER, asClient(client), {
        serviceId: S3,
        isActive: false,
      }),
    ).toEqual({
      ok: true,
      serviceId: S3,
      message: "Service is already inactive.",
    });
  });

  it("surfaces activation validation and package errors from the RPC", async () => {
    const message =
      'Cannot deactivate this service because it is included in active package(s) "Thailand Arrival Bundle". Deactivate the package first.';
    const client = createClient(
      {},
      {
        service_set_active: () => ({
          data: null,
          error: { code: "23514", message },
        }),
      },
    );
    expect(
      await setServiceActive(SUPER, asClient(client), {
        serviceId: S1,
        isActive: false,
      }),
    ).toEqual({ ok: false, message });
  });

  it("maps forbidden and missing-service RPC errors", async () => {
    const forbiddenClient = createClient(
      {},
      {
        service_set_active: () => ({
          data: null,
          error: { code: "42501", message: "forbidden" },
        }),
      },
    );
    expect(
      await setServiceActive(SUPER, asClient(forbiddenClient), {
        serviceId: S1,
        isActive: true,
      }),
    ).toEqual({
      ok: false,
      message: "You do not have permission to manage services.",
    });

    const missingClient = createClient(
      {},
      {
        service_set_active: () => ({
          data: null,
          error: { code: "P0002", message: "Service not found." },
        }),
      },
    );
    expect(
      await setServiceActive(SUPER, asClient(missingClient), {
        serviceId: UNKNOWN_ID,
        isActive: true,
      }),
    ).toEqual({ ok: false, message: "Service not found." });
  });

  it("rejects malformed ids before any RPC call", async () => {
    const client = createClient();
    expect(
      await setServiceActive(SUPER, asClient(client), {
        serviceId: "not-a-uuid",
        isActive: true,
      }),
    ).toEqual({ ok: false, message: "Service not found." });
    expect(client.rpcCalls).toEqual([]);
  });

  it("denies Sales Admin and Marketing Admin before any query", async () => {
    for (const admin of [SALES, MARKETING]) {
      const client = createClient();
      const result = await setServiceActive(admin, asClient(client), {
        serviceId: S1,
        isActive: true,
      });
      expect(result).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(client.rpcCalls).toEqual([]);
    }
  });

  it("never performs a physical delete in any covered operation", async () => {
    const client = createClient(
      {},
      {
        route_create: () => ({ data: RPC_ROUTE_ID, error: null }),
        service_save_price_rules: () => ({
          data: { mode: "effective" },
          error: null,
        }),
        service_set_active: () => ({
          data: { changed: true, message: "Service activated." },
          error: null,
        }),
      },
    );
    await createRoute(SUPER, asClient(client), {
      nationalityId: NAT_EG,
      destinationCountryId: C_TH,
    });
    await setServiceActive(SUPER, asClient(client), {
      serviceId: S3,
      isActive: true,
    });
    expectNoDeletes(client);
  });
});

describe("createRouteService", () => {
  it("creates a service with p_route_id and generates a default title", async () => {
    const client = activeEmptyRouteClient({
      service_create: () => ({ data: RPC_SERVICE_ID, error: null }),
    });
    const result = await createRouteService(SUPER, asClient(client), {
      routeId: R_EMPTY,
      serviceType: "digital_arrival_card",
      titleEn: "   ",
    });
    expect(result).toEqual({
      ok: true,
      serviceId: RPC_SERVICE_ID,
      message: "Service created. It is inactive until you activate it.",
    });
    const calls = rpcCallsFor(client, "service_create");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.args).toEqual({
      p_route_id: R_EMPTY,
      p_service_type: "digital_arrival_card",
      p_title_en: "Digital Arrival Card — Egyptian to Thailand",
      p_actor_admin_id: SUPER.id,
    });
    expect(calls[0]?.args).not.toHaveProperty("p_nationality_id");
    expect(calls[0]?.args).not.toHaveProperty("p_destination_country_id");
    expectNoDeletes(client);
  });

  it("trims a provided title and maps a database duplicate error", async () => {
    const client = activeEmptyRouteClient({
      service_create: () => ({
        data: null,
        error: { code: "23505", message: "duplicate key value" },
      }),
    });
    const result = await createRouteService(OPS, asClient(client), {
      routeId: R_EMPTY,
      serviceType: "visa",
      titleEn: "  Egypt Visa  ",
    });
    expect(rpcCallsFor(client, "service_create")[0]?.args.p_title_en).toBe(
      "Egypt Visa",
    );
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: {
        serviceType:
          "A service already exists for this nationality, destination, and service type.",
      },
    });
  });

  it("rejects duplicate service types before calling service_create", async () => {
    const client = createClient();
    const result = await createRouteService(SUPER, asClient(client), {
      routeId: R1,
      serviceType: "visa",
      titleEn: "",
    });
    expect(result).toMatchObject({
      ok: false,
      message:
        "A service already exists for this nationality, destination, and service type.",
      fieldErrors: {
        serviceType:
          "A service already exists for this nationality, destination, and service type.",
      },
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("rejects service creation on an inactive route before calling service_create", async () => {
    const client = createClient();
    const result = await createRouteService(SUPER, asClient(client), {
      routeId: R3,
      serviceType: "visa",
      titleEn: "",
    });
    expect(result).toEqual({
      ok: false,
      message:
        "Route is inactive. Activate the route before creating a service.",
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("maps a database inactive-route error", async () => {
    const client = activeEmptyRouteClient({
      service_create: () => ({
        data: null,
        error: {
          code: "23514",
          message:
            "Route is inactive. Activate the route before creating a service.",
        },
      }),
    });
    expect(
      await createRouteService(SUPER, asClient(client), {
        routeId: R_EMPTY,
        serviceType: "visa",
        titleEn: "",
      }),
    ).toEqual({
      ok: false,
      message:
        "Route is inactive. Activate the route before creating a service.",
    });
  });

  it("rejects initial flat fees for Visa services before querying or calling the RPC", async () => {
    const client = activeEmptyRouteClient({
      service_create: () => ({ data: RPC_SERVICE_ID, error: null }),
    });
    const result = await createRouteService(SUPER, asClient(client), {
      routeId: R_EMPTY,
      serviceType: "visa",
      titleEn: "",
      governmentFee: "10",
      serviceFee: "5",
    });
    expect(result).toMatchObject({
      ok: false,
      message:
        "Visa pricing is configured per processing and entry combination; initial flat fees are not allowed for Visa services.",
      fieldErrors: {
        governmentFee:
          "Visa pricing is configured per processing and entry combination; initial flat fees are not allowed for Visa services.",
        serviceFee:
          "Visa pricing is configured per processing and entry combination; initial flat fees are not allowed for Visa services.",
      },
    });
    expect(client.queries).toEqual([]);
    expect(client.rpcCalls).toEqual([]);
  });

  it("allows optional initial fees for Digital Arrival Card services", async () => {
    const client = activeEmptyRouteClient({
      service_create: () => ({ data: RPC_SERVICE_ID, error: null }),
    });
    const result = await createRouteService(OPS, asClient(client), {
      routeId: R_EMPTY,
      serviceType: "digital_arrival_card",
      titleEn: "",
      governmentFee: "10",
      serviceFee: "5.5",
    });
    expect(result.ok).toBe(true);
    expect(rpcCallsFor(client, "service_create")[0]?.args).toEqual({
      p_route_id: R_EMPTY,
      p_service_type: "digital_arrival_card",
      p_title_en: "Digital Arrival Card — Egyptian to Thailand",
      p_actor_admin_id: OPS.id,
      p_initial_government_fee_usd_cents: 1000,
      p_initial_service_fee_usd_cents: 550,
    });
  });

  it("rejects incomplete or malformed Digital Arrival Card initial fees", async () => {
    const client = activeEmptyRouteClient();
    const incomplete = await createRouteService(SUPER, asClient(client), {
      routeId: R_EMPTY,
      serviceType: "digital_arrival_card",
      titleEn: "",
      governmentFee: "10",
    });
    expect(incomplete).toMatchObject({
      ok: false,
      message: "Both initial fees must be provided together.",
      fieldErrors: {
        serviceFee: "Both initial fees must be provided together.",
      },
    });

    const malformed = await createRouteService(SUPER, asClient(client), {
      routeId: R_EMPTY,
      serviceType: "digital_arrival_card",
      titleEn: "",
      governmentFee: "12.345",
      serviceFee: "5",
    });
    expect(malformed).toMatchObject({
      ok: false,
      message: "Please check the highlighted fields.",
      fieldErrors: {
        governmentFee: "Enter at most two decimal places.",
      },
    });
    expect(client.queries).toEqual([]);
    expect(client.rpcCalls).toEqual([]);
  });

  it("validates route id and service type before querying", async () => {
    const client = createClient();
    expect(
      await createRouteService(SUPER, asClient(client), {
        routeId: "",
        serviceType: "eta",
        titleEn: "",
      }),
    ).toMatchObject({
      ok: false,
      message: "Please check the highlighted fields.",
      fieldErrors: {
        routeId: "Select a route before creating a service.",
        serviceType: "Select a valid service type.",
      },
    });
    expect(client.queries).toEqual([]);
    expect(client.rpcCalls).toEqual([]);
  });

  it("returns a clear error when the route does not exist", async () => {
    const client = createClient();
    const result = await createRouteService(SUPER, asClient(client), {
      routeId: UNKNOWN_ID,
      serviceType: "visa",
      titleEn: "",
    });
    expect(result).toEqual({
      ok: false,
      message: "Route not found. Create the route before creating a service.",
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("handles unexpected database failures without exposing details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const client = activeEmptyRouteClient({
      service_create: () => ({
        data: null,
        error: { code: "08006", message: "secret internal detail" },
      }),
    });
    expect(
      await createRouteService(SUPER, asClient(client), {
        routeId: R_EMPTY,
        serviceType: "visa",
        titleEn: "",
      }),
    ).toEqual({
      ok: false,
      message: "Something went wrong. Please try again.",
    });
  });

  it("denies Sales Admin and Marketing Admin before any query", async () => {
    for (const admin of [SALES, MARKETING]) {
      const client = createClient();
      const result = await createRouteService(admin, asClient(client), {
        routeId: R_EMPTY,
        serviceType: "visa",
        titleEn: "",
      });
      expect(result).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(client.queries).toEqual([]);
      expect(client.rpcCalls).toEqual([]);
    }
  });
});

describe("loadRoutesList and loadRouteWorkspace", () => {
  it("loads routes directly from the routes table, including zero-service and inactive routes", async () => {
    const client = createClient();
    const state = await loadRoutesList(
      SUPER,
      asClient(client),
      EMPTY_ROUTE_FILTERS,
    );
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    expect(state.routes).toHaveLength(3);

    const saTh = state.routes.find((route) => route.routeId === R1);
    expect(saTh).toMatchObject({
      nationalityName: "Saudi Arabian",
      destinationCountryName: "Thailand",
      routeIsActive: true,
      visaStatus: "active",
      digitalArrivalCardStatus: "active",
    });
    expect(saTh?.visa?.id).toBe(S1);
    expect(saTh?.visa?.pricing).toEqual({
      kind: "visa_per_combination",
      enabledCombinationCount: 1,
      pricedCombinationCount: 1,
      pricingComplete: true,
    });
    expect(saTh?.digitalArrivalCard?.id).toBe(S2);
    expect(saTh?.digitalArrivalCard?.pricing).toBeNull();

    const egMy = state.routes.find((route) => route.routeId === R2);
    expect(egMy).toMatchObject({
      routeIsActive: true,
      visaStatus: "inactive",
      digitalArrivalCardStatus: "active",
    });

    const inactiveEmpty = state.routes.find((route) => route.routeId === R3);
    expect(inactiveEmpty).toMatchObject({
      nationalityName: "Saudi Arabian",
      destinationCountryName: "Malaysia",
      routeIsActive: false,
      visa: null,
      digitalArrivalCard: null,
      visaStatus: "not_created",
      digitalArrivalCardStatus: "not_created",
    });

    // The routes table is the source; services are attached by route_id.
    const routeQueries = queriesFor(client, "routes");
    expect(routeQueries).toHaveLength(1);
    expect(routeQueries[0]?.op).toBe("select");
    const serviceQueries = queriesFor(client, "services");
    expect(serviceQueries).toHaveLength(1);
    expect(serviceQueries[0]?.filters).toContainEqual({
      op: "in",
      column: "route_id",
      value: [R1, R2, R3],
    });

    expect(state.nationalities.map((option) => option.id)).toEqual([
      NAT_EG,
      NAT_SA,
    ]);
    expect(state.countries.map((option) => option.id)).toEqual([C_MY, C_TH]);

    const filtered = await loadRoutesList(OPS, asClient(createClient()), {
      query: "egypt",
      nationalityId: "",
      destinationCountryId: "",
    });
    expect(filtered.status).toBe("ready");
    if (filtered.status === "ready") {
      expect(filtered.routes).toHaveLength(1);
      expect(filtered.routes[0]?.routeId).toBe(R2);
    }
  });

  it("denies unauthorized roles and fails closed on query errors", async () => {
    const client = createClient();
    expect(
      await loadRoutesList(SALES, asClient(client), EMPTY_ROUTE_FILTERS),
    ).toEqual({ status: "forbidden" });
    expect(client.queries).toEqual([]);

    vi.spyOn(console, "error").mockImplementation(() => {});
    const failingRoutes = createClient({
      routes: { rows: ROUTES, selectError: { code: "08006" } },
    });
    expect(
      await loadRoutesList(SUPER, asClient(failingRoutes), EMPTY_ROUTE_FILTERS),
    ).toEqual({ status: "unavailable" });

    const failingServices = createClient({
      services: { rows: SERVICES, selectError: { code: "08006" } },
    });
    expect(
      await loadRoutesList(
        SUPER,
        asClient(failingServices),
        EMPTY_ROUTE_FILTERS,
      ),
    ).toEqual({ status: "unavailable" });
  });

  it("loads the stored route and its services by route_id", async () => {
    const client = createClient();
    const state = await loadRouteWorkspace(
      SUPER,
      asClient(client),
      NAT_SA,
      C_TH,
    );
    expect(state).toMatchObject({
      status: "ready",
      routeId: R1,
      routeIsActive: true,
      nationalityName: "Saudi Arabian",
      destinationCountryName: "Thailand",
    });
    if (state.status !== "ready") return;
    expect(state.visa?.id).toBe(S1);
    expect(state.visa?.pricing).toEqual({
      kind: "visa_per_combination",
      enabledCombinationCount: 1,
      pricedCombinationCount: 1,
      pricingComplete: true,
    });
    expect(state.digitalArrivalCard?.id).toBe(S2);
    expect(state.digitalArrivalCard?.pricing).toBeNull();

    const routeWorkspaceTables = new Set(
      client.queries.map((query) => query.table),
    );
    expect(routeWorkspaceTables.has("visa_processing_options")).toBe(true);
    expect(routeWorkspaceTables.has("visa_price_rules")).toBe(true);
    expect(routeWorkspaceTables.has("service_price_rules")).toBe(false);

    const serviceQueries = queriesFor(client, "services");
    expect(serviceQueries).toHaveLength(1);
    expect(serviceQueries[0]?.filters).toEqual([
      { op: "eq", column: "route_id", value: R1 },
    ]);
  });

  it("loads an inactive route with zero services", async () => {
    const state = await loadRouteWorkspace(
      SUPER,
      asClient(createClient()),
      NAT_SA,
      C_MY,
    );
    expect(state).toMatchObject({
      status: "ready",
      routeId: R3,
      routeIsActive: false,
      visa: null,
      digitalArrivalCard: null,
    });
  });

  it("returns not_found for unknown or malformed route ids", async () => {
    const client = createClient();
    expect(
      await loadRouteWorkspace(SUPER, asClient(client), NAT_EG, C_TH),
    ).toEqual({ status: "not_found" });

    const malformed = createClient();
    expect(
      await loadRouteWorkspace(SUPER, asClient(malformed), "bad", C_TH),
    ).toEqual({ status: "not_found" });
    expect(malformed.queries).toEqual([]);
  });

  it("denies unauthorized roles", async () => {
    const client = createClient();
    expect(
      await loadRouteWorkspace(MARKETING, asClient(client), NAT_SA, C_TH),
    ).toEqual({ status: "forbidden" });
    expect(client.queries).toEqual([]);
  });
});

function workspaceService(overrides: FakeRow = {}): FakeRow {
  return {
    ...serviceRow({ id: WORKSPACE_SERVICE }),
    title_en: "Visa — Saudi Arabian to Thailand",
    title_ar: null,
    description_en: "Description",
    description_ar: null,
    processing_time_min_days: 2,
    processing_time_max_days: 4,
    processing_time_unit: "business_days",
    visa_validity_days: 90,
    permitted_stay_days: 30,
    entry_type: "single",
    current_requirement_version_id: null,
    ...overrides,
  };
}

describe("loadServiceWorkspace", () => {
  it("loads an inactive service without pending changes", async () => {
    const client = createClient({
      services: { rows: [workspaceService({ is_active: false })] },
    });
    const state = await loadServiceWorkspace(
      SUPER,
      asClient(client),
      WORKSPACE_SERVICE,
    );
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    expect(state.service).toMatchObject({
      id: WORKSPACE_SERVICE,
      nationalityName: "Saudi Arabian",
      destinationCountryName: "Thailand",
      serviceType: "visa",
      isActive: false,
      effectivePriceRules: [],
      pendingConfig: null,
      pendingPriceRules: null,
      requirementDraft: [],
      appliedRequirementVersion: null,
      requirementDraftDiffers: false,
      hasPendingChanges: false,
      pendingSections: {
        general: false,
        processing: false,
        pricing: false,
        requirements: false,
      },
    });
    expect(state.service.effectiveConfig).toMatchObject({
      titleEn: "Visa — Saudi Arabian to Thailand",
      processingTimeMinDays: 2,
      processingTimeMaxDays: 4,
      processingTimeUnit: "business_days",
      visaValidityDays: 90,
      permittedStayDays: 30,
      entryType: "single",
    });
  });

  it("loads pending config, pending pricing, applied version, and working copy for a DAC", async () => {
    const client = createClient({
      services: {
        rows: [
          workspaceService({
            service_type: "digital_arrival_card",
            is_active: true,
            current_requirement_version_id: "applied-v",
            visa_validity_days: null,
            permitted_stay_days: null,
            entry_type: null,
          }),
        ],
      },
      service_price_rules: {
        rows: [
          {
            service_id: WORKSPACE_SERVICE,
            min_age: 0,
            max_age: null,
            government_fee_usd_cents: 8000,
            service_fee_usd_cents: 4000,
          },
        ],
      },
      service_pending_configs: {
        rows: [
          {
            service_id: WORKSPACE_SERVICE,
            title_en: "Pending title",
            title_ar: "عنوان",
            description_en: null,
            description_ar: null,
            processing_time_min_days: 3,
            processing_time_max_days: 6,
            processing_time_unit: "calendar_days",
            visa_validity_days: null,
            permitted_stay_days: null,
            entry_type: null,
          },
        ],
      },
      service_pending_price_rules: {
        rows: [
          {
            service_id: WORKSPACE_SERVICE,
            min_age: 0,
            max_age: null,
            government_fee_usd_cents: 9000,
            service_fee_usd_cents: 5000,
          },
        ],
      },
      service_requirement_versions: {
        rows: [
          {
            id: "draft-v",
            service_id: WORKSPACE_SERVICE,
            version_number: null,
            status: "draft",
            applied_at: null,
            applied_by: null,
          },
          {
            id: "applied-v",
            service_id: WORKSPACE_SERVICE,
            version_number: 2,
            status: "applied",
            applied_at: "2026-12-18T10:00:00.000Z",
            applied_by: "admin-super",
          },
        ],
      },
      service_requirements: {
        rows: [
          {
            id: "req-draft",
            version_id: "draft-v",
            requirement_key: "passport_copy",
            category: "document",
            name_en: "Passport scan",
            name_ar: null,
            field_type: null,
            document_type_key: "passport",
            sharing_scope: "shared",
            allowed_formats: ["pdf", "jpg"],
            max_file_size_mb: 10,
            max_file_count: 2,
            display_order: 0,
          },
          {
            id: "req-applied",
            version_id: "applied-v",
            requirement_key: "passport_copy",
            category: "document",
            name_en: "Passport copy",
            name_ar: null,
            field_type: null,
            document_type_key: "passport",
            sharing_scope: "shared",
            allowed_formats: ["pdf", "jpg"],
            max_file_size_mb: 10,
            max_file_count: 2,
            display_order: 0,
          },
        ],
      },
      requirement_conditions: {
        rows: [
          {
            requirement_id: "req-draft",
            condition_type: "gender",
            gender_value: "female",
            age_value: null,
          },
        ],
      },
      requirement_options: { rows: [] },
      requirement_document_types: {
        rows: [
          {
            key: "passport",
            name_en: "Passport",
            name_ar: null,
            category_key: "identity_documents",
            is_active: true,
          },
        ],
      },
      document_categories: {
        rows: [
          {
            key: "identity_documents",
            name_en: "Identity Documents",
            name_ar: "وثائق الهوية",
            is_active: true,
          },
        ],
      },
    });

    const state = await loadServiceWorkspace(
      OPS,
      asClient(client),
      WORKSPACE_SERVICE,
    );
    expect(state.status).toBe("ready");
    if (state.status !== "ready") return;
    const service = state.service;
    expect(service.effectivePriceRules).toEqual([
      {
        minAge: 0,
        maxAge: null,
        governmentFeeUsdCents: 8000,
        serviceFeeUsdCents: 4000,
      },
    ]);
    expect(service.pendingConfig).toMatchObject({
      titleEn: "Pending title",
      titleAr: "عنوان",
      processingTimeMinDays: 3,
      processingTimeUnit: "calendar_days",
      entryType: null,
    });
    expect(service.pendingPriceRules).toEqual([
      {
        minAge: 0,
        maxAge: null,
        governmentFeeUsdCents: 9000,
        serviceFeeUsdCents: 5000,
      },
    ]);
    expect(service.visaConfig).toBeNull();
    expect(service.pendingRecoveryRequired).toBe(false);
    expect(service.applyPendingReady).toBe(true);
    const workspaceTables = new Set(client.queries.map((query) => query.table));
    expect(workspaceTables.has("service_price_rules")).toBe(true);
    expect(workspaceTables.has("service_pending_price_rules")).toBe(true);
    expect(workspaceTables.has("visa_processing_options")).toBe(false);
    expect(workspaceTables.has("visa_pending_config_state")).toBe(false);
    expect(service.appliedRequirementVersion).toMatchObject({
      id: "applied-v",
      versionNumber: 2,
      appliedBy: "admin-super",
    });
    expect(service.appliedRequirementVersion?.requirements[0]?.nameEn).toBe(
      "Passport copy",
    );
    expect(service.requirementDraft[0]).toMatchObject({
      key: "passport_copy",
      nameEn: "Passport scan",
      documentTypeKey: "passport",
      allowedFormats: ["pdf", "jpg"],
      maxFileCount: 2,
      conditions: [{ type: "gender", gender: "female" }],
    });
    expect(service.requirementDraftDiffers).toBe(true);
    expect(service.hasPendingChanges).toBe(true);
    expect(service.pendingSections).toEqual({
      general: true,
      processing: true,
      pricing: true,
      requirements: true,
    });
    expect(service.documentTypes).toEqual([
      {
        key: "passport",
        nameEn: "Passport",
        nameAr: null,
        categoryKey: "identity_documents",
        isActive: true,
      },
    ]);
    expect(service.documentCategories).toEqual([
      {
        key: "identity_documents",
        nameEn: "Identity Documents",
        nameAr: "وثائق الهوية",
        isActive: true,
      },
    ]);
  });

  it("denies unauthorized roles and returns not_found for bad ids", async () => {
    const client = createClient();
    expect(
      await loadServiceWorkspace(SALES, asClient(client), WORKSPACE_SERVICE),
    ).toEqual({ status: "forbidden" });
    expect(client.queries).toEqual([]);
    expect(
      await loadServiceWorkspace(SUPER, asClient(createClient()), "bad"),
    ).toEqual({ status: "not_found" });
  });
});

describe("workspace save functions", () => {
  it("saves general config as a pending patch for active services", async () => {
    const client = createClient(
      {},
      {
        service_save_config: () => ({
          data: { mode: "pending", updated_at: NOW_ISO },
          error: null,
        }),
      },
    );
    const result = await saveGeneralConfig(SUPER, asClient(client), S1, {
      titleEn: "  Updated title  ",
      titleAr: "",
      descriptionEn: "Description",
      descriptionAr: "",
    });
    expect(result).toMatchObject({ ok: true, mode: "pending" });
    expect(rpcCallsFor(client, "service_save_config")[0]?.args).toEqual({
      p_service_id: S1,
      p_patch: {
        title_en: "Updated title",
        title_ar: "",
        description_en: "Description",
        description_ar: "",
      },
      p_actor_admin_id: SUPER.id,
    });
  });

  it("rejects a blank title without calling the RPC", async () => {
    const client = createClient();
    const result = await saveGeneralConfig(SUPER, asClient(client), S1, {
      titleEn: "   ",
      titleAr: "",
      descriptionEn: "",
      descriptionAr: "",
    });
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: { titleEn: "Enter a service title." },
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("rejects Visa processing configuration before calling service_save_config", async () => {
    const client = createClient(
      {},
      {
        service_save_config: () => ({
          data: { mode: "effective" },
          error: null,
        }),
      },
    );
    const result = await saveProcessingConfig(
      OPS,
      asClient(client),
      S3,
      "visa",
      {
        processingTimeMinDays: "3",
        processingTimeMaxDays: "5",
        processingTimeUnit: "business_days",
        visaValidityDays: "90",
        permittedStayDays: "30",
        entryType: "multiple",
      },
    );
    expect(result).toMatchObject({
      ok: false,
      message:
        "Visa processing times, validity, stay, and entry type are configured through Visa processing options, entry options, and combinations.",
    });
    expect(client.queries).toEqual([]);
    expect(client.rpcCalls).toEqual([]);

    // Even if a caller mislabels a Visa service as a Digital Arrival Card,
    // the stored service type prevents the legacy configuration RPC.
    const spoofedClient = createClient(
      {},
      {
        service_save_config: () => ({
          data: { mode: "effective" },
          error: null,
        }),
      },
    );
    const spoofed = await saveProcessingConfig(
      OPS,
      asClient(spoofedClient),
      S3,
      "digital_arrival_card",
      {
        processingTimeMinDays: "3",
        processingTimeMaxDays: "5",
        processingTimeUnit: "business_days",
        visaValidityDays: "",
        permittedStayDays: "",
        entryType: "",
      },
    );
    expect(spoofed).toMatchObject({
      ok: false,
      message:
        "Visa processing times, validity, stay, and entry type are configured through Visa processing options, entry options, and combinations.",
    });
    expect(spoofedClient.rpcCalls).toEqual([]);
  });

  it("never allows visa-only travel fields for Digital Arrival Card services", async () => {
    const client = createClient();
    const rejected = await saveProcessingConfig(
      SUPER,
      asClient(client),
      S2,
      "digital_arrival_card",
      {
        processingTimeMinDays: "1",
        processingTimeMaxDays: "2",
        processingTimeUnit: "calendar_days",
        visaValidityDays: "90",
        permittedStayDays: "",
        entryType: "",
      },
    );
    expect(rejected).toMatchObject({
      ok: false,
      message:
        "Visa-specific travel fields are not allowed for Digital Arrival Card services.",
      fieldErrors: {
        visaValidityDays:
          "Visa-specific travel fields are not allowed for Digital Arrival Card services.",
      },
    });
    expect(client.rpcCalls).toEqual([]);

    const okClient = createClient(
      {},
      {
        service_save_config: () => ({
          data: { mode: "effective" },
          error: null,
        }),
      },
    );
    const accepted = await saveProcessingConfig(
      SUPER,
      asClient(okClient),
      S2,
      "digital_arrival_card",
      {
        processingTimeMinDays: "1",
        processingTimeMaxDays: "2",
        processingTimeUnit: "calendar_days",
        visaValidityDays: "",
        permittedStayDays: "",
        entryType: "",
      },
    );
    expect(accepted.ok).toBe(true);
    expect(
      rpcCallsFor(okClient, "service_save_config")[0]?.args.p_patch,
    ).toEqual({
      processing_time_min_days: 1,
      processing_time_max_days: 2,
      processing_time_unit: "calendar_days",
    });
  });

  it("validates the processing range before saving", async () => {
    const client = createClient();
    const result = await saveProcessingConfig(
      SUPER,
      asClient(client),
      S2,
      "digital_arrival_card",
      {
        processingTimeMinDays: "5",
        processingTimeMaxDays: "3",
        processingTimeUnit: "calendar_days",
        visaValidityDays: "",
        permittedStayDays: "",
        entryType: "",
      },
    );
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: {
        processingTimeMaxDays:
          "Maximum processing time must be greater than or equal to the minimum.",
      },
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("converts age price rules to integer cents and sorts by minimum age", async () => {
    const client = createClient(
      {},
      {
        service_save_price_rules: () => ({
          data: { mode: "effective", rule_count: 2 },
          error: null,
        }),
      },
    );
    const result = await saveServicePriceRules(SUPER, asClient(client), S2, [
      { minAge: 18, maxAge: null, governmentFee: "85", serviceFee: "45.5" },
      { minAge: 0, maxAge: 17, governmentFee: "50", serviceFee: "20" },
    ]);
    expect(result).toMatchObject({ ok: true, mode: "effective" });
    expect(rpcCallsFor(client, "service_save_price_rules")[0]?.args).toEqual({
      p_service_id: S2,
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
  });

  it("rejects Visa services before calling service_save_price_rules", async () => {
    const client = createClient(
      {},
      {
        service_save_price_rules: () => ({
          data: { mode: "effective", rule_count: 1 },
          error: null,
        }),
      },
    );
    const result = await saveServicePriceRules(SUPER, asClient(client), S1, [
      { minAge: 0, maxAge: null, governmentFee: "10", serviceFee: "5" },
    ]);
    expect(result).toMatchObject({
      ok: false,
      message:
        "Visa pricing is configured per processing and entry combination through visa_save_price_rules.",
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("rejects overlapping, gapped, and malformed age rules before the RPC", async () => {
    const client = createClient();
    const gap = await saveServicePriceRules(SUPER, asClient(client), S2, [
      { minAge: 0, maxAge: 5, governmentFee: "10", serviceFee: "5" },
      { minAge: 7, maxAge: null, governmentFee: "10", serviceFee: "5" },
    ]);
    expect(gap.ok).toBe(false);
    if (!gap.ok) expect(gap.fieldErrors?.rules).toMatch(/gap/i);

    const overlap = await saveServicePriceRules(SUPER, asClient(client), S2, [
      { minAge: 0, maxAge: 18, governmentFee: "10", serviceFee: "5" },
      { minAge: 18, maxAge: null, governmentFee: "10", serviceFee: "5" },
    ]);
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) expect(overlap.fieldErrors?.rules).toMatch(/overlap/i);

    const malformed = await saveServicePriceRules(
      SUPER,
      asClient(client),
      S2,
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

  it("surfaces package constraint errors from the price RPC", async () => {
    const message =
      'Cannot change the Blu Visa service fee because active package "Thailand Arrival Bundle" would exceed the combined service fees of its services. Lower the package fee first.';
    const client = createClient(
      {},
      {
        service_save_price_rules: () => ({
          data: null,
          error: { code: "23514", message },
        }),
      },
    );
    const result = await saveServicePriceRules(SUPER, asClient(client), S2, [
      { minAge: 0, maxAge: null, governmentFee: "80", serviceFee: "30" },
    ]);
    expect(result).toMatchObject({
      ok: false,
      message,
      fieldErrors: { rules: message },
    });
  });

  it("saves the requirement working copy with category-specific shapes", async () => {
    const client = createClient(
      {
        requirement_document_types: {
          rows: [
            { key: "passport", name_en: "Passport", name_ar: null },
            { key: "personal_photograph", name_en: "Photo", name_ar: null },
          ],
        },
      },
      {
        service_save_requirement_draft: () => ({
          data: { draft_version_id: "draft-v", requirement_count: 2 },
          error: null,
        }),
      },
    );
    const requirements: ServiceRequirementInput[] = [
      {
        key: "arrival_date",
        category: "traveler_information",
        nameEn: "Arrival date",
        nameAr: "",
        fieldType: "date",
        documentTypeKey: null,
        sharingScope: "service_specific",
        allowedFormats: [],
        maxFileSizeMb: null,
        maxFileCount: null,
        displayOrder: 0,
        conditions: [{ type: "min_age", age: 18 }],
        options: [],
      },
      {
        key: "passport_copy",
        category: "document",
        nameEn: "Passport copy",
        nameAr: "",
        fieldType: null,
        documentTypeKey: "passport",
        sharingScope: "shared",
        allowedFormats: ["pdf", "jpg"],
        maxFileSizeMb: 10,
        maxFileCount: 2,
        displayOrder: 1,
        conditions: [{ type: "gender", gender: "female" }],
        options: [],
      },
    ];
    const result = await saveRequirementDraft(
      SUPER,
      asClient(client),
      S1,
      requirements,
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.message).toContain("2 requirements");
    const args = rpcCallsFor(client, "service_save_requirement_draft")[0]?.args;
    expect(args?.p_service_id).toBe(S1);
    expect(args?.p_actor_admin_id).toBe(SUPER.id);
    expect(args?.p_requirements).toEqual([
      {
        key: "arrival_date",
        category: "traveler_information",
        name_en: "Arrival date",
        name_ar: "",
        field_type: "date",
        document_type_key: null,
        sharing_scope: "service_specific",
        allowed_formats: null,
        max_file_size_mb: null,
        max_file_count: null,
        display_order: 0,
        conditions: [{ type: "min_age", age: 18 }],
        options: [],
      },
      {
        key: "passport_copy",
        category: "document",
        name_en: "Passport copy",
        name_ar: "",
        field_type: null,
        document_type_key: "passport",
        sharing_scope: "shared",
        allowed_formats: ["pdf", "jpg"],
        max_file_size_mb: 10,
        max_file_count: 2,
        display_order: 1,
        conditions: [{ type: "gender", gender: "female" }],
        options: [],
      },
    ]);
  });

  it("rejects invalid requirements before the RPC", async () => {
    const client = createClient({
      requirement_document_types: {
        rows: [{ key: "passport", name_en: "Passport", name_ar: null }],
      },
    });
    const missingCount: ServiceRequirementInput[] = [
      {
        key: "passport_copy",
        category: "document",
        nameEn: "Passport copy",
        nameAr: "",
        fieldType: null,
        documentTypeKey: "passport",
        sharingScope: "service_specific",
        allowedFormats: ["pdf"],
        maxFileSizeMb: 10,
        maxFileCount: null,
        displayOrder: 0,
        conditions: [],
        options: [],
      },
    ];
    const result = await saveRequirementDraft(
      SUPER,
      asClient(client),
      S1,
      missingCount,
    );
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: {
        "requirements.0.maxFileCount":
          "Enter a maximum file count of one or more.",
      },
    });
    expect(client.rpcCalls).toEqual([]);

    const unknownType = await saveRequirementDraft(
      SUPER,
      asClient(client),
      S1,
      [{ ...missingCount[0], documentTypeKey: "unknown_type", maxFileCount: 1 }],
    );
    expect(unknownType).toMatchObject({
      ok: false,
      fieldErrors: {
        "requirements.0.documentTypeKey": "Select a configured document type.",
      },
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("applies requirement drafts and pending changes through the RPCs", async () => {
    const client = createClient(
      {},
      {
        service_apply_requirement_draft: () => ({
          data: { applied: true, version_number: 2, requirement_count: 3 },
          error: null,
        }),
        service_apply_pending_changes: () => ({
          data: { applied: true, requirement_result: { applied: true } },
          error: null,
        }),
      },
    );
    expect(
      await applyRequirementDraft(SUPER, asClient(client), S1),
    ).toMatchObject({
      ok: true,
      applied: true,
      message: "Requirement version 2 applied.",
    });
    expect(await applyPendingChanges(OPS, asClient(client), S1)).toMatchObject({
      ok: true,
      applied: true,
      message: "Pending changes applied.",
    });
    expect(
      rpcCallsFor(client, "service_apply_requirement_draft")[0]?.args,
    ).toEqual({ p_service_id: S1, p_actor_admin_id: SUPER.id });
    expect(
      rpcCallsFor(client, "service_apply_pending_changes")[0]?.args,
    ).toEqual({ p_service_id: S1, p_actor_admin_id: OPS.id });

    const unchanged = createClient(
      {},
      {
        service_apply_requirement_draft: () => ({
          data: { applied: false, message: "No requirement changes to apply." },
          error: null,
        }),
      },
    );
    expect(
      await applyRequirementDraft(SUPER, asClient(unchanged), S1),
    ).toMatchObject({ ok: true, applied: false });
  });

  it("surfaces apply validation errors", async () => {
    const message =
      "Complete the processing time range and unit before applying changes.";
    const client = createClient(
      {},
      {
        service_apply_pending_changes: () => ({
          data: null,
          error: { code: "23514", message },
        }),
      },
    );
    expect(await applyPendingChanges(SUPER, asClient(client), S1)).toEqual({
      ok: false,
      message,
    });
  });

  it("rejects requirements that select an inactive document type before the RPC", async () => {
    const client = createClient({
      requirement_document_types: {
        rows: [
          {
            key: "passport",
            name_en: "Passport",
            name_ar: null,
            category_key: "identity_documents",
            is_active: true,
          },
          {
            key: "legacy_photo",
            name_en: "Legacy photo",
            name_ar: null,
            category_key: "identity_documents",
            is_active: false,
          },
        ],
      },
    });
    const requirement: ServiceRequirementInput = {
      key: "legacy_photo_copy",
      category: "document",
      nameEn: "Legacy photo copy",
      nameAr: "",
      fieldType: null,
      documentTypeKey: "legacy_photo",
      sharingScope: "service_specific",
      allowedFormats: ["pdf"],
      maxFileSizeMb: 10,
      maxFileCount: 1,
      displayOrder: 0,
      conditions: [],
      options: [],
    };
    const result = await saveRequirementDraft(SUPER, asClient(client), S1, [
      requirement,
    ]);
    expect(result).toMatchObject({
      ok: false,
      fieldErrors: {
        "requirements.0.documentTypeKey":
          "Inactive document types cannot be selected for service requirements.",
      },
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("denies Sales Admin and Marketing Admin on every workspace mutation", async () => {
    for (const admin of [SALES, MARKETING]) {
      const client = createClient();
      expect(
        await saveGeneralConfig(admin, asClient(client), S1, {
          titleEn: "Title",
          titleAr: "",
          descriptionEn: "",
          descriptionAr: "",
        }),
      ).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(
        await saveProcessingConfig(admin, asClient(client), S1, "visa", {
          processingTimeMinDays: "1",
          processingTimeMaxDays: "2",
          processingTimeUnit: "calendar_days",
          visaValidityDays: "30",
          permittedStayDays: "15",
          entryType: "single",
        }),
      ).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(
        await saveServicePriceRules(admin, asClient(client), S1, [
          { minAge: 0, maxAge: null, governmentFee: "10", serviceFee: "5" },
        ]),
      ).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(
        await saveRequirementDraft(admin, asClient(client), S1, []),
      ).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(
        await applyRequirementDraft(admin, asClient(client), S1),
      ).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(await applyPendingChanges(admin, asClient(client), S1)).toEqual({
        ok: false,
        message: "You do not have permission to manage services.",
      });
      expect(client.queries).toEqual([]);
      expect(client.rpcCalls).toEqual([]);
    }
  });
});
