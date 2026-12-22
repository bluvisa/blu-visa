import { describe, expect, it } from "vitest";

import type { ServiceRequirement } from "./requirement-rules";
import type { ServiceConfigValues, ServiceRequirementInput } from "./types";
import {
  configToGeneralInput,
  configToProcessingInput,
  createRequirementInput,
  isRequirementCategory,
  normalizeRequirementInput,
  normalizeRequirementsForSave,
  parsePriceRuleRows,
  priceRulesToFormRows,
  requirementToInput,
  requirementsToInputs,
} from "./workspace-form";

const CONFIG: ServiceConfigValues = {
  titleEn: "Visa — Egyptian to Thailand",
  titleAr: null,
  descriptionEn: "Description",
  descriptionAr: null,
  processingTimeMinDays: 2,
  processingTimeMaxDays: 4,
  processingTimeUnit: "business_days",
  visaValidityDays: 90,
  permittedStayDays: 30,
  entryType: "single",
};

describe("config form conversion", () => {
  it("maps general config to string inputs", () => {
    expect(configToGeneralInput(CONFIG)).toEqual({
      titleEn: "Visa — Egyptian to Thailand",
      titleAr: "",
      descriptionEn: "Description",
      descriptionAr: "",
    });
  });

  it("maps processing config to string inputs and preserves empty fields", () => {
    expect(configToProcessingInput(CONFIG)).toEqual({
      processingTimeMinDays: "2",
      processingTimeMaxDays: "4",
      processingTimeUnit: "business_days",
      visaValidityDays: "90",
      permittedStayDays: "30",
      entryType: "single",
    });
    expect(
      configToProcessingInput({
        ...CONFIG,
        processingTimeMinDays: null,
        processingTimeMaxDays: null,
        processingTimeUnit: null,
        visaValidityDays: null,
        permittedStayDays: null,
        entryType: null,
      }),
    ).toEqual({
      processingTimeMinDays: "",
      processingTimeMaxDays: "",
      processingTimeUnit: "",
      visaValidityDays: "",
      permittedStayDays: "",
      entryType: "",
    });
  });
});

