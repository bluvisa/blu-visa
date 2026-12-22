// Pure rules for the central document library introduced by Migration 013.
// Client-safe: no I/O and no server imports.

export type DocumentCategory = {
  key: string;
  nameEn: string;
  nameAr: string | null;
  isActive: boolean;
};

export type DocumentType = {
  key: string;
  nameEn: string;
  nameAr: string | null;
  categoryKey: string;
  isActive: boolean;
  descriptionEn?: string | null;
  descriptionAr?: string | null;
  icon?: string | null;
};

export const DOCUMENT_LIBRARY_SEED_CATEGORIES: readonly DocumentCategory[] = [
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
    key: "financial_documents",
    nameEn: "Financial Documents",
    nameAr: "الوثائق المالية",
    isActive: true,
  },
  {
    key: "accommodation_documents",
    nameEn: "Accommodation Documents",
    nameAr: "وثائق الإقامة",
    isActive: true,
  },
  {
    key: "employment_documents",
    nameEn: "Employment Documents",
    nameAr: "وثائق العمل",
    isActive: true,
  },
  {
    key: "other_documents",
    nameEn: "Other Documents",
    nameAr: "وثائق أخرى",
    isActive: true,
  },
];

export const DOCUMENT_KEY_PATTERN = /^[a-z][a-z0-9_]*$/;

// Persisted icon identifiers offered by the management UI. The database stores
// the selected identifier in requirement_document_types.icon (varchar 100).
export const DOCUMENT_ICON_OPTIONS: readonly {
  value: string;
  label: string;
}[] = [
  { value: "IdCard", label: "Identity card" },
  { value: "Camera", label: "Photograph" },
  { value: "Plane", label: "Travel" },
  { value: "Building2", label: "Accommodation" },
  { value: "Banknote", label: "Financial" },
  { value: "Briefcase", label: "Employment" },
  { value: "FileText", label: "Document" },
  { value: "Home", label: "Home" },
  { value: "CreditCard", label: "Card" },
  { value: "Users", label: "People" },
  { value: "HeartPulse", label: "Health" },
  { value: "GraduationCap", label: "Education" },
  { value: "Car", label: "Vehicle" },
  { value: "Globe", label: "Country" },
  { value: "FileCheck", label: "Verified document" },
  { value: "Stamp", label: "Stamp" },
];

export type DocumentLibraryValidationResult = {
  ok: boolean;
  errors: string[];
};

export type DocumentFieldError = {
  field: string;
  message: string;
};

export type DocumentInputValidation = {
  ok: boolean;
  errors: DocumentFieldError[];
  fieldErrors: Record<string, string>;
};

function result(errors: string[]): DocumentLibraryValidationResult {
  return { ok: errors.length === 0, errors };
}

function inputResult(errors: DocumentFieldError[]): DocumentInputValidation {
  const fieldErrors: Record<string, string> = {};
  for (const error of errors) {
    if (!(error.field in fieldErrors)) fieldErrors[error.field] = error.message;
  }
  return { ok: errors.length === 0, errors, fieldErrors };
}

// Existing seed order is preserved; administrator-created categories follow in
// deterministic name order. The schema has no sort_order column, and the
// management RPCs do not expose ordering changes.
const SEED_CATEGORY_ORDER = DOCUMENT_LIBRARY_SEED_CATEGORIES.map(
  (category) => category.key,
);

export function sortDocumentCategories<T extends DocumentCategory>(
  categories: readonly T[],
): T[] {
  return [...categories].sort((left, right) => {
    const leftIndex = SEED_CATEGORY_ORDER.indexOf(left.key);
    const rightIndex = SEED_CATEGORY_ORDER.indexOf(right.key);
    if (leftIndex !== -1 && rightIndex !== -1) return leftIndex - rightIndex;
    if (leftIndex !== -1) return -1;
    if (rightIndex !== -1) return 1;
    return (
      left.nameEn.localeCompare(right.nameEn) ||
      left.key.localeCompare(right.key)
    );
  });
}

export function activeDocumentTypes<T extends DocumentType>(
  documentTypes: readonly T[],
): T[] {
  return documentTypes.filter((type) => type.isActive);
}

export function activeDocumentTypeKeys(
  documentTypes: readonly Pick<DocumentType, "key" | "isActive">[],
): string[] {
  return documentTypes
    .filter((type) => type.isActive)
    .map((type) => type.key);
}

export function documentTypeOptionLabel(
  type: Pick<DocumentType, "nameEn" | "isActive">,
): string {
  return type.isActive ? type.nameEn : `${type.nameEn} (Inactive)`;
}

