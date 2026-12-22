// Client-safe form state, parsing, validation, dependency, and diff helpers
// for the normalized Migration 013 Visa configuration workspace. No I/O and no
// server imports so the admin UI and tests can share the same logic.

import {
  ENTRY_TYPES,
  type AgePriceRule,
  type EntryType,
  type ServiceWorkspaceTab,
  validateAgePriceRules,
} from "./pricing-rules";
import {
  VISA_PROCESSING_DURATION_UNITS,
  VISA_PROCESSING_DURATION_UNIT_LABELS,
  VISA_PROCESSING_LEVELS,
  VISA_PROCESSING_LEVEL_LABELS,
  combinationKey,
  isEntryOptionUsable,
  isProcessingOptionUsable,
  isVisaProcessingDurationUnit,
  purchasableCombinations,
  validateVisaCombinations,
  validateVisaConfiguration,
  validateVisaEntryOptions,
  validateVisaProcessingOptions,
  type VisaCombination,
  type VisaConfiguration,
  type VisaEntryOption,
  type VisaPriceRuleSet,
  type VisaProcessingDurationUnit,
  type VisaProcessingLevel,
  type VisaProcessingOption,
  type VisaValidationResult,
} from "./visa-config-rules";
import {
  nextPriceRowId,
  parsePriceRuleRows,
  priceRulesToFormRows,
  type ParsedPriceRows,
  type PriceRuleFormRow,
} from "./workspace-form";

export type { VisaProcessingLevel };

export const VISA_ENTRY_TYPE_LABELS: Record<EntryType, string> = {
  single: "Single Entry",
  double: "Double Entry",
  multiple: "Multiple Entry",
};

export type VisaProcessingOptionForm = {  processingLevel: VisaProcessingLevel;
  isEnabled: boolean;
  processingDuration: string;
  processingDurationUnit: string;
};

export type VisaEntryOptionForm = {
  entryType: EntryType;
  isEnabled: boolean;
  validityDays: string;
  permittedStayDays: string;
};

export type VisaCombinationForm = {
  processingLevel: VisaProcessingLevel;
  entryType: EntryType;
  isEnabled: boolean;
};

export type VisaPriceRuleSetForm = {
  processingLevel: VisaProcessingLevel;
  entryType: EntryType;
  rows: PriceRuleFormRow[];
};

export type VisaWorkspaceFormState = {
  processingOptions: VisaProcessingOptionForm[];
  entryOptions: VisaEntryOptionForm[];
  combinations: VisaCombinationForm[];
  priceRules: VisaPriceRuleSetForm[];
};

export type VisaWorkspaceVisaTab = Extract<
  ServiceWorkspaceTab,
  "processing" | "entry" | "combinations" | "pricing"
>;

export type VisaWorkspaceIssue = {
  tab: VisaWorkspaceVisaTab;
  field?: string;
  message: string;
};

export type VisaPricingCompleteness = {
  processingLevel: VisaProcessingLevel;
  entryType: EntryType;
  key: string;
  complete: boolean;
  ruleCount: number;
  errors: string[];
};

export type ParsedVisaProcessingOptions = {
  ok: boolean;
  options: VisaProcessingOption[];
  fieldErrors: Record<string, string>;
  errors: string[];
};

export type ParsedVisaEntryOptions = {
  ok: boolean;
  options: VisaEntryOption[];
  fieldErrors: Record<string, string>;
  errors: string[];
};

export type VisaPriceRuleParseResult = {
  processingLevel: VisaProcessingLevel;
  entryType: EntryType;
  key: string;
  rows: PriceRuleFormRow[];
  parse: ParsedPriceRows;
  fieldErrors: Record<string, string>;
  errors: string[];
};

export type VisaWorkspaceValidation = {
  configuration: VisaConfiguration;
  processing: ParsedVisaProcessingOptions;
  entry: ParsedVisaEntryOptions;
  combinations: VisaValidationResult;
  priceParses: Record<string, VisaPriceRuleParseResult>;
  pricingCompleteness: VisaPricingCompleteness[];
  fieldErrors: Record<string, string>;
  issues: VisaWorkspaceIssue[];
  validation: VisaValidationResult;
  ok: boolean;
};

