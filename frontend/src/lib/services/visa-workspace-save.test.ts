import { describe, expect, it, vi } from "vitest";

import type { AgePriceRule } from "./pricing-rules";
import type { VisaConfiguration } from "./visa-config-rules";
import {
  applyVisaEntryOptionsForm,
  applyVisaProcessingOptionsForm,
  setVisaCombinationEnabled,
  updateVisaPriceRuleRows,
  visaConfigurationToFormState,
  type VisaWorkspaceFormState,
} from "./visa-workspace-form";
import {
  persistedOperationsFromConfig,
  persistedPriceRulesFromConfig,
  saveVisaOperationsDraft,
  saveVisaPricingDraft,
  type VisaSaveCallbacks,
} from "./visa-workspace-save";
import type { WorkspaceMutationResult } from "./types";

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

function setProcessingOption(
  form: VisaWorkspaceFormState,
  processingLevel: "standard" | "express" | "priority",
  patch: Partial<VisaWorkspaceFormState["processingOptions"][number]>,
): VisaWorkspaceFormState {
  return applyVisaProcessingOptionsForm(
    form,
    form.processingOptions.map((option) =>
      option.processingLevel === processingLevel
        ? { ...option, ...patch }
        : option,
    ),
  );
}

function okResult(mode: "effective" | "pending" = "effective"): WorkspaceMutationResult {
  return { ok: true, mode, message: "Saved." };
}

function makeCallbacks(options?: {
  processing?: WorkspaceMutationResult;
  entry?: WorkspaceMutationResult;
  combinations?: WorkspaceMutationResult;
  priceRules?: WorkspaceMutationResult;
}) {
  const calls: Array<{ fn: string; args: unknown[] }> = [];
  const results = options ?? {};
  const callbacks: VisaSaveCallbacks = {
    saveProcessing: vi.fn(async (processingOptions) => {
      calls.push({ fn: "processing", args: [processingOptions] });
      return results.processing ?? okResult("pending");
    }),
    saveEntry: vi.fn(async (entryOptions) => {
      calls.push({ fn: "entry", args: [entryOptions] });
      return results.entry ?? okResult("pending");
    }),
    saveCombinations: vi.fn(async (combinations) => {
      calls.push({ fn: "combinations", args: [combinations] });
      return results.combinations ?? okResult("pending");
    }),
    savePriceRules: vi.fn(async (level, entry, rules) => {
      calls.push({ fn: "pricing", args: [level, entry, rules] });
      return results.priceRules ?? okResult("pending");
    }),
  };
  return { calls, callbacks };
}

