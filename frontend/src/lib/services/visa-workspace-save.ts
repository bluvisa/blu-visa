// Client-safe save orchestration for the normalized Visa workspace. It never
// touches Supabase directly; the workspace passes server actions as callbacks.
// Ordering follows Migration 013 triggers:
//   - disabling a processing/entry option requires dependent enabled
//     combinations to be disabled first
//   - enabling a combination requires its processing/entry options to be
//     enabled in the target tables first
//   - saving price rules requires the combination row to exist first

import type { AgePriceRule, EntryType } from "./pricing-rules";
import { combinationKey, validateVisaCombinations } from "./visa-config-rules";
import type {
  VisaCombination,
  VisaConfiguration,
  VisaEntryOption,
  VisaPriceRuleInput,
  VisaProcessingOption,
  WorkspaceMutationResult,
} from "./types";
import {
  normalizeVisaCombinations,
  normalizeVisaEntryOptions,
  normalizeVisaProcessingOptions,
  parseVisaEntryForm,
  parseVisaProcessingForm,
  parseVisaPriceRuleRowsForCombo,
  visaFormToConfiguration,
  type VisaWorkspaceFormState,
} from "./visa-workspace-form";
import type { VisaProcessingLevel } from "./visa-config-rules";

export type PersistedVisaOperations = {
  processingOptions: VisaProcessingOption[];
  entryOptions: VisaEntryOption[];
  /** Enabled combinations only. Omitted combinations are disabled by the RPC. */
  combinations: VisaCombination[];
};

export type PersistedVisaPriceRules = Record<string, AgePriceRule[]>;

export type VisaSaveCallbacks = {
  saveProcessing: (
    options: readonly VisaProcessingOption[],
  ) => Promise<WorkspaceMutationResult>;
  saveEntry: (
    options: readonly VisaEntryOption[],
  ) => Promise<WorkspaceMutationResult>;
  saveCombinations: (
    combinations: readonly VisaCombination[],
  ) => Promise<WorkspaceMutationResult>;
  savePriceRules: (
    processingLevel: VisaProcessingLevel,
    entryType: EntryType,
    rules: readonly VisaPriceRuleInput[],
  ) => Promise<WorkspaceMutationResult>;
};

export type VisaOperationsSection = "processing" | "entry" | "combinations";

export type VisaOperationsFormErrors = {
  processing: Record<string, string>;
  entry: Record<string, string>;
  combinations: Record<string, string>;
};

export type VisaOperationsSaveOutcome = {
  ok: boolean;
  persisted: PersistedVisaOperations;
  target: PersistedVisaOperations | null;
  configuration: VisaConfiguration;
  errors: string[];
  sectionFieldErrors: VisaOperationsFormErrors;
  mode: "effective" | "pending" | null;
  failedSection: VisaOperationsSection | null;
};

export type VisaPricingSaveOutcome = {
  ok: boolean;
  operations: VisaOperationsSaveOutcome;
  persistedOperations: PersistedVisaOperations;
  persistedPriceRules: PersistedVisaPriceRules;
  remainingDirtyKeys: string[];
  savedKeys: string[];
  pricingFieldErrors: Record<string, string>;
  errors: string[];
  mode: "effective" | "pending" | null;
  failedSection: VisaOperationsSection | "pricing" | null;
  enabledCombinationKeys: string[];
};

function cloneProcessingOptions(
  options: readonly VisaProcessingOption[],
): VisaProcessingOption[] {
  return normalizeVisaProcessingOptions(options).map((option) => ({ ...option }));
}

function cloneEntryOptions(
  options: readonly VisaEntryOption[],
): VisaEntryOption[] {
  return normalizeVisaEntryOptions(options).map((option) => ({ ...option }));
}

function cloneCombinations(
  combinations: readonly VisaCombination[],
): VisaCombination[] {
  return normalizeVisaCombinations(combinations)
    .filter((combination) => combination.isEnabled)
    .map((combination) => ({ ...combination }));
}

function clonePriceRules(
  rules: readonly AgePriceRule[],
): AgePriceRule[] {
  return rules.map((rule) => ({ ...rule }));
}

export function persistedOperationsFromConfig(
  config: VisaConfiguration,
): PersistedVisaOperations {
  return {
    processingOptions: cloneProcessingOptions(config.processingOptions),
    entryOptions: cloneEntryOptions(config.entryOptions),
    combinations: cloneCombinations(config.combinations),
  };
}

