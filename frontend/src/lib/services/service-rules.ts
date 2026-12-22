// Pure service catalog rules. Client-safe: no I/O and no server imports so the
// form can use the same fee parsing and formatting as the server.

export const SERVICE_TYPES = ["visa", "digital_arrival_card"] as const;

export type ServiceType = (typeof SERVICE_TYPES)[number];

export const SERVICE_TYPE_LABELS: Record<ServiceType, string> = {
  visa: "Visa",
  digital_arrival_card: "Digital Arrival Card",
};

export function isServiceType(value: unknown): value is ServiceType {
  return (
    typeof value === "string" &&
    (SERVICE_TYPES as readonly string[]).includes(value)
  );
}

export const SERVICE_STATUS_FILTERS = ["active", "inactive"] as const;
export type ServiceStatusFilter = (typeof SERVICE_STATUS_FILTERS)[number];

// PostgreSQL integer maximum. The database columns are integer cents.
export const MAX_USD_CENTS = 2_147_483_647;

export type ParseUsdResult =
  | { ok: true; cents: number }
  | { ok: false; error: string };

// Parses a USD amount entered by an administrator into integer cents.
// Accepts whole dollars or up to two decimal places. Negative values,
// more than two decimal places, and non-numeric input are rejected.
export function parseUsdToCents(raw: string): ParseUsdResult {
  const value = raw.trim();
  if (!value) return { ok: false, error: "Enter an amount." };
  if (value.startsWith("-")) {
    return { ok: false, error: "Amount cannot be negative." };
  }
  if (/^\d+\.\d{3,}$/.test(value)) {
    return { ok: false, error: "Enter at most two decimal places." };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(value)) {
    return {
      ok: false,
      error: "Enter a valid USD amount with up to two decimal places.",
    };
  }

  const [wholePart, fractionPart = ""] = value.split(".");
  const whole = Number(wholePart);
  const fraction = Number((fractionPart + "00").slice(0, 2));
  if (!Number.isSafeInteger(whole) || whole > Math.floor(MAX_USD_CENTS / 100)) {
    return { ok: false, error: "Amount is too large." };
  }
  const cents = whole * 100 + fraction;
  if (cents > MAX_USD_CENTS) {
    return { ok: false, error: "Amount is too large." };
  }
  return { ok: true, cents };
}

const usdFormatter = new Intl.NumberFormat("en-US");

// Formats integer cents as a clear USD amount, for example $1,234.56.
// Arithmetic stays in integers; formatting only splits whole dollars and cents.
export function formatUsdCents(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.max(0, Math.trunc(cents)) : 0;
  const whole = Math.floor(safe / 100);
  const fraction = safe % 100;
  return `$${usdFormatter.format(whole)}.${String(fraction).padStart(2, "0")}`;
}

// Converts stored cents back to an editable input value ("12.30").
export function centsToUsdInput(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.max(0, Math.trunc(cents)) : 0;
  const whole = Math.floor(safe / 100);
  const fraction = safe % 100;
  return `${whole}.${String(fraction).padStart(2, "0")}`;
}

export function computeTotalCents(
  governmentFeeUsdCents: number,
  serviceFeeUsdCents: number,
): number {
  return governmentFeeUsdCents + serviceFeeUsdCents;
}

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export function formatServiceTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  return `${dateTimeFormatter.format(date)} UTC`;
}

export type ServiceFilters = {
  query: string;
  serviceType: ServiceType | "";
  status: ServiceStatusFilter | "";
};

export const EMPTY_SERVICE_FILTERS: ServiceFilters = {
  query: "",
  serviceType: "",
  status: "",
};

type SearchParamsInput =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

function readParam(input: SearchParamsInput, key: string): string {
  if (input instanceof URLSearchParams) return input.get(key) ?? "";
  const value = input[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

const MAX_SEARCH_LENGTH = 100;

// Reads filters from the URL. Unknown or malformed values are ignored so the
// page always falls back to a valid filter state.
export function parseServiceFilters(input: SearchParamsInput): ServiceFilters {
  const query = readParam(input, "q").trim().slice(0, MAX_SEARCH_LENGTH);
  const rawType = readParam(input, "type").trim();
  const rawStatus = readParam(input, "status").trim();
  return {
    query,
    serviceType: isServiceType(rawType) ? rawType : "",
    status: (SERVICE_STATUS_FILTERS as readonly string[]).includes(rawStatus)
      ? (rawStatus as ServiceStatusFilter)
      : "",
  };
}

export function hasActiveServiceFilters(filters: ServiceFilters): boolean {
  return Boolean(filters.query || filters.serviceType || filters.status);
}

type FilterableService = {
  nationalityName: string;
  destinationCountryName: string;
  serviceType: ServiceType;
  isActive: boolean;
};

// Filters the catalog by nationality or destination name (case-insensitive),
// service type, and status. All provided filters must match.
export function filterServiceRows<T extends FilterableService>(
  rows: readonly T[],
  filters: ServiceFilters,
): T[] {
  const needle = filters.query.trim().toLowerCase();
  return rows.filter((row) => {
    if (filters.serviceType && row.serviceType !== filters.serviceType) {
      return false;
    }
    if (filters.status === "active" && !row.isActive) return false;
    if (filters.status === "inactive" && row.isActive) return false;
    if (!needle) return true;
    return (
      row.nationalityName.toLowerCase().includes(needle) ||
      row.destinationCountryName.toLowerCase().includes(needle)
    );
  });
}

export type ServiceNotice = "created" | "updated";

export function parseServiceNotice(value: unknown): ServiceNotice | null {
  return value === "created" || value === "updated" ? value : null;
}