export type VisaSectionDiffs = {
  processing: boolean;
  entry: boolean;
  combinations: boolean;
  pricing: boolean;
};

export function emptyVisaConfiguration(): VisaConfiguration {
  return {
    processingOptions: [],
    entryOptions: [],
    combinations: [],
    priceRules: [],
  };
}

function processingLevelOrder(level: string): number {
  const index = (VISA_PROCESSING_LEVELS as readonly string[]).indexOf(level);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

function entryTypeOrder(entryType: string): number {
  const index = (ENTRY_TYPES as readonly string[]).indexOf(entryType);
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
}

export function createBlankPriceRow(): PriceRuleFormRow {
  return {
    rowId: nextPriceRowId(),
    minAge: "0",
    maxAge: "",
    governmentFee: "",
    serviceFee: "",
  };
}

export function normalizeVisaProcessingOptions(
  options: readonly VisaProcessingOption[],
): VisaProcessingOption[] {
  return VISA_PROCESSING_LEVELS.map((processingLevel) => {
    const found = options.find(
      (option) => option.processingLevel === processingLevel,
    );
    return found
      ? {
          processingLevel: found.processingLevel,
          isEnabled: found.isEnabled,
          processingDuration: found.processingDuration ?? null,
          processingDurationUnit: found.processingDurationUnit ?? null,
        }
      : {
          processingLevel,
          isEnabled: false,
          processingDuration: null,
          processingDurationUnit: null,
        };
  });
}

export function normalizeVisaEntryOptions(
  options: readonly VisaEntryOption[],
): VisaEntryOption[] {
  return ENTRY_TYPES.map((entryType) => {
    const found = options.find((option) => option.entryType === entryType);
    return found
      ? {
          entryType: found.entryType,
          isEnabled: found.isEnabled,
          validityDays: found.validityDays ?? null,
          permittedStayDays: found.permittedStayDays ?? null,
        }
      : {
          entryType,
          isEnabled: false,
          validityDays: null,
          permittedStayDays: null,
        };
  });
}

export function normalizeVisaCombinations(
  combinations: readonly VisaCombination[],
): VisaCombination[] {
  const byKey = new Map(
    combinations.map((combination) => [
      combinationKey(combination.processingLevel, combination.entryType),
      combination,
    ]),
  );
  return VISA_PROCESSING_LEVELS.flatMap((processingLevel) =>
    ENTRY_TYPES.map((entryType) => {
      const found = byKey.get(combinationKey(processingLevel, entryType));
      return {
        processingLevel,
        entryType,
        isEnabled: found?.isEnabled ?? false,
      };
    }),
  );
}

export function isVisaCombinationAvailable(
  processingOptions: readonly Pick<
    VisaProcessingOption,
    "processingLevel" | "isEnabled"
  >[],
  entryOptions: readonly Pick<VisaEntryOption, "entryType" | "isEnabled">[],
  processingLevel: string,
  entryType: string,
): boolean {
  const processing = processingOptions.find(
    (option) => option.processingLevel === processingLevel,
  );
  const entry = entryOptions.find((option) => option.entryType === entryType);
  return Boolean(processing?.isEnabled && entry?.isEnabled);
}

// Enforces the database invariant in the UI form state: a combination cannot
// remain enabled when its processing level or entry type is disabled.
export function sanitizeVisaCombinationForms(
  combinations: readonly VisaCombinationForm[],
  processingOptions: readonly Pick<
    VisaProcessingOption,
    "processingLevel" | "isEnabled"
  >[],
  entryOptions: readonly Pick<VisaEntryOption, "entryType" | "isEnabled">[],
): VisaCombinationForm[] {
  const normalized = normalizeVisaCombinations(combinations);
  return normalized.map((combination) => {
    const available = isVisaCombinationAvailable(
      processingOptions,
      entryOptions,
      combination.processingLevel,
      combination.entryType,
    );
    return {
      ...combination,
      isEnabled: combination.isEnabled && available,
    };
  });
}

function pricingCompletenessForKey(
  processingLevel: VisaProcessingLevel,
  entryType: EntryType,
  rules: readonly AgePriceRule[] | undefined,
  parse?: ParsedPriceRows,
): VisaPricingCompleteness {
  const key = combinationKey(processingLevel, entryType);
  if (parse) {
    const complete = parse.ok && parse.parsed.length > 0;
    const errors = parse.ok
      ? complete
        ? []
        : [`Add complete age pricing for ${key}.`]
      : parse.errors;
    return {
      processingLevel,
      entryType,
      key,
      complete,
      ruleCount: parse.parsed.length,
      errors,
    };
  }
  if (!rules || rules.length === 0) {
    return {
      processingLevel,
      entryType,
      key,
      complete: false,
      ruleCount: 0,
      errors: [`Add complete age pricing for ${key}.`],
    };
  }
  const validation = validateAgePriceRules(rules);
  return {
    processingLevel,
    entryType,
    key,
    complete: validation.ok,
    ruleCount: rules.length,
    errors: validation.errors,
  };
}

export function visaPricingCompletenessForConfiguration(
  config: VisaConfiguration,
): VisaPricingCompleteness[] {
  return [...config.combinations]
    .filter((combination) => combination.isEnabled)
    .sort(
      (left, right) =>
        processingLevelOrder(left.processingLevel) -
          processingLevelOrder(right.processingLevel) ||
        entryTypeOrder(left.entryType) - entryTypeOrder(right.entryType),
    )
    .map((combination) => {
      const rules = config.priceRules.find(
        (set) =>
          set.processingLevel === combination.processingLevel &&
          set.entryType === combination.entryType,
      )?.rules;
      return pricingCompletenessForKey(
        combination.processingLevel,
        combination.entryType,
        rules,
      );
    });
}

export function visaConfigurationToFormState(
  config: VisaConfiguration,
): VisaWorkspaceFormState {
  const processingByLevel = new Map(
    config.processingOptions.map((option) => [option.processingLevel, option]),
  );
  const entryByType = new Map(
    config.entryOptions.map((option) => [option.entryType, option]),
  );
  const combinations = normalizeVisaCombinations(config.combinations);
  const comboByKey = new Map(
    combinations.map((combination) => [
      combinationKey(combination.processingLevel, combination.entryType),
      combination,
    ]),
  );
  const priceSetByKey = new Map(
    config.priceRules.map((set) => [
      combinationKey(set.processingLevel, set.entryType),
      set.rules,
    ]),
  );

  const processingOptions: VisaProcessingOptionForm[] =
    VISA_PROCESSING_LEVELS.map((processingLevel) => {
      const found = processingByLevel.get(processingLevel);
      return {
        processingLevel,
        isEnabled: found?.isEnabled ?? false,
        processingDuration:
          found?.processingDuration === null ||
          found?.processingDuration === undefined
            ? ""
            : String(found.processingDuration),
        processingDurationUnit: found?.processingDurationUnit ?? "",
      };
    });

  const entryOptions: VisaEntryOptionForm[] = ENTRY_TYPES.map((entryType) => {
    const found = entryByType.get(entryType);
    return {
      entryType,
      isEnabled: found?.isEnabled ?? false,
      validityDays:
        found?.validityDays === null || found?.validityDays === undefined
          ? ""
          : String(found.validityDays),
      permittedStayDays:
        found?.permittedStayDays === null ||
        found?.permittedStayDays === undefined
          ? ""
          : String(found.permittedStayDays),
    };
  });

  const priceRules: VisaPriceRuleSetForm[] = [];
  for (const processingLevel of VISA_PROCESSING_LEVELS) {
    for (const entryType of ENTRY_TYPES) {
      const key = combinationKey(processingLevel, entryType);
      const rules = priceSetByKey.get(key);
      const combination = comboByKey.get(key);
      if (rules) {
        priceRules.push({
          processingLevel,
          entryType,
          rows: priceRulesToFormRows(rules),
        });
      } else if (combination?.isEnabled) {
        priceRules.push({
          processingLevel,
          entryType,
          rows: [createBlankPriceRow()],
        });
      }
    }
  }

  return {
    processingOptions,
    entryOptions,
    combinations,
    priceRules,
  };
}

export function emptyVisaWorkspaceFormState(): VisaWorkspaceFormState {
  return visaConfigurationToFormState(emptyVisaConfiguration());
}

function parsePositiveIntegerInput(
  raw: string,
): { ok: true; value: number | null } | { ok: false } {
  const value = raw.trim();
  if (value === "") return { ok: true, value: null };
  if (!/^\d+$/.test(value)) return { ok: false };
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0 || parsed > 2147483647) {
    return { ok: false };
  }
  return { ok: true, value: parsed };
}

