import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/services/actions", () => ({}));

import { PricingTab } from "./pricing-tab";
import { ProcessingTab } from "./processing-tab";
import { ReviewTab } from "./review-tab";
import { VisaCombinationsTab } from "./visa-combinations-tab";
import { VisaEntryTravelTab } from "./visa-entry-travel-tab";
import { VisaPricingTab } from "./visa-pricing-tab";
import { VisaProcessingTab } from "./visa-processing-tab";
import type { AgePriceRule } from "@/lib/services/pricing-rules";
import type { VisaConfiguration } from "@/lib/services/visa-config-rules";
import {
  applyVisaProcessingOptionsForm,
  setVisaCombinationEnabled,
  updateVisaPriceRuleRows,
  validateVisaWorkspaceForm,
  visaConfigurationToFormState,
  type VisaWorkspaceFormState,
} from "@/lib/services/visa-workspace-form";
import type {
  ServicePendingSections,
  ServiceRequirementInput,
  ServiceWorkspaceData,
} from "@/lib/services/types";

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

function withProcessingOption(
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

describe("Visa Processing tab", () => {
  it("renders Standard, Express, and Priority with duration and all duration units", () => {
    const form = baseForm();
    const html = renderToStaticMarkup(
      <VisaProcessingTab
        value={form.processingOptions}
        errors={{}}
        onChange={() => {}}
      />,
    );
    expect(html).toContain("Standard");
    expect(html).toContain("Express");
    expect(html).toContain("Priority");
    expect(html).toContain("Processing duration");
    expect(html).toContain("Hours");
    expect(html).toContain("Calendar Days");
    expect(html).toContain("Business Days");
    expect(html).toContain('data-visa-processing-level="standard"');
    expect(html).toContain('data-visa-processing-level="express"');
    expect(html).toContain('data-visa-processing-level="priority"');
    expect(html).toMatch(/value="5"/);
    expect(html).toMatch(/value="business_days"/);
    expect(html).toContain("Enable Standard");
    expect(html).not.toContain("Processing time");
  });

  it("marks enabled state and displays validation errors", () => {
    const form = withProcessingOption(baseForm(), "express", {
      isEnabled: true,
      processingDuration: "",
      processingDurationUnit: "",
    });
    const html = renderToStaticMarkup(
      <VisaProcessingTab
        value={form.processingOptions}
        errors={{
          "express.duration":
            "Express: enter a processing duration as a whole number greater than zero.",
          summary: "Some processing options need attention.",
        }}
        onChange={() => {}}
      />,
    );
    expect(html).toContain('data-visa-processing-level="express" data-enabled="true"');
    expect(html).toContain("Some processing options need attention.");
    expect(html).toContain("Express: enter a processing duration");
  });
});

describe("Visa Entry & Travel tab", () => {
  it("renders Single Entry, Double Entry, and Multiple Entry with validity and stay", () => {
    const form = baseForm();
    const html = renderToStaticMarkup(
      <VisaEntryTravelTab
        value={form.entryOptions}
        errors={{}}
        onChange={() => {}}
      />,
    );
    expect(html).toContain("Single Entry");
    expect(html).toContain("Double Entry");
    expect(html).toContain("Multiple Entry");
    expect(html).toContain("Validity (days)");
    expect(html).toContain("Permitted stay (days)");
    expect(html).toContain('data-visa-entry-type="single"');
    expect(html).toContain('data-visa-entry-type="double"');
    expect(html).toContain('data-visa-entry-type="multiple"');
    expect(html).toContain(
      "Visa validity and permitted stay belong to each entry type",
    );
    expect(html).toMatch(/value="90"/);
    expect(html).toMatch(/value="30"/);
    expect(html).not.toContain("Processing duration");
  });
});

describe("Visa Combinations tab", () => {
  it("shows a matrix of enabled and available combinations", () => {
    let form = withProcessingOption(baseForm(), "express", {
      isEnabled: true,
      processingDuration: "24",
      processingDurationUnit: "hours",
    });
    form = setVisaCombinationEnabled(form, "express", "single", true);
    const html = renderToStaticMarkup(
      <VisaCombinationsTab
        combinations={form.combinations}
        processingOptions={form.processingOptions}
        entryOptions={form.entryOptions}
        errors={{}}
        onToggle={() => {}}
      />,
    );
    expect(html).toContain("Valid combinations");
    expect(html).toContain("2 combinations enabled");
    expect(html).toContain('data-combination-key="standard:single"');
    expect(html).toContain('data-combination-key="express:single"');
    expect(html).toContain('data-combination-key="express:single" data-available="true" data-enabled="true"');
    expect(html).toContain('data-combination-key="standard:double" data-available="false" data-enabled="false"');
    expect(html).toContain("Unavailable — entry disabled");
    expect(html).toContain("Unavailable — processing disabled");
    expect(html).toContain("Available");
    expect(html).toMatch(
      /aria-label="Express \+ Single Entry combination"[^>]*checked=""|checked=""[^>]*aria-label="Express \+ Single Entry combination"/,
    );
    expect(html).toMatch(
      /<input[^>]*type="checkbox"[^>]*disabled=""[^>]*aria-label="Express \+ Triple Entry combination"|<input[^>]*type="checkbox"[^>]*disabled=""[^>]*aria-label="Standard \+ Double Entry combination"/,
    );
  });
});

describe("Visa Pricing tab", () => {
  it("renders USD age pricing per enabled combination and hides disabled ones", () => {
    let form = withProcessingOption(baseForm(), "express", {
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
    const html = renderToStaticMarkup(
      <VisaPricingTab form={form} errors={{}} onChange={() => {}} />,
    );
    expect(html).toContain("Age-based pricing per combination (USD)");
    expect(html).toContain("Government Fee (USD)");
    expect(html).toContain("Blu Visa Service Fee (USD)");
    expect(html).toContain('data-visa-pricing-combination="standard:single"');
    expect(html).toContain('data-visa-pricing-combination="express:single"');
    expect(html).not.toContain('data-visa-pricing-combination="standard:double"');
    expect(html).toContain("2 enabled combinations");
    expect(html).toContain("Standard + Single Entry");
    expect(html).toContain("Express + Single Entry");
  });

  it("shows pricing validation errors for a combination", () => {
    const form = updateVisaPriceRuleRows(baseForm(), "standard", "single", [
      {
        rowId: "a",
        minAge: "0",
        maxAge: "17",
        governmentFee: "20",
        serviceFee: "10",
      },
      {
        rowId: "b",
        minAge: "19",
        maxAge: "",
        governmentFee: "30",
        serviceFee: "15",
      },
    ]);
    const html = renderToStaticMarkup(
      <VisaPricingTab
        form={form}
        errors={{
          "standard:single.rules": "Rule 2: Age rules leave a gap.",
        }}
        onChange={() => {}}
      />,
    );
    expect(html).toContain("Rule 2: Age rules leave a gap.");
  });
});

describe("Digital Arrival Card behavior remains unchanged", () => {
  it("keeps the legacy Processing time UI and does not render Visa option sections", () => {
    const html = renderToStaticMarkup(
      <ProcessingTab
        value={{
          processingTimeMinDays: "1",
          processingTimeMaxDays: "2",
          processingTimeUnit: "calendar_days",
          visaValidityDays: "",
          permittedStayDays: "",
          entryType: "",
        }}
        errors={{}}
        onChange={() => {}}
      />,
    );
    expect(html).toContain("Processing time");
    expect(html).toContain("Minimum processing time");
    expect(html).toContain("Maximum processing time");
    expect(html).toContain("Visa validity, permitted stay, and entry type do not apply");
    expect(html).not.toContain("Enable Standard");
    expect(html).not.toContain("Valid combinations");
    expect(html).not.toContain("Processing duration");
  });

  it("keeps the legacy age pricing editor for Digital Arrival Cards", () => {
    const html = renderToStaticMarkup(
      <PricingTab
        rows={[
          {
            rowId: "dac-1",
            minAge: "0",
            maxAge: "",
            governmentFee: "30",
            serviceFee: "10",
          },
        ]}
        errors={{}}
        onChange={() => {}}
      />,
    );
    expect(html).toContain("Age-based pricing (USD)");
    expect(html).toContain("Add age band");
    expect(html).toContain("Age band 1");
    expect(html).not.toContain("per combination");
  });
});

const NO_PENDING: ServicePendingSections = {
  general: false,
  processing: false,
  entry: false,
  combinations: false,
  pricing: false,
  requirements: false,
};

function normalizedVisaService(
  overrides: Partial<ServiceWorkspaceData> = {},
): ServiceWorkspaceData {
  const effective = baseConfiguration();
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    nationalityId: "22222222-2222-4222-8222-222222222222",
    nationalityName: "Egyptian",
    destinationCountryId: "44444444-4444-4444-8444-444444444444",
    destinationCountryName: "Thailand",
    serviceType: "visa",
    isActive: true,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-19T10:00:00.000Z",
    effectiveConfig: {
      titleEn: "Visa — Egyptian to Thailand",
      titleAr: null,
      descriptionEn: null,
      descriptionAr: null,
      processingTimeMinDays: null,
      processingTimeMaxDays: null,
      processingTimeUnit: null,
      visaValidityDays: null,
      permittedStayDays: null,
      entryType: null,
    },
    effectivePriceRules: [],
    pendingConfig: null,
    pendingPriceRules: null,
    requirementDraft: [],
    appliedRequirementVersion: null,
    requirementDraftDiffers: false,
    documentTypes: [],
    documentCategories: [],
    hasPendingChanges: false,
    pendingSections: NO_PENDING,
    visaConfig: {
      effective,
      pending: null,
      pendingConfigStateExists: false,
      hasPendingChanges: false,
      pendingDiffersFromEffective: false,
      effectiveComplete: true,
      effectiveValidationErrors: [],
      pendingComplete: false,
      pendingValidationErrors: [],
    },
    pendingRecoveryRequired: false,
    applyPendingReady: true,
    ...overrides,
  };
}

function renderNormalizedReview(options: {
  service?: ServiceWorkspaceData;
  visaState?: VisaWorkspaceFormState;
  pendingSections?: ServicePendingSections;
  savingOrDirty?: boolean;
  visaPendingStateReady?: boolean;
  actionError?: string | null;
  requirements?: ServiceRequirementInput[];
} = {}): string {
  const service = options.service ?? normalizedVisaService();
  const visaState = options.visaState ?? baseForm();
  return renderToStaticMarkup(
    <ReviewTab
      service={service}
      general={{
        titleEn: service.effectiveConfig.titleEn,
        titleAr: "",
        descriptionEn: "",
        descriptionAr: "",
      }}
      processing={{
        processingTimeMinDays: "",
        processingTimeMaxDays: "",
        processingTimeUnit: "",
        visaValidityDays: "",
        permittedStayDays: "",
        entryType: "",
      }}
      priceRows={[]}
      requirements={options.requirements ?? []}
      pendingSections={options.pendingSections ?? NO_PENDING}
      requirementDraftDiffers={false}
      savingOrDirty={options.savingOrDirty ?? false}
      actionPending={false}
      actionError={options.actionError ?? null}
      actionMessage={null}
      onGoToTab={() => {}}
      onApplyPending={() => {}}
      onApplyRequirements={() => {}}
      onActivate={() => {}}
      onDeactivate={() => {}}
      visaState={visaState}
      visaPendingStateReady={options.visaPendingStateReady ?? true}
    />,
  );
}

describe("Review tab normalized Visa", () => {
  it("distinguishes current effective configuration from pending changes", () => {
    const pendingForm = updateVisaPriceRuleRows(
      applyVisaProcessingOptionsForm(baseForm(), [
        ...baseForm().processingOptions.map((option) =>
          option.processingLevel === "standard"
            ? {
                ...option,
                processingDuration: "7",
                processingDurationUnit: "calendar_days",
              }
            : option,
        ),
      ]),
      "standard",
      "single",
      [
        {
          rowId: "p1",
          minAge: "0",
          maxAge: "",
          governmentFee: "120",
          serviceFee: "30",
        },
      ],
    );
    const service = normalizedVisaService({
      visaConfig: {
        ...normalizedVisaService().visaConfig!,
        pending: (() => {
          const form = pendingForm;
          return {
            processingOptions: [
              {
                processingLevel: "standard" as const,
                isEnabled: true,
                processingDuration: 7,
                processingDurationUnit: "calendar_days" as const,
              },
              {
                processingLevel: "express" as const,
                isEnabled: false,
                processingDuration: null,
                processingDurationUnit: null,
              },
              {
                processingLevel: "priority" as const,
                isEnabled: false,
                processingDuration: null,
                processingDurationUnit: null,
              },
            ],
            entryOptions: form.entryOptions.map((option) => ({
              entryType: option.entryType,
              isEnabled: option.isEnabled,
              validityDays: option.validityDays === "" ? null : Number(option.validityDays),
              permittedStayDays:
                option.permittedStayDays === "" ? null : Number(option.permittedStayDays),
            })),
            combinations: form.combinations.map((combination) => ({ ...combination })),
            priceRules: [
              {
                processingLevel: "standard" as const,
                entryType: "single" as const,
                rules: [
                  {
                    minAge: 0,
                    maxAge: null,
                    governmentFeeUsdCents: 12000,
                    serviceFeeUsdCents: 3000,
                  },
                ],
              },
            ],
          };
        })(),
        pendingConfigStateExists: true,
        hasPendingChanges: true,
        pendingDiffersFromEffective: true,
        pendingComplete: true,
      },
    });
    const html = renderNormalizedReview({
      service,
      visaState: pendingForm,
      pendingSections: {
        general: false,
        processing: true,
        entry: false,
        combinations: false,
        pricing: true,
        requirements: false,
      },
    });
    expect(html).toContain('data-visa-summary="effective"');
    expect(html).toContain('data-visa-summary="candidate"');
    expect(html).toContain("5 Business Days");
    expect(html).toContain("7 Calendar Days");
    expect(html).toContain("Pending sections:");
    expect(html).toContain("Processing");
    expect(html).toContain("Pricing");
    expect(html).toMatch(/<button[^>]*>Apply pending changes<\/button>/);
    expect(html).not.toMatch(
      /<button[^>]*disabled=""[^>]*>Apply pending changes<\/button>/,
    );
  });

  it("disables Apply Changes when the pending Visa configuration is invalid or incomplete", () => {
    let invalidForm = setVisaCombinationEnabled(
      withProcessingOption(baseForm(), "express", {
        isEnabled: true,
        processingDuration: "24",
        processingDurationUnit: "hours",
      }),
      "express",
      "single",
      true,
    );
    invalidForm = updateVisaPriceRuleRows(
      invalidForm,
      "express",
      "single",
      [
        {
          rowId: "e1",
          minAge: "0",
          maxAge: "17",
          governmentFee: "50",
          serviceFee: "10",
        },
        {
          rowId: "e2",
          minAge: "19",
          maxAge: "",
          governmentFee: "60",
          serviceFee: "12",
        },
      ],
    );
    const validation = validateVisaWorkspaceForm(invalidForm);
    expect(validation.ok).toBe(false);
    const html = renderNormalizedReview({
      visaState: invalidForm,
      pendingSections: {
        general: false,
        processing: false,
        entry: false,
        combinations: true,
        pricing: true,
        requirements: false,
      },
    });
    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*>Apply pending changes<\/button>/,
    );
    expect(html).toContain('data-apply-blocked-reason="visa-invalid"');
    expect(html).toContain("Validation errors");
    expect(html).toContain('data-pricing-completeness="express:single"');
    expect(html).toContain('data-complete="false"');
    expect(html).toContain("Incomplete");
    expect(html).toContain("gap");
  });

  it("disables Apply Changes while saving or when the pending state marker is missing", () => {
    const dirty = renderNormalizedReview({
      pendingSections: {
        general: false,
        processing: true,
        entry: false,
        combinations: false,
        pricing: false,
        requirements: false,
      },
      savingOrDirty: true,
    });
    expect(dirty).toMatch(
      /<button[^>]*disabled=""[^>]*>Apply pending changes<\/button>/,
    );

    const unseeded = renderNormalizedReview({
      pendingSections: {
        general: false,
        processing: true,
        entry: false,
        combinations: false,
        pricing: false,
        requirements: false,
      },
      visaPendingStateReady: false,
    });
    expect(unseeded).toMatch(
      /<button[^>]*disabled=""[^>]*>Apply pending changes<\/button>/,
    );
    expect(unseeded).toContain("valid pending state");
  });

  it("shows action failure messages without losing the configuration summary", () => {
    const html = renderNormalizedReview({
      actionError: "Database validation failed: package fee incompatible.",
      pendingSections: {
        general: false,
        processing: true,
        entry: false,
        combinations: false,
        pricing: false,
        requirements: false,
      },
    });
    expect(html).toContain("Action failed");
    expect(html).toContain("Database validation failed: package fee incompatible.");
    expect(html).toContain("Current effective configuration");
    expect(html).toContain("Pending Visa configuration");
  });

  it("builds the activation checklist for an inactive normalized Visa service", () => {
    const inactive = normalizedVisaService({ isActive: false });
    const invalidForm = updateVisaPriceRuleRows(baseForm(), "standard", "single", [
      {
        rowId: "a",
        minAge: "1",
        maxAge: "",
        governmentFee: "20",
        serviceFee: "10",
      },
    ]);
    const html = renderNormalizedReview({
      service: inactive,
      visaState: invalidForm,
    });
    expect(html).toContain("Activation checklist");
    expect(html).toContain("Age pricing must start at age 0.");
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Activate Service<\/button>/);

    const requirementInput: ServiceRequirementInput = {
      key: "passport_copy",
      category: "document",
      nameEn: "Passport copy",
      nameAr: "",
      fieldType: null,
      documentTypeKey: "passport",
      sharingScope: "shared",
      allowedFormats: ["pdf"],
      maxFileSizeMb: 10,
      maxFileCount: 1,
      displayOrder: 0,
      conditions: [],
      options: [],
    };
    const complete = renderNormalizedReview({
      service: normalizedVisaService({
        isActive: false,
        appliedRequirementVersion: {
          id: "v1",
          versionNumber: 1,
          appliedAt: "2026-12-18T10:00:00.000Z",
          appliedBy: "admin-super",
          requirements: [
            {
              key: "passport_copy",
              category: "document",
              nameEn: "Passport copy",
              nameAr: null,
              fieldType: null,
              documentTypeKey: "passport",
              sharingScope: "shared",
              allowedFormats: ["pdf"],
              maxFileSizeMb: 10,
              maxFileCount: 1,
              displayOrder: 0,
              conditions: [],
              options: [],
            },
          ],
        },
        requirementDraft: [],
        requirementDraftDiffers: false,
      }),
      visaState: baseForm(),
      requirements: [requirementInput],
    });
    expect(complete).toContain("Configuration is complete and ready to activate.");
    expect(complete).not.toMatch(
      /<button[^>]*disabled=""[^>]*>Activate Service<\/button>/,
    );
  });
});
