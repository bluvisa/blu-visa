import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/services/actions", () => ({}));

import { ReviewTab } from "./review-tab";
import type { ServiceRequirement } from "@/lib/services/requirement-rules";
import type {
  ServicePendingSections,
  ServiceProcessingInput,
  ServiceRequirementInput,
  ServiceWorkspaceData,
} from "@/lib/services/types";
import type { PriceRuleFormRow } from "@/lib/services/workspace-form";

const REQUIREMENT: ServiceRequirement = {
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
};

const REQUIREMENT_INPUT: ServiceRequirementInput = {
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

function serviceData(
  overrides: Partial<ServiceWorkspaceData> = {},
): ServiceWorkspaceData {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    nationalityId: "22222222-2222-4222-8222-222222222222",
    nationalityName: "Egyptian",
    destinationCountryId: "44444444-4444-4444-8444-444444444444",
    destinationCountryName: "Thailand",
    serviceType: "visa",
    isActive: false,
    createdAt: "2026-12-01T10:00:00.000Z",
    updatedAt: "2026-12-19T10:00:00.000Z",
    effectiveConfig: {
      titleEn: "Visa — Egyptian to Thailand",
      titleAr: null,
      descriptionEn: null,
      descriptionAr: null,
      processingTimeMinDays: 2,
      processingTimeMaxDays: 4,
      processingTimeUnit: "calendar_days",
      visaValidityDays: 30,
      permittedStayDays: 15,
      entryType: "single",
    },
    effectivePriceRules: [
      {
        minAge: 0,
        maxAge: null,
        governmentFeeUsdCents: 8000,
        serviceFeeUsdCents: 4000,
      },
    ],
    pendingConfig: null,
    pendingPriceRules: null,
    requirementDraft: [REQUIREMENT],
    appliedRequirementVersion: null,
    requirementDraftDiffers: true,
    documentTypes: [
      {
        key: "passport",
        nameEn: "Passport",
        nameAr: null,
        categoryKey: "identity_documents",
        isActive: true,
      },
    ],
    documentCategories: [],
    hasPendingChanges: true,
    pendingSections: {
      general: false,
      processing: false,
      pricing: false,
      requirements: true,
    },
    visaConfig: null,
    pendingRecoveryRequired: false,
    applyPendingReady: false,
    ...overrides,
  };
}

const NO_PENDING: ServicePendingSections = {
  general: false,
  processing: false,
  pricing: false,
  requirements: false,
};

function renderReview(options: {
  service?: ServiceWorkspaceData;
  processing?: ServiceProcessingInput;
  requirements?: ServiceRequirementInput[];
  pendingSections?: ServicePendingSections;
  requirementDraftDiffers?: boolean;
} = {}): string {
  const service = options.service ?? serviceData();
  const processing: ServiceProcessingInput =
    options.processing ??
    (service.serviceType === "visa"
      ? {
          processingTimeMinDays: "2",
          processingTimeMaxDays: "4",
          processingTimeUnit: "calendar_days",
          visaValidityDays: "30",
          permittedStayDays: "15",
          entryType: "single",
        }
      : {
          processingTimeMinDays: "1",
          processingTimeMaxDays: "2",
          processingTimeUnit: "calendar_days",
          visaValidityDays: "",
          permittedStayDays: "",
          entryType: "",
        });
  const priceRows: PriceRuleFormRow[] = [
    {
      rowId: "row-1",
      minAge: "0",
      maxAge: "",
      governmentFee: "80",
      serviceFee: "40",
    },
  ];
  return renderToStaticMarkup(
    <ReviewTab
      service={service}
      general={{
        titleEn: service.effectiveConfig.titleEn,
        titleAr: "",
        descriptionEn: "",
        descriptionAr: "",
      }}
      processing={processing}
      priceRows={priceRows}
      requirements={options.requirements ?? [REQUIREMENT_INPUT]}
      pendingSections={options.pendingSections ?? NO_PENDING}
      requirementDraftDiffers={
        options.requirementDraftDiffers ?? service.requirementDraftDiffers
      }
      savingOrDirty={false}
      actionPending={false}
      actionError={null}
      actionMessage={null}
      onGoToTab={() => {}}
      onApplyPending={() => {}}
      onApplyRequirements={() => {}}
      onActivate={() => {}}
      onDeactivate={() => {}}
    />,
  );
}

describe("ReviewTab", () => {
  it("offers applying the requirement working copy before activating an inactive service", () => {
    const markup = renderReview();
    expect(markup).toContain("Apply requirement changes");
    expect(markup).toContain(
      "Apply the requirement working copy before activating.",
    );
    expect(markup).toMatch(
      /<button[^>]*disabled=""[^>]*>Activate Service<\/button>/,
    );
  });

  it("shows the activation checklist as ready when the configuration is complete", () => {
    const markup = renderReview({
      service: serviceData({
        appliedRequirementVersion: {
          id: "v1",
          versionNumber: 1,
          appliedAt: "2026-12-18T10:00:00.000Z",
          appliedBy: "admin-super",
          requirements: [REQUIREMENT],
        },
        requirementDraftDiffers: false,
      }),
      requirementDraftDiffers: false,
    });
    expect(markup).toContain(
      "Configuration is complete and ready to activate.",
    );
    expect(markup).not.toContain("Apply requirement changes");
    expect(markup).not.toMatch(
      /<button[^>]*disabled=""[^>]*>Activate Service<\/button>/,
    );
  });

  it("does not show visa travel fields for Digital Arrival Card services", () => {
    const markup = renderReview({
      service: serviceData({
        serviceType: "digital_arrival_card",
        effectiveConfig: {
          ...serviceData().effectiveConfig,
          visaValidityDays: null,
          permittedStayDays: null,
          entryType: null,
        },
        appliedRequirementVersion: {
          id: "v1",
          versionNumber: 1,
          appliedAt: "2026-12-18T10:00:00.000Z",
          appliedBy: "admin-super",
          requirements: [REQUIREMENT],
        },
        requirementDraftDiffers: false,
      }),
      requirementDraftDiffers: false,
    });
    expect(markup).not.toContain("Validity");
    expect(markup).not.toContain("Entry");
  });

  it("shows pending change controls for an active service", () => {
    const markup = renderReview({
      service: serviceData({
        isActive: true,
        pendingConfig: {
          ...serviceData().effectiveConfig,
          titleEn: "Pending title",
        },
        hasPendingChanges: true,
        pendingSections: {
          general: true,
          processing: false,
          pricing: false,
          requirements: false,
        },
      }),
      pendingSections: {
        general: true,
        processing: false,
        pricing: false,
        requirements: false,
      },
      requirementDraftDiffers: false,
    });
    expect(markup).toContain("Apply pending changes");
    expect(markup).toContain("Pending sections:");
    expect(markup).toContain("General");
  });
});