describe("price rule rows", () => {
  it("starts an empty service with one blank all-ages row", () => {
    const rows = priceRulesToFormRows([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      minAge: "0",
      maxAge: "",
      governmentFee: "",
      serviceFee: "",
    });
    expect(rows[0]?.rowId).toBeTruthy();
  });

  it("sorts rules by minimum age and formats cents as USD inputs", () => {
    const rows = priceRulesToFormRows([
      {
        minAge: 18,
        maxAge: null,
        governmentFeeUsdCents: 8500,
        serviceFeeUsdCents: 4550,
      },
      {
        minAge: 0,
        maxAge: 17,
        governmentFeeUsdCents: 5000,
        serviceFeeUsdCents: 2000,
      },
    ]);
    expect(
      rows.map(({ minAge, maxAge, governmentFee, serviceFee }) => ({
        minAge,
        maxAge,
        governmentFee,
        serviceFee,
      })),
    ).toEqual([
      { minAge: "0", maxAge: "17", governmentFee: "50.00", serviceFee: "20.00" },
      {
        minAge: "18",
        maxAge: "",
        governmentFee: "85.00",
        serviceFee: "45.50",
      },
    ]);
    expect(new Set(rows.map((row) => row.rowId)).size).toBe(2);
  });

  it("parses a complete, non-overlapping rule set", () => {
    const result = parsePriceRuleRows([
      {
        rowId: "a",
        minAge: "0",
        maxAge: "17",
        governmentFee: "50",
        serviceFee: "20",
      },
      {
        rowId: "b",
        minAge: "18",
        maxAge: "",
        governmentFee: "85",
        serviceFee: "45.5",
      },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.parsed).toEqual([
      {
        minAge: 0,
        maxAge: 17,
        governmentFeeUsdCents: 5000,
        serviceFeeUsdCents: 2000,
      },
      {
        minAge: 18,
        maxAge: null,
        governmentFeeUsdCents: 8500,
        serviceFeeUsdCents: 4550,
      },
    ]);
    expect(result.rules).toEqual([
      { minAge: 0, maxAge: 17, governmentFee: "50", serviceFee: "20" },
      { minAge: 18, maxAge: null, governmentFee: "85", serviceFee: "45.5" },
    ]);
  });

  it("reports field errors for invalid ages and amounts", () => {
    const result = parsePriceRuleRows([
      {
        rowId: "a",
        minAge: "abc",
        maxAge: "17",
        governmentFee: "",
        serviceFee: "-1",
      },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.fieldErrors).toEqual({
      "rules.0.minAge": "Enter a minimum age from 0 to 150.",
      "rules.0.governmentFee": "Enter an amount.",
      "rules.0.serviceFee": "Amount cannot be negative.",
    });
    expect(result.errors).toHaveLength(3);
  });

  it("reports max age lower than min age on the row", () => {
    const result = parsePriceRuleRows([
      {
        rowId: "a",
        minAge: "18",
        maxAge: "10",
        governmentFee: "10",
        serviceFee: "5",
      },
    ]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.fieldErrors["rules.0.maxAge"]).toBe(
      "Maximum age must be greater than or equal to minimum age.",
    );
  });

  it("rejects gaps, overlaps, and a missing unbounded rule", () => {
    const gap = parsePriceRuleRows([
      {
        rowId: "a",
        minAge: "0",
        maxAge: "5",
        governmentFee: "10",
        serviceFee: "5",
      },
      {
        rowId: "b",
        minAge: "7",
        maxAge: "",
        governmentFee: "10",
        serviceFee: "5",
      },
    ]);
    expect(gap.ok).toBe(false);
    if (!gap.ok) expect(gap.fieldErrors.rules).toMatch(/gap/i);

    const overlap = parsePriceRuleRows([
      {
        rowId: "a",
        minAge: "0",
        maxAge: "18",
        governmentFee: "10",
        serviceFee: "5",
      },
      {
        rowId: "b",
        minAge: "18",
        maxAge: "",
        governmentFee: "10",
        serviceFee: "5",
      },
    ]);
    expect(overlap.ok).toBe(false);
    if (!overlap.ok) expect(overlap.fieldErrors.rules).toMatch(/overlap/i);

    const boundedLast = parsePriceRuleRows([
      {
        rowId: "a",
        minAge: "0",
        maxAge: "17",
        governmentFee: "10",
        serviceFee: "5",
      },
    ]);
    expect(boundedLast.ok).toBe(false);
    if (!boundedLast.ok) {
      expect(boundedLast.fieldErrors.rules).toBe(
        "The last age rule must have no maximum age so all ages are covered.",
      );
    }
  });
});

const REQUIREMENT: ServiceRequirement = {
  key: "passport_copy",
  category: "document",
  nameEn: "Passport copy",
  nameAr: null,
  fieldType: null,
  documentTypeKey: "passport",
  sharingScope: "shared",
  allowedFormats: ["pdf", "jpg"],
  maxFileSizeMb: 10,
  maxFileCount: 2,
  displayOrder: 0,
  conditions: [
    { type: "gender", gender: "female" },
    { type: "min_age", age: 18 },
  ],
  options: [],
};

describe("requirement form conversion", () => {
  it("round-trips requirements to editable inputs", () => {
    expect(requirementToInput(REQUIREMENT)).toEqual({
      key: "passport_copy",
      category: "document",
      nameEn: "Passport copy",
      nameAr: "",
      fieldType: null,
      documentTypeKey: "passport",
      sharingScope: "shared",
      allowedFormats: ["pdf", "jpg"],
      maxFileSizeMb: 10,
      maxFileCount: 2,
      displayOrder: 0,
      conditions: [
        { type: "gender", gender: "female" },
        { type: "min_age", age: 18 },
      ],
      options: [],
    });
    expect(requirementsToInputs([REQUIREMENT])).toHaveLength(1);
  });

  it("creates new requirements with category defaults and unique keys", () => {
    const traveler = createRequirementInput("traveler_information", [], []);
    expect(traveler).toMatchObject({
      key: "traveler_field_1",
      category: "traveler_information",
      fieldType: "text",
      documentTypeKey: null,
      allowedFormats: [],
      maxFileSizeMb: null,
      maxFileCount: null,
      displayOrder: 0,
    });

    const second = createRequirementInput(
      "traveler_information",
      [traveler],
      [],
    );
    expect(second.key).toBe("traveler_field_2");
    expect(second.displayOrder).toBe(1);

    const document = createRequirementInput("document", [traveler], [
      "passport",
    ]);
    expect(document).toMatchObject({
      key: "document_1",
      category: "document",
      fieldType: null,
      documentTypeKey: "passport",
      sharingScope: "service_specific",
      allowedFormats: ["pdf", "jpg", "jpeg", "png"],
      maxFileSizeMb: 10,
      maxFileCount: null,
    });
    expect(createRequirementInput("document", [document], []).key).toBe(
      "document_2",
    );
  });

  it("normalizes fields per category", () => {
    const documentInput: ServiceRequirementInput = {
      ...requirementToInput(REQUIREMENT),
      fieldType: "text",
      allowedFormats: [" PDF ", "jpg", ""],
      options: [{ key: "a", labelEn: "A", labelAr: "", displayOrder: 0 }],
    };
    const normalizedDocument = normalizeRequirementInput(documentInput);
    expect(normalizedDocument.fieldType).toBeNull();
    expect(normalizedDocument.options).toEqual([]);
    expect(normalizedDocument.allowedFormats).toEqual(["pdf", "jpg"]);

    const travelerInput: ServiceRequirementInput = {
      key: "nationality",
      category: "traveler_information",
      nameEn: "Nationality",
      nameAr: "",
      fieldType: "single_select",
      documentTypeKey: "passport",
      sharingScope: "service_specific",
      allowedFormats: ["pdf"],
      maxFileSizeMb: 10,
      maxFileCount: 2,
      displayOrder: 3,
      conditions: [],
      options: [{ key: "eg", labelEn: "Egyptian", labelAr: "", displayOrder: 0 }],
    };
    const normalizedTraveler = normalizeRequirementInput(travelerInput);
    expect(normalizedTraveler).toMatchObject({
      documentTypeKey: null,
      allowedFormats: [],
      maxFileSizeMb: null,
      maxFileCount: null,
    });
    expect(normalizedTraveler.options).toHaveLength(1);

    const textField = normalizeRequirementInput({
      ...travelerInput,
      fieldType: "text",
    });
    expect(textField.options).toEqual([]);
  });

  it("assigns display order by position before saving", () => {
    const first = createRequirementInput("traveler_information", [], []);
    const second = createRequirementInput("document", [first], ["passport"]);
    const normalized = normalizeRequirementsForSave([
      { ...first, displayOrder: 9 },
      { ...second, displayOrder: 9 },
    ]);
    expect(normalized.map((item) => item.displayOrder)).toEqual([0, 1]);
  });

  it("recognizes requirement categories", () => {
    expect(isRequirementCategory("document")).toBe(true);
    expect(isRequirementCategory("traveler_information")).toBe(true);
    expect(isRequirementCategory("other")).toBe(false);
    expect(isRequirementCategory(null)).toBe(false);
  });
});