describe("Visa operations save orchestration", () => {
  it("saves edited processing options through the processing callback", async () => {
    const form = applyVisaProcessingOptionsForm(baseForm(), [
      ...baseForm().processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, processingDuration: "7" }
          : option,
      ),
    ]);
    const { calls, callbacks } = makeCallbacks();
    const outcome = await saveVisaOperationsDraft(
      { form, persisted: persistedOperationsFromConfig(baseConfiguration()) },
      callbacks,
    );
    expect(outcome.ok).toBe(true);
    expect(calls.map((call) => call.fn)).toEqual(["processing"]);
    expect(
      (calls[0].args[0] as Array<{ processingLevel: string; processingDuration: number }>).find(
        (option) => option.processingLevel === "standard",
      )?.processingDuration,
    ).toBe(7);
    expect(outcome.persisted.processingOptions.find((o) => o.processingLevel === "standard")
      ?.processingDuration).toBe(7);
    expect(outcome.mode).toBe("pending");
  });

  it("saves edited entry options through the entry callback", async () => {
    const form = applyVisaEntryOptionsForm(baseForm(), [
      ...baseForm().entryOptions.map((option) =>
        option.entryType === "single"
          ? { ...option, validityDays: "120" }
          : option,
      ),
    ]);
    const { calls, callbacks } = makeCallbacks();
    const outcome = await saveVisaOperationsDraft(
      { form, persisted: persistedOperationsFromConfig(baseConfiguration()) },
      callbacks,
    );
    expect(outcome.ok).toBe(true);
    expect(calls.map((call) => call.fn)).toEqual(["entry"]);
    expect(outcome.persisted.entryOptions.find((o) => o.entryType === "single")
      ?.validityDays).toBe(120);
  });

  it("saves newly enabled options before enabling their combinations", async () => {
    let form = setProcessingOption(baseForm(), "express", {
      isEnabled: true,
      processingDuration: "24",
      processingDurationUnit: "hours",
    });
    form = setVisaCombinationEnabled(form, "express", "single", true);
    const { calls, callbacks } = makeCallbacks();
    const outcome = await saveVisaOperationsDraft(
      { form, persisted: persistedOperationsFromConfig(baseConfiguration()) },
      callbacks,
    );
    expect(outcome.ok).toBe(true);
    expect(calls.map((call) => call.fn)).toEqual(["processing", "combinations"]);
    const combinationsSent = calls[1].args[0] as Array<{
      processingLevel: string;
      entryType: string;
    }>;
    expect(combinationsSent).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ processingLevel: "standard", entryType: "single" }),
        expect.objectContaining({ processingLevel: "express", entryType: "single" }),
      ]),
    );
  });

  it("disables dependent combinations before saving a disabled option", async () => {
    const form = applyVisaProcessingOptionsForm(baseForm(), [
      ...baseForm().processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, isEnabled: false }
          : option,
      ),
    ]);
    const { calls, callbacks } = makeCallbacks();
    const outcome = await saveVisaOperationsDraft(
      { form, persisted: persistedOperationsFromConfig(baseConfiguration()) },
      callbacks,
    );
    expect(outcome.ok).toBe(true);
    expect(calls.map((call) => call.fn)).toEqual(["combinations", "processing"]);
    expect(calls[0].args[0]).toEqual([]);
    expect(
      (calls[1].args[0] as Array<{ processingLevel: string; isEnabled: boolean }>).find(
        (option) => option.processingLevel === "standard",
      )?.isEnabled,
    ).toBe(false);
  });

  it("orders disable, option updates, and enables for a combined change", async () => {
    let form = setProcessingOption(baseForm(), "express", {
      isEnabled: true,
      processingDuration: "48",
      processingDurationUnit: "hours",
    });
    form = applyVisaEntryOptionsForm(form, [
      ...form.entryOptions.map((option) => {
        if (option.entryType === "single") {
          return { ...option, isEnabled: false };
        }
        if (option.entryType === "double") {
          return {
            ...option,
            isEnabled: true,
            validityDays: "180",
            permittedStayDays: "90",
          };
        }
        return option;
      }),
    ]);
    form = setVisaCombinationEnabled(form, "express", "double", true);
    const { calls, callbacks } = makeCallbacks();
    const outcome = await saveVisaOperationsDraft(
      { form, persisted: persistedOperationsFromConfig(baseConfiguration()) },
      callbacks,
    );
    expect(outcome.ok).toBe(true);
    expect(calls.map((call) => call.fn)).toEqual([
      "combinations",
      "processing",
      "entry",
      "combinations",
    ]);
    expect(calls[0].args[0]).toEqual([]);
    const finalCombinations = calls[3].args[0] as Array<{
      processingLevel: string;
      entryType: string;
    }>;
    expect(finalCombinations).toEqual([
      { processingLevel: "express", entryType: "double", isEnabled: true },
    ]);
  });

  it("preserves persisted state and reports the failing section when a save fails", async () => {
    const form = applyVisaProcessingOptionsForm(baseForm(), [
      ...baseForm().processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, processingDuration: "9" }
          : option,
      ),
    ]);
    const persistedBefore = persistedOperationsFromConfig(baseConfiguration());
    const { callbacks } = makeCallbacks({
      processing: { ok: false, message: "Database rejected processing option." },
    });
    const outcome = await saveVisaOperationsDraft(
      { form, persisted: persistedBefore },
      callbacks,
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.failedSection).toBe("processing");
    expect(outcome.errors).toEqual(["Database rejected processing option."]);
    expect(outcome.sectionFieldErrors.processing.summary).toContain(
      "Database rejected processing option.",
    );
    expect(outcome.persisted).toEqual(persistedBefore);
    expect(outcome.target).not.toBeNull();
    // The local edited form itself is untouched.
    expect(
      form.processingOptions.find((option) => option.processingLevel === "standard")
        ?.processingDuration,
    ).toBe("9");
  });

  it("keeps partial persisted progress when a later combination save fails", async () => {
    let form = setProcessingOption(baseForm(), "express", {
      isEnabled: true,
      processingDuration: "24",
      processingDurationUnit: "hours",
    });
    form = setVisaCombinationEnabled(form, "express", "single", true);
    const { callbacks } = makeCallbacks({
      combinations: { ok: false, message: "Combination rejected." },
    });
    const outcome = await saveVisaOperationsDraft(
      { form, persisted: persistedOperationsFromConfig(baseConfiguration()) },
      callbacks,
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.failedSection).toBe("combinations");
    expect(outcome.persisted.processingOptions.find((o) => o.processingLevel === "express")
      ?.isEnabled).toBe(true);
    expect(outcome.persisted.combinations).toEqual([
      { processingLevel: "standard", entryType: "single", isEnabled: true },
    ]);
  });

  it("does not call any save callback when the local form is invalid", async () => {
    const form = setProcessingOption(baseForm(), "express", {
      isEnabled: true,
      processingDuration: "",
      processingDurationUnit: "",
    });
    const { callbacks } = makeCallbacks();
    const outcome = await saveVisaOperationsDraft(
      { form, persisted: persistedOperationsFromConfig(baseConfiguration()) },
      callbacks,
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.target).toBeNull();
    expect(callbacks.saveProcessing).not.toHaveBeenCalled();
    expect(callbacks.saveCombinations).not.toHaveBeenCalled();
    expect(outcome.sectionFieldErrors.processing["express.duration"]).toBeTruthy();
  });
});

