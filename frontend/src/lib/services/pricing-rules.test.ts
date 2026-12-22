import { describe, expect, it } from "vitest";

import {
  calculateCompletedAge,
  ENTRY_TYPES,
  ENTRY_TYPE_LABELS,
  isPackageFeeCompatible,
  minimumCombinedServiceFee,
  PROCESSING_TIME_UNITS,
  PROCESSING_TIME_UNIT_LABELS,
  resolveAgePriceRule,
  validateAgePriceRules,
  validateProcessingTime,
  validateServiceForActivation,
  validateVisaTravelFields,
  type AgePriceRule,
  type ServiceConfigForActivation,
} from "./pricing-rules";

function rule(
  minAge: number,
  maxAge: number | null,
  governmentFeeUsdCents: number,
  serviceFeeUsdCents: number,
): AgePriceRule {
  return { minAge, maxAge, governmentFeeUsdCents, serviceFeeUsdCents };
}

const ALL_AGES = rule(0, null, 8000, 4000);
const TIERED = [
  rule(0, 11, 0, 1000),
  rule(12, 17, 5000, 2000),
  rule(18, null, 8000, 4000),
];

describe("processing time and entry type constants", () => {
  it("supports calendar days and business days only", () => {
    expect(PROCESSING_TIME_UNITS).toEqual(["calendar_days", "business_days"]);
    expect(PROCESSING_TIME_UNIT_LABELS).toEqual({
      calendar_days: "Calendar Days",
      business_days: "Business Days",
    });
  });

  it("supports single, double, and multiple entry types", () => {
    expect(ENTRY_TYPES).toEqual(["single", "double", "multiple"]);
    expect(ENTRY_TYPE_LABELS).toEqual({
      single: "Single",
      double: "Double",
      multiple: "Multiple",
    });
  });
});

