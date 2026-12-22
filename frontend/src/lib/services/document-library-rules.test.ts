import { describe, expect, it } from "vitest";

import {
  DOCUMENT_ICON_OPTIONS,
  DOCUMENT_LIBRARY_SEED_CATEGORIES,
  activeDocumentTypeKeys,
  activeDocumentTypes,
  canPhysicallyDeleteDocumentCategory,
  canPhysicallyDeleteDocumentType,
  documentTypeOptionLabel,
  groupDocumentTypesByCategory,
  sortDocumentCategories,
  validateDocumentCategoryDeactivation,
  validateDocumentCategoryInput,
  validateDocumentCategoryInputDetailed,
  validateDocumentTypeCategory,
  validateDocumentTypeDeactivation,
  validateDocumentTypeInput,
  validateDocumentTypeInputDetailed,
  validateRequirementDocumentTypeActivity,
  type DocumentCategory,
  type DocumentType,
} from "./document-library-rules";

const CATEGORIES: readonly DocumentCategory[] =
  DOCUMENT_LIBRARY_SEED_CATEGORIES;

const DOCUMENT_TYPES: DocumentType[] = [
  {
    key: "passport",
    nameEn: "Passport",
    nameAr: null,
    categoryKey: "identity_documents",
    isActive: true,
  },
  {
    key: "personal_photograph",
    nameEn: "Personal photograph",
    nameAr: null,
    categoryKey: "identity_documents",
    isActive: true,
  },
  {
    key: "flight_ticket",
    nameEn: "Flight ticket",
    nameAr: null,
    categoryKey: "travel_documents",
    isActive: true,
  },
  {
    key: "hotel_reservation",
    nameEn: "Hotel reservation",
    nameAr: null,
    categoryKey: "accommodation_documents",
    isActive: true,
  },
];

describe("document library seed categories", () => {
  it("seeds the six approved categories with English and Arabic names", () => {
    expect(
      DOCUMENT_LIBRARY_SEED_CATEGORIES.map((category) => [
        category.key,
        category.nameEn,
        category.nameAr,
      ]),
    ).toEqual([
      ["identity_documents", "Identity Documents", "وثائق الهوية"],
      ["travel_documents", "Travel Documents", "وثائق السفر"],
      ["financial_documents", "Financial Documents", "الوثائق المالية"],
      ["accommodation_documents", "Accommodation Documents", "وثائق الإقامة"],
      ["employment_documents", "Employment Documents", "وثائق العمل"],
      ["other_documents", "Other Documents", "وثائق أخرى"],
    ]);
  });
});

