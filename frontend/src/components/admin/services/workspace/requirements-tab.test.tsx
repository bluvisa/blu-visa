import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { RequirementsTab } from "./requirements-tab";
import type {
  DocumentCategoryOption,
  DocumentTypeOption,
  ServiceRequirementInput,
} from "@/lib/services/types";

const CATEGORIES: DocumentCategoryOption[] = [
  {
    key: "identity_documents",
    nameEn: "Identity Documents",
    nameAr: "وثائق الهوية",
    isActive: true,
  },
  {
    key: "travel_documents",
    nameEn: "Travel Documents",
    nameAr: "وثائق السفر",
    isActive: true,
  },
  {
    key: "other_documents",
    nameEn: "Other Documents",
    nameAr: "وثائق أخرى",
    isActive: false,
  },
];

const DOCUMENT_TYPES: DocumentTypeOption[] = [
  {
    key: "passport",
    nameEn: "Passport",
    nameAr: "جواز سفر",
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
    key: "legacy_photo",
    nameEn: "Legacy photo",
    nameAr: null,
    categoryKey: "identity_documents",
    isActive: false,
  },
  {
    key: "hidden_inactive",
    nameEn: "Hidden inactive",
    nameAr: null,
    categoryKey: "travel_documents",
    isActive: false,
  },
  {
    key: "letter_type",
    nameEn: "Letter type",
    nameAr: null,
    categoryKey: "other_documents",
    isActive: true,
  },
];

const TRAVELER_REQUIREMENT: ServiceRequirementInput = {
  key: "arrival_date",
  category: "traveler_information",
  nameEn: "Arrival date",
  nameAr: "",
  fieldType: "date",
  documentTypeKey: null,
  sharingScope: "service_specific",
  allowedFormats: [],
  maxFileSizeMb: null,
  maxFileCount: null,
  displayOrder: 0,
  conditions: [],
  options: [],
};

const PASSPORT_REQUIREMENT: ServiceRequirementInput = {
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
  displayOrder: 1,
  conditions: [],
  options: [],
};

const LEGACY_REQUIREMENT: ServiceRequirementInput = {
  key: "legacy_photo_copy",
  category: "document",
  nameEn: "Legacy photo copy",
  nameAr: "",
  fieldType: null,
  documentTypeKey: "legacy_photo",
  sharingScope: "service_specific",
  allowedFormats: ["pdf"],
  maxFileSizeMb: 10,
  maxFileCount: 1,
  displayOrder: 2,
  conditions: [],
  options: [],
};

function renderTab(
  options: {
    documentTypes?: readonly DocumentTypeOption[];
    documentCategories?: readonly DocumentCategoryOption[];
    requirements?: readonly ServiceRequirementInput[];
    errors?: Record<string, string>;
  } = {},
): string {
  return renderToStaticMarkup(
    <RequirementsTab
      requirements={
        options.requirements ?? [
          TRAVELER_REQUIREMENT,
          PASSPORT_REQUIREMENT,
          LEGACY_REQUIREMENT,
        ]
      }
      errors={options.errors ?? {}}
      documentTypes={options.documentTypes ?? DOCUMENT_TYPES}
      documentCategories={options.documentCategories ?? CATEGORIES}
      appliedVersionNumber={null}
      draftDiffers={false}
      onChange={() => undefined}
      onCreateDocumentType={async () => ({
        ok: true,
        message: "Document type added.",
      })}
    />,
  );
}

function countOccurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

describe("RequirementsTab document library integration", () => {
  it("groups active document types by category in requirement selects", () => {
    const html = renderTab();
    expect(html).toContain('<optgroup label="Identity Documents">');
    expect(html).toContain('<optgroup label="Travel Documents">');
    expect(html).toContain('<optgroup label="Other Documents">');
    // Each active document requirement select includes active types.
    expect(countOccurrences(html, 'value="passport"')).toBe(2);
    expect(countOccurrences(html, 'value="flight_ticket"')).toBe(2);
    expect(countOccurrences(html, 'value="letter_type"')).toBe(2);
  });

  it("does not offer unselected inactive document types for selection", () => {
    const html = renderTab();
    expect(html).not.toContain('value="hidden_inactive"');
  });

  it("preserves an existing requirement referencing an inactive document type and labels it", () => {
    const html = renderTab();
    // The inactive selection remains in the editor's select, marked Inactive.
    expect(countOccurrences(html, 'value="legacy_photo"')).toBe(1);
    expect(html).toContain("Legacy photo (Inactive)");
    expect(html).toContain('data-inactive-document-type="legacy_photo"');
    expect(html).toContain(
      "Inactive document type — kept from an existing requirement.",
    );
    // The requirement record itself is not removed.
    expect(html).toContain("Legacy photo copy");
    expect(html).toContain('value="legacy_photo_copy"');
  });

  it("shows the document types list grouped by category with inactive labels", () => {
    const html = renderTab();
    expect(html).toContain('data-document-type-group="identity_documents"');
    expect(html).toContain('data-document-type-group="travel_documents"');
    expect(html).toContain('data-document-type-group="other_documents"');
    expect(html).toContain('data-document-type-chip="legacy_photo"');
    expect(html).toContain('data-document-type-active="false"');
    expect(html).toContain("Legacy photo (Inactive)");
    expect(html).toContain("Other Documents (Inactive category)");
    expect(html).toContain('href="/document-library"');
  });

  it("offers only active categories when adding a document type inline", () => {
    const html = renderTab();
    expect(html).toContain('id="new-doc-type-category"');
    expect(html).toContain('value="identity_documents"');
    expect(html).toContain('value="travel_documents"');
    expect(html).not.toContain('value="other_documents"');
  });

  it("disables inline document type creation when no active category exists", () => {
    const inactiveOnly = CATEGORIES.map((category) => ({
      ...category,
      isActive: false,
    }));
    const html = renderTab({ documentCategories: inactiveOnly });
    expect(html).toContain("No active document categories are available.");
    expect(html).toContain('disabled=""');
  });

  it("renders document type field validation errors", () => {
    const html = renderTab({
      errors: {
        "requirements.2.documentTypeKey":
          "Inactive document types cannot be selected for service requirements.",
      },
    });
    expect(html).toContain(
      "Inactive document types cannot be selected for service requirements.",
    );
    expect(html).toContain('aria-invalid="true"');
  });
});
