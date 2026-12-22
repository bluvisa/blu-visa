// Pure processing, travel, and age-pricing rules. Client-safe: no I/O and no
// server imports so the admin workspace and tests can share the same logic.

import {
  validateRequirementDraft,
  type ServiceRequirement,
} from "./requirement-rules";
import { MAX_USD_CENTS } from "./service-rules";

export const PROCESSING_TIME_UNITS = [
  "calendar_days",
  "business_days",
] as const;

export type ProcessingTimeUnit = (typeof PROCESSING_TIME_UNITS)[number];

export const PROCESSING_TIME_UNIT_LABELS: Record<ProcessingTimeUnit, string> = {
  calendar_days: "Calendar Days",
  business_days: "Business Days",
};

export function isProcessingTimeUnit(
  value: unknown,
): value is ProcessingTimeUnit {
  return (
    typeof value === "string" &&
    (PROCESSING_TIME_UNITS as readonly string[]).includes(value)
  );
}

export const ENTRY_TYPES = ["single", "double", "multiple"] as const;

export type EntryType = (typeof ENTRY_TYPES)[number];

export const ENTRY_TYPE_LABELS: Record<EntryType, string> = {
  single: "Single",
  double: "Double",
  multiple: "Multiple",
};

export function isEntryType(value: unknown): value is EntryType {
  return (
    typeof value === "string" &&
    (ENTRY_TYPES as readonly string[]).includes(value)
  );
}

export type AgePriceRule = {
  minAge: number;
  maxAge: number | null;
  governmentFeeUsdCents: number;
  serviceFeeUsdCents: number;
};

function isIntegerInRange(value: unknown, min: number, max: number): boolean {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
  );
}

export type AgePriceValidationResult = {
  ok: boolean;
  errors: string[];
};

// Validates a complete age price rule set: no overlaps, no gaps, starts at 0,
// ends with an unbounded maximum age, and uses inclusive boundaries.
export function validateAgePriceRules(
  rules: readonly AgePriceRule[],
): AgePriceValidationResult {
  const errors: string[] = [];
  if (!Array.isArray(rules) || rules.length === 0) {
    return { ok: false, errors: ["Add at least one age price rule."] };
  }

  const validRules: AgePriceRule[] = [];
  rules.forEach((rule, index) => {
    const label = `Rule ${index + 1}`;
    let valid = true;

    if (!isIntegerInRange(rule.minAge, 0, 150)) {
      errors.push(`${label}: minimum age must be a whole number from 0 to 150.`);
      valid = false;
    }
    if (rule.maxAge !== null) {
      if (!isIntegerInRange(rule.maxAge, 0, 150)) {
        errors.push(
          `${label}: maximum age must be a whole number from 0 to 150, or left empty for no upper limit.`,
        );
        valid = false;
      } else if (
        isIntegerInRange(rule.minAge, 0, 150) &&
        rule.maxAge < rule.minAge
      ) {
        errors.push(
          `${label}: maximum age must be greater than or equal to minimum age.`,
        );
        valid = false;
      }
    }
    if (!isIntegerInRange(rule.governmentFeeUsdCents, 0, MAX_USD_CENTS)) {
      errors.push(
        `${label}: government fee must be a valid non-negative USD amount.`,
      );
      valid = false;
    }
    if (!isIntegerInRange(rule.serviceFeeUsdCents, 0, MAX_USD_CENTS)) {
      errors.push(
        `${label}: Blu Visa service fee must be a valid non-negative USD amount.`,
      );
      valid = false;
    }

    if (valid) validRules.push(rule);
  });

  if (validRules.length !== rules.length) {
    return { ok: false, errors };
  }

  const sorted = [...rules].sort((a, b) => a.minAge - b.minAge);
  if (sorted[0].minAge !== 0) {
    errors.push("Age pricing must start at age 0.");
  }

  for (let index = 1; index < sorted.length; index += 1) {
    const previous = sorted[index - 1];
    const current = sorted[index];
    if (previous.maxAge === null) {
      errors.push(
        `Age rule starting at ${current.minAge} overlaps the previous unbounded rule.`,
      );
      continue;
    }
    if (current.minAge <= previous.maxAge) {
      errors.push(
        `Age rules overlap between ages ${current.minAge} and ${Math.min(previous.maxAge, current.maxAge ?? previous.maxAge)}.`,
      );
      continue;
    }
    if (current.minAge > previous.maxAge + 1) {
      errors.push(
        `Age rules leave a gap between ages ${previous.maxAge + 1} and ${current.minAge - 1}.`,
      );
    }
  }

  const last = sorted[sorted.length - 1];
  if (last.maxAge !== null) {
    errors.push(
      "The last age rule must have no maximum age so all ages are covered.",
    );
  }

  return { ok: errors.length === 0, errors };
}

