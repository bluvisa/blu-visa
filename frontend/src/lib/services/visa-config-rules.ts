// Pure Visa configuration rules for the route-first, normalized Visa model
// introduced by Migration 013. Client-safe: no I/O and no server imports so the
// admin workspace and tests can share the same logic.
//
// Mirrors the database rules:
//   - processing levels: standard, express, priority (per-Visa enable + duration)
//   - entry types: single, double, multiple (per-Visa enable + validity/stay)
//   - valid combinations of processing level + entry type
//   - age-based government/service fees per valid combination
//   - draft changes for active services never affect the effective config until
//     Apply Changes validates the whole candidate atomically

import {
  ENTRY_TYPES,
  type AgePriceRule,
  type EntryType,
  calculateCompletedAge,
  isEntryType,
  minimumCombinedServiceFee,
  resolveAgePriceRule,
  validateAgePriceRules,
} from "./pricing-rules";

export const VISA_PROCESSING_LEVELS = [
  "standard",
  "express",
  "priority",
] as const;

export type VisaProcessingLevel = (typeof VISA_PROCESSING_LEVELS)[number];

export const VISA_PROCESSING_DURATION_UNITS = [
  "hours",
  "calendar_days",
  "business_days",
] as const;

export type VisaProcessingDurationUnit =
  (typeof VISA_PROCESSING_DURATION_UNITS)[number];

export const VISA_PROCESSING_LEVEL_LABELS: Record<
  VisaProcessingLevel,
  string
> = {
  standard: "Standard",
  express: "Express",
  priority: "Priority",
};

export const VISA_PROCESSING_DURATION_UNIT_LABELS: Record<
  VisaProcessingDurationUnit,
  string
> = {
  hours: "Hours",
  calendar_days: "Calendar Days",
  business_days: "Business Days",
};

export function isVisaProcessingLevel(
  value: unknown,
): value is VisaProcessingLevel {
  return (
    typeof value === "string" &&
    (VISA_PROCESSING_LEVELS as readonly string[]).includes(value)
  );
}

