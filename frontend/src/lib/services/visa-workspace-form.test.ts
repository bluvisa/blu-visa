import { describe, expect, it } from "vitest";

import type { AgePriceRule } from "./pricing-rules";
import type { VisaConfiguration } from "./visa-config-rules";
import {
  applyVisaEntryOptionsForm,
  applyVisaProcessingOptionsForm,
  parseVisaEntryForm,
  parseVisaProcessingForm,
  setVisaCombinationEnabled,
  updateVisaPriceRuleRows,
  validateVisaWorkspaceForm,
  visaConfigurationToFormState,
  visaFormToConfiguration,
  visaPriceRowsDifferFromPersisted,
  visaSectionDiffs,
  type VisaWorkspaceFormState,
} from "./visa-workspace-form";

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

function baseConfiguration(): VisaConfiguration {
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

function baseForm(): VisaWorkspaceFormState {
  return visaConfigurationToFormState(baseConfiguration());
}

function enableExpress(
  form: VisaWorkspaceFormState,
  duration = "24",
): VisaWorkspaceFormState {
  return applyVisaProcessingOptionsForm(
    form,
    form.processingOptions.map((option) =>
      option.processingLevel === "express"
        ? {
            ...option,
            isEnabled: true,
            processingDuration: duration,
            processingDurationUnit: "hours",
          }
        : option,
    ),
  );
}

describe("Visa form conversions", () => {
  it("maps a configuration to all processing levels, entry types, and the 3x3 matrix", () => {
    const form = baseForm();
    expect(form.processingOptions.map((option) => option.processingLevel)).toEqual([
      "standard",
      "express",
      "priority",
    ]);
    expect(form.entryOptions.map((option) => option.entryType)).toEqual([
      "single",
      "double",
      "multiple",
    ]);
    expect(form.combinations).toHaveLength(9);
    expect(
      form.combinations.find(
        (combo) => combo.processingLevel === "standard" && combo.entryType === "single",
      )?.isEnabled,
    ).toBe(true);
    expect(
      form.combinations.find(
        (combo) => combo.processingLevel === "express" && combo.entryType === "single",
      )?.isEnabled,
    ).toBe(false);
    expect(form.priceRules).toHaveLength(1);
    expect(form.priceRules[0].rows[0]).toMatchObject({
      minAge: "0",
      maxAge: "",
      governmentFee: "10.00",
      serviceFee: "5.00",
    });
  });

  it("round-trips a valid form back to a complete Visa configuration", () => {
    const form = baseForm();
    const validation = validateVisaWorkspaceForm(form);
    expect(validation.ok).toBe(true);
    expect(validation.issues).toEqual([]);
    const config = visaFormToConfiguration(form);
    expect(config.processingOptions.find((o) => o.processingLevel === "standard")).toEqual({
      processingLevel: "standard",
      isEnabled: true,
      processingDuration: 5,
      processingDurationUnit: "business_days",
    });
    expect(config.entryOptions.find((o) => o.entryType === "single")).toEqual({
      entryType: "single",
      isEnabled: true,
      validityDays: 90,
      permittedStayDays: 30,
    });
    expect(config.combinations.filter((c) => c.isEnabled)).toEqual([
      { processingLevel: "standard", entryType: "single", isEnabled: true },
    ]);
    expect(config.priceRules).toEqual(baseConfiguration().priceRules);
  });
});

describe("processing option editing", () => {
  it("parses enabled processing options with duration and unit", () => {
    const form = enableExpress(baseForm(), "36");
    const parsed = parseVisaProcessingForm(form.processingOptions);
    expect(parsed.ok).toBe(true);
    expect(parsed.options.find((o) => o.processingLevel === "express")).toEqual({
      processingLevel: "express",
      isEnabled: true,
      processingDuration: 36,
      processingDurationUnit: "hours",
    });
  });

  it("supports hours, calendar days, and business days", () => {
    for (const unit of ["hours", "calendar_days", "business_days"]) {
      const form = applyVisaProcessingOptionsForm(baseForm(), [
        ...baseForm().processingOptions.map((option) =>
          option.processingLevel === "standard"
            ? { ...option, processingDurationUnit: unit }
            : option,
        ),
      ]);
      const parsed = parseVisaProcessingForm(form.processingOptions);
      expect(parsed.ok).toBe(true);
      expect(
        parsed.options.find((o) => o.processingLevel === "standard")
          ?.processingDurationUnit,
      ).toBe(unit);
    }
  });

  it("reports missing or invalid durations for enabled options without losing raw edits", () => {
    const form = enableExpress(baseForm(), "");
    const parsed = parseVisaProcessingForm(form.processingOptions);
    expect(parsed.ok).toBe(false);
    expect(parsed.fieldErrors["express.duration"]).toContain("Express");
    expect(form.processingOptions.find((o) => o.processingLevel === "express"))
      .toMatchObject({ processingDuration: "" });
  });

  it("reports a missing duration unit for an enabled option", () => {
    const form = applyVisaProcessingOptionsForm(
      baseForm(),
      baseForm().processingOptions.map((option) =>
        option.processingLevel === "priority"
          ? {
              ...option,
              isEnabled: true,
              processingDuration: "48",
              processingDurationUnit: "",
            }
          : option,
      ),
    );
    const parsed = parseVisaProcessingForm(form.processingOptions);
    expect(parsed.ok).toBe(false);
    expect(parsed.fieldErrors["priority.unit"]).toContain("Priority");
  });
});

describe("entry option editing", () => {
  it("parses validity and permitted stay per entry type", () => {
    const form = applyVisaEntryOptionsForm(baseForm(), [
      ...baseForm().entryOptions.map((option) =>
        option.entryType === "double"
          ? {
              ...option,
              isEnabled: true,
              validityDays: "180",
              permittedStayDays: "90",
            }
          : option,
      ),
    ]);
    const parsed = parseVisaEntryForm(form.entryOptions);
    expect(parsed.ok).toBe(true);
    expect(parsed.options.find((o) => o.entryType === "double")).toEqual({
      entryType: "double",
      isEnabled: true,
      validityDays: 180,
      permittedStayDays: 90,
    });
  });

  it("requires both validity and permitted stay for enabled entry types", () => {
    const form = applyVisaEntryOptionsForm(
      baseForm(),
      baseForm().entryOptions.map((option) =>
        option.entryType === "multiple"
          ? { ...option, isEnabled: true, validityDays: "", permittedStayDays: "30" }
          : option,
      ),
    );
    const parsed = parseVisaEntryForm(form.entryOptions);
    expect(parsed.ok).toBe(false);
    expect(parsed.fieldErrors["multiple.validity"]).toContain("multiple");
    expect(parsed.fieldErrors["multiple.stay"]).toBeUndefined();
  });
});

describe("combination dependencies", () => {
  it("disables dependent combinations when a processing option is disabled", () => {
    const form = baseForm();
    expect(
      form.combinations.find(
        (c) => c.processingLevel === "standard" && c.entryType === "single",
      )?.isEnabled,
    ).toBe(true);

    const next = applyVisaProcessingOptionsForm(form, [
      ...form.processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, isEnabled: false }
          : option,
      ),
    ]);
    expect(
      next.combinations.find(
        (c) => c.processingLevel === "standard" && c.entryType === "single",
      )?.isEnabled,
    ).toBe(false);
  });

  it("disables dependent combinations when an entry option is disabled", () => {
    const form = baseForm();
    const next = applyVisaEntryOptionsForm(form, [
      ...form.entryOptions.map((option) =>
        option.entryType === "single"
          ? { ...option, isEnabled: false }
          : option,
      ),
    ]);
    expect(
      next.combinations.find(
        (c) => c.processingLevel === "standard" && c.entryType === "single",
      )?.isEnabled,
    ).toBe(false);
  });

  it("refuses to enable a combination when either option is disabled", () => {
    const form = applyVisaProcessingOptionsForm(baseForm(), [
      ...baseForm().processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, isEnabled: false }
          : option,
      ),
    ]);
    const next = setVisaCombinationEnabled(form, "standard", "single", true);
    expect(next).toBe(form);
    expect(
      next.combinations.find(
        (c) => c.processingLevel === "standard" && c.entryType === "single",
      )?.isEnabled,
    ).toBe(false);
  });

  it("does not re-enable combinations automatically when the option is enabled again", () => {
    let form = baseForm();
    form = applyVisaProcessingOptionsForm(form, [
      ...form.processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, isEnabled: false }
          : option,
      ),
    ]);
    form = applyVisaProcessingOptionsForm(form, [
      ...form.processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, isEnabled: true }
          : option,
      ),
    ]);
    expect(
      form.combinations.find(
        (c) => c.processingLevel === "standard" && c.entryType === "single",
      )?.isEnabled,
    ).toBe(false);
  });

  it("enables a valid combination and creates a blank price rule set for it", () => {
    let form = enableExpress(baseForm());
    expect(
      form.priceRules.some(
        (set) => set.processingLevel === "express" && set.entryType === "single",
      ),
    ).toBe(false);
    form = setVisaCombinationEnabled(form, "express", "single", true);
    expect(
      form.combinations.find(
        (c) => c.processingLevel === "express" && c.entryType === "single",
      )?.isEnabled,
    ).toBe(true);
    const set = form.priceRules.find(
      (candidate) =>
        candidate.processingLevel === "express" &&
        candidate.entryType === "single",
    );
    expect(set?.rows).toHaveLength(1);
    expect(set?.rows[0].minAge).toBe("0");
  });
});