function uniqueMessages(messages: readonly string[]): string[] {
  return [...new Set(messages)];
}

export function parseVisaProcessingForm(
  formOptions: readonly VisaProcessingOptionForm[],
): ParsedVisaProcessingOptions {
  const fieldErrors: Record<string, string> = {};
  const errors: string[] = [];
  const byLevel = new Map(
    formOptions.map((option) => [option.processingLevel, option]),
  );
  const options: VisaProcessingOption[] = VISA_PROCESSING_LEVELS.map(
    (processingLevel) => {
      const source = byLevel.get(processingLevel);
      const label = VISA_PROCESSING_LEVEL_LABELS[processingLevel];
      const isEnabled = source?.isEnabled ?? false;
      const rawDuration = source?.processingDuration ?? "";
      const rawUnit = source?.processingDurationUnit ?? "";
      const duration = parsePositiveIntegerInput(rawDuration);
      if (!duration.ok || (isEnabled && duration.value === null)) {
        const message = isEnabled
          ? `${label}: enter a processing duration as a whole number greater than zero.`
          : `${label}: processing duration must be a whole number greater than zero.`;
        fieldErrors[`${processingLevel}.duration`] = message;
        errors.push(message);
      }
      const unitValid =
        rawUnit !== "" && isVisaProcessingDurationUnit(rawUnit);
      if (rawUnit !== "" && !unitValid) {
        const message = isEnabled
          ? `${label}: select a processing duration unit.`
          : `${label}: select a valid processing duration unit.`;
        fieldErrors[`${processingLevel}.unit`] = message;
        errors.push(message);
      } else if (isEnabled && rawUnit === "") {
        const message = `${label}: select a processing duration unit.`;
        fieldErrors[`${processingLevel}.unit`] = message;
        errors.push(message);
      }
      return {
        processingLevel,
        isEnabled,
        processingDuration: duration.ok ? duration.value : null,
        processingDurationUnit: unitValid
          ? (rawUnit as VisaProcessingDurationUnit)
          : null,
      };
    },
  );

  const validation = validateVisaProcessingOptions(options);
  const merged = uniqueMessages([...validation.errors, ...errors]);
  return {
    ok: merged.length === 0,
    options,
    fieldErrors,
    errors: merged,
  };
}

