import { describe, expect, it } from "vitest";

import {
  buildRouteSummaries,
  EMPTY_ROUTE_FILTERS,
  filterRoutes,
  isDuplicateRoute,
  parseRouteFilters,
  routeHref,
  validatePackageRouteServices,
  validateRouteServiceConsistency,
  validateRouteServiceTypes,
  type RouteListingRecord,
  type RouteRecord,
  type RouteServiceRecord,
  type RouteServiceRow,
} from "./route-rules";

const NAT_SA = "11111111-1111-4111-8111-111111111111";
const NAT_EG = "22222222-2222-4222-8222-222222222222";
const DEST_TH = "44444444-4444-4444-8444-444444444444";
const DEST_MY = "55555555-5555-4555-8555-555555555555";

const ROUTE_SA_TH = "66666666-6666-4666-8666-666666666666";
const ROUTE_EG_MY = "77777777-7777-4777-8777-777777777777";
const ROUTE_SA_MY = "88888888-8888-4888-8888-888888888888";

const ROUTES: RouteListingRecord[] = [
  {
    id: ROUTE_SA_TH,
    nationalityId: NAT_SA,
    nationalityName: "Saudi Arabian",
    destinationCountryId: DEST_TH,
    destinationCountryName: "Thailand",
    isActive: true,
    updatedAt: "2026-12-19T10:00:00.000Z",
  },
  {
    id: ROUTE_EG_MY,
    nationalityId: NAT_EG,
    nationalityName: "Egyptian",
    destinationCountryId: DEST_MY,
    destinationCountryName: "Malaysia",
    isActive: true,
    updatedAt: "2026-12-17T10:00:00.000Z",
  },
  {
    id: ROUTE_SA_MY,
    nationalityId: NAT_SA,
    nationalityName: "Saudi Arabian",
    destinationCountryId: DEST_MY,
    destinationCountryName: "Malaysia",
    isActive: false,
    updatedAt: "2026-12-15T10:00:00.000Z",
  },
];

const SERVICES: RouteServiceRow[] = [
  {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    routeId: ROUTE_SA_TH,
    nationalityId: NAT_SA,
    nationalityName: "Saudi Arabian",
    destinationCountryId: DEST_TH,
    destinationCountryName: "Thailand",
    serviceType: "visa",
    titleEn: "Thailand Visa",
    isActive: true,
    updatedAt: "2026-12-19T10:00:00.000Z",
    pricing: {
      kind: "visa_per_combination",
      enabledCombinationCount: 1,
      pricedCombinationCount: 1,
      pricingComplete: true,
    },
  },
  {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    routeId: ROUTE_SA_TH,
    nationalityId: NAT_SA,
    nationalityName: "Saudi Arabian",
    destinationCountryId: DEST_TH,
    destinationCountryName: "Thailand",
    serviceType: "digital_arrival_card",
    titleEn: "Thailand Digital Arrival Card",
    isActive: false,
    updatedAt: "2026-12-18T10:00:00.000Z",
    pricing: null,
  },
  {
    id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
    routeId: ROUTE_EG_MY,
    nationalityId: NAT_EG,
    nationalityName: "Egyptian",
    destinationCountryId: DEST_MY,
    destinationCountryName: "Malaysia",
    serviceType: "visa",
    titleEn: "Malaysia Visa",
    isActive: false,
    updatedAt: "2026-12-17T10:00:00.000Z",
    pricing: {
      kind: "visa_per_combination",
      enabledCombinationCount: 0,
      pricedCombinationCount: 0,
      pricingComplete: false,
    },
  },
];

