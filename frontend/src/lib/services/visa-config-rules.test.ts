import { describe, expect, it } from "vitest";

import type { AgePriceRule } from "./pricing-rules";
import {
  applyPendingVisaChanges,
  createVisaDraftState,
  hasPendingVisaChanges,
  purchasableCombinations,
  resolveVisaPrice,
  saveVisaDraft,
  validatePackageVisaCoverage,
  validateVisaConfiguration,
  type VisaConfiguration,
} from "./visa-config-rules";

function allAges(
  governmentFeeUsdCents: number,
  serviceFeeUsdCents: number,
): AgePriceRule[] {
  return [
    {
      minAge: 0,
      maxAge: null,
      governmentFeeUsdCents,
      serviceFeeUsdCents,
    },
  ];
}

function baseConfig(): VisaConfiguration {
  return {
    processingOptions: [
      {
        processingLevel: "standard",
        isEnabled: true,
        processingDuration: 5,
        processingDurationUnit: "business_days",
      },
      {
        processingLevel: "express",
        isEnabled: false,
        processingDuration: null,
        processingDurationUnit: null,
      },
      {
        processingLevel: "priority",
        isEnabled: false,
        processingDuration: null,
        processingDurationUnit: null,
      },
    ],
    entryOptions: [
      {
        entryType: "single",
        isEnabled: true,
        validityDays: 90,
        permittedStayDays: 30,
      },
      {
        entryType: "double",
        isEnabled: false,
        validityDays: null,
        permittedStayDays: null,
      },
      {
        entryType: "multiple",
        isEnabled: false,
        validityDays: null,
        permittedStayDays: null,
      },
    ],
    combinations: [
      { processingLevel: "standard", entryType: "single", isEnabled: true },
    ],
    priceRules: [
      {
        processingLevel: "standard",
        entryType: "single",
        rules: allAges(1000, 500),
      },
    ],
  };
}