export function parseVisaEntryForm(
  formOptions: readonly VisaEntryOptionForm[],
): ParsedVisaEntryOptions {
  const fieldErrors: Record<string, string> = {};
  const errors: string[] = [];
  const byType = new Map(formOptions.map((option) => [option.entryType, option]));
  const options: VisaEntryOption[] = ENTRY_TYPES.map((entryType) => {
    const source = byType.get(entryType);
    const isEnabled = source?.isEnabled ?? false;
    const rawValidity = source?.validityDays ?? "";
    const rawStay = source?.permittedStayDays ?? "";
    const validity = parsePositiveIntegerInput(rawValidity);
    if (!validity.ok || (isEnabled && validity.value === null)) {
      const message = isEnabled
        ? `${entryType}: enter visa validity in days as a whole number greater than zero.`
        : `${entryType}: validity days must be a whole number greater than zero.`;
      fieldErrors[`${entryType}.validity`] = message;
      errors.push(message);
    }
    const stay = parsePositiveIntegerInput(rawStay);
    if (!stay.ok || (isEnabled && stay.value === null)) {
      const message = isEnabled
        ? `${entryType}: enter permitted stay in days as a whole number greater than zero.`
        : `${entryType}: permitted stay days must be a whole number greater than zero.`;
      fieldErrors[`${entryType}.stay`] = message;
      errors.push(message);
    }
    return {
      entryType,
      isEnabled,
      validityDays: validity.ok ? validity.value : null,
      permittedStayDays: stay.ok ? stay.value : null,
    };
  });

  const validation = validateVisaEntryOptions(options);
  const merged = uniqueMessages([...validation.errors, ...errors]);
  return {
    ok: merged.length === 0,
    options,
    fieldErrors,
    errors: merged,
  };
}

