"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { GeneralTab } from "@/components/admin/services/workspace/general-tab";
import { PricingTab } from "@/components/admin/services/workspace/pricing-tab";
import { ProcessingTab } from "@/components/admin/services/workspace/processing-tab";
import { RequirementsTab } from "@/components/admin/services/workspace/requirements-tab";
import { ReviewTab } from "@/components/admin/services/workspace/review-tab";
import { VisaCombinationsTab } from "@/components/admin/services/workspace/visa-combinations-tab";
import { VisaEntryTravelTab } from "@/components/admin/services/workspace/visa-entry-travel-tab";
import { VisaPricingTab } from "@/components/admin/services/workspace/visa-pricing-tab";
import { VisaProcessingTab } from "@/components/admin/services/workspace/visa-processing-tab";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  applyPendingChangesAction,
  applyRequirementDraftAction,
  saveGeneralConfigAction,
  savePriceRulesAction,
  saveProcessingConfigAction,
  saveRequirementDraftAction,
  saveVisaCombinationsAction,
  saveVisaEntryOptionsAction,
  saveVisaPriceRulesAction,
  saveVisaProcessingOptionsAction,
  setServiceActiveManagedAction,
} from "@/lib/services/actions";
import { createDocumentTypeAction } from "@/lib/services/document-library-actions";
import { validateRequirementDocumentTypeActivity } from "@/lib/services/document-library-rules";
import {
  SERVICE_WORKSPACE_TABS,
  VISA_WORKSPACE_TABS,
  type ServiceWorkspaceTab,
} from "@/lib/services/pricing-rules";
import {
  requirementSnapshotsEqual,
  validateRequirementDraft,
  type ServiceRequirement,
} from "@/lib/services/requirement-rules";
import { routeHref } from "@/lib/services/route-rules";
import {
  firstZodMessage,
  generalConfigSchema,
  processingConfigSchema,
  zodFieldErrors,
} from "@/lib/services/schemas";
import {
  SERVICE_TYPE_LABELS,
  type ServiceType,
} from "@/lib/services/service-rules";
import { combinationKey, type VisaProcessingLevel } from "@/lib/services/visa-config-rules";
import {
  applyVisaEntryOptionsForm,
  applyVisaProcessingOptionsForm,
  emptyVisaConfiguration,
  setVisaCombinationEnabled,
  updateVisaPriceRuleRows,
  validateVisaWorkspaceForm,
  visaConfigurationToFormState,
  visaCombinationsEqual,
  visaEntryOptionsEqual,
  visaFormToConfiguration,
  visaPriceRowsDifferFromPersisted,
  visaProcessingOptionsEqual,
  visaSectionDiffs,
  type VisaEntryOptionForm,
  type VisaProcessingOptionForm,
  type VisaWorkspaceFormState,
} from "@/lib/services/visa-workspace-form";
import {
  persistedOperationsFromConfig,
  persistedPriceRulesFromConfig,
  saveVisaOperationsDraft,
  saveVisaPricingDraft,
  type PersistedVisaOperations,
  type PersistedVisaPriceRules,
  type VisaOperationsSaveOutcome,
  type VisaSaveCallbacks,
} from "@/lib/services/visa-workspace-save";
import type {
  DocumentCategoryOption,
  DocumentTypeOption,
  ServiceConfigValues,
  ServiceGeneralInput,
  ServicePendingSections,
  ServiceProcessingInput,
  ServiceRequirementInput,
  ServiceSaveStatus,
  ServiceWorkspaceData,
  VisaConfiguration,
  WorkspaceMutationResult,
} from "@/lib/services/types";
import {
  configToGeneralInput,
  configToProcessingInput,
  normalizeRequirementsForSave,
  parsePriceRuleRows,
  priceRulesToFormRows,
  requirementsToInputs,
  type PriceRuleFormRow,
} from "@/lib/services/workspace-form";
import { cn } from "@/lib/utils";

const AUTOSAVE_DELAY_MS = 900;

type Section =
  | "general"
  | "processing"
  | "entry"
  | "combinations"
  | "pricing"
  | "requirements";

type DirtyState = Record<Section, boolean>;
type FieldErrorMap = Partial<Record<Section, Record<string, string>>>;
type SaveOutcome = "idle" | "ok" | "failed";
type SaveState = {
  inFlight: number;
  outcome: SaveOutcome;
  message: string | null;
  error: string | null;
};

function initialConfig(service: ServiceWorkspaceData): ServiceConfigValues {
  return service.isActive && service.pendingConfig
    ? service.pendingConfig
    : service.effectiveConfig;
}

function initialVisaConfiguration(
  service: ServiceWorkspaceData,
): VisaConfiguration {
  const visaConfig = service.visaConfig;
  if (!visaConfig) return emptyVisaConfiguration();
  if (service.isActive && visaConfig.pending) return visaConfig.pending;
  return visaConfig.effective;
}

function emptyDirtyState(): DirtyState {
  return {
    general: false,
    processing: false,
    entry: false,
    combinations: false,
    pricing: false,
    requirements: false,
  };
}

function processingInputForService(
  serviceType: ServiceType,
  config: ServiceConfigValues,
): ServiceProcessingInput {
  const input = configToProcessingInput(config);
  if (serviceType === "digital_arrival_card") {
    return {
      ...input,
      visaValidityDays: "",
      permittedStayDays: "",
      entryType: "",
    };
  }
  return input;
}

function processingInputsEqual(
  left: ServiceProcessingInput,
  right: ServiceProcessingInput,
): boolean {
  return (
    left.processingTimeMinDays === right.processingTimeMinDays &&
    left.processingTimeMaxDays === right.processingTimeMaxDays &&
    left.processingTimeUnit === right.processingTimeUnit &&
    left.visaValidityDays === right.visaValidityDays &&
    left.permittedStayDays === right.permittedStayDays &&
    left.entryType === right.entryType
  );
}

function generalInputsEqual(
  left: ServiceGeneralInput,
  right: ServiceGeneralInput,
): boolean {
  return (
    left.titleEn === right.titleEn &&
    left.titleAr === right.titleAr &&
    left.descriptionEn === right.descriptionEn &&
    left.descriptionAr === right.descriptionAr
  );
}

