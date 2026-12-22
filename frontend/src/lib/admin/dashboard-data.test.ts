import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SupabaseAdminClient } from "@/lib/supabase/admin";

const { loadDashboardData } = await import("./dashboard-data");
const { getDashboardQuickActions } = await import("./dashboard");
type DashboardAdmin = import("./dashboard-data").DashboardAdmin;

type FakeRow = Record<string, unknown>;
type TableFixture = {
  rows?: FakeRow[];
  count?: number;
  error?: { code: string };
};
type RecordedFilter =
  | { op: "eq" | "gte"; column: string; value: unknown }
  | { op: "in"; column: string; value: unknown[] };
type RecordedQuery = {
  table: string;
  columns: string;
  options?: { count?: string; head?: boolean };
  filters: RecordedFilter[];
  order?: { column: string; ascending: boolean };
  limit?: number;
};
type FakeResult = {
  data: FakeRow[] | null;
  count: number | null;
  error: { code: string } | null;
};

class FakeQuery implements PromiseLike<FakeResult> {
  readonly record: RecordedQuery;

  constructor(
    private readonly client: FakeClient,
    table: string,
  ) {
    this.record = { table, columns: "", filters: [] };
    client.queries.push(this.record);
  }

  select(columns: string, options?: { count?: string; head?: boolean }) {
    this.record.columns = columns;
    this.record.options = options;
    return this;
  }

  eq(column: string, value: unknown) {
    this.record.filters.push({ op: "eq", column, value });
    return this;
  }

  gte(column: string, value: unknown) {
    this.record.filters.push({ op: "gte", column, value });
    return this;
  }

  in(column: string, value: unknown[]) {
    this.record.filters.push({ op: "in", column, value });
    return this;
  }

  order(column: string, options: { ascending: boolean }) {
    this.record.order = { column, ascending: options.ascending };
    return this;
  }

  limit(value: number) {
    this.record.limit = value;
    return this;
  }

