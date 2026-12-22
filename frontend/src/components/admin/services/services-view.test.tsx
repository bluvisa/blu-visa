import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/services/actions", () => ({
  setServiceActiveAction: vi.fn(async () => ({ status: "idle" })),
}));

import { ServicesView } from "./services-view";
import {
  EMPTY_SERVICE_FILTERS,
  type ServiceFilters,
} from "@/lib/services/service-rules";
import type { ServicesListState, ServiceListItem } from "@/lib/services/types";

const S1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const S2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const S3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

const SERVICES: ServiceListItem[] = [
  {
    id: S1,
    nationalityId: "11111111-1111-4111-8111-111111111111",
    nationalityName: "Saudi Arabian",
    destinationCountryId: "44444444-4444-4444-8444-444444444444",
    destinationCountryName: "Thailand",
    serviceType: "visa",
    pricing: {
      kind: "visa_per_combination",
      enabledCombinationCount: 2,
      pricedCombinationCount: 2,
      pricingComplete: true,
    },
    isActive: true,
    updatedAt: "2026-12-19T10:00:00.000Z",
  },
  {
    id: S2,
    nationalityId: "11111111-1111-4111-8111-111111111111",
    nationalityName: "Saudi Arabian",
    destinationCountryId: "44444444-4444-4444-8444-444444444444",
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
  },
  {
    id: S3,
    nationalityId: "22222222-2222-4222-8222-222222222222",
    nationalityName: "Egyptian",
    destinationCountryId: "55555555-5555-4555-8555-555555555555",
    destinationCountryName: "Malaysia",
    serviceType: "visa",
    pricing: {
      kind: "visa_per_combination",
      enabledCombinationCount: 3,
      pricedCombinationCount: 1,
      pricingComplete: false,
    },
    isActive: false,
    updatedAt: "2026-12-17T10:00:00.000Z",
  },
];

const READY_STATE: ServicesListState = {
  status: "ready",
  summary: { total: 3, active: 2, inactive: 1 },
  services: SERVICES,
};

function render(
  state: ServicesListState = READY_STATE,
  filters: ServiceFilters = EMPTY_SERVICE_FILTERS,
  notice: "created" | "updated" | null = null,
): string {
  return renderToStaticMarkup(
    <ServicesView state={state} filters={filters} notice={notice} />,
  );
}

describe("ServicesView ready state", () => {
  it("renders the header, description, and Add Service link", () => {
    const html = render();
    expect(html).toContain(">Services<");
    expect(html).toContain(
      "Manage the visa and Digital Arrival Card services offered for each nationality and destination country.",
    );
    expect(html).toContain('href="/routes/new"');
    expect(html).toContain("Add Service");
  });

  it("shows real summary counts", () => {
    const html = render();
    expect(html).toContain("Total services");
    expect(html).toContain("Active services");
    expect(html).toContain("Inactive services");
    expect(html).toMatch(/data-summary="total"[\s\S]*?>3<\/p>/);
    expect(html).toMatch(/data-summary="active"[\s\S]*?>2<\/p>/);
    expect(html).toMatch(/data-summary="inactive"[\s\S]*?>1<\/p>/);
  });

  it("renders the required table columns and formatted values", () => {
    const html = render();
    for (const heading of [
      "Applicant Nationality",
      "Destination Country",
      "Service Type",
      "Government Fee",
      "Service Fee",
      "Total Price",
      "Status",
      "Last Updated",
      "Actions",
    ]) {
      expect(html).toContain(heading);
    }
    expect(html).toContain("Saudi Arabian");
    expect(html).toContain("Thailand");
    expect(html).toContain("Egyptian");
    expect(html).toContain("Malaysia");
    expect(html).toContain(">Visa<");
    expect(html).toContain(">Digital Arrival Card<");
    // Digital Arrival Card keeps its existing USD price columns.
    expect(html).toContain("$10.00");
    expect(html).toContain("$20.00");
    // Visa rows never display legacy flat service-level fees.
    expect(html).not.toContain("$80.00");
    expect(html).not.toContain("$40.00");
    expect(html).not.toContain("$120.00");
    expect(html).not.toContain("$140.00");
    expect(html.match(/Configured per combination/g)).toHaveLength(2);
    expect(html).toContain("2 of 2 enabled combinations priced");
    expect(html).toContain(
      "1 of 3 enabled combinations priced · Pricing incomplete",
    );
    expect(html).toContain('data-visa-pricing-complete="true"');
    expect(html).toContain('data-visa-pricing-complete="false"');
    expect(html).toContain("Dec 19, 2026");
    expect(html).toContain("UTC");
  });

  it("renders active and inactive indicators and row actions", () => {
    const html = render();
    expect(html).toContain('data-status="active"');
    expect(html).toContain('data-status="inactive"');
    expect(html).toContain(">Active<");
    expect(html).toContain(">Inactive<");
    expect(html).toContain(`href="/services/${S1}"`);
    expect(html).toContain(`href="/services/${S3}"`);
    expect(html).toContain(">Deactivate<");
    expect(html).toContain(">Activate<");
    // No delete action is ever rendered.
    expect(html).not.toMatch(/>\s*Delete\s*</);
  });

  it("renders search and filter controls with the current values", () => {
    const html = render(READY_STATE, {
      query: "saudi",
      serviceType: "visa",
      status: "active",
    });
    expect(html).toContain('name="q"');
    expect(html).toContain('name="type"');
    expect(html).toContain('name="status"');
    expect(html).toContain('value="saudi"');
    expect(html).toMatch(/<option[^>]*value="visa"[^>]*selected/);
    expect(html).toMatch(/<option[^>]*value="active"[^>]*selected/);
    expect(html).toContain("Apply filters");
    expect(html).toContain('href="/services"');
  });

  it("renders created and updated notices", () => {
    expect(render(READY_STATE, EMPTY_SERVICE_FILTERS, "created")).toContain(
      "Service created. It is inactive until you activate it.",
    );
    expect(render(READY_STATE, EMPTY_SERVICE_FILTERS, "updated")).toContain(
      "Service updated.",
    );
  });
});

describe("ServicesView empty and unavailable states", () => {
  it("renders an empty catalog state", () => {
    const html = render({
      status: "ready",
      summary: { total: 0, active: 0, inactive: 0 },
      services: [],
    });
    expect(html).toContain("No services yet.");
    expect(html).toContain("Add your first service to get started.");
    expect(html).not.toContain("<table");
  });

  it("renders a no-matches state when filters exclude every service", () => {
    const html = render(
      {
        status: "ready",
        summary: { total: 3, active: 2, inactive: 1 },
        services: [],
      },
      { query: "nowhere", serviceType: "", status: "" },
    );
    expect(html).toContain("No services match your filters.");
    expect(html).toContain("Clear filters");
    expect(html).not.toContain("No services yet.");
  });

  it("renders unavailable counts and the unavailable state when the query failed", () => {
    const html = render({
      status: "unavailable",
      summary: { total: null, active: null, inactive: null },
    });
    expect(html).toContain("Services are unavailable right now.");
    expect(html.match(/Unavailable/g)?.length).toBeGreaterThanOrEqual(3);
    expect(html.match(/Data source unavailable/g)).toHaveLength(3);
    expect(html).not.toContain(">$0<");
    expect(html).not.toContain("<table");
  });
});
