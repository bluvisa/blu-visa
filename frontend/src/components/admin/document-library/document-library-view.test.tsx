import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/lib/services/document-library-actions", () => ({
  createDocumentCategoryAction: vi.fn(),
  updateDocumentCategoryAction: vi.fn(),
  setDocumentCategoryActiveAction: vi.fn(),
  createDocumentTypeAction: vi.fn(),
  updateDocumentTypeAction: vi.fn(),
  setDocumentTypeActiveAction: vi.fn(),
}));

import {
  CategoryForm,
  DocumentLibraryView,
  DocumentTypeForm,
} from "./document-library-view";
import type {
  DocumentCategoryRecord,
  DocumentLibraryState,
  DocumentTypeRecord,
} from "@/lib/services/types";

const NOW = "2026-12-20T09:00:00.000Z";

const CATEGORIES: DocumentCategoryRecord[] = [
  {
    key: "identity_documents",
    nameEn: "Identity Documents",
    nameAr: "وثائق الهوية",
    isActive: true,
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    key: "other_documents",
    nameEn: "Other Documents",
    nameAr: "وثائق أخرى",
    isActive: false,
    createdAt: NOW,
    updatedAt: NOW,
  },
];

const DOCUMENT_TYPES: DocumentTypeRecord[] = [
  {
    key: "passport",
    nameEn: "Passport",
    nameAr: "جواز سفر",
    categoryKey: "identity_documents",
    isActive: true,
    descriptionEn: "Bio page of the passport",
    descriptionAr: "صفحة البيانات",
    icon: "IdCard",
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    key: "legacy_letter",
    nameEn: "Legacy letter",
    nameAr: null,
    categoryKey: "other_documents",
    isActive: false,
    descriptionEn: null,
    descriptionAr: null,
    icon: "FileText",
    createdAt: NOW,
    updatedAt: NOW,
  },
];

const READY_STATE: DocumentLibraryState = {
  status: "ready",
  categories: CATEGORIES,
  documentTypes: DOCUMENT_TYPES,
};