  private execute(): FakeResult {
    const fixture = this.client.tables[this.record.table];
    if (!fixture) {
      return { data: null, count: null, error: { code: "42P01" } };
    }
    if (fixture.error) {
      return { data: null, count: null, error: fixture.error };
    }

    let rows = [...(fixture.rows ?? [])];
    for (const filter of this.record.filters) {
      rows = rows.filter((row) => {
        const value = row[filter.column];
        if (filter.op === "eq") return value === filter.value;
        if (filter.op === "gte") return String(value) >= String(filter.value);
        return (filter.value as unknown[]).includes(value);
      });
    }

    if (this.record.options?.count || this.record.options?.head) {
      return {
        data: null,
        count: fixture.count ?? rows.length,
        error: null,
      };
    }

    if (this.record.order) {
      const { column, ascending } = this.record.order;
      rows.sort((a, b) => {
        const left = String(a[column] ?? "");
        const right = String(b[column] ?? "");
        if (left === right) return 0;
        return left < right
          ? ascending
            ? -1
            : 1
          : ascending
            ? 1
            : -1;
      });
    }

    if (typeof this.record.limit === "number") {
      rows = rows.slice(0, this.record.limit);
    }

    return { data: rows, count: null, error: null };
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

class FakeClient {
  queries: RecordedQuery[] = [];

  constructor(public readonly tables: Record<string, TableFixture>) {}

  from(table: string) {
    return new FakeQuery(this, table);
  }
}

const NOW = new Date("2026-12-19T12:00:00.000Z");

const SUPER_ADMIN: DashboardAdmin = {
  id: "super-1",
  fullName: "Ava Super",
  role: "super_admin",
};
const SALES_ADMIN: DashboardAdmin = {
  id: "sales-1",
  fullName: "Sam Sales",
  role: "sales_admin",
};
const OPERATIONS_ADMIN: DashboardAdmin = {
  id: "ops-1",
  fullName: "Omar Ops",
  role: "operations_admin",
};
const MARKETING_ADMIN: DashboardAdmin = {
  id: "marketing-1",
  fullName: "Mia Marketing",
  role: "marketing_admin",
};

const ADMIN_ROWS: FakeRow[] = [
  { id: "super-1", full_name: "Ava Super", role: "super_admin", is_active: true },
  { id: "sales-1", full_name: "Sam Sales", role: "sales_admin", is_active: true },
  { id: "ops-1", full_name: "Omar Ops", role: "operations_admin", is_active: true },
  {
    id: "marketing-1",
    full_name: "Mia Marketing",
    role: "marketing_admin",
    is_active: true,
  },
  {
    id: "disabled-1",
    full_name: "Dan Disabled",
    role: "sales_admin",
    is_active: false,
  },
];

const SERVICE_ROWS: FakeRow[] = [
  { id: "svc-1", is_active: true },
  { id: "svc-2", is_active: true },
  { id: "svc-3", is_active: false },
];

const PACKAGE_ROWS: FakeRow[] = [
  { id: "pkg-1", is_active: true },
  { id: "pkg-2", is_active: false },
];

const ACTIVITY_ROWS: FakeRow[] = [
  {
    id: "act-1",
    occurred_at: "2026-12-19T10:00:00.000Z",
    actor_type: "admin",
    actor_admin_id: "super-1",
    action: "admin_login_locked",
    entity_type: "admin_user",
    entity_id: "11111111-1111-1111-1111-111111111111",
    reason: "never fetch this",
  },
  {
    id: "act-2",
    occurred_at: "2026-12-18T09:00:00.000Z",
    actor_type: "admin",
    actor_admin_id: "sales-1",
    action: "admin_session_timeout",
    entity_type: "admin_user",
    entity_id: "22222222-2222-2222-2222-222222222222",
  },
  {
    id: "act-3",
    occurred_at: "2026-12-17T08:00:00.000Z",
    actor_type: "system",
    actor_admin_id: null,
    action: "admin_login_locked",
    entity_type: "admin_user",
    entity_id: "33333333-3333-3333-3333-333333333333",
  },
  {
    id: "act-7",
    occurred_at: "2026-12-16T08:00:00.000Z",
    actor_type: "admin",
    actor_admin_id: "ops-1",
    action: "document_reviewed",
    entity_type: "document",
    entity_id: "77777777-7777-7777-7777-777777777777",
  },
  {
    id: "act-5",
    occurred_at: "2026-12-15T08:00:00.000Z",
    actor_type: "admin",
    actor_admin_id: "sales-1",
    action: "customer_updated",
    entity_type: "customer",
    entity_id: "55555555-5555-5555-5555-555555555555",
  },
  {
    id: "act-4",
    occurred_at: "2026-12-10T08:00:00.000Z",
    actor_type: "admin",
    actor_admin_id: "ops-1",
    action: "service_updated",
    entity_type: "service",
    entity_id: "44444444-4444-4444-4444-444444444444",
  },
  {
    id: "act-6",
    occurred_at: "2026-12-01T08:00:00.000Z",
    actor_type: "admin",
    actor_admin_id: "sales-1",
    action: "customer_created",
    entity_type: "customer",
    entity_id: "66666666-6666-6666-6666-666666666666",
  },
];

function createClient(
  overrides: Partial<Record<string, TableFixture>> = {},
): FakeClient {
  return new FakeClient({
    admin_users: { rows: ADMIN_ROWS },
    services: { rows: SERVICE_ROWS },
    packages: { rows: PACKAGE_ROWS },
    activity_log: { rows: ACTIVITY_ROWS },
    ...overrides,
  });
}

function asSupabaseClient(client: FakeClient): SupabaseAdminClient {
  return client as unknown as SupabaseAdminClient;
}

function tableSet(client: FakeClient): string[] {
  return [...new Set(client.queries.map((query) => query.table))].sort();
}

function recentActivityQuery(client: FakeClient): RecordedQuery {
  const query = client.queries.find(
    (item) => item.table === "activity_log" && !item.options?.head,
  );
  if (!query) throw new Error("activity_log entries query was not made");
  return query;
}

function activityCountQuery(client: FakeClient): RecordedQuery {
  const query = client.queries.find(
    (item) => item.table === "activity_log" && item.options?.head === true,
  );
  if (!query) throw new Error("activity_log count query was not made");
  return query;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("loadDashboardData authorization and data access", () => {
  it("gives Super Admin the approved metrics and all recent activity", async () => {
    const client = createClient();
    const data = await loadDashboardData(
      SUPER_ADMIN,
      asSupabaseClient(client),
      NOW,
    );

    expect(data.role).toBe("super_admin");
    expect(data.adminName).toBe("Ava Super");
    expect(data.metrics.map((metric) => metric.id)).toEqual([
      "active_admins",
      "active_services",
      "active_packages",
      "activity_last_7_days",
    ]);
    expect(data.metrics.map((metric) => metric.value)).toEqual([4, 2, 1, 5]);
    expect(data.metrics[3]?.label).toBe("Activity (last 7 days)");

    expect(data.activity.status).toBe("ready");
    if (data.activity.status === "ready") {
      expect(data.activity.scope).toBe("all");
      expect(data.activity.entries.map((entry) => entry.id)).toEqual([
        "act-1",
        "act-2",
        "act-3",
        "act-7",
        "act-5",
        "act-4",
        "act-6",
      ]);
      expect(data.activity.entries[0]).toMatchObject({
        actionLabel: "Login locked",
        actorName: "Ava Super",
        actorRoleLabel: "Super Admin",
        entityLabel: "Admin user",
        entityId: "11111111-1111-1111-1111-111111111111",
      });
      const systemEntry = data.activity.entries.find(
        (entry) => entry.id === "act-3",
      );
      expect(systemEntry).toMatchObject({
        actorName: "System",
        actorRoleLabel: null,
      });
    }

    expect(tableSet(client)).toEqual([
      "activity_log",
      "admin_users",
      "packages",
      "services",
    ]);
    expect(recentActivityQuery(client).filters).toEqual([]);
    expect(activityCountQuery(client).filters).toEqual([
      {
        op: "gte",
        column: "occurred_at",
        value: "2026-12-12T12:00:00.000Z",
      },
    ]);
    for (const query of client.queries.filter(
      (item) => item.table === "services" || item.table === "packages",
    )) {
      expect(query.filters).toEqual([
        { op: "eq", column: "is_active", value: true },
      ]);
    }
    expect(data.upcomingModules).toEqual([]);
    expect(data.quickActions).toEqual([
      { id: "routes", label: "Routes", href: "/routes" },
      { id: "services", label: "Services", href: "/services" },
      {
        id: "document-library",
        label: "Document Library",
        href: "/document-library",
      },
    ]);
  });

  it("never selects sensitive columns or emails for the dashboard", async () => {
    const client = createClient();
    await loadDashboardData(SUPER_ADMIN, asSupabaseClient(client), NOW);

    for (const query of client.queries) {
      expect(query.columns).not.toMatch(/\bemail\b/);
      expect(query.columns).not.toMatch(/\bbefore_data\b/);
      expect(query.columns).not.toMatch(/\bafter_data\b/);
      expect(query.columns).not.toMatch(/\breason\b/);
    }
  });

  it("limits Sales Admin to their own activity and no catalog or admin data", async () => {
    const client = createClient();
    const data = await loadDashboardData(
      SALES_ADMIN,
      asSupabaseClient(client),
      NOW,
    );

    expect(data.metrics).toEqual([
      {
        id: "activity_last_7_days",
        label: "Your activity (last 7 days)",
        value: 2,
        hint: "Recorded under your account",
      },
    ]);
    expect(data.metrics.map((metric) => metric.id)).not.toContain(
      "active_services",
    );
    expect(data.metrics.map((metric) => metric.id)).not.toContain(
      "active_packages",
    );
    expect(data.metrics.map((metric) => metric.id)).not.toContain(
      "active_admins",
    );

    expect(data.activity.status).toBe("ready");
    if (data.activity.status === "ready") {
      expect(data.activity.scope).toBe("own");
      expect(data.activity.entries.map((entry) => entry.id)).toEqual([
        "act-2",
        "act-5",
        "act-6",
      ]);
      for (const entry of data.activity.entries) {
        expect(entry.actorName).toBe("Sam Sales");
        expect(entry.actorRoleLabel).toBe("Sales Admin");
      }
    }

    expect(tableSet(client)).toEqual(["activity_log"]);
    for (const query of client.queries) {
      expect(query.filters).toContainEqual({
        op: "eq",
        column: "actor_admin_id",
        value: "sales-1",
      });
    }
    expect(activityCountQuery(client).filters).toContainEqual({
      op: "gte",
      column: "occurred_at",
      value: "2026-12-12T12:00:00.000Z",
    });

    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain("Ava Super");
    expect(serialized).not.toContain("Omar Ops");
    expect(serialized).not.toContain("Mia Marketing");
    expect(data.upcomingModules.map((module) => module.label)).toEqual([
      "Orders",
      "Customers",
      "Support Tickets",
    ]);
  });

  it("gives Operations Admin only permitted catalog counts and own activity", async () => {
    const client = createClient();
    const data = await loadDashboardData(
      OPERATIONS_ADMIN,
      asSupabaseClient(client),
      NOW,
    );

    expect(data.metrics.map((metric) => metric.id)).toEqual([
      "active_services",
      "active_packages",
      "activity_last_7_days",
    ]);
    expect(data.metrics.map((metric) => metric.value)).toEqual([2, 1, 1]);
    expect(data.metrics[2]?.label).toBe("Your activity (last 7 days)");

    expect(data.activity.status).toBe("ready");
    if (data.activity.status === "ready") {
      expect(data.activity.scope).toBe("own");
      expect(data.activity.entries.map((entry) => entry.id)).toEqual([
        "act-7",
        "act-4",
      ]);
      for (const entry of data.activity.entries) {
        expect(entry.actorName).toBe("Omar Ops");
      }
    }

    expect(tableSet(client)).toEqual([
      "activity_log",
      "packages",
      "services",
    ]);
    expect(tableSet(client)).not.toContain("admin_users");
    for (const query of client.queries.filter(
      (item) => item.table === "activity_log",
    )) {
      expect(query.filters).toContainEqual({
        op: "eq",
        column: "actor_admin_id",
        value: "ops-1",
      });
    }
    for (const query of client.queries.filter(
      (item) => item.table === "services" || item.table === "packages",
    )) {
      expect(query.filters).toEqual([
        { op: "eq", column: "is_active", value: true },
      ]);
    }

    const serialized = JSON.stringify(data).toLowerCase();
    expect(serialized).not.toContain("payment");
    expect(serialized).not.toContain("refund");
    expect(serialized).not.toContain("active_admins");
    expect(data.upcomingModules.map((module) => module.id)).not.toContain(
      "services",
    );
    expect(data.upcomingModules[0]).toMatchObject({
      label: "Assigned orders",
      description: "Only orders assigned to you will appear here.",
    });
    expect(data.quickActions).toEqual([
      { id: "routes", label: "Routes", href: "/routes" },
      { id: "services", label: "Services", href: "/services" },
      {
        id: "document-library",
        label: "Document Library",
        href: "/document-library",
      },
    ]);
  });

  it("gives Marketing Admin no customer, order, catalog, or payment data", async () => {
    const client = createClient();
    const data = await loadDashboardData(
      MARKETING_ADMIN,
      asSupabaseClient(client),
      NOW,
    );

    expect(data.metrics).toEqual([
      {
        id: "activity_last_7_days",
        label: "Your activity (last 7 days)",
        value: 0,
        hint: "Recorded under your account",
      },
    ]);
    expect(data.activity).toEqual({
      status: "ready",
      scope: "own",
      entries: [],
    });
    expect(tableSet(client)).toEqual(["activity_log"]);
    for (const query of client.queries) {
      expect(query.filters).toContainEqual({
        op: "eq",
        column: "actor_admin_id",
        value: "marketing-1",
      });
    }

    const serialized = JSON.stringify(data).toLowerCase();
    for (const forbidden of [
      "customer",
      "order",
      "traveler",
      "document",
      "service",
      "package",
      "payment",
      "refund",
      "ava super",
      "sam sales",
      "omar ops",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }
    expect(data.upcomingModules.map((module) => module.label)).toEqual([
      "Content Pages",
      "SEO Metadata",
      "FAQs",
    ]);
  });

  it("returns unavailable states instead of zero when a query fails", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    const salesClient = createClient({
      activity_log: { error: { code: "42P01" } },
    });
    const salesData = await loadDashboardData(
      SALES_ADMIN,
      asSupabaseClient(salesClient),
      NOW,
    );
    expect(salesData.metrics[0]).toMatchObject({
      id: "activity_last_7_days",
      value: null,
    });
    expect(salesData.activity).toEqual({
      status: "unavailable",
      scope: "own",
    });
    expect(errorSpy).toHaveBeenCalled();

    const superClient = createClient({
      services: { error: { code: "42501" } },
    });
    const superData = await loadDashboardData(
      SUPER_ADMIN,
      asSupabaseClient(superClient),
      NOW,
    );
    const serviceMetric = superData.metrics.find(
      (metric) => metric.id === "active_services",
    );
    const packageMetric = superData.metrics.find(
      (metric) => metric.id === "active_packages",
    );
    expect(serviceMetric?.value).toBeNull();
    expect(packageMetric?.value).toBe(1);
  });

  it("returns a real zero when the query succeeds with no rows", async () => {
    const client = createClient({
      admin_users: { rows: [] },
      services: { rows: [] },
      packages: { rows: [] },
      activity_log: { rows: [] },
    });
    const data = await loadDashboardData(
      SUPER_ADMIN,
      asSupabaseClient(client),
      NOW,
    );

    expect(data.metrics.map((metric) => metric.value)).toEqual([0, 0, 0, 0]);
    expect(data.activity).toEqual({
      status: "ready",
      scope: "all",
      entries: [],
    });
  });

  it("fails closed to unavailable states when no server client is available", async () => {
    const data = await loadDashboardData(OPERATIONS_ADMIN, null, NOW);

    expect(data.metrics.map((metric) => metric.id)).toEqual([
      "active_services",
      "active_packages",
      "activity_last_7_days",
    ]);
    expect(data.metrics.every((metric) => metric.value === null)).toBe(true);
    expect(data.activity).toEqual({
      status: "unavailable",
      scope: "own",
    });
    expect(data.upcomingModules.length).toBeGreaterThan(0);
    expect(data.quickActions).toEqual([
      { id: "routes", label: "Routes", href: "/routes" },
      { id: "services", label: "Services", href: "/services" },
      {
        id: "document-library",
        label: "Document Library",
        href: "/document-library",
      },
    ]);
  });

  it("offers the Services quick action only to catalog roles", () => {
    expect(getDashboardQuickActions("super_admin")).toEqual([
      { id: "routes", label: "Routes", href: "/routes" },
      { id: "services", label: "Services", href: "/services" },
      {
        id: "document-library",
        label: "Document Library",
        href: "/document-library",
      },
    ]);
    expect(getDashboardQuickActions("operations_admin")).toEqual([
      { id: "routes", label: "Routes", href: "/routes" },
      { id: "services", label: "Services", href: "/services" },
      {
        id: "document-library",
        label: "Document Library",
        href: "/document-library",
      },
    ]);
    expect(getDashboardQuickActions("sales_admin")).toEqual([]);
    expect(getDashboardQuickActions("marketing_admin")).toEqual([]);
  });
});
