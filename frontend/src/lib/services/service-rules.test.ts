import { describe, expect, it } from "vitest";

import { ADMIN_ROLES } from "@/lib/auth/admin-roles";

import { canManageServices } from "./permissions";
import {
  centsToUsdInput,
  computeTotalCents,
  filterServiceRows,
  formatServiceTimestamp,
  formatUsdCents,
  hasActiveServiceFilters,
  isServiceType,
  MAX_USD_CENTS,
  parseServiceFilters,
  parseServiceNotice,
  parseUsdToCents,
  SERVICE_TYPE_LABELS,
  SERVICE_TYPES,
} from "./service-rules";

describe("service permissions", () => {
  it("allows only Super Admin and Operations Admin to manage services", () => {
    expect(canManageServices("super_admin")).toBe(true);
    expect(canManageServices("operations_admin")).toBe(true);
    expect(canManageServices("sales_admin")).toBe(false);
    expect(canManageServices("marketing_admin")).toBe(false);
  });

  it("covers every approved admin role", () => {
    for (const role of ADMIN_ROLES) {
      expect(typeof canManageServices(role)).toBe("boolean");
    }
  });
});

describe("service types", () => {
  it("supports exactly visa and digital_arrival_card", () => {
    expect(SERVICE_TYPES).toEqual(["visa", "digital_arrival_card"]);
    expect(SERVICE_TYPE_LABELS).toEqual({
      visa: "Visa",
      digital_arrival_card: "Digital Arrival Card",
    });
  });

  it("recognises only the allowed service types", () => {
    expect(isServiceType("visa")).toBe(true);
    expect(isServiceType("digital_arrival_card")).toBe(true);
    expect(isServiceType("VISA")).toBe(false);
    expect(isServiceType("eta")).toBe(false);
    expect(isServiceType("")).toBe(false);
    expect(isServiceType(null)).toBe(false);
  });
});

describe("parseUsdToCents", () => {
  it("converts whole dollars and up to two decimals to integer cents", () => {
    expect(parseUsdToCents("0")).toEqual({ ok: true, cents: 0 });
    expect(parseUsdToCents("120")).toEqual({ ok: true, cents: 12000 });
    expect(parseUsdToCents("120.5")).toEqual({ ok: true, cents: 12050 });
    expect(parseUsdToCents("120.50")).toEqual({ ok: true, cents: 12050 });
    expect(parseUsdToCents(" 10.05 ")).toEqual({ ok: true, cents: 1005 });
    expect(parseUsdToCents("0.01")).toEqual({ ok: true, cents: 1 });
    expect(parseUsdToCents("80.00")).toEqual({ ok: true, cents: 8000 });
  });

  it("avoids floating-point drift on decimal values", () => {
    expect(parseUsdToCents("0.29")).toEqual({ ok: true, cents: 29 });
    expect(parseUsdToCents("19.99")).toEqual({ ok: true, cents: 1999 });
    expect(parseUsdToCents("1234567.89")).toEqual({
      ok: true,
      cents: 123456789,
    });
  });

  it("accepts the largest amount that fits the integer cents column", () => {
    expect(parseUsdToCents("21474836.47")).toEqual({
      ok: true,
      cents: MAX_USD_CENTS,
    });
  });

  it("rejects empty input", () => {
    expect(parseUsdToCents("")).toMatchObject({ ok: false });
    expect(parseUsdToCents("   ")).toMatchObject({ ok: false });
  });

  it("rejects negative amounts", () => {
    expect(parseUsdToCents("-1")).toEqual({
      ok: false,
      error: "Amount cannot be negative.",
    });
    expect(parseUsdToCents("-0.50")).toEqual({
      ok: false,
      error: "Amount cannot be negative.",
    });
  });

  it("rejects more than two decimal places", () => {
    expect(parseUsdToCents("12.345")).toEqual({
      ok: false,
      error: "Enter at most two decimal places.",
    });
    expect(parseUsdToCents("0.001")).toEqual({
      ok: false,
      error: "Enter at most two decimal places.",
    });
  });

  it("rejects malformed amounts", () => {
    for (const value of ["abc", "12.", ".50", "1,000", "1e3", "$120", "12.3.4"]) {
      const result = parseUsdToCents(value);
      expect(result.ok).toBe(false);
    }
  });

  it("rejects amounts above the database integer range", () => {
    expect(parseUsdToCents("21474836.48")).toEqual({
      ok: false,
      error: "Amount is too large.",
    });
    expect(parseUsdToCents("99999999999999999999")).toEqual({
      ok: false,
      error: "Amount is too large.",
    });
  });
});

