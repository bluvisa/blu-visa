import { describe, expect, it } from "vitest";

import {
  canReuseSharedDocument,
  DEFAULT_DOCUMENT_FORMATS,
  DEFAULT_MAX_FILE_SIZE_MB,
  GENDERS,
  requirementAppliesToTraveler,
  resolveApplicableRequirements,
  SHARING_SCOPES,
  TRAVELER_FIELD_TYPES,
  validateRequirementDraft,
  validateRequirementsForApply,
  type ServiceRequirement,
} from "./requirement-rules";

function documentRequirement(
  overrides: Partial<ServiceRequirement> = {},
): ServiceRequirement {
  return {
    key: "passport",
    category: "document",
    nameEn: "Passport",
    nameAr: null,
    fieldType: null,
    documentTypeKey: "passport",
    sharingScope: "shared",
    allowedFormats: ["pdf", "jpg", "jpeg", "png"],
    maxFileSizeMb: 10,
    maxFileCount: 1,
    displayOrder: 0,
    conditions: [],
    options: [],
    ...overrides,
  };
}

function travelerField(
  overrides: Partial<ServiceRequirement> = {},
): ServiceRequirement {
  return {
    key: "occupation",
    category: "traveler_information",
    nameEn: "Occupation",
    nameAr: null,
    fieldType: "text",
    documentTypeKey: null,
    sharingScope: "shared",
    allowedFormats: [],
    maxFileSizeMb: null,
    maxFileCount: null,
    displayOrder: 0,
    conditions: [],
    options: [],
    ...overrides,
  };
}

describe("requirement constants", () => {
  it("exposes the approved field types, sharing scopes, and genders", () => {
    expect(TRAVELER_FIELD_TYPES).toEqual([
      "text",
      "number",
      "date",
      "phone",
      "email",
      "country",
      "address",
      "single_select",
      "multi_select",
    ]);
    expect(SHARING_SCOPES).toEqual(["shared", "service_specific"]);
    expect(GENDERS).toEqual(["male", "female"]);
    expect(DEFAULT_DOCUMENT_FORMATS).toEqual(["pdf", "jpg", "jpeg", "png"]);
    expect(DEFAULT_MAX_FILE_SIZE_MB).toBe(10);
  });
});

describe("validateRequirementDraft", () => {
  it("accepts a valid document and traveler field", () => {
    const result = validateRequirementDraft([
      documentRequirement(),
      travelerField({
        key: "occupation",
        conditions: [{ type: "min_age", age: 18 }],
      }),
    ]);
    expect(result).toEqual({ ok: true, errors: [] });
  });

  it("accepts an empty draft as a working copy", () => {
    expect(validateRequirementDraft([])).toEqual({ ok: true, errors: [] });
  });

  it("rejects invalid keys, duplicate keys, and blank names", () => {
    const result = validateRequirementDraft([
      documentRequirement({ key: "Bad Key", nameEn: " " }),
      documentRequirement({ key: "passport" }),
      documentRequirement({ key: "passport" }),
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => /key/i.test(e.message))).toBe(true);
    expect(result.errors.some((e) => /name/i.test(e.message))).toBe(true);
    expect(result.errors.some((e) => /duplicate/i.test(e.message))).toBe(true);
  });

  it("rejects invalid document configurations", () => {
    expect(
      validateRequirementDraft([
        documentRequirement({ documentTypeKey: null }),
      ]).ok,
    ).toBe(false);
    expect(
      validateRequirementDraft([documentRequirement({ allowedFormats: [] })])
        .ok,
    ).toBe(false);
    expect(
      validateRequirementDraft([documentRequirement({ maxFileSizeMb: null })])
        .ok,
    ).toBe(false);
    expect(
      validateRequirementDraft([documentRequirement({ maxFileCount: null })])
        .ok,
    ).toBe(false);
    expect(
      validateRequirementDraft([documentRequirement({ maxFileSizeMb: 0 })])
        .ok,
    ).toBe(false);
    expect(
      validateRequirementDraft([documentRequirement({ maxFileCount: 0 })])
        .ok,
    ).toBe(false);
  });

  it("rejects a document type that is not configured", () => {
    const result = validateRequirementDraft(
      [documentRequirement({ documentTypeKey: "unknown_type" })],
      ["passport"],
    );
    expect(result.ok).toBe(false);
    expect(result.errors.some((e) => /document type/i.test(e.message))).toBe(
      true,
    );
  });

  it("rejects invalid traveler field types and select options", () => {
    expect(
      validateRequirementDraft([
        travelerField({ fieldType: "signature" as never }),
      ])
        .ok,
    ).toBe(false);
    expect(
      validateRequirementDraft([
        travelerField({
          fieldType: "single_select",
          options: [],
        }),
      ]).ok,
    ).toBe(false);
    expect(
      validateRequirementDraft([
        travelerField({
          fieldType: "single_select",
          options: [{ key: "employed", labelEn: "Employed", labelAr: null }],
        }),
      ]).ok,
    ).toBe(true);
    expect(
      validateRequirementDraft([
        travelerField({
          fieldType: "text",
          options: [{ key: "employed", labelEn: "Employed", labelAr: null }],
        }),
      ]).ok,
    ).toBe(false);
  });

  it("rejects duplicate or contradictory conditions", () => {
    expect(
      validateRequirementDraft([
        documentRequirement({
          conditions: [
            { type: "min_age", age: 18 },
            { type: "min_age", age: 21 },
          ],
        }),
      ]).ok,
    ).toBe(false);
    expect(
      validateRequirementDraft([
        documentRequirement({
          conditions: [
            { type: "min_age", age: 30 },
            { type: "max_age", age: 20 },
          ],
        }),
      ]).ok,
    ).toBe(false);
    expect(
      validateRequirementDraft([
        documentRequirement({
          conditions: [{ type: "gender", gender: "other" as "male" }],
        }),
      ]).ok,
    ).toBe(false);
  });

  it("accepts gender, minimum age, and maximum age together with AND logic", () => {
    expect(
      validateRequirementDraft([
        documentRequirement({
          conditions: [
            { type: "gender", gender: "male" },
            { type: "min_age", age: 18 },
            { type: "max_age", age: 60 },
          ],
        }),
      ]).ok,
    ).toBe(true);
  });
});

