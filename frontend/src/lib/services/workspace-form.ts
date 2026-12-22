// Client-safe helpers that convert server service data into editable form
// values and back. No I/O and no server imports.

import {
  validateAgePriceRules,
  type AgePriceRule,
} from "./pricing-rules";
import {
  DEFAULT_DOCUMENT_FORMATS,
  DEFAULT_MAX_FILE_SIZE_MB,
  REQUIREMENT_CATEGORIES,
  type ServiceRequirement,
} from "./requirement-rules";
import { centsToUsdInput, parseUsdToCents } from "./service-rules";
import type {
  ServiceConfigValues,
  ServiceGeneralInput,
  ServicePriceRuleInput,
  ServiceProcessingInput,
  ServiceRequirementInput,
} from "./types";

export function configToGeneralInput(
  config: ServiceConfigValues,
): ServiceGeneralInput {
  return {
    titleEn: config.titleEn,
    titleAr: config.titleAr ?? "",
    descriptionEn: config.descriptionEn ?? "",
    descriptionAr: config.descriptionAr ?? "",
  };
}

export function configToProcessingInput(
  config: ServiceConfigValues,
): ServiceProcessingInput {
  return {
    processingTimeMinDays:
      config.processingTimeMinDays === null
        ? ""
        : String(config.processingTimeMinDays),
    processingTimeMaxDays:
      config.processingTimeMaxDays === null
        ? ""
        : String(config.processingTimeMaxDays),
    processingTimeUnit: config.processingTimeUnit ?? "",
    visaValidityDays:
      config.visaValidityDays === null ? "" : String(config.visaValidityDays),
    permittedStayDays:
      config.permittedStayDays === null ? "" : String(config.permittedStayDays),
    entryType: config.entryType ?? "",
  };
}

export type PriceRuleFormRow = {
  rowId: string;
  minAge: string;
  maxAge: string;
  governmentFee: string;
  serviceFee: string;
};

let rowCounter = 0;

export function nextPriceRowId(): string {
  rowCounter += 1;
  return `rule-row-${rowCounter}`;
}

export function priceRulesToFormRows(
  rules: readonly AgePriceRule[],
): PriceRuleFormRow[] {
  if (rules.length === 0) {
    return [
      {
        rowId: nextPriceRowId(),
        minAge: "0",
        maxAge: "",
        governmentFee: "",
        serviceFee: "",
      },
    ];
  }
  return [...rules]
    .sort((a, b) => a.minAge - b.minAge)
    .map((rule) => ({
      rowId: nextPriceRowId(),
      minAge: String(rule.minAge),
      maxAge: rule.maxAge === null ? "" : String(rule.maxAge),
      governmentFee: centsToUsdInput(rule.governmentFeeUsdCents),
      serviceFee: centsToUsdInput(rule.serviceFeeUsdCents),
    }));
}

export type ParsedPriceRows =
  | {
      ok: true;
      rules: ServicePriceRuleInput[];
      parsed: AgePriceRule[];
    }
  | {
      ok: false;
      errors: string[];
      fieldErrors: Record<string, string>;
      parsed: AgePriceRule[];
    };

function parseWholeAge(
  raw: string,
  allowEmpty: boolean,
): { ok: true; value: number | null } | { ok: false } {
  const value = raw.trim();
  if (value === "") return allowEmpty ? { ok: true, value: null } : { ok: false };
  if (!/^\d+$/.test(value)) return { ok: false };
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 150) {
    return { ok: false };
  }
  return { ok: true, value: parsed };
}

export function parsePriceRuleRows(
  rows: readonly PriceRuleFormRow[],
  errorPrefix = "rules",
): ParsedPriceRows {
  const fieldErrors: Record<string, string> = {};
  const errors: string[] = [];
  const parsedRules: AgePriceRule[] = [];
  const inputs: ServicePriceRuleInput[] = [];

  rows.forEach((row, index) => {
    const min = parseWholeAge(row.minAge, false);
    const max = parseWholeAge(row.maxAge, true);
    if (!min.ok) {
      const message = "Enter a minimum age from 0 to 150.";
      fieldErrors[`${errorPrefix}.${index}.minAge`] = message;
      errors.push(`Rule ${index + 1}: ${message}`);
    }
    if (!max.ok) {
      const message = "Enter a maximum age from 0 to 150, or leave empty.";
      fieldErrors[`${errorPrefix}.${index}.maxAge`] = message;
      errors.push(`Rule ${index + 1}: ${message}`);
    }
    if (min.ok && max.ok && min.value !== null && max.value !== null && max.value < min.value) {
      const message =
        "Maximum age must be greater than or equal to minimum age.";
      fieldErrors[`${errorPrefix}.${index}.maxAge`] = message;
      errors.push(`Rule ${index + 1}: ${message}`);
    }
    const government = parseUsdToCents(row.governmentFee);
    if (!government.ok) {
      fieldErrors[`${errorPrefix}.${index}.governmentFee`] = government.error;
      errors.push(`Rule ${index + 1}: ${government.error}`);
    }
    const service = parseUsdToCents(row.serviceFee);
    if (!service.ok) {
      fieldErrors[`${errorPrefix}.${index}.serviceFee`] = service.error;
      errors.push(`Rule ${index + 1}: ${service.error}`);
    }

    inputs.push({
      minAge: min.ok && min.value !== null ? min.value : 0,
      maxAge: max.ok ? max.value : null,
      governmentFee: row.governmentFee,
      serviceFee: row.serviceFee,
    });

    if (min.ok && max.ok && government.ok && service.ok && min.value !== null) {
      parsedRules.push({
        minAge: min.value,
        maxAge: max.value,
        governmentFeeUsdCents: government.cents,
        serviceFeeUsdCents: service.cents,
      });
    }
  });

  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, errors, fieldErrors, parsed: parsedRules };
  }

  const validation = validateAgePriceRules(parsedRules);
  if (!validation.ok) {
    const message = validation.errors[0] ?? "Invalid age price rules.";
    return {
      ok: false,
      errors: validation.errors,
      fieldErrors: { [errorPrefix]: message },
      parsed: parsedRules,
    };
  }

  return { ok: true, rules: inputs, parsed: parsedRules };
}

