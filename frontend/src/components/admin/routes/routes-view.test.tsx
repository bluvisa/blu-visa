import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { RoutesView } from "./routes-view";
import { EMPTY_ROUTE_FILTERS } from "@/lib/services/route-rules";
import type { RoutesListState } from "@/lib/services/types";

const NAT_SA = "11111111-1111-4111-8111-111111111111";
const NAT_EG = "22222222-2222-4222-8222-222222222222";
const DEST_TH = "44444444-4444-4444-8444-444444444444";
const DEST_MY = "55555555-5555-4555-8555-555555555555";
const ROUTE_SA_TH = "11111111-aaaa-4aaa-8aaa-111111111111";
const ROUTE_EG_MY = "22222222-bbbb-4bbb-8bbb-222222222222";

const READY_STATE: RoutesListState = {
  status: "ready",
  routes: [
    {
      routeId: ROUTE_SA_TH,
      nationalityId: NAT_SA,
      nationalityName: "Saudi Arabian",
      destinationCountryId: DEST_TH,
      destinationCountryName: "Thailand",
      routeIsActive: true,
      visa: {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        routeId: ROUTE_SA_TH,
        nationalityId: NAT_SA,
        nationalityName: "Saudi Arabian",
        destinationCountryId: DEST_TH,
        destinationCountryName: "Thailand",
        serviceType: "visa",
        titleEn: "Visa — Saudi Arabian to Thailand",
        isActive: true,
        updatedAt: "2026-12-19T10:00:00.000Z",
        pricing: {
          kind: "visa_per_combination",
          enabledCombinationCount: 1,
          pricedCombinationCount: 1,
          pricingComplete: true,
        },
      },
      digitalArrivalCard: null,
      visaStatus: "active",
      digitalArrivalCardStatus: "not_created",
      lastUpdated: "2026-12-19T10:00:00.000Z",
    },
    {
      routeId: ROUTE_EG_MY,
      nationalityId: NAT_EG,
      nationalityName: "Egyptian",
      destinationCountryId: DEST_MY,
      destinationCountryName: "Malaysia",
      routeIsActive: false,
      visa: null,
      digitalArrivalCard: null,
      visaStatus: "not_created",
      digitalArrivalCardStatus: "not_created",
      lastUpdated: "2026-12-15T10:00:00.000Z",
    },
  ],
  nationalities: [
    { id: NAT_SA, name: "Saudi Arabian" },
    { id: NAT_EG, name: "Egyptian" },
  ],
  countries: [
    { id: DEST_TH, name: "Thailand" },
    { id: DEST_MY, name: "Malaysia" },
  ],
};

function render(state: RoutesListState = READY_STATE): string {
  return renderToStaticMarkup(
    <RoutesView state={state} filters={EMPTY_ROUTE_FILTERS} />,
  );
}

describe("RoutesView", () => {
  it("displays routes loaded from the routes table with route status and services", () => {
    const html = render();
    expect(html).toContain("Applicant Nationality");
    expect(html).toContain("Destination Country");
    expect(html).toContain("Route Status");
    expect(html).toContain("Visa Service Status");
    expect(html).toContain("Digital Arrival Card Status");
    expect(html).toContain(`data-route-id="${ROUTE_SA_TH}"`);
    expect(html).toContain('data-route-active="true"');
    expect(html).toContain('data-route-active="false"');
    expect(html).toContain(">Active<");
    expect(html).toContain(">Inactive<");
    expect(html).toContain(">Not Created<");
    expect(html).toContain(`href="/routes/${NAT_SA}/${DEST_TH}"`);
    expect(html).toContain(`href="/routes/${NAT_EG}/${DEST_MY}"`);
  });

  it("displays inactive routes with no services", () => {
    const html = render();
    expect(html).toContain("Egyptian");
    expect(html).toContain("Malaysia");
    expect(html).toMatch(
      new RegExp(
        `data-route-id="${ROUTE_EG_MY}"[\\s\\S]*?data-status-kind="route"`,
      ),
    );
  });

  it("preserves search, filters, and route navigation", () => {
    const html = render();
    expect(html).toContain('name="q"');
    expect(html).toContain('name="nationality"');
    expect(html).toContain('name="destination"');
    expect(html).toContain("Apply filters");
    expect(html).toContain('href="/routes/new"');
    expect(html).toContain("Add New Route");
  });

  it("renders the empty state with route creation guidance", () => {
    const html = render({
      ...READY_STATE,
      routes: [],
    });
    expect(html).toContain("No routes yet.");
    expect(html).toContain(
      "Add a route by selecting an applicant nationality and destination country.",
    );
  });
});