describe("Visa pricing save orchestration", () => {
  it("saves age pricing for multiple enabled combinations", async () => {
    let form = setProcessingOption(baseForm(), "express", {
      isEnabled: true,
      processingDuration: "24",
      processingDurationUnit: "hours",
    });
    form = setVisaCombinationEnabled(form, "express", "single", true);
    form = updateVisaPriceRuleRows(form, "express", "single", [
      {
        rowId: "e1",
        minAge: "0",
        maxAge: "",
        governmentFee: "100",
        serviceFee: "20",
      },
    ]);
    form = updateVisaPriceRuleRows(form, "standard", "single", [
      {
        rowId: "s1",
        minAge: "0",
        maxAge: "17",
        governmentFee: "40",
        serviceFee: "10",
      },
      {
        rowId: "s2",
        minAge: "18",
        maxAge: "",
        governmentFee: "80",
        serviceFee: "15",
      },
    ]);

    const { calls, callbacks } = makeCallbacks();
    const outcome = await saveVisaPricingDraft(
      {
        form,
        persistedOperations: persistedOperationsFromConfig(baseConfiguration()),
        persistedPriceRules: persistedPriceRulesFromConfig(baseConfiguration()),
        dirtyKeys: ["standard:single", "express:single"],
      },
      callbacks,
    );
    expect(outcome.ok).toBe(true);
    expect(calls.map((call) => call.fn)).toEqual([
      "processing",
      "combinations",
      "pricing",
      "pricing",
    ]);
    const priceCalls = calls.filter((call) => call.fn === "pricing");
    expect(priceCalls.map((call) => `${call.args[0]}:${call.args[1]}`)).toEqual([
      "standard:single",
      "express:single",
    ]);
    expect(outcome.remainingDirtyKeys).toEqual([]);
    expect(outcome.savedKeys).toEqual(["standard:single", "express:single"]);
    expect(outcome.persistedPriceRules["express:single"]).toEqual([
      {
        minAge: 0,
        maxAge: null,
        governmentFeeUsdCents: 10000,
        serviceFeeUsdCents: 2000,
      },
    ]);
  });

  it("does not save invalid or incomplete pricing and keeps it dirty", async () => {
    let form = baseForm();
    form = updateVisaPriceRuleRows(form, "standard", "single", [
      {
        rowId: "a",
        minAge: "0",
        maxAge: "17",
        governmentFee: "40",
        serviceFee: "10",
      },
      {
        rowId: "b",
        minAge: "19",
        maxAge: "",
        governmentFee: "80",
        serviceFee: "15",
      },
    ]);
    const { calls, callbacks } = makeCallbacks();
    const outcome = await saveVisaPricingDraft(
      {
        form,
        persistedOperations: persistedOperationsFromConfig(baseConfiguration()),
        persistedPriceRules: persistedPriceRulesFromConfig(baseConfiguration()),
        dirtyKeys: ["standard:single"],
      },
      callbacks,
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.failedSection).toBe("pricing");
    expect(calls.filter((call) => call.fn === "pricing")).toEqual([]);
    expect(outcome.remainingDirtyKeys).toEqual(["standard:single"]);
    expect(outcome.pricingFieldErrors["standard:single.rules"]).toContain("gap");
    expect(outcome.persistedPriceRules["standard:single"]).toEqual(
      baseConfiguration().priceRules[0].rules,
    );
    // The local edited rows remain in the form state.
    expect(
      form.priceRules.find(
        (set) => set.processingLevel === "standard" && set.entryType === "single",
      )?.rows,
    ).toHaveLength(2);
  });

  it("keeps pricing dirty and reports the database error when saving fails", async () => {
    let form = baseForm();
    form = updateVisaPriceRuleRows(form, "standard", "single", [
      {
        rowId: "a",
        minAge: "0",
        maxAge: "",
        governmentFee: "9999",
        serviceFee: "10",
      },
    ]);
    const { callbacks } = makeCallbacks({
      priceRules: { ok: false, message: "Package service fee would be exceeded." },
    });
    const outcome = await saveVisaPricingDraft(
      {
        form,
        persistedOperations: persistedOperationsFromConfig(baseConfiguration()),
        persistedPriceRules: persistedPriceRulesFromConfig(baseConfiguration()),
        dirtyKeys: ["standard:single"],
      },
      callbacks,
    );
    expect(outcome.ok).toBe(false);
    expect(outcome.remainingDirtyKeys).toEqual(["standard:single"]);
    expect(outcome.savedKeys).toEqual([]);
    expect(outcome.pricingFieldErrors["standard:single.rules"]).toBe(
      "Package service fee would be exceeded.",
    );
    expect(outcome.persistedPriceRules["standard:single"]).toEqual(
      baseConfiguration().priceRules[0].rules,
    );
  });

  it("does not save pricing while operations fail", async () => {
    let form = applyVisaProcessingOptionsForm(baseForm(), [
      ...baseForm().processingOptions.map((option) =>
        option.processingLevel === "standard"
          ? { ...option, processingDuration: "8" }
          : option,
      ),
    ]);
    form = updateVisaPriceRuleRows(form, "standard", "single", [
      {
        rowId: "a",
        minAge: "0",
        maxAge: "",
        governmentFee: "40",
        serviceFee: "10",
      },
    ]);
    const { calls, callbacks } = makeCallbacks({
      processing: { ok: false, message: "Processing save failed." },
    });
    const outcome = await saveVisaPricingDraft(
      {
        form,
        persistedOperations: persistedOperationsFromConfig(baseConfiguration()),
        persistedPriceRules: persistedPriceRulesFromConfig(baseConfiguration()),
        dirtyKeys: ["standard:single"],
      },
      callbacks,
    );
    expect(outcome.ok).toBe(false);
    expect(calls.map((call) => call.fn)).toEqual(["processing"]);
    expect(outcome.remainingDirtyKeys).toEqual(["standard:single"]);
  });

  it("skips pricing for disabled combinations", async () => {
    let form = setVisaCombinationEnabled(baseForm(), "standard", "single", false);
    form = updateVisaPriceRuleRows(form, "standard", "single", [
      {
        rowId: "a",
        minAge: "0",
        maxAge: "",
        governmentFee: "40",
        serviceFee: "10",
      },
    ]);
    const { calls, callbacks } = makeCallbacks();
    const outcome = await saveVisaPricingDraft(
      {
        form,
        persistedOperations: persistedOperationsFromConfig(baseConfiguration()),
        persistedPriceRules: persistedPriceRulesFromConfig(baseConfiguration()),
        dirtyKeys: ["standard:single"],
      },
      callbacks,
    );
    expect(outcome.ok).toBe(true);
    expect(calls.map((call) => call.fn)).toEqual(["combinations"]);
    expect(outcome.remainingDirtyKeys).toEqual([]);
  });
});
