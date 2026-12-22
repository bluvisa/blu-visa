// Pure requirement rules. Client-safe: used by the admin workspace, the server
// validation layer, and tests.

export const REQUIREMENT_CATEGORIES = [
  "traveler_information",
  "document",
] as const;

export type RequirementCategory = (typeof REQUIREMENT_CATEGORIES)[number];

export const REQUIREMENT_CATEGORY_LABELS: Record<RequirementCategory, string> = {
  traveler_information: "Traveler Information",
  document: "Required Document",
};

export const TRAVELER_FIELD_TYPES = [
  "text",
  "number",
  "date",
  "phone",
  "email",
  "country",
  "address",
  "single_select",
  "multi_select",
] as const;

export type TravelerFieldType = (typeof TRAVELER_FIELD_TYPES)[number];

export const TRAVELER_FIELD_TYPE_LABELS: Record<TravelerFieldType, string> = {
  text: "Text",
  number: "Number",
  date: "Date",
  phone: "Phone",
  email: "Email",
  country: "Country",
  address: "Address",
  single_select: "Single Select",
  multi_select: "Multi Select",
};

export function isTravelerFieldType(
  value: unknown,
): value is TravelerFieldType {
  return (
    typeof value === "string" &&
    (TRAVELER_FIELD_TYPES as readonly string[]).includes(value)
  );
}

export const SHARING_SCOPES = ["shared", "service_specific"] as const;

export type SharingScope = (typeof SHARING_SCOPES)[number];

export const SHARING_SCOPE_LABELS: Record<SharingScope, string> = {
  shared: "Shared across services in the same order",
  service_specific: "Service-specific",
};

export const GENDERS = ["male", "female"] as const;

export type Gender = (typeof GENDERS)[number];

export const GENDER_LABELS: Record<Gender, string> = {
  male: "Male",
  female: "Female",
};

export const DEFAULT_DOCUMENT_FORMATS = ["pdf", "jpg", "jpeg", "png"] as const;
export const DEFAULT_MAX_FILE_SIZE_MB = 10;

export type RequirementCondition =
  | { type: "gender"; gender: Gender }
  | { type: "min_age"; age: number }
  | { type: "max_age"; age: number };

export type RequirementOption = {
  key: string;
  labelEn: string;
  labelAr: string | null;
  displayOrder?: number;
};

export type ServiceRequirement = {
  key: string;
  category: RequirementCategory;
  nameEn: string;
  nameAr: string | null;
  fieldType: TravelerFieldType | null;
  documentTypeKey: string | null;
  sharingScope: SharingScope;
  allowedFormats: string[];
  maxFileSizeMb: number | null;
  maxFileCount: number | null;
  displayOrder: number;
  conditions: RequirementCondition[];
  options: RequirementOption[];
};

export type RequirementValidationError = {
  index?: number;
  key?: string;
  field?: string;
  message: string;
};

export type RequirementValidationResult = {
  ok: boolean;
  errors: RequirementValidationError[];
};

const KEY_PATTERN = /^[a-z][a-z0-9_]*$/;
const FORMAT_PATTERN = /^[a-z0-9]{1,10}$/;

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function isBlank(value: string | null | undefined): boolean {
  return !value || value.trim().length === 0;
}