export function parseVisaPriceRuleRowsForCombo(
  processingLevel: VisaProcessingLevel,
  entryType: EntryType,
  rows: readonly PriceRuleFormRow[],
): VisaPriceRuleParseResult {
  const key = combinationKey(processingLevel, entryType);
  const parse = parsePriceRuleRows(rows, "rules");
  const fieldErrors: Record<string, string> = {};
  if (!parse.ok) {
    for (const [field, message] of Object.entries(parse.fieldErrors)) {
      fieldErrors[`${key}.${field}`] = message;
    }
  }
  return {
    processingLevel,
    entryType,
    key,
    rows: [...rows],
    parse,
    fieldErrors,
    errors: parse.ok ? [] : parse.errors,
  };
}

export function parseVisaPriceRuleForms(
  form: VisaWorkspaceFormState,
): Record<string, VisaPriceRuleParseResult> {
  const result: Record<string, VisaPriceRuleParseResult> = {};
  for (const set of form.priceRules) {
    const parsed = parseVisaPriceRuleRowsForCombo(
      set.processingLevel,
      set.entryType,
      set.rows,
    );
    result[parsed.key] = parsed;
  }
  return result;
}

export function visaFormToConfiguration(
  form: VisaWorkspaceFormState,
): VisaConfiguration {
  const processing = parseVisaProcessingForm(form.processingOptions);
  const entry = parseVisaEntryForm(form.entryOptions);
  const combinations = sanitizeVisaCombinationForms(
    form.combinations,
    processing.options,
    entry.options,
  );
  const priceRules: VisaPriceRuleSet[] = [];
  for (const set of form.priceRules) {
    const parsed = parseVisaPriceRuleRowsForCombo(
      set.processingLevel,
      set.entryType,
      set.rows,
    );
    if (parsed.parse.ok) {
      priceRules.push({
        processingLevel: set.processingLevel,
        entryType: set.entryType,
        rules: parsed.parse.parsed,
      });
    }
  }
  return {
    processingOptions: [...processing.options].sort(
      (left, right) =>
        processingLevelOrder(left.processingLevel) -
        processingLevelOrder(right.processingLevel),
    ),
    entryOptions: [...entry.options].sort(
      (left, right) =>
        entryTypeOrder(left.entryType) - entryTypeOrder(right.entryType),
    ),
    combinations: [...combinations].sort(
      (left, right) =>
        processingLevelOrder(left.processingLevel) -
          processingLevelOrder(right.processingLevel) ||
        entryTypeOrder(left.entryType) - entryTypeOrder(right.entryType),
    ),
    priceRules: priceRules.sort(
      (left, right) =>
        processingLevelOrder(left.processingLevel) -
          processingLevelOrder(right.processingLevel) ||
        entryTypeOrder(left.entryType) - entryTypeOrder(right.entryType),
    ),
  };
}

function issueTabForMessage(message: string): VisaWorkspaceVisaTab {
  const lower = message.toLowerCase();
  if (
    lower.includes("price") ||
    lower.includes("age") ||
    lower.includes("fee")
  ) {
    return "pricing";
  }
  if (lower.includes("combination")) return "combinations";
  if (
    lower.includes("entry") ||
    lower.includes("validity") ||
    lower.includes("permitted stay") ||
    lower.includes("single") ||
    lower.includes("double") ||
    lower.includes("multiple")
  ) {
    return "entry";
  }
  return "processing";
}