describe("buildRouteSummaries", () => {
  it("creates one row per stored route, including routes with no services", () => {
    const routes = buildRouteSummaries(ROUTES, SERVICES);
    expect(routes).toHaveLength(3);

    const saTh = routes.find((route) => route.routeId === ROUTE_SA_TH);
    expect(saTh).toBeDefined();
    expect(saTh?.visa?.id).toBe(SERVICES[0].id);
    expect(saTh?.digitalArrivalCard?.id).toBe(SERVICES[1].id);

    const saMy = routes.find((route) => route.routeId === ROUTE_SA_MY);
    expect(saMy).toMatchObject({
      nationalityName: "Saudi Arabian",
      destinationCountryName: "Malaysia",
      visa: null,
      digitalArrivalCard: null,
      visaStatus: "not_created",
      digitalArrivalCardStatus: "not_created",
    });
  });

  it("keeps inactive routes in the result with their route status", () => {
    const routes = buildRouteSummaries(ROUTES, SERVICES);
    const saMy = routes.find((route) => route.routeId === ROUTE_SA_MY);
    expect(saMy?.routeIsActive).toBe(false);
    const saTh = routes.find((route) => route.routeId === ROUTE_SA_TH);
    expect(saTh?.routeIsActive).toBe(true);
  });

  it("derives per-service-type status states", () => {
    const routes = buildRouteSummaries(ROUTES, SERVICES);
    const saTh = routes.find((route) => route.routeId === ROUTE_SA_TH)!;
    const egMy = routes.find((route) => route.routeId === ROUTE_EG_MY)!;
    expect(saTh.visaStatus).toBe("active");
    expect(saTh.digitalArrivalCardStatus).toBe("inactive");
    expect(egMy.visaStatus).toBe("inactive");
    expect(egMy.digitalArrivalCardStatus).toBe("not_created");
  });

  it("uses the latest route or service update as the last-updated time", () => {
    const routes = buildRouteSummaries(
      ROUTES.map((route) =>
        route.id === ROUTE_SA_TH
          ? { ...route, updatedAt: "2026-12-21T09:00:00.000Z" }
          : route,
      ),
      SERVICES,
    );
    const saTh = routes.find((route) => route.routeId === ROUTE_SA_TH)!;
    expect(saTh.lastUpdated).toBe("2026-12-21T09:00:00.000Z");
  });

  it("ignores services that do not belong to a stored route", () => {
    const routes = buildRouteSummaries(ROUTES, [
      ...SERVICES,
      {
        ...SERVICES[0],
        id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        routeId: "99999999-9999-4999-8999-999999999999",
        nationalityId: NAT_EG,
        destinationCountryId: DEST_TH,
      },
    ]);
    expect(routes).toHaveLength(3);
    for (const route of routes) {
      expect(route.visa?.id).not.toBe("dddddddd-dddd-4ddd-8ddd-dddddddddddd");
    }
  });

  it("returns an empty list when there are no stored routes", () => {
    expect(buildRouteSummaries([], SERVICES)).toEqual([]);
  });
});

describe("filterRoutes and routeHref", () => {
  const routes = buildRouteSummaries(ROUTES, SERVICES);

  it("filters by search text across nationality and destination", () => {
    expect(
      filterRoutes(routes, { ...EMPTY_ROUTE_FILTERS, query: "thai" }).map(
        (r) => r.destinationCountryId,
      ),
    ).toEqual([DEST_TH]);
    expect(
      filterRoutes(routes, { ...EMPTY_ROUTE_FILTERS, query: "egypt" }).map(
        (r) => r.nationalityId,
      ),
    ).toEqual([NAT_EG]);
  });

  it("filters by nationality and destination ids", () => {
    expect(
      filterRoutes(routes, {
        ...EMPTY_ROUTE_FILTERS,
        nationalityId: NAT_SA,
      }),
    ).toHaveLength(2);
    expect(
      filterRoutes(routes, {
        ...EMPTY_ROUTE_FILTERS,
        destinationCountryId: DEST_MY,
      }),
    ).toHaveLength(2);
    expect(
      filterRoutes(routes, {
        ...EMPTY_ROUTE_FILTERS,
        nationalityId: NAT_EG,
        destinationCountryId: DEST_TH,
      }),
    ).toEqual([]);
  });

  it("parses route filters from URL parameters and ignores invalid values", () => {
    expect(
      parseRouteFilters({
        q: "  saudi ",
        nationality: NAT_SA,
        destination: "not-a-uuid",
      }),
    ).toEqual({
      query: "saudi",
      nationalityId: NAT_SA,
      destinationCountryId: "",
    });
    expect(parseRouteFilters({})).toEqual(EMPTY_ROUTE_FILTERS);
  });

  it("builds the route workspace href from the route identity", () => {
    expect(routeHref(NAT_SA, DEST_TH)).toBe(`/routes/${NAT_SA}/${DEST_TH}`);
  });
});