export function validateRequirementDraft(
  requirements: readonly ServiceRequirement[],
  documentTypeKeys?: readonly string[],
): RequirementValidationResult {
  const errors: RequirementValidationError[] = [];
  const seenKeys = new Set<string>();

  requirements.forEach((requirement, index) => {
    const add = (field: string, message: string) => {
      errors.push({ index, key: requirement.key, field, message });
    };

    if (
      typeof requirement.key !== "string" ||
      requirement.key.length > 100 ||
      !KEY_PATTERN.test(requirement.key)
    ) {
      add(
        "key",
        "Requirement key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.",
      );
    } else if (seenKeys.has(requirement.key)) {
      add("key", `Duplicate requirement key "${requirement.key}".`);
    } else {
      seenKeys.add(requirement.key);
    }

    if (isBlank(requirement.nameEn)) {
      add("nameEn", "Enter a requirement name.");
    } else if (requirement.nameEn.length > 150) {
      add("nameEn", "Requirement name must be 150 characters or fewer.");
    }
    if (requirement.nameAr && requirement.nameAr.length > 150) {
      add("nameAr", "Arabic name must be 150 characters or fewer.");
    }

    if (
      !(REQUIREMENT_CATEGORIES as readonly string[]).includes(
        requirement.category,
      )
    ) {
      add("category", "Select a valid requirement category.");
    }
    if (
      !(SHARING_SCOPES as readonly string[]).includes(requirement.sharingScope)
    ) {
      add("sharingScope", "Select whether the requirement is shared or service-specific.");
    }

    // Conditions: gender, minimum age, maximum age, combined with AND.
    const conditionTypes = new Set<string>();
    let minAge: number | null = null;
    let maxAge: number | null = null;
    for (const condition of requirement.conditions ?? []) {
      if (conditionTypes.has(condition.type)) {
        add(
          "conditions",
          "Each condition type (gender, minimum age, maximum age) can be used only once.",
        );
        continue;
      }
      conditionTypes.add(condition.type);
      if (condition.type === "gender") {
        if (!(GENDERS as readonly string[]).includes(condition.gender)) {
          add("conditions", "Select Male or Female for the gender condition.");
        }
      } else if (condition.type === "min_age") {
        if (!isNonNegativeInteger(condition.age)) {
          add(
            "conditions",
            "Minimum age must be a whole number of zero or more.",
          );
        } else {
          minAge = condition.age;
        }
      } else if (condition.type === "max_age") {
        if (!isNonNegativeInteger(condition.age)) {
          add(
            "conditions",
            "Maximum age must be a whole number of zero or more.",
          );
        } else {
          maxAge = condition.age;
        }
      } else {
        add("conditions", "Unsupported requirement condition.");
      }
    }
    if (minAge !== null && maxAge !== null && minAge > maxAge) {
      add(
        "conditions",
        "Maximum age must be greater than or equal to the minimum age.",
      );
    }

    const options = requirement.options ?? [];
    const hasOptions = options.length > 0;
    if (requirement.category === "traveler_information") {
      if (!isTravelerFieldType(requirement.fieldType)) {
        add("fieldType", "Select a valid traveler information field type.");
      }
      if (requirement.documentTypeKey !== null) {
        add("documentTypeKey", "Document type applies only to document requirements.");
      }
      if (
        (requirement.allowedFormats?.length ?? 0) > 0 ||
        requirement.maxFileSizeMb !== null ||
        requirement.maxFileCount !== null
      ) {
        add(
          "allowedFormats",
          "File settings apply only to document requirements.",
        );
      }

      const isSelect =
        requirement.fieldType === "single_select" ||
        requirement.fieldType === "multi_select";
      if (isSelect && !hasOptions) {
        add("options", "Add at least one option for a select field.");
      }
      if (!isSelect && hasOptions) {
        add("options", "Options are supported only for select fields.");
      }
    } else if (requirement.category === "document") {
      if (requirement.fieldType !== null) {
        add("fieldType", "Traveler field type applies only to traveler information.");
      }
      const documentTypeKey = requirement.documentTypeKey;
      if (isBlank(documentTypeKey)) {
        add("documentTypeKey", "Select a document type.");
      } else if (
        documentTypeKeys &&
        documentTypeKey !== null &&
        !documentTypeKeys.includes(documentTypeKey)
      ) {
        add("documentTypeKey", "Select a configured document type.");
      }

      const formats = requirement.allowedFormats ?? [];
      if (formats.length === 0) {
        add("allowedFormats", "Select at least one allowed file format.");
      } else {
        for (const format of formats) {
          if (typeof format !== "string" || !FORMAT_PATTERN.test(format)) {
            add(
              "allowedFormats",
              "Allowed file formats must be short lowercase file extensions such as pdf or jpg.",
            );
            break;
          }
        }
      }
      if (
        requirement.maxFileSizeMb === null ||
        !isPositiveInteger(requirement.maxFileSizeMb) ||
        requirement.maxFileSizeMb > 100
      ) {
        add(
          "maxFileSizeMb",
          "Enter a maximum file size in MB from 1 to 100.",
        );
      }
      if (
        requirement.maxFileCount === null ||
        !isPositiveInteger(requirement.maxFileCount)
      ) {
        add("maxFileCount", "Enter a maximum file count of one or more.");
      }
      if (hasOptions) {
        add("options", "Options are supported only for select fields.");
      }
    }

    if (hasOptions) {
      const optionKeys = new Set<string>();
      options.forEach((option, optionIndex) => {
        if (
          typeof option.key !== "string" ||
          option.key.length > 100 ||
          !KEY_PATTERN.test(option.key)
        ) {
          add(
            "options",
            `Option ${optionIndex + 1}: key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.`,
          );
        } else if (optionKeys.has(option.key)) {
          add("options", `Duplicate option key "${option.key}".`);
        } else {
          optionKeys.add(option.key);
        }
        if (isBlank(option.labelEn)) {
          add("options", `Option ${optionIndex + 1}: enter a label.`);
        }
      });
    }
  });

  return { ok: errors.length === 0, errors };
}

