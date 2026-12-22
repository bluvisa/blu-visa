import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/lib/services/actions", () => ({
  createRouteServiceAction: vi.fn(),
  setServiceActiveAction: vi.fn(),
}));

import { RouteServiceCard } from "./route-service-card";

const ROUTE_ID = "11111111-aaaa-4aaa-8aaa-111111111111";

function renderCard(
  props: Partial<ComponentProps<typeof RouteServiceCard>> = {},
): string {
  return renderToStaticMarkup(
    <RouteServiceCard
      serviceType="visa"
      routeId={ROUTE_ID}
      routeIsActive
      nationalityName="Saudi Arabian"
      destinationCountryName="Thailand"
      service={null}
      {...props}
    />,
  );
}

describe("RouteServiceCard", () => {
  it("blocks service creation when the route is inactive", () => {
    const html = renderCard({ routeIsActive: false });
    expect(html).toContain(
      "This route is inactive. Activate the route before adding a Visa service.",
    );
    expect(html).not.toContain("Add Visa Service");
    expect(html).not.toContain(`name="routeId"`);
  });

  it("creates Visa services against the route without flat fee inputs", () => {
    const html = renderCard();
    expect(html).toContain(`name="routeId" value="${ROUTE_ID}"`);
    expect(html).toContain('name="serviceType" value="visa"');
    expect(html).toContain("Add Visa Service");
    expect(html).not.toContain('name="governmentFee"');
    expect(html).not.toContain('name="serviceFee"');
    expect(html).toContain("Initial flat fees are not collected here.");
  });

  it("offers optional initial fees for Digital Arrival Card services", () => {
    const html = renderCard({ serviceType: "digital_arrival_card" });
    expect(html).toContain("Add Digital Arrival Card Service");
    expect(html).toContain('name="governmentFee"');
    expect(html).toContain('name="serviceFee"');
    expect(html).toContain("Optional");
    expect(html).toContain(
      "Both initial fees are optional and must be provided together.",
    );
  });

  it("shows the existing service state instead of a duplicate creation form", () => {
    const html = renderCard({
      service: {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        routeId: ROUTE_ID,
        nationalityId: "11111111-1111-4111-8111-111111111111",
        nationalityName: "Saudi Arabian",
        destinationCountryId: "44444444-4444-4444-8444-444444444444",
        destinationCountryName: "Thailand",
        serviceType: "visa",
        titleEn: "Visa — Saudi Arabian to Thailand",
        isActive: false,
        updatedAt: "2026-12-19T10:00:00.000Z",
        pricing: {
          kind: "visa_per_combination",
          enabledCombinationCount: 2,
          pricedCombinationCount: 2,
          pricingComplete: true,
        },
      },
    });
    expect(html).toContain(">Inactive<");
    expect(html).toContain("Edit Service");
    expect(html).toContain("Pricing");
    expect(html).toContain("Configured per combination");
    expect(html).toContain("2 of 2 enabled combinations priced");
    expect(html).not.toContain("Add Visa Service");
    expect(html).not.toContain(`name="routeId"`);
  });

  it("keeps the Digital Arrival Card service card display unchanged", () => {
    const html = renderCard({
      serviceType: "digital_arrival_card",
      service: {
        id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        routeId: ROUTE_ID,
        nationalityId: "11111111-1111-4111-8111-111111111111",
        nationalityName: "Saudi Arabian",
        destinationCountryId: "44444444-4444-4444-8444-444444444444",
        destinationCountryName: "Thailand",
        serviceType: "digital_arrival_card",
        titleEn: "Digital Arrival Card — Saudi Arabian to Thailand",
        isActive: true,
        updatedAt: "2026-12-19T10:00:00.000Z",
        pricing: null,
      },
    });
    expect(html).toContain("Edit Service");
    expect(html).not.toContain("Configured per combination");
    expect(html).not.toContain("Pricing");
  });
});