export function persistedPriceRulesFromConfig(
  config: VisaConfiguration,
): PersistedVisaPriceRules {
  const result: PersistedVisaPriceRules = {};
  for (const set of config.priceRules) {
    result[combinationKey(set.processingLevel, set.entryType)] = clonePriceRules(
      set.rules,
    );
  }
  return result;
}

function processingEqual(
  left: readonly VisaProcessingOption[],
  right: readonly VisaProcessingOption[],
): boolean {
  return (
    JSON.stringify(cloneProcessingOptions(left)) ===
    JSON.stringify(cloneProcessingOptions(right))
  );
}

function entryEqual(
  left: readonly VisaEntryOption[],
  right: readonly VisaEntryOption[],
): boolean {
  return (
    JSON.stringify(cloneEntryOptions(left)) ===
    JSON.stringify(cloneEntryOptions(right))
  );
}

function combinationsEqual(
  left: readonly VisaCombination[],
  right: readonly VisaCombination[],
): boolean {
  return (
    JSON.stringify(cloneCombinations(left)) ===
    JSON.stringify(cloneCombinations(right))
  );
}

function processingEnabled(
  options: readonly VisaProcessingOption[],
  level: string,
): boolean {
  return Boolean(
    options.find(
      (option) => option.processingLevel === level && option.isEnabled,
    ),
  );
}

function entryEnabled(
  options: readonly VisaEntryOption[],
  entryType: string,
): boolean {
  return Boolean(
    options.find(
      (option) => option.entryType === entryType && option.isEnabled,
    ),
  );
}

function clonePersisted(
  persisted: PersistedVisaOperations,
): PersistedVisaOperations {
  return {
    processingOptions: cloneProcessingOptions(persisted.processingOptions),
    entryOptions: cloneEntryOptions(persisted.entryOptions),
    combinations: cloneCombinations(persisted.combinations),
  };
}

function emptyFormErrors(): VisaOperationsFormErrors {
  return { processing: {}, entry: {}, combinations: {} };
}

type ParsedOperationsTarget =
  | {
      ok: true;
      target: PersistedVisaOperations;
      configuration: VisaConfiguration;
      errors: string[];
      sectionFieldErrors: VisaOperationsFormErrors;
    }
  | {
      ok: false;
      target: null;
      configuration: VisaConfiguration;
      errors: string[];
      sectionFieldErrors: VisaOperationsFormErrors;
    };

export function parseVisaOperationsTarget(
  form: VisaWorkspaceFormState,
): ParsedOperationsTarget {
  const processing = parseVisaProcessingForm(form.processingOptions);
  const entry = parseVisaEntryForm(form.entryOptions);
  const configuration = visaFormToConfiguration(form);
  const combinationValidation = validateVisaCombinations(
    configuration.combinations,
    configuration,
  );
  const sectionFieldErrors = emptyFormErrors();
  const errors: string[] = [];

  if (!processing.ok) {
    sectionFieldErrors.processing = { ...processing.fieldErrors };
    if (Object.keys(sectionFieldErrors.processing).length === 0) {
      sectionFieldErrors.processing = {
        summary: processing.errors[0] ?? "Please check the processing options.",
      };
    }
    errors.push(...processing.errors);
  }
  if (!entry.ok) {
    sectionFieldErrors.entry = { ...entry.fieldErrors };
    if (Object.keys(sectionFieldErrors.entry).length === 0) {
      sectionFieldErrors.entry = {
        summary: entry.errors[0] ?? "Please check the entry options.",
      };
    }
    errors.push(...entry.errors);
  }
  if (!combinationValidation.ok) {
    sectionFieldErrors.combinations = {
      summary:
        combinationValidation.errors[0] ??
        "Please check the valid combinations.",
    };
    errors.push(...combinationValidation.errors);
  }

  if (errors.length > 0 || !processing.ok || !entry.ok) {
    return {
      ok: false,
      target: null,
      configuration,
      errors: [...new Set(errors)],
      sectionFieldErrors,
    };
  }

  return {
    ok: true,
    target: {
      processingOptions: cloneProcessingOptions(configuration.processingOptions),
      entryOptions: cloneEntryOptions(configuration.entryOptions),
      combinations: cloneCombinations(
        configuration.combinations.filter(
          (combination) => combination.isEnabled,
        ),
      ),
    },
    configuration,
    errors: [],
    sectionFieldErrors,
  };
}