export type DocumentTypeGroup<T extends DocumentType = DocumentType> = {
  categoryKey: string;
  categoryNameEn: string;
  categoryNameAr: string | null;
  categoryIsActive: boolean;
  types: T[];
};

// Groups document types by category in category order. By default only active
// types are returned; a previously selected inactive type is retained so an
// existing requirement keeps its current selection with an Inactive label.
export function groupDocumentTypesByCategory<T extends DocumentType>(
  documentTypes: readonly T[],
  categories: readonly DocumentCategory[],
  options: {
    includeInactive?: boolean;
    selectedKey?: string | null;
  } = {},
): DocumentTypeGroup<T>[] {
  const includeInactive = options.includeInactive ?? false;
  const selectedKey = options.selectedKey ?? null;
  const categoryByKey = new Map(categories.map((category) => [category.key, category]));
  const sortedCategories = sortDocumentCategories(categories);

  const visibleTypes = documentTypes.filter(
    (type) => includeInactive || type.isActive || type.key === selectedKey,
  );
  const selectedExists =
    selectedKey !== null && documentTypes.some((type) => type.key === selectedKey);

  const groups = new Map<string, DocumentTypeGroup<T>>();
  const ensureGroup = (categoryKey: string): DocumentTypeGroup<T> => {
    const existing = groups.get(categoryKey);
    if (existing) return existing;
    const category = categoryByKey.get(categoryKey);
    const created: DocumentTypeGroup<T> = {
      categoryKey,
      categoryNameEn: category?.nameEn ?? "Uncategorized",
      categoryNameAr: category?.nameAr ?? null,
      categoryIsActive: category?.isActive ?? false,
      types: [],
    };
    groups.set(categoryKey, created);
    return created;
  };

  for (const type of visibleTypes) {
    ensureGroup(type.categoryKey).types.push(type);
  }

  if (selectedKey && !selectedExists) {
    ensureGroup("").types.push({
      key: selectedKey,
      nameEn: selectedKey,
      nameAr: null,
      categoryKey: "",
      isActive: false,
    } as unknown as T);
  }

  const sortedGroups = [...groups.values()].sort((left, right) => {
    const leftIndex = sortedCategories.findIndex(
      (category) => category.key === left.categoryKey,
    );
    const rightIndex = sortedCategories.findIndex(
      (category) => category.key === right.categoryKey,
    );
    if (leftIndex !== -1 && rightIndex !== -1) return leftIndex - rightIndex;
    if (leftIndex !== -1) return -1;
    if (rightIndex !== -1) return 1;
    return (
      left.categoryNameEn.localeCompare(right.categoryNameEn) ||
      left.categoryKey.localeCompare(right.categoryKey)
    );
  });

  for (const group of sortedGroups) {
    group.types.sort(
      (left, right) =>
        left.nameEn.localeCompare(right.nameEn) ||
        left.key.localeCompare(right.key),
    );
  }

  return sortedGroups;
}

export function validateDocumentCategoryDeactivation(
  categoryKey: string,
  documentTypes: readonly DocumentType[],
): DocumentLibraryValidationResult {
  const errors: string[] = [];
  const activeTypes = documentTypes.filter(
    (type) => type.categoryKey === categoryKey && type.isActive,
  );
  if (activeTypes.length > 0) {
    errors.push(
      "Move or deactivate the document types in this category before deactivating it.",
    );
  }
  return result(errors);
}

export function validateDocumentTypeDeactivation(
  documentTypeKey: string,
  activeServiceEffectiveDocumentTypeKeys: readonly string[],
): DocumentLibraryValidationResult {
  const errors: string[] = [];
  if (activeServiceEffectiveDocumentTypeKeys.includes(documentTypeKey)) {
    errors.push(
      "Document type cannot be deactivated while it is referenced by an active service's effective requirements.",
    );
  }
  return result(errors);
}

export function validateDocumentTypeCategory(
  categoryKey: string,
  categories: readonly DocumentCategory[],
): DocumentLibraryValidationResult {
  const errors: string[] = [];
  const category = categories.find((item) => item.key === categoryKey);
  if (!category) {
    errors.push("Select a document category.");
  } else if (!category.isActive) {
    errors.push(
      "Inactive document categories cannot be used for new document types.",
    );
  }
  return result(errors);
}

export function canPhysicallyDeleteDocumentCategory(
  categoryKey: string,
  documentTypes: readonly DocumentType[],
): DocumentLibraryValidationResult {
  void categoryKey;
  void documentTypes;
  return result(["Document categories cannot be physically deleted."]);
}