describe("age-based pricing for multiple combinations", () => {
  it("keeps an independent age band set per enabled combination", () => {
    let form = setVisaCombinationEnabled(enableExpress(baseForm()), "express", "single", true);
    form = updateVisaPriceRuleRows(form, "express", "single", [
      {
        rowId: "express-1",
        minAge: "0",
        maxAge: "17",
        governmentFee: "50",
        serviceFee: "10",
      },
      {
        rowId: "express-2",
        minAge: "18",
        maxAge: "",
        governmentFee: "70",
        serviceFee: "20",
      },
    ]);
    form = updateVisaPriceRuleRows(form, "standard", "single", [
      {
        rowId: "standard-1",
        minAge: "0",
        maxAge: "17",
        governmentFee: "40",
        serviceFee: "8",
      },
      {
        rowId: "standard-2",
        minAge: "18",
        maxAge: "",
        governmentFee: "80",
        serviceFee: "15",
      },
    ]);

    const validation = validateVisaWorkspaceForm(form);
    expect(validation.ok).toBe(true);
    expect(validation.pricingCompleteness).toHaveLength(2);
    expect(validation.pricingCompleteness.every((entry) => entry.complete)).toBe(true);
    expect(validation.pricingCompleteness.map((entry) => entry.ruleCount)).toEqual([2, 2]);

    const config = visaFormToConfiguration(form);
    expect(
      config.priceRules.find(
        (set) => set.processingLevel === "standard" && set.entryType === "single",
      )?.rules,
    ).toEqual([
      {
        minAge: 0,
        maxAge: 17,
        governmentFeeUsdCents: 4000,
        serviceFeeUsdCents: 800,
      },
      {
        minAge: 18,
        maxAge: null,
        governmentFeeUsdCents: 8000,
        serviceFeeUsdCents: 1500,
      },
    ]);
    expect(
      config.priceRules.find(
        (set) => set.processingLevel === "express" && set.entryType === "single",
      )?.rules,
    ).toEqual([
      {
        minAge: 0,
        maxAge: 17,
        governmentFeeUsdCents: 5000,
        serviceFeeUsdCents: 1000,
      },
      {
        minAge: 18,
        maxAge: null,
        governmentFeeUsdCents: 7000,
        serviceFeeUsdCents: 2000,
      },
    ]);
  });

  it("rejects pricing that overlaps or leaves a gap", () => {
    let form = baseForm();
    form = updateVisaPriceRuleRows(form, "standard", "single", [
      {
        rowId: "a",
        minAge: "0",
        maxAge: "17",
        governmentFee: "40",
        serviceFee: "8",
      },
      {
        rowId: "b",
        minAge: "19",
        maxAge: "",
        governmentFee: "80",
        serviceFee: "15",
      },
    ]);
    const gap = validateVisaWorkspaceForm(form);
    expect(gap.ok).toBe(false);
    expect(gap.issues.some((issue) => issue.message.includes("gap"))).toBe(true);
    expect(gap.pricingCompleteness[0].complete).toBe(false);

    form = updateVisaPriceRuleRows(form, "standard", "single", [
      {
        rowId: "a",
        minAge: "0",
        maxAge: "20",
        governmentFee: "40",
        serviceFee: "8",
      },
      {
        rowId: "b",
        minAge: "18",
        maxAge: "",
        governmentFee: "80",
        serviceFee: "15",
      },
    ]);
    const overlap = validateVisaWorkspaceForm(form);
    expect(overlap.ok).toBe(false);
    expect(overlap.issues.some((issue) => issue.message.includes("overlap"))).toBe(
      true,
    );
  });

  it("rejects incomplete pricing that does not start at 0 or is bounded", () => {
    let form = baseForm();
    form = updateVisaPriceRuleRows(form, "standard", "single", [
      {
        rowId: "a",
        minAge: "1",
        maxAge: "",
        governmentFee: "40",
        serviceFee: "8",
      },
    ]);
    const startsLate = validateVisaWorkspaceForm(form);
    expect(startsLate.ok).toBe(false);
    expect(
      startsLate.issues.some((issue) => issue.message.includes("start at age 0")),
    ).toBe(true);

    form = updateVisaPriceRuleRows(form, "standard", "single", [
      {
        rowId: "a",
        minAge: "0",
        maxAge: "17",
        governmentFee: "40",
        serviceFee: "8",
      },
    ]);
    const bounded = validateVisaWorkspaceForm(form);
    expect(bounded.ok).toBe(false);
    expect(
      bounded.issues.some((issue) => issue.message.includes("no maximum age")),
    ).toBe(true);
  });

  it("treats blank default pricing for an enabled combination as incomplete", () => {
    const form = setVisaCombinationEnabled(enableExpress(baseForm()), "express", "single", true);
    const validation = validateVisaWorkspaceForm(form);
    expect(validation.ok).toBe(false);
    const express = validation.pricingCompleteness.find(
      (entry) => entry.key === "express:single",
    );
    expect(express?.complete).toBe(false);
    expect(express?.errors.length).toBeGreaterThan(0);
    expect(
      validation.issues.some(
        (issue) => issue.tab === "pricing" && issue.message.includes("express:single"),
      ),
    ).toBe(true);
  });

  it("ignores pricing rows of disabled combinations for validation", () => {
    let form = baseForm();
    form = updateVisaPriceRuleRows(form, "standard", "single", [
      {
        rowId: "a",
        minAge: "0",
        maxAge: "17",
        governmentFee: "40",
        serviceFee: "8",
      },
    ]);
    form = applyVisaProcessingOptionsForm(form, [
      ...form.processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, isEnabled: false }
          : option,
      ),
    ]);
    const validation = validateVisaWorkspaceForm(form);
    const pricingIssues = validation.issues.filter((issue) => issue.tab === "pricing");
    expect(pricingIssues).toEqual([]);
    expect(validation.pricingCompleteness).toEqual([]);
  });
});