export async function persistVisaOperations(
  previousPersisted: PersistedVisaOperations,
  target: PersistedVisaOperations,
  callbacks: Pick<
    VisaSaveCallbacks,
    "saveProcessing" | "saveEntry" | "saveCombinations"
  >,
): Promise<VisaOperationsSaveOutcome> {
  const persisted = clonePersisted(previousPersisted);
  const targetClone: PersistedVisaOperations = {
    processingOptions: cloneProcessingOptions(target.processingOptions),
    entryOptions: cloneEntryOptions(target.entryOptions),
    combinations: cloneCombinations(target.combinations),
  };
  let mode: "effective" | "pending" | null = null;
  const applyMode = (result: WorkspaceMutationResult) => {
    if (!result.ok) return;
    if (result.mode === "pending") mode = "pending";
    else if (result.mode === "effective" && mode === null) mode = "effective";
  };
  const failure = (
    failedSection: VisaOperationsSection,
    result: WorkspaceMutationResult,
    errors: string[],
    sectionFieldErrors: VisaOperationsFormErrors,
  ): VisaOperationsSaveOutcome => {
    const message =
      result.ok === false ? result.message : errors[0] ?? "Save failed.";
    if (!result.ok && result.fieldErrors) {
      sectionFieldErrors[failedSection] = { ...result.fieldErrors };
    } else {
      sectionFieldErrors[failedSection] = { summary: message };
    }
    return {
      ok: false,
      persisted,
      target: targetClone,
      configuration: { processingOptions: [], entryOptions: [], combinations: [], priceRules: [] },
      errors,
      sectionFieldErrors,
      mode,
      failedSection,
    };
  };

  const sectionFieldErrors = emptyFormErrors();
  const errors: string[] = [];

  // Step 1: if an option is being disabled while the persisted configuration
  // still has enabled combinations that depend on it, disable those
  // combinations first.
  const hasDisabledDependency = persisted.combinations.some(
    (combination) =>
      !processingEnabled(targetClone.processingOptions, combination.processingLevel) ||
      !entryEnabled(targetClone.entryOptions, combination.entryType),
  );
  if (hasDisabledDependency) {
    const intermediate = targetClone.combinations.filter(
      (combination) =>
        processingEnabled(
          persisted.processingOptions,
          combination.processingLevel,
        ) &&
        entryEnabled(persisted.entryOptions, combination.entryType),
    );
    if (!combinationsEqual(intermediate, persisted.combinations)) {
      const result = await callbacks.saveCombinations(intermediate);
      if (!result.ok) {
        errors.push(result.message);
        return failure("combinations", result, errors, sectionFieldErrors);
      }
      applyMode(result);
      persisted.combinations = cloneCombinations(intermediate);
    }
  }

  // Step 2: save options before enabling new combinations.
  if (
    !processingEqual(targetClone.processingOptions, persisted.processingOptions)
  ) {
    const result = await callbacks.saveProcessing(
      targetClone.processingOptions,
    );
    if (!result.ok) {
      errors.push(result.message);
      return failure("processing", result, errors, sectionFieldErrors);
    }
    applyMode(result);
    persisted.processingOptions = cloneProcessingOptions(
      targetClone.processingOptions,
    );
  }

  if (!entryEqual(targetClone.entryOptions, persisted.entryOptions)) {
    const result = await callbacks.saveEntry(targetClone.entryOptions);
    if (!result.ok) {
      errors.push(result.message);
      return failure("entry", result, errors, sectionFieldErrors);
    }
    applyMode(result);
    persisted.entryOptions = cloneEntryOptions(targetClone.entryOptions);
  }

  // Step 3: save the final enabled combination set.
  if (!combinationsEqual(targetClone.combinations, persisted.combinations)) {
    const result = await callbacks.saveCombinations(
      targetClone.combinations,
    );
    if (!result.ok) {
      errors.push(result.message);
      return failure("combinations", result, errors, sectionFieldErrors);
    }
    applyMode(result);
    persisted.combinations = cloneCombinations(targetClone.combinations);
  }

  return {
    ok: true,
    persisted,
    target: targetClone,
    configuration: { processingOptions: [], entryOptions: [], combinations: [], priceRules: [] },
    errors: [],
    sectionFieldErrors,
    mode,
    failedSection: null,
  };
}