export function canPhysicallyDeleteDocumentType(
  documentTypeKey: string,
): DocumentLibraryValidationResult {
  void documentTypeKey;
  return result(["Document types cannot be physically deleted."]);
}

export type DocumentCategoryInput = {
  key?: string;
  nameEn: string;
  nameAr?: string | null;
};

export function validateDocumentCategoryInputDetailed(
  input: DocumentCategoryInput,
  options: { requireKey?: boolean } = {},
): DocumentInputValidation {
  const requireKey = options.requireKey ?? true;
  const errors: DocumentFieldError[] = [];
  const key = (input.key ?? "").trim();
  if (
    requireKey &&
    (!DOCUMENT_KEY_PATTERN.test(key) || key.length > 60)
  ) {
    errors.push({
      field: "key",
      message:
        "Category key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.",
    });
  }
  const nameEn = (input.nameEn ?? "").trim();
  if (nameEn.length === 0 || nameEn.length > 150) {
    errors.push({ field: "nameEn", message: "Enter a category name." });
  }
  const nameAr = (input.nameAr ?? "").trim();
  if (nameAr.length > 150) {
    errors.push({
      field: "nameAr",
      message: "Arabic category name is too long.",
    });
  }
  return inputResult(errors);
}

export function validateDocumentCategoryInput(
  input: DocumentCategoryInput,
  options: { requireKey?: boolean } = {},
): DocumentLibraryValidationResult {
  const detailed = validateDocumentCategoryInputDetailed(input, options);
  return result(detailed.errors.map((error) => error.message));
}

export type DocumentTypeInput = {
  key: string;
  nameEn: string;
  nameAr: string | null;
  categoryKey: string;
  descriptionEn?: string | null;
  descriptionAr?: string | null;
  icon?: string | null;
};

export function validateDocumentTypeInputDetailed(
  input: DocumentTypeInput,
  options: { requireKey?: boolean } = {},
): DocumentInputValidation {
  const requireKey = options.requireKey ?? true;
  const errors: DocumentFieldError[] = [];
  const key = (input.key ?? "").trim();
  if (requireKey && (!DOCUMENT_KEY_PATTERN.test(key) || key.length > 60)) {
    errors.push({
      field: "key",
      message:
        "Document type key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.",
    });
  }
  const nameEn = (input.nameEn ?? "").trim();
  if (nameEn.length === 0 || nameEn.length > 150) {
    errors.push({ field: "nameEn", message: "Enter a document type name." });
  }
  const nameAr = (input.nameAr ?? "").trim();
  if (nameAr.length > 150) {
    errors.push({
      field: "nameAr",
      message: "Arabic document type name is too long.",
    });
  }
  const icon = (input.icon ?? "").trim();
  if (icon.length > 100) {
    errors.push({
      field: "icon",
      message: "Icon name must be 100 characters or fewer.",
    });
  }
  const categoryKey = (input.categoryKey ?? "").trim();
  if (categoryKey.length === 0) {
    errors.push({
      field: "categoryKey",
      message: "Select a document category.",
    });
  }
  return inputResult(errors);
}

export function validateDocumentTypeInput(
  input: DocumentTypeInput,
  options: { requireKey?: boolean } = {},
): DocumentLibraryValidationResult {
  const detailed = validateDocumentTypeInputDetailed(input, options);
  return result(detailed.errors.map((error) => error.message));
}

export type RequirementDocumentTypeSelection = {
  category: string;
  documentTypeKey: string | null;
};

export type RequirementDocumentTypeError = {
  index: number;
  field: "documentTypeKey";
  message: string;
};

// Inactive document types cannot be selected for new or updated requirements.
// Unknown keys are left to validateRequirementDraft, which reports the
// "select a configured document type" message.
export function validateRequirementDocumentTypeActivity(
  requirements: readonly RequirementDocumentTypeSelection[],
  documentTypes: readonly Pick<DocumentType, "key" | "isActive">[],
): { ok: boolean; errors: RequirementDocumentTypeError[] } {
  const typesByKey = new Map(
    documentTypes.map((type) => [type.key, type.isActive]),
  );
  const errors: RequirementDocumentTypeError[] = [];
  requirements.forEach((requirement, index) => {
    if (requirement.category !== "document") return;
    const documentTypeKey = requirement.documentTypeKey;
    if (!documentTypeKey) return;
    if (!typesByKey.has(documentTypeKey)) return;
    if (!typesByKey.get(documentTypeKey)) {
      errors.push({
        index,
        field: "documentTypeKey",
        message:
          "Inactive document types cannot be selected for service requirements.",
      });
    }
  });
  return { ok: errors.length === 0, errors };
}