describe("effective versus pending section diffs", () => {
  it("reports which Visa sections differ", () => {
    const effective = baseConfiguration();
    const processingChange: VisaConfiguration = {
      ...effective,
      processingOptions: effective.processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, processingDuration: 7 }
          : option,
      ),
    };
    expect(visaSectionDiffs(processingChange, effective)).toEqual({
      processing: true,
      entry: false,
      combinations: false,
      pricing: false,
    });

    const entryChange: VisaConfiguration = {
      ...effective,
      entryOptions: effective.entryOptions.map((option) =>
        option.entryType === "single"
          ? { ...option, validityDays: 120 }
          : option,
      ),
    };
    expect(visaSectionDiffs(entryChange, effective)).toEqual({
      processing: false,
      entry: true,
      combinations: false,
      pricing: false,
    });

    const comboChange: VisaConfiguration = {
      ...effective,
      combinations: [
        ...effective.combinations,
        { processingLevel: "priority", entryType: "multiple", isEnabled: false },
      ],
    };
    expect(visaSectionDiffs(comboChange, effective)).toEqual({
      processing: false,
      entry: false,
      combinations: false,
      pricing: false,
    });

    const pricingChange: VisaConfiguration = {
      ...effective,
      priceRules: [
        {
          processingLevel: "standard",
          entryType: "single",
          rules: allAges(2000, 700),
        },
      ],
    };
    expect(visaSectionDiffs(pricingChange, effective)).toEqual({
      processing: false,
      entry: false,
      combinations: false,
      pricing: true,
    });
  });

  it("detects price rows that differ from persisted rules", () => {
    const persisted = allAges(1000, 500);
    expect(
      visaPriceRowsDifferFromPersisted(
        [
          {
            rowId: "r",
            minAge: "0",
            maxAge: "",
            governmentFee: "10.00",
            serviceFee: "5.00",
          },
        ],
        persisted,
      ),
    ).toBe(false);
    expect(
      visaPriceRowsDifferFromPersisted(
        [
          {
            rowId: "r",
            minAge: "0",
            maxAge: "",
            governmentFee: "12.00",
            serviceFee: "5.00",
          },
        ],
        persisted,
      ),
    ).toBe(true);
    expect(
      visaPriceRowsDifferFromPersisted(
        [
          {
            rowId: "r",
            minAge: "0",
            maxAge: "",
            governmentFee: "",
            serviceFee: "",
          },
        ],
        [],
      ),
    ).toBe(false);
  });
});