describe("document category deactivation", () => {
  it("blocks deactivation while the category contains active document types", () => {
    const result = validateDocumentCategoryDeactivation(
      "identity_documents",
      DOCUMENT_TYPES,
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain(
      "Move or deactivate the document types",
    );
  });

  it("allows deactivation after all document types in the category are inactive or moved", () => {
    const moved: DocumentType[] = DOCUMENT_TYPES.map((type) =>
      type.categoryKey === "identity_documents"
        ? { ...type, categoryKey: "other_documents" }
        : type,
    );
    expect(
      validateDocumentCategoryDeactivation("identity_documents", moved).ok,
    ).toBe(true);

    const inactive: DocumentType[] = DOCUMENT_TYPES.map((type) =>
      type.categoryKey === "identity_documents"
        ? { ...type, isActive: false }
        : type,
    );
    expect(
      validateDocumentCategoryDeactivation("identity_documents", inactive).ok,
    ).toBe(true);
  });

  it("allows deactivating an empty category", () => {
    expect(
      validateDocumentCategoryDeactivation("employment_documents", DOCUMENT_TYPES)
        .ok,
    ).toBe(true);
  });
});

describe("document type deactivation", () => {
  it("blocks deactivation while referenced by an active service's effective requirements", () => {
    const result = validateDocumentTypeDeactivation("passport", [
      "passport",
      "personal_photograph",
    ]);
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain(
      "referenced by an active service's effective requirements",
    );
  });

  it("allows deactivation when no active service effective requirements reference it", () => {
    expect(
      validateDocumentTypeDeactivation("passport", ["flight_ticket"]).ok,
    ).toBe(true);
    expect(validateDocumentTypeDeactivation("passport", []).ok).toBe(true);
  });
});

describe("document type category rules", () => {
  it("rejects an inactive category for a new document type", () => {
    const categories = CATEGORIES.map((category) =>
      category.key === "financial_documents"
        ? { ...category, isActive: false }
        : category,
    );
    const result = validateDocumentTypeCategory(
      "financial_documents",
      categories,
    );
    expect(result.ok).toBe(false);
    expect(result.errors.join(" ")).toContain("Inactive document categories");
  });

  it("rejects an unknown category and accepts an active category", () => {
    expect(validateDocumentTypeCategory("missing", CATEGORIES).ok).toBe(false);
    expect(
      validateDocumentTypeCategory("travel_documents", CATEGORIES).ok,
    ).toBe(true);
  });

  it("never allows physical deletion of categories or document types", () => {
    expect(
      canPhysicallyDeleteDocumentCategory("identity_documents", DOCUMENT_TYPES)
        .ok,
    ).toBe(false);
    expect(
      canPhysicallyDeleteDocumentCategory("employment_documents", []).ok,
    ).toBe(false);
    expect(canPhysicallyDeleteDocumentType("passport").ok).toBe(false);
  });

  it("validates document type keys and names", () => {
    expect(
      validateDocumentTypeInput({
        key: "bank_statement",
        nameEn: "Bank statement",
        nameAr: null,
        categoryKey: "financial_documents",
      }).ok,
    ).toBe(true);

    expect(
      validateDocumentTypeInput({
        key: "Bank Statement",
        nameEn: "Bank statement",
        nameAr: null,
        categoryKey: "financial_documents",
      }).ok,
    ).toBe(false);

    expect(
      validateDocumentTypeInput({
        key: "bank_statement",
        nameEn: "   ",
        nameAr: null,
        categoryKey: "financial_documents",
      }).ok,
    ).toBe(false);
  });
});

describe("category input validation", () => {
  it("returns the exact database validation messages with field mapping", () => {
    const invalid = validateDocumentCategoryInputDetailed({
      key: "Bad Key!",
      nameEn: "",
      nameAr: "ا".repeat(151),
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.fieldErrors).toEqual({
      key: "Category key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.",
      nameEn: "Enter a category name.",
      nameAr: "Arabic category name is too long.",
    });
    expect(invalid.errors.map((error) => error.message)).toEqual([
      "Category key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.",
      "Enter a category name.",
      "Arabic category name is too long.",
    ]);
  });

  it("rejects keys longer than 60 characters on create", () => {
    const result = validateDocumentCategoryInput({
      key: `a${"b".repeat(60)}`,
      nameEn: "Long key",
      nameAr: "",
    });
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toContain("Category key must start");
  });

  it("accepts valid input and skips key validation on update", () => {
    expect(
      validateDocumentCategoryInput({
        key: "financial_documents_2",
        nameEn: "  Financial Documents  ",
        nameAr: "  الوثائق المالية  ",
      }).ok,
    ).toBe(true);
    expect(
      validateDocumentCategoryInput(
        { key: "Not A Key", nameEn: "Renamed", nameAr: "" },
        { requireKey: false },
      ).ok,
    ).toBe(true);
    expect(
      validateDocumentCategoryInput(
        { key: "Not A Key", nameEn: "Renamed", nameAr: "" },
        { requireKey: true },
      ).ok,
    ).toBe(false);
  });
});

describe("document type input validation", () => {
  it("returns the exact database validation messages with field mapping", () => {
    const invalid = validateDocumentTypeInputDetailed({
      key: "Bad Key!",
      nameEn: " ",
      nameAr: "ا".repeat(151),
      categoryKey: "",
      icon: "x".repeat(101),
    });
    expect(invalid.ok).toBe(false);
    expect(invalid.fieldErrors).toEqual({
      key: "Document type key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.",
      nameEn: "Enter a document type name.",
      nameAr: "Arabic document type name is too long.",
      icon: "Icon name must be 100 characters or fewer.",
      categoryKey: "Select a document category.",
    });
  });

  it("accepts descriptions and a persisted icon identifier", () => {
    const result = validateDocumentTypeInputDetailed(
      {
        key: "bank_statement",
        nameEn: "Bank statement",
        nameAr: "كشف حساب",
        categoryKey: "financial_documents",
        descriptionEn: "Recent bank statement",
        descriptionAr: "كشف حساب حديث",
        icon: "Banknote",
      },
      { requireKey: false },
    );
    expect(result.ok).toBe(true);
    expect(result.fieldErrors).toEqual({});
  });

  it("offers stable icon identifiers for the management UI", () => {
    const values = DOCUMENT_ICON_OPTIONS.map((option) => option.value);
    expect(values).toContain("IdCard");
    expect(values).toContain("Banknote");
    expect(new Set(values).size).toBe(values.length);
    for (const option of DOCUMENT_ICON_OPTIONS) {
      expect(option.value.length).toBeLessThanOrEqual(100);
      expect(option.label.length).toBeGreaterThan(0);
    }
  });
});

describe("category ordering", () => {
  it("keeps seed categories first in seed order, then custom categories by name", () => {
    const categories: DocumentCategory[] = [
      { key: "zeta_category", nameEn: "Zeta", nameAr: null, isActive: true },
      {
        key: "other_documents",
        nameEn: "Other Documents",
        nameAr: "وثائق أخرى",
        isActive: true,
      },
      { key: "alpha_category", nameEn: "Alpha", nameAr: null, isActive: true },
      {
        key: "identity_documents",
        nameEn: "Identity Documents",
        nameAr: "وثائق الهوية",
        isActive: true,
      },
    ];
    expect(sortDocumentCategories(categories).map((c) => c.key)).toEqual([
      "identity_documents",
      "other_documents",
      "alpha_category",
      "zeta_category",
    ]);
  });
});

describe("active document type filtering and labels", () => {
  const types: DocumentType[] = [
    ...DOCUMENT_TYPES,
    {
      key: "legacy_letter",
      nameEn: "Legacy letter",
      nameAr: null,
      categoryKey: "other_documents",
      isActive: false,
    },
  ];

  it("returns only active types and keys", () => {
    expect(activeDocumentTypes(types).map((type) => type.key)).toEqual([
      "passport",
      "personal_photograph",
      "flight_ticket",
      "hotel_reservation",
    ]);
    expect(activeDocumentTypeKeys(types)).toEqual([
      "passport",
      "personal_photograph",
      "flight_ticket",
      "hotel_reservation",
    ]);
  });

  it("labels inactive types in selectors", () => {
    expect(
      documentTypeOptionLabel({
        nameEn: "Passport",
        isActive: true,
      }),
    ).toBe("Passport");
    expect(
      documentTypeOptionLabel({
        nameEn: "Legacy letter",
        isActive: false,
      }),
    ).toBe("Legacy letter (Inactive)");
  });
});

describe("document type grouping", () => {
  const categories: DocumentCategory[] = CATEGORIES.map((category) =>
    category.key === "other_documents"
      ? { ...category, isActive: false }
      : category,
  );
  const types: DocumentType[] = [
    {
      key: "bank_statement",
      nameEn: "Bank statement",
      nameAr: null,
      categoryKey: "financial_documents",
      isActive: true,
    },
    ...DOCUMENT_TYPES,
    {
      key: "legacy_letter",
      nameEn: "Legacy letter",
      nameAr: null,
      categoryKey: "other_documents",
      isActive: false,
    },
    {
      key: "old_passport",
      nameEn: "Old passport",
      nameAr: null,
      categoryKey: "identity_documents",
      isActive: false,
    },
  ];

  it("groups active types by category in category order and hides inactive types", () => {
    const groups = groupDocumentTypesByCategory(types, categories);
    expect(groups.map((group) => group.categoryKey)).toEqual([
      "identity_documents",
      "travel_documents",
      "financial_documents",
      "accommodation_documents",
    ]);
    expect(
      groups.find((group) => group.categoryKey === "identity_documents")?.types,
    ).toEqual([types[1], types[2]]);
    expect(JSON.stringify(groups)).not.toContain("legacy_letter");
    expect(JSON.stringify(groups)).not.toContain("old_passport");
  });

  it("keeps a previously selected inactive type so an existing requirement does not lose it", () => {
    const groups = groupDocumentTypesByCategory(types, categories, {
      selectedKey: "old_passport",
    });
    const identity = groups.find(
      (group) => group.categoryKey === "identity_documents",
    );
    expect(identity?.types.map((type) => type.key)).toEqual([
      "old_passport",
      "passport",
      "personal_photograph",
    ]);
    expect(JSON.stringify(groups)).not.toContain("legacy_letter");
  });

  it("includes every type when explicitly requested for management lists", () => {
    const groups = groupDocumentTypesByCategory(types, categories, {
      includeInactive: true,
    });
    expect(
      groups.find((group) => group.categoryKey === "other_documents")?.types.map(
        (type) => type.key,
      ),
    ).toEqual(["legacy_letter"]);
    expect(groups.find((group) => group.categoryKey === "other_documents")?.categoryIsActive).toBe(false);
  });

  it("synthesizes an uncategorized group for an unknown selected key", () => {
    const groups = groupDocumentTypesByCategory(types, categories, {
      selectedKey: "removed_type",
    });
    const uncategorized = groups.find((group) => group.categoryKey === "");
    expect(uncategorized?.categoryNameEn).toBe("Uncategorized");
    expect(uncategorized?.types.map((type) => type.key)).toEqual([
      "removed_type",
    ]);
  });
});

describe("requirement document type activity validation", () => {
  const types = [
    { key: "passport", isActive: true },
    { key: "legacy_letter", isActive: false },
  ];

  it("rejects a requirement selecting an inactive document type", () => {
    const result = validateRequirementDocumentTypeActivity(
      [
        { category: "traveler_information", documentTypeKey: "legacy_letter" },
        { category: "document", documentTypeKey: "passport" },
        { category: "document", documentTypeKey: "legacy_letter" },
      ],
      types,
    );
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual([
      {
        index: 2,
        field: "documentTypeKey",
        message:
          "Inactive document types cannot be selected for service requirements.",
      },
    ]);
  });

  it("keeps existing inactive requirements when not validating, and ignores unknown keys", () => {
    const unchanged = [
      { category: "document", documentTypeKey: "legacy_letter" },
    ];
    expect(unchanged[0]?.documentTypeKey).toBe("legacy_letter");
    expect(
      validateRequirementDocumentTypeActivity(
        [
          { category: "document", documentTypeKey: "unknown_type" },
          { category: "document", documentTypeKey: null },
        ],
        types,
      ).ok,
    ).toBe(true);
    expect(
      validateRequirementDocumentTypeActivity(
        [{ category: "document", documentTypeKey: "passport" }],
        types,
      ).ok,
    ).toBe(true);
  });
});