export function validateVisaWorkspaceForm(
  form: VisaWorkspaceFormState,
): VisaWorkspaceValidation {
  const processing = parseVisaProcessingForm(form.processingOptions);
  const entry = parseVisaEntryForm(form.entryOptions);
  const configuration = visaFormToConfiguration(form);
  const priceParses = parseVisaPriceRuleForms(form);
  const fieldErrors: Record<string, string> = {};
  const issues: VisaWorkspaceIssue[] = [];

  for (const [field, message] of Object.entries(processing.fieldErrors)) {
    fieldErrors[`processing.${field}`] = message;
    issues.push({ tab: "processing", field, message });
  }
  for (const error of processing.errors) {
    if (!issues.some((issue) => issue.message === error)) {
      issues.push({ tab: "processing", field: "options", message: error });
    }
  }
  if (processing.options.filter(isProcessingOptionUsable).length === 0) {
    const message =
      "Enable at least one processing level with a duration and unit.";
    if (!issues.some((issue) => issue.message === message)) {
      issues.push({ tab: "processing", field: "options", message });
    }
  }

  for (const [field, message] of Object.entries(entry.fieldErrors)) {
    fieldErrors[`entry.${field}`] = message;
    issues.push({ tab: "entry", field, message });
  }
  for (const error of entry.errors) {
    if (!issues.some((issue) => issue.message === error)) {
      issues.push({ tab: "entry", field: "options", message: error });
    }
  }
  if (entry.options.filter(isEntryOptionUsable).length === 0) {
    const message =
      "Enable at least one entry type with validity days and permitted stay days.";
    if (!issues.some((issue) => issue.message === message)) {
      issues.push({ tab: "entry", field: "options", message });
    }
  }

  const combinationValidation = validateVisaCombinations(
    configuration.combinations,
    configuration,
  );
  for (const error of combinationValidation.errors) {
    if (!issues.some((issue) => issue.message === error)) {
      issues.push({ tab: "combinations", field: "combinations", message: error });
    }
  }
  if (purchasableCombinations(configuration).length === 0) {
    const message =
      "Enable at least one valid processing and entry combination.";
    if (!issues.some((issue) => issue.message === message)) {
      issues.push({ tab: "combinations", field: "combinations", message });
    }
  }

  const enabledCombinations = configuration.combinations.filter(
    (combination) => combination.isEnabled,
  );
  const pricingCompleteness: VisaPricingCompleteness[] = [];
  for (const combination of enabledCombinations) {
    const key = combinationKey(
      combination.processingLevel,
      combination.entryType,
    );
    const parseResult = priceParses[key];
    if (!parseResult) {
      const completeness = pricingCompletenessForKey(
        combination.processingLevel as VisaProcessingLevel,
        combination.entryType as EntryType,
        undefined,
      );
      pricingCompleteness.push(completeness);
      for (const error of completeness.errors) {
        issues.push({
          tab: "pricing",
          field: "priceRules",
          message: error,
        });
      }
      continue;
    }
    const completeness = pricingCompletenessForKey(
      combination.processingLevel as VisaProcessingLevel,
      combination.entryType as EntryType,
      undefined,
      parseResult.parse,
    );
    pricingCompleteness.push(completeness);
    for (const [field, message] of Object.entries(parseResult.fieldErrors)) {
      fieldErrors[`pricing.${field}`] = message;
    }
    if (!parseResult.parse.ok) {
      for (const error of parseResult.parse.errors) {
        const message = `${key}: ${error}`;
        if (!issues.some((issue) => issue.message === message)) {
          issues.push({
            tab: "pricing",
            field: `${key}.rules`,
            message,
          });
        }
      }
    } else if (!completeness.complete) {
      for (const error of completeness.errors) {
        const message = `${key}: ${error}`;
        if (!issues.some((issue) => issue.message === message)) {
          issues.push({ tab: "pricing", field: "priceRules", message });
        }
      }
    }
  }

  // Use the Phase 2 complete-configuration validator as the canonical check.
  // Any errors it reports that the section checks above did not surface are
  // appended so Review and Apply never diverge from the pure rule module.
  const canonical = validateVisaConfiguration(configuration);
  for (const error of canonical.errors) {
    if (issues.some((issue) => issue.message === error)) continue;
    issues.push({
      tab: issueTabForMessage(error),
      message: error,
    });
  }

  const messages = uniqueMessages(issues.map((issue) => issue.message));
  const ok = canonical.ok && processing.ok && entry.ok && issues.length === 0;
  return {
    configuration,
    processing,
    entry,
    combinations: combinationValidation,
    priceParses,
    pricingCompleteness,
    fieldErrors,
    issues,
    validation: { ok, errors: messages },
    ok,
  };
}