export function isVisaProcessingDurationUnit(
  value: unknown,
): value is VisaProcessingDurationUnit {
  return (
    typeof value === "string" &&
    (VISA_PROCESSING_DURATION_UNITS as readonly string[]).includes(value)
  );
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

export type VisaProcessingOption = {
  processingLevel: VisaProcessingLevel;
  isEnabled: boolean;
  processingDuration: number | null;
  processingDurationUnit: VisaProcessingDurationUnit | null;
};

export type VisaEntryOption = {
  entryType: EntryType;
  isEnabled: boolean;
  validityDays: number | null;
  permittedStayDays: number | null;
};

export type VisaCombination = {
  processingLevel: VisaProcessingLevel;
  entryType: EntryType;
  isEnabled: boolean;
};

export type VisaPriceRuleSet = {
  processingLevel: VisaProcessingLevel;
  entryType: EntryType;
  rules: readonly AgePriceRule[];
};

export type VisaConfiguration = {
  processingOptions: readonly VisaProcessingOption[];
  entryOptions: readonly VisaEntryOption[];
  combinations: readonly VisaCombination[];
  priceRules: readonly VisaPriceRuleSet[];
};

export type VisaValidationResult = {
  ok: boolean;
  errors: string[];
};

export function combinationKey(
  processingLevel: string,
  entryType: string,
): string {
  return `${processingLevel}:${entryType}`;
}

function processingLevelOrder(level: string): number {
  const index = (VISA_PROCESSING_LEVELS as readonly string[]).indexOf(level);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

function entryTypeOrder(entryType: string): number {
  const index = (ENTRY_TYPES as readonly string[]).indexOf(entryType);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

// Per-section validators mirror the database save RPC checks so the data layer
// can reject malformed payloads before calling a Visa save RPC. Full
// configuration validation still lives in validateVisaConfiguration below.
export function validateVisaProcessingOptions(
  processingOptions: readonly VisaProcessingOption[],
): VisaValidationResult {
  const errors: string[] = [];
  const seenProcessing = new Set<string>();
  for (const option of processingOptions) {
    if (!isVisaProcessingLevel(option.processingLevel)) {
      errors.push("Select a valid processing level.");
      continue;
    }
    if (seenProcessing.has(option.processingLevel)) {
      errors.push(
        `Duplicate processing level "${option.processingLevel}".`,
      );
      continue;
    }
    seenProcessing.add(option.processingLevel);

    if (typeof option.isEnabled !== "boolean") {
      errors.push("Each processing option needs an enabled flag.");
      continue;
    }
    const duration = option.processingDuration ?? null;
    const unit = option.processingDurationUnit ?? null;
    const label = VISA_PROCESSING_LEVEL_LABELS[option.processingLevel];
    if (option.isEnabled) {
      if (!isPositiveInteger(duration)) {
        errors.push(
          `${label}: enter a processing duration as a whole number greater than zero.`,
        );
      }
      if (!isVisaProcessingDurationUnit(unit)) {
        errors.push(`${label}: select a processing duration unit.`);
      }
    } else {
      if (duration !== null && !isPositiveInteger(duration)) {
        errors.push(
          `${label}: processing duration must be a whole number greater than zero.`,
        );
      }
      if (unit !== null && !isVisaProcessingDurationUnit(unit)) {
        errors.push(`${label}: select a valid processing duration unit.`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

export function validateVisaEntryOptions(
  entryOptions: readonly VisaEntryOption[],
): VisaValidationResult {
  const errors: string[] = [];
  const seenEntry = new Set<string>();
  for (const option of entryOptions) {
    if (!isEntryType(option.entryType)) {
      errors.push("Select a valid entry type.");
      continue;
    }
    if (seenEntry.has(option.entryType)) {
      errors.push(`Duplicate entry type "${option.entryType}".`);
      continue;
    }
    seenEntry.add(option.entryType);

    if (typeof option.isEnabled !== "boolean") {
      errors.push("Each entry option needs an enabled flag.");
      continue;
    }
    const validityDays = option.validityDays ?? null;
    const permittedStayDays = option.permittedStayDays ?? null;
    if (option.isEnabled) {
      if (!isPositiveInteger(validityDays)) {
        errors.push(
          `${option.entryType}: enter visa validity in days as a whole number greater than zero.`,
        );
      }
      if (!isPositiveInteger(permittedStayDays)) {
        errors.push(
          `${option.entryType}: enter permitted stay in days as a whole number greater than zero.`,
        );
      }
    } else {
      if (validityDays !== null && !isPositiveInteger(validityDays)) {
        errors.push(
          `${option.entryType}: validity days must be a whole number greater than zero.`,
        );
      }
      if (
        permittedStayDays !== null &&
        !isPositiveInteger(permittedStayDays)
      ) {
        errors.push(
          `${option.entryType}: permitted stay days must be a whole number greater than zero.`,
        );
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

// When processing/entry option lists are supplied, enabled combinations must
// reference enabled, usable options. Callers saving only the combination list
// omit them so the database trigger remains authoritative for cross-row rules.
export function validateVisaCombinations(
  combinations: readonly VisaCombination[],
  options?: Pick<VisaConfiguration, "processingOptions" | "entryOptions">,
): VisaValidationResult {
  const errors: string[] = [];
  const seenCombinations = new Set<string>();
  for (const combination of combinations) {
    if (
      !isVisaProcessingLevel(combination.processingLevel) ||
      !isEntryType(combination.entryType)
    ) {
      errors.push("Select a valid processing and entry combination.");
      continue;
    }
    const key = combinationKey(
      combination.processingLevel,
      combination.entryType,
    );
    if (seenCombinations.has(key)) {
      errors.push(`Duplicate combination ${key}.`);
      continue;
    }
    seenCombinations.add(key);

    if (typeof combination.isEnabled !== "boolean") {
      errors.push("Each combination needs an enabled flag.");
      continue;
    }
    if (!combination.isEnabled || !options) continue;

    const processingOption = options.processingOptions.find(
      (option) => option.processingLevel === combination.processingLevel,
    );
    if (!processingOption || !processingOption.isEnabled) {
      errors.push(
        `Combination ${key}: enable the processing level before enabling this combination.`,
      );
    } else if (!isProcessingOptionUsable(processingOption)) {
      errors.push(
        `Combination ${key}: the processing level needs a duration and unit.`,
      );
    }

    const entryOption = options.entryOptions.find(
      (option) => option.entryType === combination.entryType,
    );
    if (!entryOption || !entryOption.isEnabled) {
      errors.push(
        `Combination ${key}: enable the entry type before enabling this combination.`,
      );
    } else if (!isEntryOptionUsable(entryOption)) {
      errors.push(
        `Combination ${key}: the entry type needs validity days and permitted stay days.`,
      );
    }
  }
  return { ok: errors.length === 0, errors };
}

export function isProcessingOptionUsable(
  option: VisaProcessingOption,
): boolean {
  return (
    option.isEnabled &&
    isPositiveInteger(option.processingDuration) &&
    isVisaProcessingDurationUnit(option.processingDurationUnit)
  );
}

export function isEntryOptionUsable(option: VisaEntryOption): boolean {
  return (
    option.isEnabled &&
    isPositiveInteger(option.validityDays) &&
    isPositiveInteger(option.permittedStayDays)
  );
}

export type PurchasableVisaCombination = {
  processingLevel: VisaProcessingLevel;
  entryType: EntryType;
  processingOption: VisaProcessingOption;
  entryOption: VisaEntryOption;
};

// A combination is purchasable only when the combination, its processing
// option, and its entry option are all enabled and configured.
export function purchasableCombinations(
  config: VisaConfiguration,
): PurchasableVisaCombination[] {
  const processingByLevel = new Map(
    config.processingOptions.map((option) => [option.processingLevel, option]),
  );
  const entryByType = new Map(
    config.entryOptions.map((option) => [option.entryType, option]),
  );

  const result: PurchasableVisaCombination[] = [];
  for (const combination of config.combinations) {
    if (!combination.isEnabled) continue;
    const processingOption = processingByLevel.get(combination.processingLevel);
    const entryOption = entryByType.get(combination.entryType);
    if (!processingOption || !entryOption) continue;
    if (!isProcessingOptionUsable(processingOption)) continue;
    if (!isEntryOptionUsable(entryOption)) continue;
    result.push({
      processingLevel: combination.processingLevel,
      entryType: combination.entryType,
      processingOption,
      entryOption,
    });
  }
  return result;
}

export function priceRulesFor(
  config: VisaConfiguration,
  processingLevel: string,
  entryType: string,
): readonly AgePriceRule[] | null {
  return (
    config.priceRules.find(
      (set) =>
        set.processingLevel === processingLevel &&
        set.entryType === entryType,
    )?.rules ?? null
  );
}

// Complete configuration validation used before activation or Apply Changes.
export function validateVisaConfiguration(
  config: VisaConfiguration,
): VisaValidationResult {
  const errors: string[] = [];

  errors.push(
    ...validateVisaProcessingOptions(config.processingOptions).errors,
  );
  errors.push(...validateVisaEntryOptions(config.entryOptions).errors);
  errors.push(...validateVisaCombinations(config.combinations, config).errors);

  if (
    config.processingOptions.filter(isProcessingOptionUsable).length === 0
  ) {
    errors.push(
      "Enable at least one processing level with a duration and unit.",
    );
  }
  if (config.entryOptions.filter(isEntryOptionUsable).length === 0) {
    errors.push(
      "Enable at least one entry type with validity days and permitted stay days.",
    );
  }

  const purchasable = purchasableCombinations(config);
  if (purchasable.length === 0) {
    errors.push(
      "Enable at least one valid processing and entry combination.",
    );
  }

  for (const set of config.priceRules) {
    if (
      !isVisaProcessingLevel(set.processingLevel) ||
      !isEntryType(set.entryType)
    ) {
      errors.push("Price rules reference an invalid combination.");
      continue;
    }
    const defined = config.combinations.some(
      (combination) =>
        combination.processingLevel === set.processingLevel &&
        combination.entryType === set.entryType,
    );
    if (!defined) {
      errors.push(
        `Price rules reference an undefined combination ${combinationKey(set.processingLevel, set.entryType)}.`,
      );
    }
  }

  for (const combination of purchasable) {
    const key = combinationKey(
      combination.processingLevel,
      combination.entryType,
    );
    const rules = priceRulesFor(
      config,
      combination.processingLevel,
      combination.entryType,
    );
    if (!rules || rules.length === 0) {
      errors.push(`Add complete age pricing for ${key}.`);
      continue;
    }
    const validation = validateAgePriceRules(rules);
    for (const error of validation.errors) {
      errors.push(`${key}: ${error}`);
    }
  }

  return { ok: errors.length === 0, errors };
}

function canonicalVisaOperations(config: VisaConfiguration) {
  return {
    processingOptions: [...config.processingOptions]
      .sort(
        (left, right) =>
          processingLevelOrder(left.processingLevel) -
          processingLevelOrder(right.processingLevel),
      )
      .map((option) => ({
        processingLevel: option.processingLevel,
        isEnabled: option.isEnabled,
        processingDuration: option.processingDuration ?? null,
        processingDurationUnit: option.processingDurationUnit ?? null,
      })),
    entryOptions: [...config.entryOptions]
      .sort(
        (left, right) =>
          entryTypeOrder(left.entryType) - entryTypeOrder(right.entryType),
      )
      .map((option) => ({
        entryType: option.entryType,
        isEnabled: option.isEnabled,
        validityDays: option.validityDays ?? null,
        permittedStayDays: option.permittedStayDays ?? null,
      })),
    combinations: [...config.combinations]
      .sort(
        (left, right) =>
          processingLevelOrder(left.processingLevel) -
            processingLevelOrder(right.processingLevel) ||
          entryTypeOrder(left.entryType) - entryTypeOrder(right.entryType),
      )
      .map((combination) => ({
        processingLevel: combination.processingLevel,
        entryType: combination.entryType,
        isEnabled: combination.isEnabled,
      })),
  };
}

function canonicalVisaPriceRules(config: VisaConfiguration) {
  return [...config.priceRules]
    .sort(
      (left, right) =>
        processingLevelOrder(left.processingLevel) -
          processingLevelOrder(right.processingLevel) ||
        entryTypeOrder(left.entryType) - entryTypeOrder(right.entryType),
    )
    .map((set) => ({
      processingLevel: set.processingLevel,
      entryType: set.entryType,
      rules: [...set.rules]
        .sort(
          (left, right) =>
            left.minAge - right.minAge ||
            (left.maxAge ?? Number.MAX_SAFE_INTEGER) -
              (right.maxAge ?? Number.MAX_SAFE_INTEGER),
        )
        .map((rule) => ({
          minAge: rule.minAge,
          maxAge: rule.maxAge ?? null,
          governmentFeeUsdCents: rule.governmentFeeUsdCents,
          serviceFeeUsdCents: rule.serviceFeeUsdCents,
        })),
    }));
}

export function visaOperationsEqual(
  left: VisaConfiguration,
  right: VisaConfiguration,
): boolean {
  return (
    JSON.stringify(canonicalVisaOperations(left)) ===
    JSON.stringify(canonicalVisaOperations(right))
  );
}

export function visaPriceRulesEqual(
  left: VisaConfiguration,
  right: VisaConfiguration,
): boolean {
  return (
    JSON.stringify(canonicalVisaPriceRules(left)) ===
    JSON.stringify(canonicalVisaPriceRules(right))
  );
}

export function visaConfigurationsEqual(
  left: VisaConfiguration,
  right: VisaConfiguration,
): boolean {
  return visaOperationsEqual(left, right) && visaPriceRulesEqual(left, right);
}

export type VisaPriceResolutionInput = {
  serviceActive: boolean;
  processingLevel: string;
  entryType: string;
  dateOfBirth: string;
  orderDate: string;
};

export type VisaPriceResolution = {
  processingLevel: VisaProcessingLevel;
  entryType: EntryType;
  age: number;
  processingDuration: number;
  processingDurationUnit: VisaProcessingDurationUnit;
  validityDays: number;
  permittedStayDays: number;
  governmentFeeUsdCents: number;
  serviceFeeUsdCents: number;
  totalUsdCents: number;
};

export type VisaPriceResolutionResult =
  | { ok: true; price: VisaPriceResolution }
  | { ok: false; error: string };

// Resolves the effective Visa price for a combination and the applicant's age
// in completed years on the order creation date.
export function resolveVisaPrice(
  config: VisaConfiguration,
  input: VisaPriceResolutionInput,
): VisaPriceResolutionResult {
  if (!input.serviceActive) {
    return { ok: false, error: "Service is not active." };
  }
  if (!isVisaProcessingLevel(input.processingLevel)) {
    return { ok: false, error: "Select a valid processing level." };
  }
  if (!isEntryType(input.entryType)) {
    return { ok: false, error: "Select a valid entry type." };
  }

  const processingOption = config.processingOptions.find(
    (option) => option.processingLevel === input.processingLevel,
  );
  if (!processingOption || !isProcessingOptionUsable(processingOption)) {
    return {
      ok: false,
      error: "The selected processing level is not available for this Visa.",
    };
  }

  const entryOption = config.entryOptions.find(
    (option) => option.entryType === input.entryType,
  );
  if (!entryOption || !isEntryOptionUsable(entryOption)) {
    return {
      ok: false,
      error: "The selected entry type is not available for this Visa.",
    };
  }

  const combination = config.combinations.find(
    (item) =>
      item.processingLevel === input.processingLevel &&
      item.entryType === input.entryType &&
      item.isEnabled,
  );
  if (!combination) {
    return {
      ok: false,
      error:
        "The selected processing and entry combination is not available for this Visa.",
    };
  }

  const age = calculateCompletedAge(input.dateOfBirth, input.orderDate);
  if (age === null) {
    return {
      ok: false,
      error: "Enter a valid date of birth and order creation date.",
    };
  }

  const rules = priceRulesFor(config, input.processingLevel, input.entryType);
  const rule = rules ? resolveAgePriceRule(rules, age) : null;
  if (!rule) {
    return {
      ok: false,
      error: "No valid price is configured for this Visa combination and age.",
    };
  }

  return {
    ok: true,
    price: {
      processingLevel: input.processingLevel,
      entryType: input.entryType,
      age,
      processingDuration: processingOption.processingDuration as number,
      processingDurationUnit:
        processingOption.processingDurationUnit as VisaProcessingDurationUnit,
      validityDays: entryOption.validityDays as number,
      permittedStayDays: entryOption.permittedStayDays as number,
      governmentFeeUsdCents: rule.governmentFeeUsdCents,
      serviceFeeUsdCents: rule.serviceFeeUsdCents,
      totalUsdCents: rule.governmentFeeUsdCents + rule.serviceFeeUsdCents,
    },
  };
}

// Draft and Apply Changes state for an active Visa service. Saving a draft
// never mutates the effective configuration.
export type VisaDraftState = {
  effective: VisaConfiguration;
  pending: VisaConfiguration | null;
};

export function createVisaDraftState(
  effective: VisaConfiguration,
): VisaDraftState {
  return { effective, pending: null };
}

export function saveVisaDraft(
  state: VisaDraftState,
  next: VisaConfiguration,
): VisaDraftState {
  return { effective: state.effective, pending: next };
}

export function hasPendingVisaChanges(state: VisaDraftState): boolean {
  return state.pending !== null;
}

export type ApplyVisaDraftResult =
  | { ok: true; state: VisaDraftState }
  | { ok: false; errors: string[]; state: VisaDraftState };

function cloneVisaConfiguration(config: VisaConfiguration): VisaConfiguration {
  return {
    processingOptions: config.processingOptions.map((option) => ({
      ...option,
    })),
    entryOptions: config.entryOptions.map((option) => ({ ...option })),
    combinations: config.combinations.map((combination) => ({
      ...combination,
    })),
    priceRules: config.priceRules.map((set) => ({
      ...set,
      rules: set.rules.map((rule) => ({ ...rule })),
    })),
  };
}

// Atomically validates and applies the pending configuration. When validation
// fails, nothing is applied and the effective configuration stays unchanged.
export function applyPendingVisaChanges(
  state: VisaDraftState,
): ApplyVisaDraftResult {
  if (state.pending === null) {
    return { ok: true, state };
  }
  const validation = validateVisaConfiguration(state.pending);
  if (!validation.ok) {
    return { ok: false, errors: validation.errors, state };
  }
  return {
    ok: true,
    state: {
      effective: cloneVisaConfiguration(state.pending),
      pending: null,
    },
  };
}

export type PackageVisaCoverageInput = {
  visaConfiguration: VisaConfiguration;
  dacRules: readonly AgePriceRule[];
  packageServiceFeeUsdCents: number;
};

export type PackageVisaCoverageResult = {
  ok: boolean;
  errors: string[];
  minCombinedServiceFeeUsdCents: number | null;
  combinationsChecked: number;
};

// Validates that a package works with every purchasable Visa combination and
// every supported age: the Visa and Digital Arrival Card age pricing must be
// complete, and the package service fee must not exceed the combined component
// service fees for any valid combination or supported age.
export function validatePackageVisaCoverage(
  input: PackageVisaCoverageInput,
): PackageVisaCoverageResult {
  const errors: string[] = [];

  const visaValidation = validateVisaConfiguration(input.visaConfiguration);
  errors.push(...visaValidation.errors);

  const dacValidation = validateAgePriceRules(input.dacRules);
  for (const error of dacValidation.errors) {
    errors.push(`Digital Arrival Card: ${error}`);
  }

  const purchasable = purchasableCombinations(input.visaConfiguration);
  let minimum: number | null = null;
  let combinationsChecked = 0;

  if (dacValidation.ok) {
    for (const combination of purchasable) {
      const key = combinationKey(
        combination.processingLevel,
        combination.entryType,
      );
      const rules =
        priceRulesFor(
          input.visaConfiguration,
          combination.processingLevel,
          combination.entryType,
        ) ?? [];
      if (!validateAgePriceRules(rules).ok) {
        continue;
      }
      combinationsChecked += 1;
      const combined = minimumCombinedServiceFee([rules, input.dacRules]);
      if (combined === null) {
        errors.push(
          `${key}: age pricing does not cover every supported age together with the Digital Arrival Card.`,
        );
        continue;
      }
      if (minimum === null || combined < minimum) {
        minimum = combined;
      }
    }
  }

  if (purchasable.length === 0) {
    errors.push(
      "A package needs a Visa with at least one purchasable combination.",
    );
  } else if (combinationsChecked === 0) {
    errors.push(
      "Every purchasable Visa combination needs complete age pricing.",
    );
  }

  if (
    !Number.isInteger(input.packageServiceFeeUsdCents) ||
    input.packageServiceFeeUsdCents < 0
  ) {
    errors.push("Enter a valid non-negative package service fee.");
  } else if (
    minimum !== null &&
    input.packageServiceFeeUsdCents > minimum
  ) {
    errors.push(
      "Package service fee exceeds the combined component service fees for at least one valid Visa combination and supported age.",
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    minCombinedServiceFeeUsdCents: minimum,
    combinationsChecked,
  };
}