describe("route-first catalog rules", () => {
  const ROUTE_A: RouteRecord = {
    id: ROUTE_SA_TH,
    nationalityId: NAT_SA,
    destinationCountryId: DEST_TH,
    isActive: true,
  };
  const ROUTE_B: RouteRecord = {
    id: ROUTE_EG_MY,
    nationalityId: NAT_EG,
    destinationCountryId: DEST_MY,
    isActive: true,
  };
  const VISA_SA_TH: RouteServiceRecord = {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    routeId: ROUTE_A.id,
    nationalityId: NAT_SA,
    destinationCountryId: DEST_TH,
    serviceType: "visa",
  };
  const DAC_SA_TH: RouteServiceRecord = {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    routeId: ROUTE_A.id,
    nationalityId: NAT_SA,
    destinationCountryId: DEST_TH,
    serviceType: "digital_arrival_card",
  };

  it("prevents duplicate nationality and destination routes", () => {
    expect(isDuplicateRoute([ROUTE_A, ROUTE_B], NAT_SA, DEST_TH)).toBe(true);
    expect(isDuplicateRoute([ROUTE_A], NAT_SA, DEST_MY)).toBe(false);
    expect(isDuplicateRoute([], NAT_SA, DEST_TH)).toBe(false);
  });

  it("rejects a service whose route or nationality and destination do not match", () => {
    expect(validateRouteServiceConsistency(ROUTE_A, VISA_SA_TH).ok).toBe(true);
    expect(
      validateRouteServiceConsistency(ROUTE_A, {
        ...VISA_SA_TH,
        routeId: ROUTE_B.id,
      }).ok,
    ).toBe(false);
    expect(
      validateRouteServiceConsistency(ROUTE_A, {
        ...VISA_SA_TH,
        destinationCountryId: DEST_MY,
      }).ok,
    ).toBe(false);
  });

  it("allows at most one Visa and one Digital Arrival Card service per route", () => {
    expect(validateRouteServiceTypes([VISA_SA_TH, DAC_SA_TH]).ok).toBe(true);

    const duplicateVisa = validateRouteServiceTypes([
      VISA_SA_TH,
      DAC_SA_TH,
      { ...VISA_SA_TH, id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" },
    ]);
    expect(duplicateVisa.ok).toBe(false);
    expect(duplicateVisa.errors.join(" ")).toContain("more than one Visa");

    const duplicateDac = validateRouteServiceTypes([
      VISA_SA_TH,
      DAC_SA_TH,
      { ...DAC_SA_TH, id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd" },
    ]);
    expect(duplicateDac.ok).toBe(false);
    expect(duplicateDac.errors.join(" ")).toContain(
      "more than one Digital Arrival Card",
    );
  });

  it("requires a package to contain one Visa and one Arrival Card on its route", () => {
    expect(
      validatePackageRouteServices(ROUTE_A, [VISA_SA_TH, DAC_SA_TH]).ok,
    ).toBe(true);

    expect(validatePackageRouteServices(ROUTE_A, [VISA_SA_TH]).ok).toBe(false);

    expect(
      validatePackageRouteServices(ROUTE_A, [VISA_SA_TH, VISA_SA_TH]).ok,
    ).toBe(false);

    const otherRouteService: RouteServiceRecord = {
      id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
      routeId: ROUTE_B.id,
      nationalityId: NAT_EG,
      destinationCountryId: DEST_MY,
      serviceType: "digital_arrival_card",
    };
    expect(
      validatePackageRouteServices(ROUTE_A, [
        VISA_SA_TH,
        otherRouteService,
      ]).ok,
    ).toBe(false);
  });
});