export function applyVisaProcessingOptionsForm(
  form: VisaWorkspaceFormState,
  nextProcessingOptions: readonly VisaProcessingOptionForm[],
): VisaWorkspaceFormState {
  const processingOptions = VISA_PROCESSING_LEVELS.map((processingLevel) => {
    const found = nextProcessingOptions.find(
      (option) => option.processingLevel === processingLevel,
    );
    return (
      found ?? {
        processingLevel,
        isEnabled: false,
        processingDuration: "",
        processingDurationUnit: "",
      }
    );
  });
  const combinations = sanitizeVisaCombinationForms(
    form.combinations,
    processingOptions,
    form.entryOptions,
  );
  return { ...form, processingOptions, combinations };
}

export function applyVisaEntryOptionsForm(
  form: VisaWorkspaceFormState,
  nextEntryOptions: readonly VisaEntryOptionForm[],
): VisaWorkspaceFormState {
  const entryOptions = ENTRY_TYPES.map((entryType) => {
    const found = nextEntryOptions.find(
      (option) => option.entryType === entryType,
    );
    return (
      found ?? {
        entryType,
        isEnabled: false,
        validityDays: "",
        permittedStayDays: "",
      }
    );
  });
  const combinations = sanitizeVisaCombinationForms(
    form.combinations,
    form.processingOptions,
    entryOptions,
  );
  return { ...form, entryOptions, combinations };
}

export function ensureVisaPriceRuleSet(
  form: VisaWorkspaceFormState,
  processingLevel: VisaProcessingLevel,
  entryType: EntryType,
): VisaWorkspaceFormState {
  if (
    form.priceRules.some(
      (set) =>
        set.processingLevel === processingLevel &&
        set.entryType === entryType,
    )
  ) {
    return form;
  }
  return {
    ...form,
    priceRules: [
      ...form.priceRules,
      {
        processingLevel,
        entryType,
        rows: [createBlankPriceRow()],
      },
    ],
  };
}

export function setVisaCombinationEnabled(
  form: VisaWorkspaceFormState,
  processingLevel: VisaProcessingLevel,
  entryType: EntryType,
  enabled: boolean,
): VisaWorkspaceFormState {
  if (
    enabled &&
    !isVisaCombinationAvailable(
      form.processingOptions,
      form.entryOptions,
      processingLevel,
      entryType,
    )
  ) {
    return form;
  }
  const nextCombinations = form.combinations.map((combination) =>
    combination.processingLevel === processingLevel &&
    combination.entryType === entryType
      ? { ...combination, isEnabled: enabled }
      : combination,
  );
  const withCombos: VisaWorkspaceFormState = {
    ...form,
    combinations: nextCombinations,
  };
  return enabled
    ? ensureVisaPriceRuleSet(withCombos, processingLevel, entryType)
    : withCombos;
}

export function updateVisaPriceRuleRows(
  form: VisaWorkspaceFormState,
  processingLevel: VisaProcessingLevel,
  entryType: EntryType,
  rows: PriceRuleFormRow[],
): VisaWorkspaceFormState {
  const exists = form.priceRules.some(
    (set) =>
      set.processingLevel === processingLevel &&
      set.entryType === entryType,
  );
  if (!exists) {
    return {
      ...form,
      priceRules: [
        ...form.priceRules,
        { processingLevel, entryType, rows },
      ],
    };
  }
  return {
    ...form,
    priceRules: form.priceRules.map((set) =>
      set.processingLevel === processingLevel &&
      set.entryType === entryType
        ? { ...set, rows }
        : set,
    ),
  };
}

export function enabledVisaPriceRuleSets(
  form: VisaWorkspaceFormState,
): VisaPriceRuleSetForm[] {
  const enabledKeys = new Set(
    sanitizeVisaCombinationForms(
      form.combinations,
      form.processingOptions,
      form.entryOptions,
    )
      .filter((combination) => combination.isEnabled)
      .map((combination) =>
        combinationKey(combination.processingLevel, combination.entryType),
      ),
  );
  return form.priceRules
    .filter((set) =>
      enabledKeys.has(combinationKey(set.processingLevel, set.entryType)),
    )
    .sort(
      (left, right) =>
        processingLevelOrder(left.processingLevel) -
          processingLevelOrder(right.processingLevel) ||
        entryTypeOrder(left.entryType) - entryTypeOrder(right.entryType),
    );
}