describe("DocumentLibraryView", () => {
  it("renders categories with statuses, edit and activation controls", () => {
    const html = renderToStaticMarkup(
      <DocumentLibraryView state={READY_STATE} />,
    );
    expect(html).toContain("Document Library");
    expect(html).toContain("Document Categories");
    expect(html).toContain('data-document-category-key="identity_documents"');
    expect(html).toContain('data-document-category-active="true"');
    expect(html).toContain('data-document-category-key="other_documents"');
    expect(html).toContain('data-document-category-active="false"');
    expect(html).toContain("وثائق الهوية");
    expect(html).toContain('aria-label="Edit category Identity Documents"');
    expect(html).toContain(
      'aria-label="Deactivate category Identity Documents"',
    );
    expect(html).toContain('aria-label="Activate category Other Documents"');
    expect(html).toContain('id="new-category-key"');
    expect(html).toContain('id="new-category-name-en"');
    expect(html).toContain('id="new-category-name-ar"');
    expect(html).toContain("Add category");
  });

  it("renders document types with category, description, icon, and activation controls", () => {
    const html = renderToStaticMarkup(
      <DocumentLibraryView state={READY_STATE} />,
    );
    expect(html).toContain("Document Types");
    expect(html).toContain('data-document-type-key="passport"');
    expect(html).toContain('data-document-type-active="true"');
    expect(html).toContain('data-document-type-category="identity_documents"');
    expect(html).toContain('data-document-type-key="legacy_letter"');
    expect(html).toContain('data-document-type-active="false"');
    expect(html).toContain("Bio page of the passport");
    expect(html).toContain("Identity card");
    expect(html).toContain("Other Documents");
    expect(html).toContain("(Inactive)");
    expect(html).toContain('aria-label="Edit document type Passport"');
    expect(html).toContain(
      'aria-label="Deactivate document type Passport"',
    );
    expect(html).toContain(
      'aria-label="Activate document type Legacy letter"',
    );
  });

  it("renders create document type fields with active categories and icon options", () => {
    const html = renderToStaticMarkup(
      <DocumentLibraryView state={READY_STATE} />,
    );
    expect(html).toContain('id="new-document-type-key"');
    expect(html).toContain('id="new-document-type-category"');
    expect(html).toContain('id="new-document-type-name-en"');
    expect(html).toContain('id="new-document-type-name-ar"');
    expect(html).toContain('id="new-document-type-description-en"');
    expect(html).toContain('id="new-document-type-description-ar"');
    expect(html).toContain('id="new-document-type-icon"');
    expect(html).toContain('value="identity_documents"');
    expect(html).not.toContain('value="other_documents"');
    expect(html).toContain('<option value="IdCard">Identity card</option>');
    expect(html).toContain('<option value="Banknote">Financial</option>');
    expect(html).toContain("Add document type");
  });

  it("disables create document type submission when no active category exists", () => {
    const inactiveCategories = CATEGORIES.map((category) => ({
      ...category,
      isActive: false,
    }));
    const html = renderToStaticMarkup(
      <DocumentLibraryView
        state={{
          status: "ready",
          categories: inactiveCategories,
          documentTypes: [],
        }}
      />,
    );
    expect(html).toContain("No active document categories are available.");
    expect(html).toContain('disabled=""');
  });

  it("renders edit forms prefilled with the existing records", () => {
    const categoryHtml = renderToStaticMarkup(
      <CategoryForm
        mode="edit"
        category={CATEGORIES[0]}
        onCancel={() => undefined}
        onSuccess={() => undefined}
      />,
    );
    expect(categoryHtml).toContain('value="identity_documents"');
    expect(categoryHtml).toContain('value="Identity Documents"');
    expect(categoryHtml).toContain("Save category");
    expect(categoryHtml).toContain("Cancel");
    expect(categoryHtml).toMatch(/id="edit-category-identity_documents-key"[^>]*disabled=""/);

    const typeHtml = renderToStaticMarkup(
      <DocumentTypeForm
        mode="edit"
        documentType={DOCUMENT_TYPES[0]}
        categories={CATEGORIES}
        onCancel={() => undefined}
        onSuccess={() => undefined}
      />,
    );
    expect(typeHtml).toContain('value="passport"');
    expect(typeHtml).toContain('value="Passport"');
    expect(typeHtml).toContain("Bio page of the passport");
    expect(typeHtml).toContain("صفحة البيانات");
    expect(typeHtml).toContain("Save document type");
    expect(typeHtml).toMatch(/id="edit-document-type-passport-key"[^>]*disabled=""/);
    expect(typeHtml).toContain('value="identity_documents"');
    expect(typeHtml).not.toContain('value="other_documents"');
    expect(typeHtml).toContain("Banknote");
  });

  it("keeps the current inactive category when editing a document type", () => {
    const typeHtml = renderToStaticMarkup(
      <DocumentTypeForm
        mode="edit"
        documentType={DOCUMENT_TYPES[1]}
        categories={CATEGORIES}
        onCancel={() => undefined}
        onSuccess={() => undefined}
      />,
    );
    expect(typeHtml).toContain('value="other_documents"');
    expect(typeHtml).toContain("Other Documents (Inactive)");
    expect(typeHtml).toContain(
      "This category is inactive. The document type can keep its current",
    );
  });

  it("renders forbidden and unavailable states without management lists", () => {
    const forbidden = renderToStaticMarkup(
      <DocumentLibraryView state={{ status: "forbidden" }} />,
    );
    expect(forbidden).toContain(
      "You do not have permission to manage the document library.",
    );
    expect(forbidden).not.toContain("data-document-categories");

    const unavailable = renderToStaticMarkup(
      <DocumentLibraryView state={{ status: "unavailable" }} />,
    );
    expect(unavailable).toContain(
      "The document library is unavailable right now. Please try again later.",
    );
    expect(unavailable).not.toContain("data-document-types");
  });
});