// Resolves the applicable rule for an age in completed years. Boundaries are
// inclusive on both sides: minAge <= age <= maxAge (or no maximum).
export function resolveAgePriceRule(
  rules: readonly AgePriceRule[],
  age: number,
): AgePriceRule | null {
  if (!Number.isInteger(age) || age < 0) return null;
  return (
    rules.find(
      (rule) =>
        rule.minAge <= age && (rule.maxAge === null || age <= rule.maxAge),
    ) ?? null
  );
}

type ParsedIsoDate = { year: number; month: number; day: number };

function parseIsoDate(value: string): ParsedIsoDate | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

// Age in completed years using the date of birth and order creation date.
export function calculateCompletedAge(
  dateOfBirth: string,
  onDate: string,
): number | null {
  const dob = parseIsoDate(dateOfBirth);
  const on = parseIsoDate(onDate);
  if (!dob || !on) return null;
  if (
    dob.year > on.year ||
    (dob.year === on.year && dob.month > on.month) ||
    (dob.year === on.year && dob.month === on.month && dob.day > on.day)
  ) {
    return null;
  }
  let age = on.year - dob.year;
  if (on.month < dob.month || (on.month === dob.month && on.day < dob.day)) {
    age -= 1;
  }
  return age;
}

// The minimum combined Blu Visa service fee across all ages for a set of
// services. The combined fee is piecewise constant; the minimum occurs at one
// of the union of all rule boundaries (including age 0).
export function minimumCombinedServiceFee(
  servicesRules: readonly (readonly AgePriceRule[])[],
): number | null {
  if (servicesRules.length === 0) return null;

  const boundaries = new Set<number>([0]);
  for (const rules of servicesRules) {
    for (const rule of rules) {
      if (Number.isInteger(rule.minAge) && rule.minAge >= 0) {
        boundaries.add(rule.minAge);
      }
      if (
        rule.maxAge !== null &&
        Number.isInteger(rule.maxAge) &&
        rule.maxAge >= 0
      ) {
        // The first age after a bounded rule must also be evaluated, so a gap
        // or missing unbounded rule is detected.
        boundaries.add(rule.maxAge + 1);
      }
    }
  }

  let minimum: number | null = null;
  for (const age of Array.from(boundaries).sort((a, b) => a - b)) {
    let combined = 0;
    for (const rules of servicesRules) {
      const rule = resolveAgePriceRule(rules, age);
      if (!rule) return null;
      combined += rule.serviceFeeUsdCents;
    }
    if (minimum === null || combined < minimum) minimum = combined;
  }
  return minimum;
}

// Package service fee must never exceed the combined standalone service fees
// applicable to any age.
export function isPackageFeeCompatible(
  packageServiceFeeUsdCents: number,
  servicesRules: readonly (readonly AgePriceRule[])[],
): boolean {
  if (!Number.isInteger(packageServiceFeeUsdCents) || packageServiceFeeUsdCents < 0) {
    return false;
  }
  const minimum = minimumCombinedServiceFee(servicesRules);
  if (minimum === null) return false;
  return packageServiceFeeUsdCents <= minimum;
}

export type ProcessingTimeInput = {
  minDays: number | null;
  maxDays: number | null;
  unit: string | null;
};

export type ProcessingTimeErrors = {
  minDays?: string;
  maxDays?: string;
  unit?: string;
};

export function validateProcessingTime(
  input: ProcessingTimeInput,
): { ok: boolean; errors: ProcessingTimeErrors } {
  const errors: ProcessingTimeErrors = {};

  if (input.minDays === null || input.minDays === undefined) {
    errors.minDays = "Enter a minimum processing time.";
  } else if (!Number.isInteger(input.minDays) || input.minDays <= 0) {
    errors.minDays = "Minimum processing time must be greater than zero.";
  }

  if (input.maxDays === null || input.maxDays === undefined) {
    errors.maxDays = "Enter a maximum processing time.";
  } else if (!Number.isInteger(input.maxDays) || input.maxDays <= 0) {
    errors.maxDays = "Maximum processing time must be greater than zero.";
  } else if (
    Number.isInteger(input.minDays) &&
    input.minDays !== null &&
    input.minDays > 0 &&
    input.maxDays < input.minDays
  ) {
    errors.maxDays =
      "Maximum processing time must be greater than or equal to the minimum.";
  }

  if (!input.unit) {
    errors.unit = "Select a processing time unit.";
  } else if (!isProcessingTimeUnit(input.unit)) {
    errors.unit = "Select a valid processing time unit.";
  }

  return { ok: Object.keys(errors).length === 0, errors };
}

export type VisaTravelFieldsInput = {
  visaValidityDays: number | null;
  permittedStayDays: number | null;
  entryType: string | null;
};

export type VisaTravelFieldErrors = {
  visaValidityDays?: string;
  permittedStayDays?: string;
  entryType?: string;
};