function canonicalProcessingOptions(
  options: readonly VisaProcessingOption[],
): unknown {
  return normalizeVisaProcessingOptions(options).map((option) => ({
    processingLevel: option.processingLevel,
    isEnabled: option.isEnabled,
    processingDuration: option.processingDuration ?? null,
    processingDurationUnit: option.processingDurationUnit ?? null,
  }));
}

function canonicalEntryOptions(
  options: readonly VisaEntryOption[],
): unknown {
  return normalizeVisaEntryOptions(options).map((option) => ({
    entryType: option.entryType,
    isEnabled: option.isEnabled,
    validityDays: option.validityDays ?? null,
    permittedStayDays: option.permittedStayDays ?? null,
  }));
}

function canonicalCombinations(
  combinations: readonly VisaCombination[],
): unknown {
  return normalizeVisaCombinations(combinations).map((combination) => ({
    processingLevel: combination.processingLevel,
    entryType: combination.entryType,
    isEnabled: combination.isEnabled,
  }));
}

function canonicalPriceRules(config: VisaConfiguration): unknown {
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

export function visaProcessingOptionsEqual(
  left: readonly VisaProcessingOption[],
  right: readonly VisaProcessingOption[],
): boolean {
  return (
    JSON.stringify(canonicalProcessingOptions(left)) ===
    JSON.stringify(canonicalProcessingOptions(right))
  );
}

export function visaEntryOptionsEqual(
  left: readonly VisaEntryOption[],
  right: readonly VisaEntryOption[],
): boolean {
  return (
    JSON.stringify(canonicalEntryOptions(left)) ===
    JSON.stringify(canonicalEntryOptions(right))
  );
}

export function visaCombinationsEqual(
  left: readonly VisaCombination[],
  right: readonly VisaCombination[],
): boolean {
  return (
    JSON.stringify(canonicalCombinations(left)) ===
    JSON.stringify(canonicalCombinations(right))
  );
}

export function visaPriceRulesSetsEqual(
  left: VisaConfiguration,
  right: VisaConfiguration,
): boolean {
  return (
    JSON.stringify(canonicalPriceRules(left)) ===
    JSON.stringify(canonicalPriceRules(right))
  );
}

export function visaSectionDiffs(
  left: VisaConfiguration,
  right: VisaConfiguration,
): VisaSectionDiffs {
  return {
    processing: !visaProcessingOptionsEqual(
      left.processingOptions,
      right.processingOptions,
    ),
    entry: !visaEntryOptionsEqual(left.entryOptions, right.entryOptions),
    combinations: !visaCombinationsEqual(
      left.combinations,
      right.combinations,
    ),
    pricing: !visaPriceRulesSetsEqual(left, right),
  };
}

// Compares local price rows with the last persisted rules so a re-enabled
// combination keeps unsaved pricing marked dirty until it is saved.
export function visaPriceRowsDifferFromPersisted(
  rows: readonly PriceRuleFormRow[],
  persistedRules: readonly AgePriceRule[],
): boolean {
  const parse = parsePriceRuleRows(rows);
  if (parse.ok) {
    const canonical = (rules: readonly AgePriceRule[]) =>
      JSON.stringify(
        [...rules]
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
      );
    return canonical(parse.parsed) !== canonical(persistedRules);
  }
  return rows.some(
    (row) =>
      row.minAge.trim() !== "0" ||
      row.maxAge.trim() !== "" ||
      row.governmentFee.trim() !== "" ||
      row.serviceFee.trim() !== "",
  );
}

export {
  VISA_PROCESSING_DURATION_UNITS,
  VISA_PROCESSING_DURATION_UNIT_LABELS,
  VISA_PROCESSING_LEVELS,
  VISA_PROCESSING_LEVEL_LABELS,
};
