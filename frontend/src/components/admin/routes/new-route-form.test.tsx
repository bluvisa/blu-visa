import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/services/actions", () => ({
  createRouteAction: vi.fn(),
}));

import { NewRouteForm } from "./new-route-form";

describe("NewRouteForm", () => {
  it("creates routes from nationality and destination only", () => {
    const html = renderToStaticMarkup(
      <NewRouteForm
        nationalities={[{ id: "11111111-1111-4111-8111-111111111111", name: "Saudi Arabian" }]}
        countries={[{ id: "44444444-4444-4444-8444-444444444444", name: "Thailand" }]}
      />,
    );
    expect(html).toContain('name="nationalityId"');
    expect(html).toContain('name="destinationCountryId"');
    expect(html).toContain("Saudi Arabian");
    expect(html).toContain("Thailand");
    expect(html).not.toContain('name="serviceType"');
    expect(html).not.toContain('name="titleEn"');
    expect(html).toContain(">Create Route<");
    expect(html).toContain('href="/routes"');
  });
});