describe("USD formatting and totals", () => {
  it("formats integer cents as clear USD amounts", () => {
    expect(formatUsdCents(0)).toBe("$0.00");
    expect(formatUsdCents(1)).toBe("$0.01");
    expect(formatUsdCents(12000)).toBe("$120.00");
    expect(formatUsdCents(123456)).toBe("$1,234.56");
    expect(formatUsdCents(MAX_USD_CENTS)).toBe("$21,474,836.47");
  });

  it("converts cents back to an editable decimal input value", () => {
    expect(centsToUsdInput(0)).toBe("0.00");
    expect(centsToUsdInput(12000)).toBe("120.00");
    expect(centsToUsdInput(12050)).toBe("120.50");
    expect(centsToUsdInput(5)).toBe("0.05");
  });

  it("derives the total from government and service fees in integer cents", () => {
    expect(computeTotalCents(8000, 4000)).toBe(12000);
    expect(computeTotalCents(0, 0)).toBe(0);
    expect(computeTotalCents(1, 2)).toBe(3);
  });

  it("formats the last-updated timestamp in UTC", () => {
    expect(formatServiceTimestamp("2026-12-19T10:30:00.000Z")).toContain(
      "Dec 19, 2026",
    );
    expect(formatServiceTimestamp("2026-12-19T10:30:00.000Z")).toContain("UTC");
    expect(formatServiceTimestamp("not-a-date")).toBe("Unknown time");
  });
});

const ROWS = [
  {
    id: "s1",
    nationalityName: "Saudi Arabian",
    destinationCountryName: "Thailand",
    serviceType: "visa" as const,
    isActive: true,
  },
  {
    id: "s2",
    nationalityName: "Saudi Arabian",
    destinationCountryName: "Thailand",
    serviceType: "digital_arrival_card" as const,
    isActive: false,
  },
  {
    id: "s3",
    nationalityName: "Egyptian",
    destinationCountryName: "Malaysia",
    serviceType: "visa" as const,
    isActive: true,
  },
];

describe("service filters", () => {
  it("parses valid filters from URL search params", () => {
    expect(
      parseServiceFilters(
        new URLSearchParams("q=  saudi &type=visa&status=active"),
      ),
    ).toEqual({
      query: "saudi",
      serviceType: "visa",
      status: "active",
    });
  });

  it("accepts the Next.js searchParams object shape", () => {
    expect(
      parseServiceFilters({
        q: ["Egyptian", "ignored"],
        type: "digital_arrival_card",
        status: "inactive",
      }),
    ).toEqual({
      query: "Egyptian",
      serviceType: "digital_arrival_card",
      status: "inactive",
    });
  });

  it("ignores unknown type and status values", () => {
    expect(
      parseServiceFilters({ q: "", type: "eta", status: "deleted" }),
    ).toEqual({ query: "", serviceType: "", status: "" });
  });

  it("trims and caps the search query", () => {
    const long = "a".repeat(150);
    expect(parseServiceFilters({ q: `  ${long}  ` }).query).toHaveLength(100);
  });

  it("reports whether any filter is active", () => {
    expect(
      hasActiveServiceFilters({ query: "", serviceType: "", status: "" }),
    ).toBe(false);
    expect(
      hasActiveServiceFilters({ query: "saudi", serviceType: "", status: "" }),
    ).toBe(true);
    expect(
      hasActiveServiceFilters({ query: "", serviceType: "visa", status: "" }),
    ).toBe(true);
    expect(
      hasActiveServiceFilters({ query: "", serviceType: "", status: "active" }),
    ).toBe(true);
  });

  it("filters by nationality or destination, case-insensitively", () => {
    const base = { serviceType: "", status: "" } as const;
    expect(
      filterServiceRows(ROWS, { ...base, query: "SAUDI" }).map((r) => r.id),
    ).toEqual(["s1", "s2"]);
    expect(
      filterServiceRows(ROWS, { ...base, query: "malay" }).map((r) => r.id),
    ).toEqual(["s3"]);
    expect(
      filterServiceRows(ROWS, { ...base, query: "nowhere" }).map((r) => r.id),
    ).toEqual([]);
  });

  it("filters by service type", () => {
    expect(
      filterServiceRows(ROWS, {
        query: "",
        serviceType: "digital_arrival_card",
        status: "",
      }).map((r) => r.id),
    ).toEqual(["s2"]);
  });

  it("filters by active and inactive status", () => {
    expect(
      filterServiceRows(ROWS, {
        query: "",
        serviceType: "",
        status: "active",
      }).map((r) => r.id),
    ).toEqual(["s1", "s3"]);
    expect(
      filterServiceRows(ROWS, {
        query: "",
        serviceType: "",
        status: "inactive",
      }).map((r) => r.id),
    ).toEqual(["s2"]);
  });

  it("combines search, type, and status", () => {
    expect(
      filterServiceRows(ROWS, {
        query: "saudi",
        serviceType: "visa",
        status: "active",
      }).map((r) => r.id),
    ).toEqual(["s1"]);
    expect(
      filterServiceRows(ROWS, {
        query: "saudi",
        serviceType: "visa",
        status: "inactive",
      }),
    ).toEqual([]);
  });

  it("returns all rows when no filter is set", () => {
    expect(
      filterServiceRows(ROWS, { query: "", serviceType: "", status: "" }),
    ).toHaveLength(3);
  });

  it("parses only known notices", () => {
    expect(parseServiceNotice("created")).toBe("created");
    expect(parseServiceNotice("updated")).toBe("updated");
    expect(parseServiceNotice("deleted")).toBeNull();
    expect(parseServiceNotice(undefined)).toBeNull();
  });
});
