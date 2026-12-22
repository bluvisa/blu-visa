import { describe, expect, it } from "vitest";

import {
  buildVisaPricingDisplay,
  VISA_PRICING_LABEL,
  visaPricingSummaryText,
} from "./service-pricing-display";
import type { VisaConfiguration } from "./visa-config-rules";

function config(
  overrides: Partial<VisaConfiguration> = {},
): VisaConfiguration {
  return {
    processingOptions: [
      {
        processingLevel: "standard",
        isEnabled: true,
        processingDuration: 5,
        processingDurationUnit: "business_days",
      },
    ],
    entryOptions: [
      {
        entryType: "single",
        isEnabled: true,
        validityDays: 90,
        permittedStayDays: 30,
      },
    ],
    combinations: [
      { processingLevel: "standard", entryType: "single", isEnabled: true },
    ],
    priceRules: [],
    ...overrides,
  };
}

describe("Visa pricing display", () => {
  it("uses the configured per-combination label", () => {
    expect(VISA_PRICING_LABEL).toBe("Configured per combination");
  });

  it("reports complete pricing for all enabled combinations", () => {
    const display = buildVisaPricingDisplay(
      config({
        priceRules: [
          {
            processingLevel: "standard",
            entryType: "single",
            rules: [
              {
                minAge: 0,
                maxAge: null,
                governmentFeeUsdCents: 8000,
                serviceFeeUsdCents: 4000,
              },
            ],
          },
        ],
      }),
    );
    expect(display).toEqual({
      kind: "visa_per_combination",
      enabledCombinationCount: 1,
      pricedCombinationCount: 1,
      pricingComplete: true,
    });
    expect(visaPricingSummaryText(display)).toBe(
      "1 of 1 enabled combination priced",
    );
  });

  it("reports missing or invalid age pricing as incomplete", () => {
    const display = buildVisaPricingDisplay(
      config({
        entryOptions: [
          {
            entryType: "single",
            isEnabled: true,
            validityDays: 90,
            permittedStayDays: 30,
          },
          {
            entryType: "multiple",
            isEnabled: true,
            validityDays: 180,
            permittedStayDays: 60,
          },
        ],
        combinations: [
          { processingLevel: "standard", entryType: "single", isEnabled: true },
          {
            processingLevel: "standard",
            entryType: "multiple",
            isEnabled: true,
          },
          { processingLevel: "standard", entryType: "double", isEnabled: false },
        ],
        priceRules: [
          {
            processingLevel: "standard",
            entryType: "single",
            rules: [
              {
                minAge: 0,
                maxAge: null,
                governmentFeeUsdCents: 8000,
                serviceFeeUsdCents: 4000,
              },
            ],
          },
          {
            processingLevel: "standard",
            entryType: "multiple",
            rules: [
              {
                minAge: 0,
                maxAge: 17,
                governmentFeeUsdCents: 5000,
                serviceFeeUsdCents: 2000,
              },
            ],
          },
        ],
      }),
    );
    expect(display).toEqual({
      kind: "visa_per_combination",
      enabledCombinationCount: 2,
      pricedCombinationCount: 1,
      pricingComplete: false,
    });
    expect(visaPricingSummaryText(display)).toBe(
      "1 of 2 enabled combinations priced · Pricing incomplete",
    );
  });

  it("reports no enabled combinations when none are configured", () => {
    const display = buildVisaPricingDisplay(
      config({
        combinations: [
          { processingLevel: "standard", entryType: "single", isEnabled: false },
        ],
      }),
    );
    expect(display).toEqual({
      kind: "visa_per_combination",
      enabledCombinationCount: 0,
      pricedCombinationCount: 0,
      pricingComplete: false,
    });
    expect(visaPricingSummaryText(display)).toBe("No enabled combinations");
  });
});