function requirementValidationErrors(
  requirements: readonly ServiceRequirementInput[],
  documentTypes: readonly DocumentTypeOption[],
): Record<string, string> {
  const validation = validateRequirementDraft(
    requirements as unknown as ServiceRequirement[],
    documentTypes.map((type) => type.key),
  );
  const activityValidation = validateRequirementDocumentTypeActivity(
    requirements as unknown as ServiceRequirement[],
    documentTypes,
  );
  const fieldErrors: Record<string, string> = {};
  for (const error of [...validation.errors, ...activityValidation.errors]) {
    const prefix =
      typeof error.index === "number"
        ? `requirements.${error.index}`
        : "requirements";
    const key = error.field ? `${prefix}.${error.field}` : prefix;
    if (!(key in fieldErrors)) fieldErrors[key] = error.message;
  }
  return fieldErrors;
}

function StatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <span
      data-service-status={isActive ? "active" : "inactive"}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
        isActive
          ? "bg-primary/10 text-brand-navy"
          : "bg-muted text-muted-foreground",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          isActive ? "bg-primary" : "bg-muted-foreground/60",
        )}
      />
      {isActive ? "Active" : "Inactive"}
    </span>
  );
}

function SaveIndicator({
  status,
  error,
  anyDirty,
  onRetry,
}: {
  status: ServiceSaveStatus;
  error: string | null;
  anyDirty: boolean;
  onRetry: () => void;
}) {
  const label =
    status === "saving"
      ? "Saving..."
      : status === "failed"
        ? "Save failed"
        : status === "saved"
          ? "Saved"
          : anyDirty
            ? "Unsaved changes"
            : "All changes saved";
  return (
    <div className="flex items-center gap-2">
      <p
        role="status"
        aria-live="polite"
        data-save-status={status}
        title={status === "failed" && error ? error : undefined}
        className={cn(
          "text-xs font-medium",
          status === "failed"
            ? "text-destructive"
            : status === "saving"
              ? "text-muted-foreground"
              : "text-muted-foreground",
        )}
      >
        {label}
      </p>
      {status === "failed" || anyDirty ? (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          Save now
        </Button>
      ) : null}
    </div>
  );
}