export function validateVisaTravelFields(
  serviceType: "visa" | "digital_arrival_card",
  input: VisaTravelFieldsInput,
): { ok: boolean; errors: VisaTravelFieldErrors } {
  const errors: VisaTravelFieldErrors = {};

  if (serviceType === "digital_arrival_card") {
    if (
      input.visaValidityDays !== null ||
      input.permittedStayDays !== null ||
      input.entryType !== null
    ) {
      errors.visaValidityDays =
        "Visa-specific travel fields are not allowed for Digital Arrival Card services.";
    }
    return { ok: Object.keys(errors).length === 0, errors };
  }

  if (
    input.visaValidityDays === null ||
    !Number.isInteger(input.visaValidityDays) ||
    input.visaValidityDays <= 0
  ) {
    errors.visaValidityDays =
      "Enter visa validity in days as a whole number greater than zero.";
  }
  if (
    input.permittedStayDays === null ||
    !Number.isInteger(input.permittedStayDays) ||
    input.permittedStayDays <= 0
  ) {
    errors.permittedStayDays =
      "Enter permitted stay in days as a whole number greater than zero.";
  }
  if (!isEntryType(input.entryType)) {
    errors.entryType = "Select an entry type.";
  }

  return { ok: Object.keys(errors).length === 0, errors };
}

export type ServiceWorkspaceTab =
  | "general"
  | "processing"
  | "entry"
  | "combinations"
  | "pricing"
  | "requirements"
  | "review";

// Digital Arrival Card (and the legacy workspace layout) tabs.
export const SERVICE_WORKSPACE_TABS: readonly {
  id: ServiceWorkspaceTab;
  label: string;
}[] = [
  { id: "general", label: "General" },
  { id: "processing", label: "Processing & Travel" },
  { id: "pricing", label: "Pricing" },
  { id: "requirements", label: "Requirements" },
  { id: "review", label: "Review" },
];

// Visa services use the normalized Migration 013 configuration model: options,
// entry types, valid combinations, and per-combination age pricing.
export const VISA_WORKSPACE_TABS: readonly {
  id: ServiceWorkspaceTab;
  label: string;
}[] = [
  { id: "general", label: "General" },
  { id: "processing", label: "Processing" },
  { id: "entry", label: "Entry & Travel" },
  { id: "combinations", label: "Combinations" },
  { id: "pricing", label: "Pricing" },
  { id: "requirements", label: "Requirements" },
  { id: "review", label: "Review" },
];

export type ServiceValidationIssue = {
  tab: ServiceWorkspaceTab;
  field?: string;
  message: string;
};

export type ServiceConfigForActivation = {
  serviceType: "visa" | "digital_arrival_card";
  titleEn: string;
  processing: ProcessingTimeInput;
  visaTravel: VisaTravelFieldsInput;
  priceRules: readonly AgePriceRule[];
  requirements: readonly ServiceRequirement[];
  hasAppliedRequirementVersion: boolean;
};

// Complete configuration validation used by Review and activation. Each issue
// carries the tab that must be fixed.
export function validateServiceForActivation(
  config: ServiceConfigForActivation,
): ServiceValidationIssue[] {
  const issues: ServiceValidationIssue[] = [];

  if (!config.titleEn || config.titleEn.trim().length === 0) {
    issues.push({
      tab: "general",
      field: "titleEn",
      message: "Enter a service title.",
    });
  }

  const processing = validateProcessingTime(config.processing);
  if (processing.errors.minDays) {
    issues.push({
      tab: "processing",
      field: "processingTimeMinDays",
      message: processing.errors.minDays,
    });
  }
  if (processing.errors.maxDays) {
    issues.push({
      tab: "processing",
      field: "processingTimeMaxDays",
      message: processing.errors.maxDays,
    });
  }
  if (processing.errors.unit) {
    issues.push({
      tab: "processing",
      field: "processingTimeUnit",
      message: processing.errors.unit,
    });
  }

  const visaTravel = validateVisaTravelFields(
    config.serviceType,
    config.visaTravel,
  );
  if (visaTravel.errors.visaValidityDays) {
    issues.push({
      tab: "processing",
      field: "visaValidityDays",
      message: visaTravel.errors.visaValidityDays,
    });
  }
  if (visaTravel.errors.permittedStayDays) {
    issues.push({
      tab: "processing",
      field: "permittedStayDays",
      message: visaTravel.errors.permittedStayDays,
    });
  }
  if (visaTravel.errors.entryType) {
    issues.push({
      tab: "processing",
      field: "entryType",
      message: visaTravel.errors.entryType,
    });
  }

  const pricing = validateAgePriceRules(config.priceRules);
  for (const message of pricing.errors) {
    issues.push({ tab: "pricing", field: "priceRules", message });
  }

  if (!config.hasAppliedRequirementVersion) {
    issues.push({
      tab: "requirements",
      message: "Apply a requirement version before activating this service.",
    });
  }
  if (config.requirements.length === 0) {
    issues.push({
      tab: "requirements",
      message: "Add at least one requirement.",
    });
  } else {
    const requirements = validateRequirementDraft(config.requirements);
    for (const error of requirements.errors) {
      issues.push({
        tab: "requirements",
        field: "requirements",
        message: error.message,
      });
    }
  }

  return issues;
}
