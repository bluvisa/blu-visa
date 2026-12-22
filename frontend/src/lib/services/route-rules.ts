// Pure route rules. Migration 013 adds the routes table (one row per
// nationality + destination pair). Routes are loaded directly from that table;
// services reference their route through services.route_id.

import type { VisaPricingDisplay } from "./service-pricing-display";
import type { ServiceType } from "./service-rules";

export type RouteServiceState = "not_created" | "inactive" | "active";

export const ROUTE_SERVICE_STATE_LABELS: Record<RouteServiceState, string> = {
  not_created: "Not Created",
  inactive: "Inactive",
  active: "Active",
};

export type RouteServiceRow = {
  id: string;
  routeId: string;
  nationalityId: string;
  nationalityName: string;
  destinationCountryId: string;
  destinationCountryName: string;
  serviceType: ServiceType;
  titleEn: string;
  isActive: boolean;
  updatedAt: string;
  /**
   * Normalized per-combination pricing summary for Visa services. Always null
   * for Digital Arrival Card services, whose existing pricing display is not
   * part of the route service card.
   */
  pricing: VisaPricingDisplay | null;
};

export type RouteSummary = {
  routeId: string;
  nationalityId: string;
  nationalityName: string;
  destinationCountryId: string;
  destinationCountryName: string;
  routeIsActive: boolean;
  visa: RouteServiceRow | null;
  digitalArrivalCard: RouteServiceRow | null;
  visaStatus: RouteServiceState;
  digitalArrivalCardStatus: RouteServiceState;
  lastUpdated: string | null;
};

// A row loaded directly from public.routes with its reference names resolved.
export type RouteListingRecord = {
  id: string;
  nationalityId: string;
  nationalityName: string;
  destinationCountryId: string;
  destinationCountryName: string;
  isActive: boolean;
  updatedAt: string;
};

export function serviceRowState(
  service: RouteServiceRow | null,
): RouteServiceState {
  if (!service) return "not_created";
  return service.isActive ? "active" : "inactive";
}

function latestTimestamp(values: readonly (string | null | undefined)[]): string | null {
  let latest: string | null = null;
  let latestTime = -Infinity;
  for (const value of values) {
    if (!value) continue;
    const time = new Date(value).getTime();
    if (Number.isNaN(time)) continue;
    if (time > latestTime) {
      latestTime = time;
      latest = value;
    }
  }
  return latest;
}

// Builds the routes list strictly from stored route records. Every stored
// route is included, even when it has no services or is inactive. Services are
// matched by their route_id so orphaned or mismatched rows are never attached
// to a different route.
export function buildRouteSummaries(
  routes: readonly RouteListingRecord[],
  services: readonly RouteServiceRow[],
): RouteSummary[] {
  const servicesByRoute = new Map<string, RouteServiceRow[]>();
  for (const service of services) {
    const list = servicesByRoute.get(service.routeId) ?? [];
    list.push(service);
    servicesByRoute.set(service.routeId, list);
  }

  return routes
    .map((route) => {
      let visa: RouteServiceRow | null = null;
      let digitalArrivalCard: RouteServiceRow | null = null;
      for (const service of servicesByRoute.get(route.id) ?? []) {
        if (service.serviceType === "visa") visa = service;
        else if (service.serviceType === "digital_arrival_card") {
          digitalArrivalCard = service;
        }
      }
      return {
        routeId: route.id,
        nationalityId: route.nationalityId,
        nationalityName: route.nationalityName,
        destinationCountryId: route.destinationCountryId,
        destinationCountryName: route.destinationCountryName,
        routeIsActive: route.isActive,
        visa,
        digitalArrivalCard,
        visaStatus: serviceRowState(visa),
        digitalArrivalCardStatus: serviceRowState(digitalArrivalCard),
        lastUpdated: latestTimestamp([
          route.updatedAt,
          visa?.updatedAt,
          digitalArrivalCard?.updatedAt,
        ]),
      };
    })
    .sort((left, right) => {
      const byNationality = left.nationalityName.localeCompare(
        right.nationalityName,
      );
      return byNationality !== 0
        ? byNationality
        : left.destinationCountryName.localeCompare(
            right.destinationCountryName,
          );
    });
}

export type RouteFilters = {
  query: string;
  nationalityId: string;
  destinationCountryId: string;
};

export const EMPTY_ROUTE_FILTERS: RouteFilters = {
  query: "",
  nationalityId: "",
  destinationCountryId: "",
};

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

type SearchParamsInput =
  | URLSearchParams
  | Record<string, string | string[] | undefined>;