export function validateRequirementsForApply(
  requirements: readonly ServiceRequirement[],
  documentTypeKeys?: readonly string[],
): RequirementValidationResult {
  if (requirements.length === 0) {
    return {
      ok: false,
      errors: [{ message: "Add at least one requirement before applying." }],
    };
  }
  return validateRequirementDraft(requirements, documentTypeKeys);
}

// Conditions are combined with AND. Age is in completed years.
export function requirementAppliesToTraveler(
  requirement: ServiceRequirement,
  age: number,
  gender: Gender,
): boolean {
  for (const condition of requirement.conditions ?? []) {
    if (condition.type === "gender" && condition.gender !== gender) {
      return false;
    }
    if (condition.type === "min_age" && age < condition.age) {
      return false;
    }
    if (condition.type === "max_age" && age > condition.age) {
      return false;
    }
  }
  return true;
}

export function resolveApplicableRequirements(
  requirements: readonly ServiceRequirement[],
  age: number,
  gender: Gender,
): ServiceRequirement[] {
  return requirements.filter((requirement) =>
    requirementAppliesToTraveler(requirement, age, gender),
  );
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase();
}

function canonicalRequirement(requirement: ServiceRequirement) {
  const conditions = [...(requirement.conditions ?? [])]
    .map((condition) =>
      condition.type === "gender"
        ? { type: "gender", gender: condition.gender }
        : { type: condition.type, age: condition.age },
    )
    .sort((left, right) => left.type.localeCompare(right.type));
  const options = [...(requirement.options ?? [])]
    .map((option) => ({
      key: option.key,
      labelEn: option.labelEn,
      labelAr: option.labelAr ?? null,
      displayOrder: option.displayOrder ?? 0,
    }))
    .sort((left, right) => left.key.localeCompare(right.key));
  return {
    key: requirement.key,
    category: requirement.category,
    nameEn: requirement.nameEn,
    nameAr: requirement.nameAr ?? null,
    fieldType: requirement.fieldType ?? null,
    documentTypeKey: requirement.documentTypeKey ?? null,
    sharingScope: requirement.sharingScope,
    allowedFormats: [...(requirement.allowedFormats ?? [])].sort(),
    maxFileSizeMb: requirement.maxFileSizeMb ?? null,
    maxFileCount: requirement.maxFileCount ?? null,
    displayOrder: requirement.displayOrder ?? 0,
    conditions,
    options,
  };
}

// Canonical comparison used to detect whether the working copy differs from
// the currently applied requirement version.
export function requirementSnapshotsEqual(
  left: readonly ServiceRequirement[],
  right: readonly ServiceRequirement[],
): boolean {
  const leftCanonical = [...left]
    .map(canonicalRequirement)
    .sort((a, b) => a.key.localeCompare(b.key));
  const rightCanonical = [...right]
    .map(canonicalRequirement)
    .sort((a, b) => a.key.localeCompare(b.key));
  return JSON.stringify(leftCanonical) === JSON.stringify(rightCanonical);
}

// Shared documents may be reused only within the same order and traveler, and
// only when the document type, meaning, and file constraints are compatible.
// Order scoping is enforced by the order workflow; this function covers the
// configuration compatibility check.
export function canReuseSharedDocument(
  source: ServiceRequirement,
  target: ServiceRequirement,
): boolean {
  if (source.category !== "document" || target.category !== "document") {
    return false;
  }
  if (source.sharingScope !== "shared" || target.sharingScope !== "shared") {
    return false;
  }
  if (source.key !== target.key) return false;
  if (source.documentTypeKey !== target.documentTypeKey) return false;
  if (normalizeText(source.nameEn) !== normalizeText(target.nameEn)) {
    return false;
  }
  if (source.maxFileSizeMb !== target.maxFileSizeMb) return false;
  if (source.maxFileCount !== target.maxFileCount) return false;
  const sourceFormats = [...source.allowedFormats].sort();
  const targetFormats = [...target.allowedFormats].sort();
  if (sourceFormats.length !== targetFormats.length) return false;
  return sourceFormats.every((format, index) => format === targetFormats[index]);
}