export function requirementToInput(
  requirement: ServiceRequirement,
): ServiceRequirementInput {
  return {
    key: requirement.key,
    category: requirement.category,
    nameEn: requirement.nameEn,
    nameAr: requirement.nameAr ?? "",
    fieldType: requirement.fieldType,
    documentTypeKey: requirement.documentTypeKey,
    sharingScope: requirement.sharingScope,
    allowedFormats: [...requirement.allowedFormats],
    maxFileSizeMb: requirement.maxFileSizeMb,
    maxFileCount: requirement.maxFileCount,
    displayOrder: requirement.displayOrder,
    conditions: requirement.conditions.map((condition) =>
      condition.type === "gender"
        ? { type: "gender", gender: condition.gender }
        : { type: condition.type, age: condition.age },
    ),
    options: requirement.options.map((option, index) => ({
      key: option.key,
      labelEn: option.labelEn,
      labelAr: option.labelAr ?? "",
      displayOrder: option.displayOrder ?? index,
    })),
  };
}

export function requirementsToInputs(
  requirements: readonly ServiceRequirement[],
): ServiceRequirementInput[] {
  return requirements.map(requirementToInput);
}

function nextKey(prefix: string, existingKeys: readonly string[]): string {
  const used = new Set(existingKeys);
  let index = 1;
  while (used.has(`${prefix}_${index}`)) index += 1;
  return `${prefix}_${index}`;
}

export function createRequirementInput(
  category: ServiceRequirement["category"],
  existing: readonly ServiceRequirementInput[],
  documentTypeKeys: readonly string[],
): ServiceRequirementInput {
  const keys = existing.map((requirement) => requirement.key);
  const displayOrder = existing.length;
  if (category === "document") {
    return {
      key: nextKey("document", keys),
      category: "document",
      nameEn: "",
      nameAr: "",
      fieldType: null,
      documentTypeKey: documentTypeKeys[0] ?? null,
      sharingScope: "service_specific",
      allowedFormats: [...DEFAULT_DOCUMENT_FORMATS],
      maxFileSizeMb: DEFAULT_MAX_FILE_SIZE_MB,
      maxFileCount: null,
      displayOrder,
      conditions: [],
      options: [],
    };
  }
  return {
    key: nextKey("traveler_field", keys),
    category: "traveler_information",
    nameEn: "",
    nameAr: "",
    fieldType: "text",
    documentTypeKey: null,
    sharingScope: "service_specific",
    allowedFormats: [],
    maxFileSizeMb: null,
    maxFileCount: null,
    displayOrder,
    conditions: [],
    options: [],
  };
}

export function normalizeRequirementsForSave(
  requirements: readonly ServiceRequirementInput[],
): ServiceRequirementInput[] {
  return requirements.map((requirement, index) =>
    normalizeRequirementInput({
      ...requirement,
      displayOrder: index,
    }),
  );
}

export function isRequirementCategory(
  value: unknown,
): value is ServiceRequirement["category"] {
  return (
    typeof value === "string" &&
    (REQUIREMENT_CATEGORIES as readonly string[]).includes(value)
  );
}

// Ensures a requirement input carries only fields valid for its category before
// it is sent to the server or validated.
export function normalizeRequirementInput(
  requirement: ServiceRequirementInput,
): ServiceRequirementInput {
  if (requirement.category === "document") {
    return {
      ...requirement,
      fieldType: null,
      options: [],
      allowedFormats: requirement.allowedFormats
        .map((format) => format.trim().toLowerCase())
        .filter((format) => format.length > 0),
    };
  }
  return {
    ...requirement,
    documentTypeKey: null,
    allowedFormats: [],
    maxFileSizeMb: null,
    maxFileCount: null,
    options:
      requirement.fieldType === "single_select" ||
      requirement.fieldType === "multi_select"
        ? requirement.options
        : [],
  };
}