describe("validateAgePriceRules", () => {
  it("accepts one rule covering all ages", () => {
    expect(validateAgePriceRules([ALL_AGES])).toEqual({ ok: true, errors: [] });
  });

  it("accepts contiguous tiered rules ending in an unbounded maximum", () => {
    expect(validateAgePriceRules(TIERED)).toEqual({ ok: true, errors: [] });
  });

  it("accepts rules supplied out of order", () => {
    expect(
      validateAgePriceRules([TIERED[2], TIERED[0], TIERED[1]]),
    ).toEqual({ ok: true, errors: [] });
  });

  it("rejects an empty rule set", () => {
    const result = validateAgePriceRules([]);
    expect(result.ok).toBe(false);
    expect(result.errors).toContain("Add at least one age price rule.");
  });

  it("requires coverage to start at age zero", () => {
    const result = validateAgePriceRules([rule(1, null, 100, 100)]);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/age 0/i);
  });

  it("rejects gaps between rules", () => {
    const result = validateAgePriceRules([
      rule(0, 11, 100, 100),
      rule(13, null, 200, 200),
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/gap/i);
  });

  it("rejects overlapping rules", () => {
    const result = validateAgePriceRules([
      rule(0, 17, 100, 100),
      rule(17, null, 200, 200),
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/overlap/i);
  });

  it("rejects a rule after an unbounded rule", () => {
    const result = validateAgePriceRules([
      rule(0, null, 100, 100),
      rule(18, null, 200, 200),
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/overlap|unbounded/i);
  });

  it("requires the last rule to have no maximum age", () => {
    const result = validateAgePriceRules([rule(0, 99, 100, 100)]);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/maximum age|unbounded/i);
  });

  it("rejects invalid ages and fees", () => {
    expect(validateAgePriceRules([rule(-1, null, 0, 0)]).ok).toBe(false);
    expect(validateAgePriceRules([rule(0, -1, 0, 0)]).ok).toBe(false);
    expect(
      validateAgePriceRules([rule(0, null, -1, 0)]).ok,
    ).toBe(false);
    expect(
      validateAgePriceRules([rule(0, null, 0, -1)]).ok,
    ).toBe(false);
    expect(
      validateAgePriceRules([rule(0, null, 1.5, 0)]).ok,
    ).toBe(false);
    expect(
      validateAgePriceRules([rule(0, null, 2_147_483_648, 0)]).ok,
    ).toBe(false);
  });

  it("rejects a maximum below the minimum", () => {
    const result = validateAgePriceRules([rule(18, 17, 100, 100)]);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toMatch(/maximum/i);
  });
});

describe("resolveAgePriceRule", () => {
  it("uses inclusive boundaries consistently", () => {
    expect(resolveAgePriceRule(TIERED, 0)).toEqual(TIERED[0]);
    expect(resolveAgePriceRule(TIERED, 11)).toEqual(TIERED[0]);
    expect(resolveAgePriceRule(TIERED, 12)).toEqual(TIERED[1]);
    expect(resolveAgePriceRule(TIERED, 17)).toEqual(TIERED[1]);
    expect(resolveAgePriceRule(TIERED, 18)).toEqual(TIERED[2]);
    expect(resolveAgePriceRule(TIERED, 120)).toEqual(TIERED[2]);
  });

  it("returns null when no rule covers the age", () => {
    expect(resolveAgePriceRule([rule(0, 17, 100, 100)], 18)).toBeNull();
    expect(resolveAgePriceRule([], 0)).toBeNull();
    expect(resolveAgePriceRule(TIERED, -1)).toBeNull();
  });
});

describe("calculateCompletedAge", () => {
  it("counts completed years on the order creation date", () => {
    expect(calculateCompletedAge("2000-06-15", "2026-06-14")).toBe(25);
    expect(calculateCompletedAge("2000-06-15", "2026-06-15")).toBe(26);
    expect(calculateCompletedAge("2000-06-15", "2026-06-16")).toBe(26);
  });

  it("handles leap-day birthdays in non-leap years", () => {
    expect(calculateCompletedAge("2000-02-29", "2026-02-28")).toBe(25);
    expect(calculateCompletedAge("2000-02-29", "2026-03-01")).toBe(26);
  });

  it("returns null for invalid dates or a future date of birth", () => {
    expect(calculateCompletedAge("not-a-date", "2026-06-15")).toBeNull();
    expect(calculateCompletedAge("2026-06-16", "2026-06-15")).toBeNull();
    expect(calculateCompletedAge("", "2026-06-15")).toBeNull();
  });
});

describe("package service fee compatibility across ages", () => {
  const serviceA = [rule(0, 17, 0, 500), rule(18, null, 0, 1000)];
  const serviceB = [rule(0, 11, 0, 200), rule(12, null, 0, 300)];

  it("evaluates the piecewise intervals using the union of boundaries", () => {
    // Boundaries: 0, 12, 18 => 700, 800, 1300. Minimum is 700.
    expect(minimumCombinedServiceFee([serviceA, serviceB])).toBe(700);
  });

  it("returns null when any service cannot resolve a price for an age", () => {
    expect(
      minimumCombinedServiceFee([
        [rule(0, 17, 0, 500)],
        serviceB,
      ]),
    ).toBeNull();
  });

  it("allows a package fee equal to the minimum combined fee", () => {
    expect(isPackageFeeCompatible(700, [serviceA, serviceB])).toBe(true);
  });

  it("rejects a package fee above the minimum combined fee", () => {
    expect(isPackageFeeCompatible(701, [serviceA, serviceB])).toBe(false);
  });

  it("rejects a package when pricing cannot be resolved", () => {
    expect(isPackageFeeCompatible(0, [[rule(0, 5, 0, 100)]])).toBe(false);
  });
});

describe("processing time validation", () => {
  it("accepts a valid calendar-day range", () => {
    expect(
      validateProcessingTime({
        minDays: 3,
        maxDays: 5,
        unit: "calendar_days",
      }),
    ).toEqual({ ok: true, errors: {} });
  });

  it("accepts a valid business-day range", () => {
    expect(
      validateProcessingTime({
        minDays: 3,
        maxDays: 3,
        unit: "business_days",
      }),
    ).toEqual({ ok: true, errors: {} });
  });

  it("rejects missing fields, non-positive minimum, max below min, and missing unit", () => {
    expect(
      validateProcessingTime({ minDays: null, maxDays: null, unit: null })
        .ok,
    ).toBe(false);
    expect(
      validateProcessingTime({ minDays: 0, maxDays: 5, unit: "calendar_days" })
        .errors.minDays,
    ).toBeTruthy();
    expect(
      validateProcessingTime({ minDays: 5, maxDays: 3, unit: "calendar_days" })
        .errors.maxDays,
    ).toBeTruthy();
    expect(
      validateProcessingTime({ minDays: 3, maxDays: 5, unit: null }).errors
        .unit,
    ).toBeTruthy();
  });
});

describe("visa travel fields validation", () => {
  it("requires visa validity, permitted stay, and entry type for visa services", () => {
    expect(
      validateVisaTravelFields("visa", {
        visaValidityDays: 90,
        permittedStayDays: 30,
        entryType: "single",
      }).ok,
    ).toBe(true);
    expect(
      validateVisaTravelFields("visa", {
        visaValidityDays: null,
        permittedStayDays: 30,
        entryType: "single",
      }).ok,
    ).toBe(false);
    expect(
      validateVisaTravelFields("visa", {
        visaValidityDays: 90,
        permittedStayDays: 30,
        entryType: null,
      }).ok,
    ).toBe(false);
  });

  it("rejects any visa-specific values on Digital Arrival Card services", () => {
    expect(
      validateVisaTravelFields("digital_arrival_card", {
        visaValidityDays: null,
        permittedStayDays: null,
        entryType: null,
      }).ok,
    ).toBe(true);
    expect(
      validateVisaTravelFields("digital_arrival_card", {
        visaValidityDays: 90,
        permittedStayDays: null,
        entryType: null,
      }).ok,
    ).toBe(false);
  });
});

describe("validateServiceForActivation", () => {
  const BASE: ServiceConfigForActivation = {
    serviceType: "visa",
    titleEn: "Thailand Visa",
    processing: { minDays: 3, maxDays: 5, unit: "calendar_days" },
    visaTravel: {
      visaValidityDays: 90,
      permittedStayDays: 30,
      entryType: "single",
    },
    priceRules: [ALL_AGES],
    requirements: [
      {
        key: "passport",
        category: "document",
        nameEn: "Passport",
        nameAr: null,
        fieldType: null,
        documentTypeKey: "passport",
        sharingScope: "shared",
        allowedFormats: ["pdf", "jpg"],
        maxFileSizeMb: 10,
        maxFileCount: 1,
        displayOrder: 0,
        conditions: [],
        options: [],
      },
    ],
    hasAppliedRequirementVersion: true,
  };

  it("returns no issues for a complete visa service", () => {
    expect(validateServiceForActivation(BASE)).toEqual([]);
  });

  it("reports issues with the tab that must be fixed", () => {
    const issues = validateServiceForActivation({
      ...BASE,
      titleEn: "   ",
      processing: { minDays: null, maxDays: null, unit: null },
      priceRules: [],
      requirements: [],
      hasAppliedRequirementVersion: false,
    });
    expect(issues.some((issue) => issue.tab === "general")).toBe(true);
    expect(issues.some((issue) => issue.tab === "processing")).toBe(true);
    expect(issues.some((issue) => issue.tab === "pricing")).toBe(true);
    expect(issues.some((issue) => issue.tab === "requirements")).toBe(true);
  });

  it("validates Digital Arrival Card services without visa travel fields", () => {
    const issues = validateServiceForActivation({
      ...BASE,
      serviceType: "digital_arrival_card",
      visaTravel: {
        visaValidityDays: 90,
        permittedStayDays: 30,
        entryType: "single",
      },
    });
    expect(issues.some((issue) => issue.tab === "processing")).toBe(true);
  });
});