export async function saveVisaOperationsDraft(
  state: {
    form: VisaWorkspaceFormState;
    persisted: PersistedVisaOperations;
  },
  callbacks: Pick<
    VisaSaveCallbacks,
    "saveProcessing" | "saveEntry" | "saveCombinations"
  >,
): Promise<VisaOperationsSaveOutcome> {
  const parsed = parseVisaOperationsTarget(state.form);
  if (!parsed.ok) {
    return {
      ok: false,
      persisted: clonePersisted(state.persisted),
      target: null,
      configuration: parsed.configuration,
      errors: parsed.errors,
      sectionFieldErrors: parsed.sectionFieldErrors,
      mode: null,
      failedSection:
        Object.keys(parsed.sectionFieldErrors.processing).length > 0
          ? "processing"
          : Object.keys(parsed.sectionFieldErrors.entry).length > 0
            ? "entry"
            : "combinations",
    };
  }
  const result = await persistVisaOperations(
    state.persisted,
    parsed.target,
    callbacks,
  );
  return {
    ...result,
    configuration: parsed.configuration,
    sectionFieldErrors:
      Object.keys(result.sectionFieldErrors.processing).length > 0 ||
      Object.keys(result.sectionFieldErrors.entry).length > 0 ||
      Object.keys(result.sectionFieldErrors.combinations).length > 0
        ? result.sectionFieldErrors
        : parsed.sectionFieldErrors,
  };
}

export async function saveVisaPricingDraft(
  state: {
    form: VisaWorkspaceFormState;
    persistedOperations: PersistedVisaOperations;
    persistedPriceRules: PersistedVisaPriceRules;
    dirtyKeys: readonly string[];
  },
  callbacks: VisaSaveCallbacks,
): Promise<VisaPricingSaveOutcome> {
  const operations = await saveVisaOperationsDraft(
    {
      form: state.form,
      persisted: state.persistedOperations,
    },
    callbacks,
  );

  const persistedPriceRules: PersistedVisaPriceRules = {};
  for (const [key, rules] of Object.entries(state.persistedPriceRules)) {
    persistedPriceRules[key] = clonePriceRules(rules);
  }

  const enabledCombinationKeys = operations.configuration.combinations
    .filter((combination) => combination.isEnabled)
    .map((combination) =>
      combinationKey(combination.processingLevel, combination.entryType),
    );
  const enabledKeys = new Set(enabledCombinationKeys);

  if (!operations.ok) {
    return {
      ok: false,
      operations,
      persistedOperations: operations.persisted,
      persistedPriceRules,
      remainingDirtyKeys: [...state.dirtyKeys],
      savedKeys: [],
      pricingFieldErrors: {},
      errors: operations.errors,
      mode: operations.mode,
      failedSection: operations.failedSection,
      enabledCombinationKeys,
    };
  }

  const errors: string[] = [];
  const pricingFieldErrors: Record<string, string> = {};
  const savedKeys: string[] = [];
  const remainingDirtyKeys: string[] = [];
  let mode = operations.mode;

  for (const key of state.dirtyKeys) {
    if (!enabledKeys.has(key)) {
      // Disabled combinations are not offered and their pricing is not saved.
      continue;
    }
    const set = state.form.priceRules.find(
      (candidate) =>
        combinationKey(candidate.processingLevel, candidate.entryType) === key,
    );
    if (!set) {
      const message = `${key}: Add complete age pricing before saving.`;
      pricingFieldErrors[`${key}.rules`] = message;
      errors.push(message);
      remainingDirtyKeys.push(key);
      continue;
    }
    const parsed = parseVisaPriceRuleRowsForCombo(
      set.processingLevel,
      set.entryType,
      set.rows,
    );
    if (!parsed.parse.ok) {
      for (const [field, message] of Object.entries(parsed.fieldErrors)) {
        pricingFieldErrors[field] = message;
      }
      const message =
        parsed.parse.errors[0] ??
        `${key}: Complete the age pricing rules.`;
      errors.push(message);
      remainingDirtyKeys.push(key);
      continue;
    }

    const result = await callbacks.savePriceRules(
      set.processingLevel,
      set.entryType,
      parsed.parse.rules,
    );
    if (!result.ok) {
      pricingFieldErrors[`${key}.rules`] = result.message;
      errors.push(result.message);
      remainingDirtyKeys.push(key);
      continue;
    }
    if (result.mode === "pending") mode = "pending";
    else if (result.mode === "effective" && mode === null) mode = "effective";
    persistedPriceRules[key] = clonePriceRules(parsed.parse.parsed);
    savedKeys.push(key);
  }

  const ok = errors.length === 0;
  return {
    ok,
    operations,
    persistedOperations: operations.persisted,
    persistedPriceRules,
    remainingDirtyKeys,
    savedKeys,
    pricingFieldErrors,
    errors,
    mode,
    failedSection: ok ? null : "pricing",
    enabledCombinationKeys,
  };
}