export function ServiceWorkspace({
  service,
  notice,
}: {
  service: ServiceWorkspaceData;
  notice: "created" | null;
}) {
  const router = useRouter();
  const isVisa = service.serviceType === "visa";
  const startConfig = initialConfig(service);
  const effectiveVisaConfig = isVisa
    ? (service.visaConfig?.effective ?? emptyVisaConfiguration())
    : emptyVisaConfiguration();
  const startVisaConfig = isVisa
    ? initialVisaConfiguration(service)
    : emptyVisaConfiguration();

  const [general, setGeneralState] = useState<ServiceGeneralInput>(() =>
    configToGeneralInput(startConfig),
  );
  const [processing, setProcessingState] = useState<ServiceProcessingInput>(
    () => processingInputForService(service.serviceType, startConfig),
  );
  const [priceRows, setPriceRowsState] = useState<PriceRuleFormRow[]>(() =>
    priceRulesToFormRows(
      service.isActive && service.pendingPriceRules
        ? service.pendingPriceRules
        : service.effectivePriceRules,
    ),
  );
  const [requirements, setRequirementsState] = useState<ServiceRequirementInput[]>(
    () => requirementsToInputs(service.requirementDraft),
  );
  const [documentTypes, setDocumentTypes] = useState<DocumentTypeOption[]>(
    () => service.documentTypes,
  );
  const [documentCategories, setDocumentCategories] = useState<
    DocumentCategoryOption[]
  >(() => service.documentCategories);
  const [visaForm, setVisaFormState] = useState<VisaWorkspaceFormState>(() =>
    visaConfigurationToFormState(startVisaConfig),
  );
  const [visaPendingMode, setVisaPendingMode] = useState<boolean>(() =>
    Boolean(
      service.isActive &&
        service.visaConfig &&
        (service.visaConfig.pendingConfigStateExists ||
          service.visaConfig.hasPendingChanges),
    ),
  );
  const [visaPendingStateReady, setVisaPendingStateReady] = useState<boolean>(
    () =>
      !(
        service.isActive &&
        service.visaConfig !== null &&
        service.visaConfig.hasPendingChanges &&
        !service.visaConfig.pendingConfigStateExists
      ),
  );

  const [pendingConfigSaved, setPendingConfigSaved] = useState(
    Boolean(service.isActive && service.pendingConfig),
  );
  const [pendingPricingSaved, setPendingPricingSaved] = useState(
    Boolean(
      service.isActive &&
        service.pendingPriceRules &&
        service.pendingPriceRules.length > 0,
    ),
  );

  const [activeTab, setActiveTab] = useState<ServiceWorkspaceTab>("general");
  const [dirty, setDirtyState] = useState<DirtyState>(() => emptyDirtyState());
  const [fieldErrors, setFieldErrors] = useState<FieldErrorMap>({});
  const [save, setSave] = useState<SaveState>({
    inFlight: 0,
    outcome: "idle",
    message: null,
    error: null,
  });
  const [actionPending, setActionPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);

  const dirtyRef = useRef<DirtyState>(dirty);
  const versionRef = useRef<Record<Section, number>>({
    general: 0,
    processing: 0,
    entry: 0,
    combinations: 0,
    pricing: 0,
    requirements: 0,
  });
  const inFlightRef = useRef(0);
  const latestRef = useRef({
    general,
    processing,
    priceRows,
    requirements,
    visaForm,
  });
  const documentTypesRef = useRef(documentTypes);
  const serviceRef = useRef(service);
  const needsSyncRef = useRef(false);
  const tabButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const visaPersistedRef = useRef<PersistedVisaOperations>(
    persistedOperationsFromConfig(startVisaConfig),
  );
  const visaPersistedPriceRef = useRef<PersistedVisaPriceRules>(
    persistedPriceRulesFromConfig(startVisaConfig),
  );
  const dirtyPriceKeysRef = useRef<Set<string>>(new Set());
  const visaSaveChainRef = useRef<Promise<void>>(Promise.resolve());
  const visaPendingStateReadyRef = useRef(visaPendingStateReady);

  useEffect(() => {
    documentTypesRef.current = documentTypes;
  }, [documentTypes]);

  useEffect(() => {
    visaPendingStateReadyRef.current = visaPendingStateReady;
  }, [visaPendingStateReady]);

  function updateDirty(section: Section, value: boolean) {
    if (dirtyRef.current[section] === value) return;
    dirtyRef.current = { ...dirtyRef.current, [section]: value };
    setDirtyState(dirtyRef.current);
  }

  function markDirty(section: Section) {
    versionRef.current[section] += 1;
    updateDirty(section, true);
    setSave((previous) =>
      previous.outcome === "failed"
        ? { ...previous, outcome: "idle", error: null }
        : previous,
    );
  }

  function setGeneral(next: ServiceGeneralInput) {
    latestRef.current.general = next;
    setGeneralState(next);
    markDirty("general");
  }

  function setProcessing(next: ServiceProcessingInput) {
    latestRef.current.processing = next;
    setProcessingState(next);
    markDirty("processing");
  }

  function setPriceRows(next: PriceRuleFormRow[]) {
    latestRef.current.priceRows = next;
    setPriceRowsState(next);
    markDirty("pricing");
  }

  function setRequirements(next: ServiceRequirementInput[]) {
    latestRef.current.requirements = next;
    setRequirementsState(next);
    markDirty("requirements");
  }

  function setVisaForm(next: VisaWorkspaceFormState, sections: Section[]) {
    latestRef.current.visaForm = next;
    setVisaFormState(next);
    for (const section of new Set(sections)) {
      markDirty(section);
    }
  }

  function handleVisaProcessingChange(nextProcessing: VisaProcessingOptionForm[]) {
    const current = latestRef.current.visaForm;
    const next = applyVisaProcessingOptionsForm(current, nextProcessing);
    const combosChanged = !visaCombinationsEqual(
      current.combinations,
      next.combinations,
    );
    setVisaForm(
      next,
      combosChanged ? ["processing", "combinations"] : ["processing"],
    );
  }

  function handleVisaEntryChange(nextEntry: VisaEntryOptionForm[]) {
    const current = latestRef.current.visaForm;
    const next = applyVisaEntryOptionsForm(current, nextEntry);
    const combosChanged = !visaCombinationsEqual(
      current.combinations,
      next.combinations,
    );
    setVisaForm(next, combosChanged ? ["entry", "combinations"] : ["entry"]);
  }

  function handleVisaCombinationToggle(
    processingLevel: VisaProcessingLevel,
    entryType: VisaEntryOptionForm["entryType"],
    enabled: boolean,
  ) {
    const current = latestRef.current.visaForm;
    const next = setVisaCombinationEnabled(
      current,
      processingLevel,
      entryType,
      enabled,
    );
    if (next === current) return;
    const key = combinationKey(processingLevel, entryType);
    const sections: Section[] = ["combinations"];
    if (enabled) {
      const set = next.priceRules.find(
        (candidate) =>
          combinationKey(candidate.processingLevel, candidate.entryType) ===
          key,
      );
      const persistedRules = visaPersistedPriceRef.current[key] ?? [];
      if (
        set &&
        visaPriceRowsDifferFromPersisted(set.rows, persistedRules)
      ) {
        dirtyPriceKeysRef.current.add(key);
        sections.push("pricing");
      }
    } else {
      dirtyPriceKeysRef.current.delete(key);
    }
    setVisaForm(next, sections);
  }

  function handleVisaPriceRowsChange(
    processingLevel: VisaProcessingLevel,
    entryType: VisaEntryOptionForm["entryType"],
    rows: PriceRuleFormRow[],
  ) {
    const current = latestRef.current.visaForm;
    const next = updateVisaPriceRuleRows(
      current,
      processingLevel,
      entryType,
      rows,
    );
    dirtyPriceKeysRef.current.add(combinationKey(processingLevel, entryType));
    setVisaForm(next, ["pricing"]);
  }

  function beginSave() {
    inFlightRef.current += 1;
    setSave((previous) => ({
      ...previous,
      inFlight: previous.inFlight + 1,
      error: null,
    }));
  }

  function finishSave(ok: boolean, message: string | null, error: string | null) {
    inFlightRef.current = Math.max(0, inFlightRef.current - 1);
    setSave((previous) => ({
      inFlight: Math.max(0, previous.inFlight - 1),
      outcome: ok ? "ok" : "failed",
      message: ok ? message : previous.message,
      error: ok ? null : error,
    }));
  }

  function failWithoutRequest(
    section: Section,
    message: string,
    errors?: Record<string, string>,
  ) {
    setFieldErrors((previous) => ({ ...previous, [section]: errors ?? {} }));
    setSave((previous) => ({
      ...previous,
      outcome: "failed",
      error: message,
    }));
  }

  async function saveGeneralValue(value: ServiceGeneralInput) {
    const version = versionRef.current.general;
    const parsed = generalConfigSchema.safeParse(value);
    if (!parsed.success) {
      failWithoutRequest(
        "general",
        firstZodMessage(parsed.error, "Please check the highlighted fields."),
        zodFieldErrors(parsed.error),
      );
      return;
    }
    beginSave();
    try {
      const result = await saveGeneralConfigAction(service.id, value);
      if (!result.ok) {
        setFieldErrors((previous) => ({
          ...previous,
          general: result.fieldErrors ?? {},
        }));
        finishSave(false, null, result.message);
        return;
      }
      setFieldErrors((previous) => ({ ...previous, general: {} }));
      if (result.mode === "pending") setPendingConfigSaved(true);
      if (versionRef.current.general === version) updateDirty("general", false);
      finishSave(true, result.message, null);
    } catch {
      finishSave(false, null, "Something went wrong. Please try again.");
    }
  }

  async function saveProcessingValue(value: ServiceProcessingInput) {
    // Visa processing, entry, and travel settings are saved through the
    // normalized Visa configuration actions only.
    if (service.serviceType !== "digital_arrival_card") return;
    const version = versionRef.current.processing;
    const parsed = processingConfigSchema.safeParse(value);
    if (!parsed.success) {
      failWithoutRequest(
        "processing",
        firstZodMessage(parsed.error, "Please check the highlighted fields."),
        zodFieldErrors(parsed.error),
      );
      return;
    }
    if (
      service.serviceType === "digital_arrival_card" &&
      (parsed.data.visaValidityDays !== null ||
        parsed.data.permittedStayDays !== null ||
        parsed.data.entryType !== "")
    ) {
      failWithoutRequest(
        "processing",
        "Visa-specific travel fields are not allowed for Digital Arrival Card services.",
        {
          visaValidityDays:
            "Visa-specific travel fields are not allowed for Digital Arrival Card services.",
        },
      );
      return;
    }
    beginSave();
    try {
      const result = await saveProcessingConfigAction(
        service.id,
        service.serviceType,
        value,
      );
      if (!result.ok) {
        setFieldErrors((previous) => ({
          ...previous,
          processing: result.fieldErrors ?? {},
        }));
        finishSave(false, null, result.message);
        return;
      }
      setFieldErrors((previous) => ({ ...previous, processing: {} }));
      if (result.mode === "pending") setPendingConfigSaved(true);
      if (versionRef.current.processing === version) {
        updateDirty("processing", false);
      }
      finishSave(true, result.message, null);
    } catch {
      finishSave(false, null, "Something went wrong. Please try again.");
    }
  }

  async function savePricingValue(rows: PriceRuleFormRow[]) {
    const version = versionRef.current.pricing;
    const parsed = parsePriceRuleRows(rows);
    if (!parsed.ok) {
      failWithoutRequest(
        "pricing",
        parsed.errors[0] ?? "Please check the age price rules.",
        parsed.fieldErrors,
      );
      return;
    }
    beginSave();
    try {
      const result = await savePriceRulesAction(service.id, parsed.rules);
      if (!result.ok) {
        setFieldErrors((previous) => ({
          ...previous,
          pricing: result.fieldErrors ?? {},
        }));
        finishSave(false, null, result.message);
        return;
      }
      setFieldErrors((previous) => ({ ...previous, pricing: {} }));
      if (result.mode === "pending") setPendingPricingSaved(true);
      if (versionRef.current.pricing === version) updateDirty("pricing", false);
      finishSave(true, result.message, null);
    } catch {
      finishSave(false, null, "Something went wrong. Please try again.");
    }
  }

  async function saveRequirementsValue(items: ServiceRequirementInput[]) {
    const version = versionRef.current.requirements;
    const normalized = normalizeRequirementsForSave(items);
    const fieldErrorsMap = requirementValidationErrors(
      normalized,
      documentTypesRef.current,
    );
    if (Object.keys(fieldErrorsMap).length > 0) {
      failWithoutRequest(
        "requirements",
        Object.values(fieldErrorsMap)[0] ??
          "Please check the highlighted requirements.",
        fieldErrorsMap,
      );
      return;
    }
    beginSave();
    try {
      const result = await saveRequirementDraftAction(service.id, normalized);
      if (!result.ok) {
        setFieldErrors((previous) => ({
          ...previous,
          requirements: result.fieldErrors ?? {},
        }));
        finishSave(false, null, result.message);
        return;
      }
      setFieldErrors((previous) => ({ ...previous, requirements: {} }));
      if (versionRef.current.requirements === version) {
        updateDirty("requirements", false);
      }
      finishSave(true, result.message, null);
    } catch {
      finishSave(false, null, "Something went wrong. Please try again.");
    }
  }

  function buildVisaCallbacks(): VisaSaveCallbacks {
    return {
      saveProcessing: (options) =>
        saveVisaProcessingOptionsAction(service.id, [...options]),
      saveEntry: (options) =>
        saveVisaEntryOptionsAction(service.id, [...options]),
      saveCombinations: (combinations) =>
        saveVisaCombinationsAction(service.id, [...combinations]),
      savePriceRules: (processingLevel, entryType, rules) =>
        saveVisaPriceRulesAction(
          service.id,
          processingLevel,
          entryType,
          [...rules],
        ),
    };
  }

  function applyOperationsOutcomeState(
    outcome: VisaOperationsSaveOutcome,
    versions: {
      processing: number;
      entry: number;
      combinations: number;
    },
  ) {
    visaPersistedRef.current = outcome.persisted;
    if (outcome.mode === "pending") {
      setVisaPendingMode(true);
      if (!visaPendingStateReadyRef.current) {
        visaPendingStateReadyRef.current = true;
        setVisaPendingStateReady(true);
      }
    }
    setFieldErrors((previous) => ({
      ...previous,
      processing: outcome.sectionFieldErrors.processing,
      entry: outcome.sectionFieldErrors.entry,
      combinations: outcome.sectionFieldErrors.combinations,
    }));
    if (!outcome.target) return;
    if (
      visaProcessingOptionsEqual(
        outcome.target.processingOptions,
        outcome.persisted.processingOptions,
      ) &&
      versionRef.current.processing === versions.processing
    ) {
      updateDirty("processing", false);
    }
    if (
      visaEntryOptionsEqual(
        outcome.target.entryOptions,
        outcome.persisted.entryOptions,
      ) &&
      versionRef.current.entry === versions.entry
    ) {
      updateDirty("entry", false);
    }
    if (
      visaCombinationsEqual(
        outcome.target.combinations,
        outcome.persisted.combinations,
      ) &&
      versionRef.current.combinations === versions.combinations
    ) {
      updateDirty("combinations", false);
    }
  }

  async function runVisaOperationsCore(): Promise<{
    ok: boolean;
    message: string | null;
  }> {
    const versions = {
      processing: versionRef.current.processing,
      entry: versionRef.current.entry,
      combinations: versionRef.current.combinations,
    };
    const outcome = await saveVisaOperationsDraft(
      {
        form: latestRef.current.visaForm,
        persisted: visaPersistedRef.current,
      },
      buildVisaCallbacks(),
    );
    applyOperationsOutcomeState(outcome, versions);
    if (!outcome.ok) {
      return {
        ok: false,
        message:
          outcome.errors[0] ?? "Please check the Visa configuration.",
      };
    }
    return {
      ok: true,
      message:
        outcome.mode === "pending"
          ? "Saved as pending changes."
          : "Visa configuration saved.",
    };
  }

  async function runVisaPricingCore(): Promise<{
    ok: boolean;
    message: string | null;
  }> {
    const versions = {
      processing: versionRef.current.processing,
      entry: versionRef.current.entry,
      combinations: versionRef.current.combinations,
    };
    const pricingVersion = versionRef.current.pricing;
    const dirtyKeys = [...dirtyPriceKeysRef.current];
    const outcome = await saveVisaPricingDraft(
      {
        form: latestRef.current.visaForm,
        persistedOperations: visaPersistedRef.current,
        persistedPriceRules: visaPersistedPriceRef.current,
        dirtyKeys,
      },
      buildVisaCallbacks(),
    );
    applyOperationsOutcomeState(outcome.operations, versions);
    visaPersistedPriceRef.current = outcome.persistedPriceRules;
    if (outcome.mode === "pending") {
      setVisaPendingMode(true);
      if (!visaPendingStateReadyRef.current) {
        visaPendingStateReadyRef.current = true;
        setVisaPendingStateReady(true);
      }
    }
    if (outcome.operations.ok) {
      setFieldErrors((previous) => ({
        ...previous,
        pricing: outcome.pricingFieldErrors,
      }));
    }
    if (versionRef.current.pricing === pricingVersion) {
      dirtyPriceKeysRef.current = new Set(outcome.remainingDirtyKeys);
      updateDirty("pricing", dirtyPriceKeysRef.current.size > 0);
    } else {
      updateDirty("pricing", true);
    }
    if (!outcome.ok) {
      return {
        ok: false,
        message:
          outcome.errors[0] ?? "Please check the Visa pricing rules.",
      };
    }
    return {
      ok: true,
      message:
        outcome.mode === "pending"
          ? "Saved as pending changes."
          : "Visa pricing saved.",
    };
  }

  function enqueueVisaSave<T>(task: () => Promise<T>): Promise<T> {
    const run = visaSaveChainRef.current.then(task, task);
    visaSaveChainRef.current = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function saveVisaOperationsValue() {
    beginSave();
    try {
      const result = await enqueueVisaSave(runVisaOperationsCore);
      finishSave(
        result.ok,
        result.ok ? result.message : null,
        result.ok ? null : result.message,
      );
    } catch {
      finishSave(false, null, "Something went wrong. Please try again.");
    }
  }

  async function saveVisaPricingValue() {
    beginSave();
    try {
      const result = await enqueueVisaSave(runVisaPricingCore);
      finishSave(
        result.ok,
        result.ok ? result.message : null,
        result.ok ? null : result.message,
      );
    } catch {
      finishSave(false, null, "Something went wrong. Please try again.");
    }
  }

  const saveGeneralRef = useRef(saveGeneralValue);
  const saveProcessingRef = useRef(saveProcessingValue);
  const savePricingRef = useRef(savePricingValue);
  const saveRequirementsRef = useRef(saveRequirementsValue);
  const saveVisaOperationsRef = useRef(saveVisaOperationsValue);
  const saveVisaPricingRef = useRef(saveVisaPricingValue);
  const resetRef = useRef(resetFromService);

  function resetFromService(next: ServiceWorkspaceData) {
    const config = initialConfig(next);
    const nextGeneral = configToGeneralInput(config);
    const nextProcessing = processingInputForService(
      next.serviceType,
      config,
    );
    const nextPriceRows = priceRulesToFormRows(
      next.isActive && next.pendingPriceRules
        ? next.pendingPriceRules
        : next.effectivePriceRules,
    );
    const nextRequirements = requirementsToInputs(next.requirementDraft);
    const nextIsVisa = next.serviceType === "visa";
    const nextVisaConfig = nextIsVisa
      ? initialVisaConfiguration(next)
      : emptyVisaConfiguration();
    const nextVisaForm = visaConfigurationToFormState(nextVisaConfig);

    latestRef.current = {
      general: nextGeneral,
      processing: nextProcessing,
      priceRows: nextPriceRows,
      requirements: nextRequirements,
      visaForm: nextVisaForm,
    };
    setGeneralState(nextGeneral);
    setProcessingState(nextProcessing);
    setPriceRowsState(nextPriceRows);
    setRequirementsState(nextRequirements);
    setVisaFormState(nextVisaForm);
    setDocumentTypes(next.documentTypes);
    setDocumentCategories(next.documentCategories);
    visaPersistedRef.current = persistedOperationsFromConfig(nextVisaConfig);
    visaPersistedPriceRef.current = persistedPriceRulesFromConfig(nextVisaConfig);
    dirtyPriceKeysRef.current = new Set();
    setVisaPendingMode(
      Boolean(
        next.isActive &&
          next.visaConfig &&
          (next.visaConfig.pendingConfigStateExists ||
            next.visaConfig.hasPendingChanges),
      ),
    );
    const nextPendingStateReady = !(
      next.isActive &&
      next.visaConfig !== null &&
      next.visaConfig?.hasPendingChanges &&
      !next.visaConfig.pendingConfigStateExists
    );
    visaPendingStateReadyRef.current = nextPendingStateReady;
    setVisaPendingStateReady(nextPendingStateReady);
    setPendingConfigSaved(Boolean(next.isActive && next.pendingConfig));
    setPendingPricingSaved(
      Boolean(
        next.isActive &&
          next.pendingPriceRules &&
          next.pendingPriceRules.length > 0,
      ),
    );
    dirtyRef.current = emptyDirtyState();
    setDirtyState(dirtyRef.current);
    setFieldErrors({});
    setSave({ inFlight: 0, outcome: "idle", message: null, error: null });
  }

  // Keep the latest save and reset callbacks reachable from timers, cleanup
  // handlers, and async actions without writing refs during render.
  useEffect(() => {
    saveGeneralRef.current = saveGeneralValue;
    saveProcessingRef.current = saveProcessingValue;
    savePricingRef.current = savePricingValue;
    saveRequirementsRef.current = saveRequirementsValue;
    saveVisaOperationsRef.current = saveVisaOperationsValue;
    saveVisaPricingRef.current = saveVisaPricingValue;
    resetRef.current = resetFromService;
  });

  // Debounced autosave per section. State lives in this component, so switching
  // tabs never unmounts or discards unsaved edits.
  useEffect(() => {
    if (!dirty.general) return;
    const timer = setTimeout(() => {
      void saveGeneralRef.current(latestRef.current.general);
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [general, dirty.general]);

  useEffect(() => {
    if (isVisa || !dirty.processing) return;
    const timer = setTimeout(() => {
      void saveProcessingRef.current(latestRef.current.processing);
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [processing, dirty.processing, isVisa]);

  useEffect(() => {
    if (isVisa || !dirty.pricing) return;
    const timer = setTimeout(() => {
      void savePricingRef.current(latestRef.current.priceRows);
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [priceRows, dirty.pricing, isVisa]);

  useEffect(() => {
    if (!dirty.requirements) return;
    const timer = setTimeout(() => {
      void saveRequirementsRef.current(latestRef.current.requirements);
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [requirements, dirty.requirements]);

  useEffect(() => {
    if (
      !isVisa ||
      !(dirty.processing || dirty.entry || dirty.combinations)
    ) {
      return;
    }
    const timer = setTimeout(() => {
      void saveVisaOperationsRef.current();
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [
    visaForm,
    dirty.processing,
    dirty.entry,
    dirty.combinations,
    isVisa,
  ]);

  useEffect(() => {
    if (!isVisa || !dirty.pricing) return;
    const timer = setTimeout(() => {
      void saveVisaPricingRef.current();
    }, AUTOSAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [visaForm, dirty.pricing, isVisa]);

  // Flush pending edits when leaving the page.
  useEffect(() => {
    return () => {
      const pending = dirtyRef.current;
      const latest = latestRef.current;
      if (pending.general) void saveGeneralRef.current(latest.general);
      if (isVisa) {
        if (pending.processing || pending.entry || pending.combinations) {
          void saveVisaOperationsRef.current();
        }
        if (pending.pricing) void saveVisaPricingRef.current();
      } else {
        if (pending.processing) {
          void saveProcessingRef.current(latest.processing);
        }
        if (pending.pricing) void savePricingRef.current(latest.priceRows);
      }
      if (pending.requirements) {
        void saveRequirementsRef.current(latest.requirements);
      }
    };
  }, [isVisa]);

  // Warn before closing or reloading with unsaved changes.
  useEffect(() => {
    function handleBeforeUnload(event: BeforeUnloadEvent) {
      const pending = dirtyRef.current;
      if (
        pending.general ||
        pending.processing ||
        pending.entry ||
        pending.combinations ||
        pending.pricing ||
        pending.requirements ||
        inFlightRef.current > 0
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => window.removeEventListener("beforeunload", handleBeforeUnload);
  }, []);

  // Reset local state from fresh server data after apply or activation.
  useEffect(() => {
    if (serviceRef.current === service) return;
    serviceRef.current = service;
    if (!needsSyncRef.current) return;
    const pending = dirtyRef.current;
    if (
      inFlightRef.current > 0 ||
      pending.general ||
      pending.processing ||
      pending.entry ||
      pending.combinations ||
      pending.pricing ||
      pending.requirements
    ) {
      return;
    }
    needsSyncRef.current = false;
    resetRef.current(service);
  }, [service]);

  async function flushDirtyNow() {
    const pending = dirtyRef.current;
    if (pending.general) {
      await saveGeneralRef.current(latestRef.current.general);
    }
    if (isVisa) {
      if (
        dirtyRef.current.processing ||
        dirtyRef.current.entry ||
        dirtyRef.current.combinations
      ) {
        await saveVisaOperationsRef.current();
      }
      if (dirtyRef.current.pricing) {
        await saveVisaPricingRef.current();
      }
    } else {
      if (pending.processing) {
        await saveProcessingRef.current(latestRef.current.processing);
      }
      if (pending.pricing) {
        await savePricingRef.current(latestRef.current.priceRows);
      }
    }
    if (dirtyRef.current.requirements) {
      await saveRequirementsRef.current(latestRef.current.requirements);
    }
  }

  function anyDirtyNow(): boolean {
    const pending = dirtyRef.current;
    return (
      pending.general ||
      pending.processing ||
      pending.entry ||
      pending.combinations ||
      pending.pricing ||
      pending.requirements
    );
  }

  async function runAction(
    action: () => Promise<WorkspaceMutationResult>,
    options: { refresh: boolean },
  ) {
    if (actionPending) return;
    setActionPending(true);
    setActionError(null);
    setActionMessage(null);
    if (options.refresh) needsSyncRef.current = true;
    try {
      const result = await action();
      if (!result.ok) {
        if (options.refresh) needsSyncRef.current = false;
        setActionError(result.message);
        return;
      }
      setActionMessage(result.message);
      if (options.refresh) router.refresh();
    } catch {
      if (options.refresh) needsSyncRef.current = false;
      setActionError("Something went wrong. Please try again.");
    } finally {
      setActionPending(false);
    }
  }

  async function prepareAction(options?: {
    requireVisaValid?: boolean;
  }): Promise<boolean> {
    if (options?.requireVisaValid && isVisa) {
      const validation = validateVisaWorkspaceForm(latestRef.current.visaForm);
      if (!validation.ok) {
        setActionError(
          validation.issues[0]?.message ??
            "Complete the Visa configuration before continuing.",
        );
        return false;
      }
    }
    await flushDirtyNow();
    if (anyDirtyNow()) {
      setActionError(
        "Some changes could not be saved. Fix the highlighted fields before continuing.",
      );
      return false;
    }
    return true;
  }

  async function handleApplyPending() {
    if (!(await prepareAction({ requireVisaValid: isVisa }))) return;
    if (
      isVisa &&
      service.isActive &&
      !visaPendingStateReadyRef.current &&
      hasPendingDisplay
    ) {
      setActionError(
        "Save the Visa configuration again so a valid pending state exists before applying changes.",
      );
      return;
    }
    await runAction(
      () => applyPendingChangesAction(service.id),
      { refresh: true },
    );
  }

  async function handleApplyRequirements() {
    if (!(await prepareAction())) return;
    await runAction(
      () => applyRequirementDraftAction(service.id),
      { refresh: true },
    );
  }

  async function handleActivate() {
    if (!(await prepareAction({ requireVisaValid: isVisa }))) return;
    await runAction(
      () => setServiceActiveManagedAction(service.id, true),
      { refresh: true },
    );
  }

  async function handleDeactivate() {
    if (!(await prepareAction())) return;
    await runAction(
      () => setServiceActiveManagedAction(service.id, false),
      { refresh: true },
    );
  }

  async function handleCreateDocumentType(input: {
    key: string;
    nameEn: string;
    nameAr: string;
    categoryKey: string;
  }): Promise<WorkspaceMutationResult> {
    const result = await createDocumentTypeAction(input);
    if (result.ok) {
      const key = input.key.trim();
      setDocumentTypes((previous) => {
        if (previous.some((type) => type.key === key)) return previous;
        return [
          ...previous,
          {
            key,
            nameEn: input.nameEn.trim(),
            nameAr: input.nameAr.trim() || null,
            categoryKey: input.categoryKey.trim(),
            isActive: true,
          },
        ].sort((left, right) => left.nameEn.localeCompare(right.nameEn));
      });
      router.refresh();
    }
    return result;
  }

  function handleRetrySave() {
    void flushDirtyNow();
  }

  // Derived pending state and requirement differences.
  const appliedRequirements = service.appliedRequirementVersion?.requirements ?? null;
  const requirementDraftDiffers = appliedRequirements
    ? !requirementSnapshotsEqual(
        requirements as unknown as ServiceRequirement[],
        appliedRequirements,
      )
    : requirements.length > 0;

  const pendingSections: ServicePendingSections = isVisa
    ? {
        general: false,
        processing: false,
        pricing: false,
        requirements: requirementDraftDiffers,
      }
    : {
        general: service.isActive && pendingConfigSaved,
        processing: service.isActive && pendingConfigSaved,
        pricing: service.isActive && pendingPricingSaved,
        requirements: requirementDraftDiffers,
      };

  const candidateVisaConfig = isVisa
    ? visaFormToConfiguration(visaForm)
    : emptyVisaConfiguration();
  const visaDiffs = isVisa
    ? visaSectionDiffs(candidateVisaConfig, effectiveVisaConfig)
    : { processing: false, entry: false, combinations: false, pricing: false };

  const anyDirty =
    dirty.general ||
    dirty.processing ||
    dirty.entry ||
    dirty.combinations ||
    dirty.pricing ||
    dirty.requirements;
  const saveStatus: ServiceSaveStatus =
    save.inFlight > 0
      ? "saving"
      : save.outcome === "failed"
        ? "failed"
        : anyDirty
          ? "idle"
          : save.outcome === "ok"
            ? "saved"
            : "idle";

  const effectiveProcessing = processingInputForService(
    service.serviceType,
    service.effectiveConfig,
  );
  const pendingGeneralDiffers =
    pendingConfigSaved &&
    !generalInputsEqual(general, configToGeneralInput(service.effectiveConfig));
  const pendingProcessingDiffers =
    pendingConfigSaved &&
    !processingInputsEqual(processing, effectiveProcessing);
  const pendingDisplay: ServicePendingSections = isVisa
    ? {
        general: service.isActive && pendingGeneralDiffers,
        processing: service.isActive && visaPendingMode && visaDiffs.processing,
        entry: service.isActive && visaPendingMode && visaDiffs.entry,
        combinations:
          service.isActive && visaPendingMode && visaDiffs.combinations,
        pricing: service.isActive && visaPendingMode && visaDiffs.pricing,
        requirements: requirementDraftDiffers,
      }
    : {
        general: service.isActive && pendingGeneralDiffers,
        processing: service.isActive && pendingProcessingDiffers,
        pricing: service.isActive && pendingPricingSaved,
        requirements: requirementDraftDiffers,
      };
  const hasPendingDisplay = isVisa
    ? Boolean(
        pendingDisplay.general ||
          pendingDisplay.processing ||
          pendingDisplay.entry ||
          pendingDisplay.combinations ||
          pendingDisplay.pricing ||
          pendingDisplay.requirements,
      )
    : Boolean(
        pendingDisplay.general ||
          pendingDisplay.processing ||
          pendingDisplay.pricing ||
          pendingDisplay.requirements ||
          (service.isActive && pendingConfigSaved),
      );
  const hasPendingChanges = isVisa
    ? hasPendingDisplay
    : Boolean(
        pendingSections.general ||
          pendingSections.processing ||
          pendingSections.pricing ||
          pendingSections.requirements,
      );

  const workspaceTabs = isVisa ? VISA_WORKSPACE_TABS : SERVICE_WORKSPACE_TABS;

  function isTabDirty(tabId: ServiceWorkspaceTab): boolean {
    if (!isVisa) {
      if (tabId === "general") return dirty.general;
      if (tabId === "processing") return dirty.processing;
      if (tabId === "pricing") return dirty.pricing;
      if (tabId === "requirements") return dirty.requirements;
      if (tabId === "review") return anyDirty;
      return false;
    }
    switch (tabId) {
      case "general":
        return dirty.general;
      case "processing":
        return dirty.processing;
      case "entry":
        return dirty.entry;
      case "combinations":
        return dirty.combinations;
      case "pricing":
        return dirty.pricing;
      case "requirements":
        return dirty.requirements;
      case "review":
        return anyDirty;
    }
  }

  function isTabPending(tabId: ServiceWorkspaceTab): boolean {
    if (tabId === "review") return hasPendingChanges;
    if (tabId === "general") return pendingDisplay.general;
    if (tabId === "processing") return pendingDisplay.processing;
    if (tabId === "entry") return Boolean(pendingDisplay.entry);
    if (tabId === "combinations") return Boolean(pendingDisplay.combinations);
    if (tabId === "pricing") return pendingDisplay.pricing;
    if (tabId === "requirements") return pendingDisplay.requirements;
    return false;
  }

  const displayTitle =
    general.titleEn.trim() || service.effectiveConfig.titleEn || "Service";

  function handleTabKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) {
    const count = workspaceTabs.length;
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight") nextIndex = (index + 1) % count;
    else if (event.key === "ArrowLeft") nextIndex = (index - 1 + count) % count;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = count - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = workspaceTabs[nextIndex];
    setActiveTab(nextTab.id);
    tabButtonRefs.current[nextIndex]?.focus();
  }

  return (
    <div data-service-workspace={service.id} className="flex flex-col gap-6">
      <AdminPageHeader
        title={displayTitle}
        description={`${SERVICE_TYPE_LABELS[service.serviceType]} · ${service.nationalityName} → ${service.destinationCountryName}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SaveIndicator
              status={saveStatus}
              error={save.error}
              anyDirty={anyDirty || saveStatus === "failed"}
              onRetry={handleRetrySave}
            />
            <Link
              href={routeHref(
                service.nationalityId,
                service.destinationCountryId,
              )}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              <ArrowLeft aria-hidden="true" />
              Back to Route
            </Link>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-2">
        <StatusBadge isActive={service.isActive} />
        {service.isActive && hasPendingDisplay ? (
          <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-1 text-xs font-semibold text-amber-900">
            Pending changes
          </span>
        ) : null}
      </div>

      {notice === "created" ? (
        <Alert className="bg-card">
          <AlertTitle>Success</AlertTitle>
          <AlertDescription>
            Service created. It is inactive until you complete its configuration
            and activate it.
          </AlertDescription>
        </Alert>
      ) : null}

      {saveStatus === "failed" && save.error ? (
        <Alert variant="destructive">
          <AlertTitle>Save failed</AlertTitle>
          <AlertDescription>{save.error}</AlertDescription>
        </Alert>
      ) : null}

      {service.isActive && hasPendingDisplay ? (
        <Alert className="bg-card">
          <AlertTitle>Pending changes</AlertTitle>
          <AlertDescription>
            This service is active. Saved changes stay pending and do not alter
            the configuration used by existing orders until you apply them in
            Review.
          </AlertDescription>
        </Alert>
      ) : null}

      {service.isActive && !pendingConfigSaved && pendingDisplay.requirements ? (
        <Alert className="bg-card">
          <AlertTitle>Requirement working copy changed</AlertTitle>
          <AlertDescription>
            Apply the requirement changes in Review to create a new requirement
            version. Existing orders keep their original version.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-col gap-4">
        <div
          role="tablist"
          aria-label="Service sections"
          className="flex flex-wrap gap-1 border-b border-border/70 pb-1"
        >
          {workspaceTabs.map((tab, index) => {
            const selected = activeTab === tab.id;
            const tabDirty = isTabDirty(tab.id);
            const tabPending = isTabPending(tab.id);
            return (
              <button
                key={tab.id}
                ref={(element) => {
                  tabButtonRefs.current[index] = element;
                }}
                type="button"
                role="tab"
                id={`workspace-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`workspace-panel-${tab.id}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                  selected
                    ? "bg-primary/10 text-brand-navy"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {tab.label}
                {tabDirty && tab.id !== "review" ? (
                  <span
                    aria-label="unsaved changes"
                    title="Unsaved changes"
                    data-tab-dirty={tab.id}
                    className="ms-1.5 inline-block size-1.5 rounded-full bg-sky-600 align-middle"
                  />
                ) : null}
                {tabPending ? (
                  <span
                    aria-label="pending changes"
                    title="Pending changes"
                    data-tab-pending={tab.id}
                    className="ms-1.5 inline-block size-1.5 rounded-full bg-amber-600 align-middle"
                  />
                ) : null}
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id={`workspace-panel-${activeTab}`}
          aria-labelledby={`workspace-tab-${activeTab}`}
          tabIndex={0}
          className="outline-none focus-visible:ring-3 focus-visible:ring-ring/30 rounded-xl"
        >
          {activeTab === "general" ? (
            <GeneralTab
              value={general}
              errors={fieldErrors.general ?? {}}
              onChange={setGeneral}
            />
          ) : null}
          {!isVisa && activeTab === "processing" ? (
            <ProcessingTab
              value={processing}
              errors={fieldErrors.processing ?? {}}
              onChange={setProcessing}
            />
          ) : null}
          {isVisa && activeTab === "processing" ? (
            <VisaProcessingTab
              value={visaForm.processingOptions}
              errors={fieldErrors.processing ?? {}}
              onChange={handleVisaProcessingChange}
            />
          ) : null}
          {isVisa && activeTab === "entry" ? (
            <VisaEntryTravelTab
              value={visaForm.entryOptions}
              errors={fieldErrors.entry ?? {}}
              onChange={handleVisaEntryChange}
            />
          ) : null}
          {isVisa && activeTab === "combinations" ? (
            <VisaCombinationsTab
              combinations={visaForm.combinations}
              processingOptions={visaForm.processingOptions}
              entryOptions={visaForm.entryOptions}
              errors={fieldErrors.combinations ?? {}}
              onToggle={handleVisaCombinationToggle}
            />
          ) : null}
          {activeTab === "pricing" ? (
            isVisa ? (
              <VisaPricingTab
                form={visaForm}
                errors={fieldErrors.pricing ?? {}}
                onChange={handleVisaPriceRowsChange}
              />
            ) : (
              <PricingTab
                rows={priceRows}
                errors={fieldErrors.pricing ?? {}}
                onChange={setPriceRows}
              />
            )
          ) : null}
          {activeTab === "requirements" ? (
            <RequirementsTab
              requirements={requirements}
              errors={fieldErrors.requirements ?? {}}
              documentTypes={documentTypes}
              documentCategories={documentCategories}
              appliedVersionNumber={
                service.appliedRequirementVersion?.versionNumber ?? null
              }
              draftDiffers={requirementDraftDiffers}
              onChange={setRequirements}
              onCreateDocumentType={handleCreateDocumentType}
            />
          ) : null}
          {activeTab === "review" ? (
            <ReviewTab
              service={service}
              general={general}
              processing={processing}
              priceRows={priceRows}
              requirements={requirements}
              pendingSections={pendingDisplay}
              requirementDraftDiffers={requirementDraftDiffers}
              savingOrDirty={anyDirty || save.inFlight > 0}
              actionPending={actionPending}
              actionError={actionError}
              actionMessage={actionMessage}
              onGoToTab={setActiveTab}
              onApplyPending={() => void handleApplyPending()}
              onApplyRequirements={() => void handleApplyRequirements()}
              onActivate={() => void handleActivate()}
              onDeactivate={() => void handleDeactivate()}
              visaState={isVisa ? visaForm : null}
              visaPendingStateReady={visaPendingStateReady}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