describe("requirement conditions and applicability", () => {
  const passport = documentRequirement({
    conditions: [
      { type: "gender", gender: "male" },
      { type: "min_age", age: 18 },
      { type: "max_age", age: 60 },
    ],
  });

  it("applies only when all conditions match", () => {
    expect(requirementAppliesToTraveler(passport, 30, "male")).toBe(true);
    expect(requirementAppliesToTraveler(passport, 17, "male")).toBe(false);
    expect(requirementAppliesToTraveler(passport, 61, "male")).toBe(false);
    expect(requirementAppliesToTraveler(passport, 30, "female")).toBe(false);
  });

  it("treats age boundaries as inclusive", () => {
    expect(requirementAppliesToTraveler(passport, 18, "male")).toBe(true);
    expect(requirementAppliesToTraveler(passport, 60, "male")).toBe(true);
  });

  it("applies unconditionally when there are no conditions", () => {
    expect(
      requirementAppliesToTraveler(documentRequirement(), 0, "female"),
    ).toBe(true);
  });

  it("resolves the applicable subset for one traveler", () => {
    const occupation = travelerField({ key: "occupation" });
    const minorConsent = documentRequirement({
      key: "parental_consent",
      documentTypeKey: "passport",
      conditions: [{ type: "max_age", age: 17 }],
    });
    const resolved = resolveApplicableRequirements(
      [passport, occupation, minorConsent],
      30,
      "male",
    );
    expect(resolved.map((r) => r.key)).toEqual(["passport", "occupation"]);
  });
});

describe("validateRequirementsForApply", () => {
  it("requires at least one valid requirement", () => {
    expect(validateRequirementsForApply([]).ok).toBe(false);
    expect(validateRequirementsForApply([documentRequirement()]).ok).toBe(true);
  });
});

describe("shared document reuse compatibility", () => {
  it("allows reuse only when the shared document meaning and constraints match", () => {
    const source = documentRequirement();
    const target = documentRequirement();
    expect(canReuseSharedDocument(source, target)).toBe(true);
  });

  it("rejects reuse across different document types, keys, or meanings", () => {
    expect(
      canReuseSharedDocument(
        documentRequirement(),
        documentRequirement({ documentTypeKey: "personal_photograph" }),
      ),
    ).toBe(false);
    expect(
      canReuseSharedDocument(
        documentRequirement(),
        documentRequirement({ key: "passport_copy" }),
      ),
    ).toBe(false);
    expect(
      canReuseSharedDocument(
        documentRequirement(),
        documentRequirement({ nameEn: "Passport copy" }),
      ),
    ).toBe(false);
  });

  it("rejects reuse when file constraints differ or the target is service-specific", () => {
    expect(
      canReuseSharedDocument(
        documentRequirement(),
        documentRequirement({ maxFileSizeMb: 5 }),
      ),
    ).toBe(false);
    expect(
      canReuseSharedDocument(
        documentRequirement(),
        documentRequirement({ maxFileCount: 2 }),
      ),
    ).toBe(false);
    expect(
      canReuseSharedDocument(
        documentRequirement(),
        documentRequirement({ allowedFormats: ["pdf"] }),
      ),
    ).toBe(false);
    expect(
      canReuseSharedDocument(
        documentRequirement(),
        documentRequirement({ sharingScope: "service_specific" }),
      ),
    ).toBe(false);
  });

  it("rejects non-document requirements", () => {
    expect(
      canReuseSharedDocument(travelerField(), travelerField()),
    ).toBe(false);
  });
});