describe("validateVisaConfiguration", () => {
  it("accepts a complete configuration with one purchasable combination", () => {
    const result = validateVisaConfiguration(baseConfig());
    expect(result).toEqual({ ok: true, errors: [] });
  });

  it("rejects an enabled processing level without a duration and unit", () => {
    const config = baseConfig();
    const result = validateVisaConfiguration({
      ...config,
      processingOptions: config.processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, processingDuration: null }
          : option,
      ),
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("processing duration");
  });

  it("rejects an enabled entry type without validity and stay days", () => {
    const config = baseConfig();
    const result = validateVisaConfiguration({
      ...config,
      entryOptions: config.entryOptions.map((option) =>
        option.entryType === "single"
          ? { ...option, permittedStayDays: null }
          : option,
      ),
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("permitted stay");
  });

  it("rejects an enabled combination whose processing level is disabled", () => {
    const config = baseConfig();
    const result = validateVisaConfiguration({
      ...config,
      combinations: [
        ...config.combinations,
        {
          processingLevel: "express",
          entryType: "single",
          isEnabled: true,
        },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain(
      "enable the processing level before enabling this combination",
    );
  });

  it("rejects an enabled combination whose entry type is disabled", () => {
    const config = baseConfig();
    const result = validateVisaConfiguration({
      ...config,
      combinations: [
        ...config.combinations,
        {
          processingLevel: "standard",
          entryType: "multiple",
          isEnabled: true,
        },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain(
      "enable the entry type before enabling this combination",
    );
  });

  it("rejects age pricing that overlaps", () => {
    const config = baseConfig();
    const result = validateVisaConfiguration({
      ...config,
      priceRules: [
        {
          processingLevel: "standard",
          entryType: "single",
          rules: [
            {
              minAge: 0,
              maxAge: 17,
              governmentFeeUsdCents: 100,
              serviceFeeUsdCents: 50,
            },
            {
              minAge: 10,
              maxAge: null,
              governmentFeeUsdCents: 200,
              serviceFeeUsdCents: 100,
            },
          ],
        },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("overlap");
  });

  it("rejects age pricing with a gap or without an unbounded final rule", () => {
    const config = baseConfig();
    const gap = validateVisaConfiguration({
      ...config,
      priceRules: [
        {
          processingLevel: "standard",
          entryType: "single",
          rules: [
            {
              minAge: 0,
              maxAge: 17,
              governmentFeeUsdCents: 100,
              serviceFeeUsdCents: 50,
            },
            {
              minAge: 19,
              maxAge: null,
              governmentFeeUsdCents: 200,
              serviceFeeUsdCents: 100,
            },
          ],
        },
      ],
    });
    expect(gap.ok).toBe(false);
    expect(gap.errors.join(" ")).toContain("gap");

    const bounded = validateVisaConfiguration({
      ...config,
      priceRules: [
        {
          processingLevel: "standard",
          entryType: "single",
          rules: [
            {
              minAge: 0,
              maxAge: 17,
              governmentFeeUsdCents: 100,
              serviceFeeUsdCents: 50,
            },
          ],
        },
      ],
    });
    expect(bounded.ok).toBe(false);
    expect(bounded.errors.join(" ")).toContain("no maximum age");
  });

  it("requires complete age pricing for every purchasable combination", () => {
    const config = baseConfig();
    const result = validateVisaConfiguration({
      ...config,
      processingOptions: config.processingOptions.map((option) =>
        option.processingLevel === "express"
          ? {
              ...option,
              isEnabled: true,
              processingDuration: 24,
              processingDurationUnit: "hours",
            }
          : option,
      ),
      combinations: [
        ...config.combinations,
        { processingLevel: "express", entryType: "single", isEnabled: true },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain(
      "Add complete age pricing for express:single",
    );
  });

  it("rejects price rules for an undefined combination", () => {
    const config = baseConfig();
    const result = validateVisaConfiguration({
      ...config,
      priceRules: [
        ...config.priceRules,
        {
          processingLevel: "priority",
          entryType: "multiple",
          rules: allAges(100, 100),
        },
      ],
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain(
      "undefined combination priority:multiple",
    );
  });
});

describe("purchasableCombinations", () => {
  it("includes only combinations whose option and entry type are enabled", () => {
    const config = baseConfig();
    expect(purchasableCombinations(config)).toHaveLength(1);

    const disabledCombo: VisaConfiguration = {
      ...config,
      combinations: [
        { processingLevel: "standard", entryType: "single", isEnabled: false },
      ],
    };
    expect(purchasableCombinations(disabledCombo)).toHaveLength(0);
  });
});

describe("resolveVisaPrice", () => {
  const input = {
    serviceActive: true,
    processingLevel: "standard",
    entryType: "single",
    dateOfBirth: "2000-06-15",
    orderDate: "2026-06-14",
  };

  it("resolves the price for the age in completed years on the order date", () => {
    const config = baseConfig();
    const result = resolveVisaPrice(config, input);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.price.age).toBe(25);
    expect(result.price.governmentFeeUsdCents).toBe(1000);
    expect(result.price.serviceFeeUsdCents).toBe(500);
    expect(result.price.totalUsdCents).toBe(1500);
    expect(result.price.processingDuration).toBe(5);
    expect(result.price.processingDurationUnit).toBe("business_days");
    expect(result.price.validityDays).toBe(90);
    expect(result.price.permittedStayDays).toBe(30);
  });

  it("uses the birthday boundary correctly", () => {
    const config: VisaConfiguration = {
      ...baseConfig(),
      priceRules: [
        {
          processingLevel: "standard",
          entryType: "single",
          rules: [
            {
              minAge: 0,
              maxAge: 25,
              governmentFeeUsdCents: 100,
              serviceFeeUsdCents: 50,
            },
            {
              minAge: 26,
              maxAge: null,
              governmentFeeUsdCents: 200,
              serviceFeeUsdCents: 100,
            },
          ],
        },
      ],
    };

    const dayBefore = resolveVisaPrice(config, input);
    expect(dayBefore.ok && dayBefore.price.totalUsdCents).toBe(150);

    const birthday = resolveVisaPrice(config, {
      ...input,
      orderDate: "2026-06-15",
    });
    expect(birthday.ok && birthday.price.age).toBe(26);
    expect(birthday.ok && birthday.price.totalUsdCents).toBe(300);
  });

  it("rejects a disabled processing level", () => {
    const result = resolveVisaPrice(baseConfig(), {
      ...input,
      processingLevel: "express",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects a disabled entry type", () => {
    const result = resolveVisaPrice(baseConfig(), {
      ...input,
      entryType: "multiple",
    });
    expect(result.ok).toBe(false);
  });

  it("rejects an enabled combination whose processing or entry option is disabled", () => {
    const config = baseConfig();
    const disabledProcessing: VisaConfiguration = {
      ...config,
      processingOptions: config.processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? {
              ...option,
              isEnabled: false,
              processingDuration: null,
              processingDurationUnit: null,
            }
          : option,
      ),
    };
    const processingResult = resolveVisaPrice(disabledProcessing, input);
    expect(processingResult.ok).toBe(false);
    if (!processingResult.ok) {
      expect(processingResult.error).toContain("processing level is not available");
    }

    const disabledEntry: VisaConfiguration = {
      ...config,
      entryOptions: config.entryOptions.map((option) =>
        option.entryType === "single"
          ? {
              ...option,
              isEnabled: false,
              validityDays: null,
              permittedStayDays: null,
            }
          : option,
      ),
    };
    const entryResult = resolveVisaPrice(disabledEntry, input);
    expect(entryResult.ok).toBe(false);
    if (!entryResult.ok) {
      expect(entryResult.error).toContain("entry type is not available");
    }
    expect(purchasableCombinations(disabledProcessing)).toHaveLength(0);
    expect(purchasableCombinations(disabledEntry)).toHaveLength(0);
  });

  it("rejects a combination that is not enabled for the Visa", () => {
    const config = baseConfig();
    const result = resolveVisaPrice(
      {
        ...config,
        combinations: [
          {
            processingLevel: "standard",
            entryType: "single",
            isEnabled: false,
          },
        ],
      },
      input,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("combination is not available");
    }
  });

  it("rejects an inactive service", () => {
    const result = resolveVisaPrice(baseConfig(), {
      ...input,
      serviceActive: false,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("Service is not active.");
  });

  it("rejects an age without a configured price rule", () => {
    const result = resolveVisaPrice(
      {
        ...baseConfig(),
        priceRules: [
          {
            processingLevel: "standard",
            entryType: "single",
            rules: [
              {
                minAge: 0,
                maxAge: 17,
                governmentFeeUsdCents: 100,
                serviceFeeUsdCents: 50,
              },
            ],
          },
        ],
      },
      input,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain("No valid price");
    }
  });
});

describe("Visa draft and Apply Changes", () => {
  it("keeps the effective configuration unchanged while editing a draft", () => {
    const effective = baseConfig();
    const state = createVisaDraftState(effective);
    const pending: VisaConfiguration = {
      ...effective,
      priceRules: [
        {
          processingLevel: "standard",
          entryType: "single",
          rules: allAges(9999, 9999),
        },
      ],
    };

    const withDraft = saveVisaDraft(state, pending);
    expect(hasPendingVisaChanges(withDraft)).toBe(true);
    expect(withDraft.effective).toBe(effective);

    const resolved = resolveVisaPrice(withDraft.effective, {
      serviceActive: true,
      processingLevel: "standard",
      entryType: "single",
      dateOfBirth: "1990-01-01",
      orderDate: "2026-06-20",
    });
    expect(resolved.ok && resolved.price.totalUsdCents).toBe(1500);
  });

  it("applies valid pending changes atomically and clears the draft", () => {
    const effective = baseConfig();
    const state = createVisaDraftState(effective);
    const pending: VisaConfiguration = {
      ...effective,
      processingOptions: effective.processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, processingDuration: 7 }
          : option,
      ),
      priceRules: [
        {
          processingLevel: "standard",
          entryType: "single",
          rules: allAges(2000, 700),
        },
      ],
    };

    const withDraft = saveVisaDraft(state, pending);
    const result = applyPendingVisaChanges(withDraft);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(hasPendingVisaChanges(result.state)).toBe(false);
    expect(result.state.effective.priceRules[0].rules[0]).toMatchObject({
      governmentFeeUsdCents: 2000,
      serviceFeeUsdCents: 700,
    });
    expect(result.state.effective.processingOptions[0].processingDuration).toBe(
      7,
    );
    // The original effective configuration object is not mutated.
    expect(effective.priceRules[0].rules[0].serviceFeeUsdCents).toBe(500);
    expect(effective.processingOptions[0].processingDuration).toBe(5);
  });

  it("rejects invalid pending changes without applying any part of them", () => {
    const effective = baseConfig();
    const state = createVisaDraftState(effective);
    const invalidPending: VisaConfiguration = {
      ...effective,
      processingOptions: effective.processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, processingDuration: 9 }
          : option,
      ),
      priceRules: [
        {
          processingLevel: "standard",
          entryType: "single",
          rules: [
            {
              minAge: 0,
              maxAge: 17,
              governmentFeeUsdCents: 100,
              serviceFeeUsdCents: 50,
            },
            {
              minAge: 10,
              maxAge: null,
              governmentFeeUsdCents: 200,
              serviceFeeUsdCents: 100,
            },
          ],
        },
      ],
    };

    const withDraft = saveVisaDraft(state, invalidPending);
    const result = applyPendingVisaChanges(withDraft);
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.state.effective).toBe(effective);
    expect(result.state.effective.processingOptions[0].processingDuration).toBe(
      5,
    );
    expect(result.state.pending).toBe(invalidPending);
  });

  it("treats an empty pending draft as a no-op apply", () => {
    const state = createVisaDraftState(baseConfig());
    const result = applyPendingVisaChanges(state);
    expect(result).toEqual({ ok: true, state });
  });
});

describe("validatePackageVisaCoverage", () => {
  function twoCombinationConfig(): VisaConfiguration {
    return {
      processingOptions: [
        {
          processingLevel: "standard",
          isEnabled: true,
          processingDuration: 5,
          processingDurationUnit: "business_days",
        },
        {
          processingLevel: "express",
          isEnabled: true,
          processingDuration: 24,
          processingDurationUnit: "hours",
        },
        {
          processingLevel: "priority",
          isEnabled: false,
          processingDuration: null,
          processingDurationUnit: null,
        },
      ],
      entryOptions: [
        {
          entryType: "single",
          isEnabled: true,
          validityDays: 90,
          permittedStayDays: 30,
        },
        {
          entryType: "double",
          isEnabled: false,
          validityDays: null,
          permittedStayDays: null,
        },
        {
          entryType: "multiple",
          isEnabled: true,
          validityDays: 365,
          permittedStayDays: 90,
        },
      ],
      combinations: [
        { processingLevel: "standard", entryType: "single", isEnabled: true },
        { processingLevel: "express", entryType: "multiple", isEnabled: true },
      ],
      priceRules: [
        {
          processingLevel: "standard",
          entryType: "single",
          rules: [
            {
              minAge: 0,
              maxAge: 17,
              governmentFeeUsdCents: 100,
              serviceFeeUsdCents: 100,
            },
            {
              minAge: 18,
              maxAge: null,
              governmentFeeUsdCents: 100,
              serviceFeeUsdCents: 50,
            },
          ],
        },
        {
          processingLevel: "express",
          entryType: "multiple",
          rules: [
            {
              minAge: 0,
              maxAge: 17,
              governmentFeeUsdCents: 200,
              serviceFeeUsdCents: 200,
            },
            {
              minAge: 18,
              maxAge: null,
              governmentFeeUsdCents: 200,
              serviceFeeUsdCents: 150,
            },
          ],
        },
      ],
    };
  }

  const dacRules: AgePriceRule[] = [
    {
      minAge: 0,
      maxAge: 17,
      governmentFeeUsdCents: 100,
      serviceFeeUsdCents: 300,
    },
    {
      minAge: 18,
      maxAge: null,
      governmentFeeUsdCents: 100,
      serviceFeeUsdCents: 100,
    },
  ];

  it("checks every purchasable combination and age interval", () => {
    const config = twoCombinationConfig();

    // Minimum across all combinations and ages: standard/single at 18+
    // (50 + 100 = 150).
    const allowed = validatePackageVisaCoverage({
      visaConfiguration: config,
      dacRules,
      packageServiceFeeUsdCents: 150,
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.combinationsChecked).toBe(2);
    expect(allowed.minCombinedServiceFeeUsdCents).toBe(150);

    const tooHigh = validatePackageVisaCoverage({
      visaConfiguration: config,
      dacRules,
      packageServiceFeeUsdCents: 151,
    });
    expect(tooHigh.ok).toBe(false);
    expect(tooHigh.errors.join(" ")).toContain("exceeds the combined");
  });

  it("detects a fee violation that only appears in the second combination", () => {
    const config = twoCombinationConfig();
    // Raise the express/multiple price so the standard/single combination is
    // no longer the minimum: express 18+ becomes 150 + 100 = 250 while
    // standard remains 150; the overall minimum is still 150. Then make the
    // standard combination more expensive than express to prove every
    // combination is evaluated.
    const configWithCheaperExpress: VisaConfiguration = {
      ...config,
      priceRules: [
        {
          processingLevel: "standard",
          entryType: "single",
          rules: allAges(100, 400),
        },
        {
          processingLevel: "express",
          entryType: "multiple",
          rules: allAges(200, 120),
        },
      ],
    };

    const result = validatePackageVisaCoverage({
      visaConfiguration: configWithCheaperExpress,
      dacRules,
      packageServiceFeeUsdCents: 220,
    });
    // express/multiple 18+: 120 + 100 = 220 (allowed); standard/single 18+:
    // 400 + 100 = 500. Minimum is 220.
    expect(result.ok).toBe(true);
    expect(result.minCombinedServiceFeeUsdCents).toBe(220);

    const tooHigh = validatePackageVisaCoverage({
      visaConfiguration: configWithCheaperExpress,
      dacRules,
      packageServiceFeeUsdCents: 221,
    });
    expect(tooHigh.ok).toBe(false);
  });

  it("evaluates the first age after a bounded rule", () => {
    const config: VisaConfiguration = {
      ...baseConfig(),
      priceRules: [
        {
          processingLevel: "standard",
          entryType: "single",
          rules: [
            {
              minAge: 0,
              maxAge: 17,
              governmentFeeUsdCents: 50,
              serviceFeeUsdCents: 50,
            },
            {
              minAge: 18,
              maxAge: null,
              governmentFeeUsdCents: 50,
              serviceFeeUsdCents: 100,
            },
          ],
        },
      ],
    };
    const dac: AgePriceRule[] = [
      {
        minAge: 0,
        maxAge: null,
        governmentFeeUsdCents: 100,
        serviceFeeUsdCents: 100,
      },
    ];

    const atBoundary = validatePackageVisaCoverage({
      visaConfiguration: config,
      dacRules: dac,
      packageServiceFeeUsdCents: 150,
    });
    expect(atBoundary.ok).toBe(true);
    expect(atBoundary.minCombinedServiceFeeUsdCents).toBe(150);

    const aboveBoundary = validatePackageVisaCoverage({
      visaConfiguration: config,
      dacRules: dac,
      packageServiceFeeUsdCents: 151,
    });
    expect(aboveBoundary.ok).toBe(false);
  });

  it("rejects a package when a purchasable combination has no pricing", () => {
    const config = twoCombinationConfig();
    const result = validatePackageVisaCoverage({
      visaConfiguration: {
        ...config,
        priceRules: [config.priceRules[0]],
      },
      dacRules,
      packageServiceFeeUsdCents: 0,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("express:multiple");
  });

  it("rejects incomplete Digital Arrival Card pricing", () => {
    const result = validatePackageVisaCoverage({
      visaConfiguration: baseConfig(),
      dacRules: [
        {
          minAge: 0,
          maxAge: 17,
          governmentFeeUsdCents: 100,
          serviceFeeUsdCents: 100,
        },
      ],
      packageServiceFeeUsdCents: 0,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("Digital Arrival Card");
  });

  it("rejects a package when the Visa has no purchasable combination", () => {
    const result = validatePackageVisaCoverage({
      visaConfiguration: {
        ...baseConfig(),
        combinations: [
          {
            processingLevel: "standard",
            entryType: "single",
            isEnabled: false,
          },
        ],
      },
      dacRules,
      packageServiceFeeUsdCents: 0,
    });
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("purchasable combination");
  });
});