function readParam(input: SearchParamsInput, key: string): string {
  if (input instanceof URLSearchParams) return input.get(key) ?? "";
  const value = input[key];
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export function parseRouteFilters(input: SearchParamsInput): RouteFilters {
  const query = readParam(input, "q").trim().slice(0, 100);
  const nationality = readParam(input, "nationality").trim();
  const destination = readParam(input, "destination").trim();
  return {
    query,
    nationalityId: isUuid(nationality) ? nationality : "",
    destinationCountryId: isUuid(destination) ? destination : "",
  };
}

export function hasActiveRouteFilters(filters: RouteFilters): boolean {
  return Boolean(
    filters.query || filters.nationalityId || filters.destinationCountryId,
  );
}

export function filterRoutes(
  routes: readonly RouteSummary[],
  filters: RouteFilters,
): RouteSummary[] {
  const needle = filters.query.trim().toLowerCase();
  return routes.filter((route) => {
    if (
      filters.nationalityId &&
      route.nationalityId !== filters.nationalityId
    ) {
      return false;
    }
    if (
      filters.destinationCountryId &&
      route.destinationCountryId !== filters.destinationCountryId
    ) {
      return false;
    }
    if (!needle) return true;
    return (
      route.nationalityName.toLowerCase().includes(needle) ||
      route.destinationCountryName.toLowerCase().includes(needle)
    );
  });
}

export function routeHref(
  nationalityId: string,
  destinationCountryId: string,
): string {
  return `/routes/${nationalityId}/${destinationCountryId}`;
}

export function routeKey(
  nationalityId: string,
  destinationCountryId: string,
): string {
  return `${nationalityId}:${destinationCountryId}`;
}

// Route-first catalog rules introduced by Migration 013.
export type RouteRecord = {
  id: string;
  nationalityId: string;
  destinationCountryId: string;
  isActive: boolean;
};

export type RouteServiceRecord = {
  id: string;
  routeId: string;
  nationalityId: string;
  destinationCountryId: string;
  serviceType: ServiceType;
};

export type RouteRuleResult = {
  ok: boolean;
  errors: string[];
};

export function isDuplicateRoute(
  routes: readonly RouteRecord[],
  nationalityId: string,
  destinationCountryId: string,
): boolean {
  return routes.some(
    (route) =>
      route.nationalityId === nationalityId &&
      route.destinationCountryId === destinationCountryId,
  );
}

export function validateRouteServiceConsistency(
  route: RouteRecord,
  service: RouteServiceRecord,
): RouteRuleResult {
  const errors: string[] = [];
  if (service.routeId !== route.id) {
    errors.push("Service must reference its route.");
  }
  if (
    service.nationalityId !== route.nationalityId ||
    service.destinationCountryId !== route.destinationCountryId
  ) {
    errors.push(
      "Service nationality and destination must match the route.",
    );
  }
  return { ok: errors.length === 0, errors };
}

// Each route can have at most one Visa service and one Digital Arrival Card
// service.
export function validateRouteServiceTypes(
  services: readonly RouteServiceRecord[],
): RouteRuleResult {
  const errors: string[] = [];
  const countsByRoute = new Map<
    string,
    { visa: number; digital_arrival_card: number }
  >();

  for (const service of services) {
    const counts = countsByRoute.get(service.routeId) ?? {
      visa: 0,
      digital_arrival_card: 0,
    };
    if (service.serviceType === "visa") {
      counts.visa += 1;
    } else {
      counts.digital_arrival_card += 1;
    }
    countsByRoute.set(service.routeId, counts);
  }

  for (const [routeId, counts] of countsByRoute) {
    if (counts.visa > 1) {
      errors.push(`Route ${routeId} has more than one Visa service.`);
    }
    if (counts.digital_arrival_card > 1) {
      errors.push(
        `Route ${routeId} has more than one Digital Arrival Card service.`,
      );
    }
  }

  return { ok: errors.length === 0, errors };
}

// A package must contain exactly one Visa service and one Digital Arrival Card
// service, and both must belong to the package route.
export function validatePackageRouteServices(
  packageRoute: RouteRecord,
  services: readonly RouteServiceRecord[],
): RouteRuleResult {
  const errors: string[] = [];
  const visas = services.filter(
    (service) => service.serviceType === "visa",
  );
  const arrivalCards = services.filter(
    (service) => service.serviceType === "digital_arrival_card",
  );

  if (
    services.length !== 2 ||
    visas.length !== 1 ||
    arrivalCards.length !== 1
  ) {
    errors.push(
      "A package must contain exactly one Visa service and one Digital Arrival Card service.",
    );
  }

  for (const service of services) {
    if (
      service.routeId !== packageRoute.id ||
      service.nationalityId !== packageRoute.nationalityId ||
      service.destinationCountryId !== packageRoute.destinationCountryId
    ) {
      errors.push(
        "All services in a package must belong to the package route.",
      );
      break;
    }
  }

  return { ok: errors.length === 0, errors };
}
