import type {
  DocumentCategory,
  DocumentType,
} from "./document-library-rules";
import type {
  AgePriceRule,
  EntryType,
  ProcessingTimeUnit,
} from "./pricing-rules";
import type { ServiceRequirement } from "./requirement-rules";
import type { RouteServiceRow, RouteSummary } from "./route-rules";
import type {
  FlatFeePricingDisplay,
  VisaPricingDisplay,
} from "./service-pricing-display";
import type { ServiceType } from "./service-rules";
import type {
  VisaCombination,
  VisaConfiguration,
  VisaEntryOption,
  VisaPriceRuleSet,
  VisaProcessingOption,
} from "./visa-config-rules";

export type {
  VisaCombination,
  VisaConfiguration,
  VisaEntryOption,
  VisaPriceRuleSet,
  VisaProcessingOption,
};

export type ServiceOption = {
  id: string;
  name: string;
};

type ServiceListItemBase = {
  id: string;
  nationalityId: string;
  nationalityName: string;
  destinationCountryId: string;
  destinationCountryName: string;
  isActive: boolean;
  updatedAt: string;
};

export type VisaServiceListItem = ServiceListItemBase & {
  serviceType: "visa";
  /** Visa pricing is always reported per processing/entry combination. */
  pricing: VisaPricingDisplay;
};

export type DigitalArrivalCardServiceListItem = ServiceListItemBase & {
  serviceType: "digital_arrival_card";
  /** Existing Digital Arrival Card single-price display. */
  pricing: FlatFeePricingDisplay;
};

export type ServiceListItem =
  | VisaServiceListItem
  | DigitalArrivalCardServiceListItem;

export type ServicesSummary = {
  /** null means the data source is unavailable; it is never shown as zero. */
  total: number | null;
  active: number | null;
  inactive: number | null;
};

export type ServicesListState =
  | { status: "forbidden" }
  | { status: "unavailable"; summary: ServicesSummary }
  | {
      status: "ready";
      summary: ServicesSummary;
      services: ServiceListItem[];
    };

export type ServiceFormOptionsState =
  | { status: "forbidden" }
  | { status: "unavailable" }
  | {
      status: "ready";
      nationalities: ServiceOption[];
      countries: ServiceOption[];
    };

export type ServiceMutationResult =
  | { ok: true; serviceId: string; message: string }
  | { ok: false; message: string };

export type ServiceStatusState =
  | { status: "idle" }
  | { status: "success"; message: string }
  | { status: "error"; message: string };

// ---------------------------------------------------------------------------
// Service management workspace, routes, age pricing, and requirements
// ---------------------------------------------------------------------------

export type ServiceConfigValues = {
  titleEn: string;
  titleAr: string | null;
  descriptionEn: string | null;
  descriptionAr: string | null;
  processingTimeMinDays: number | null;
  processingTimeMaxDays: number | null;
  processingTimeUnit: ProcessingTimeUnit | null;
  visaValidityDays: number | null;
  permittedStayDays: number | null;
  entryType: EntryType | null;
};

export type AppliedRequirementVersion = {
  id: string;
  versionNumber: number;
  appliedAt: string;
  appliedBy: string | null;
  requirements: ServiceRequirement[];
};

export type DocumentCategoryOption = DocumentCategory;

export type DocumentTypeOption = DocumentType;

export type DocumentCategoryRecord = DocumentCategory & {
  createdAt: string;
  updatedAt: string;
};

export type DocumentTypeRecord = DocumentType & {
  descriptionEn: string | null;
  descriptionAr: string | null;
  icon: string | null;
  createdAt: string;
  updatedAt: string;
};

export type DocumentLibraryState =
  | { status: "forbidden" }
  | { status: "unavailable" }
  | {
      status: "ready";
      categories: DocumentCategoryRecord[];
      documentTypes: DocumentTypeRecord[];
    };

export type DocumentCategoryInput = {
  key: string;
  nameEn: string;
  nameAr: string;
};

export type DocumentTypeLibraryInput = {
  key: string;
  nameEn: string;
  nameAr: string;
  categoryKey: string;
  descriptionEn?: string;
  descriptionAr?: string;
  icon?: string;
};

export type DocumentActiveInput = {
  key: string;
  isActive: boolean;
};

export type DocumentLibraryMutationResult =
  | { ok: true; message: string }
  | { ok: false; message: string; fieldErrors?: Record<string, string> };

export type ServicePendingSections = {
  general: boolean;
  processing: boolean;
  /** Normalized Visa entry options and travel rules. */
  entry?: boolean;
  /** Normalized Visa processing/entry combination matrix. */
  combinations?: boolean;
  pricing: boolean;
  requirements: boolean;
};

// Normalized Visa configuration state loaded from the effective and pending
// tables introduced by Migration 013. Present only on Visa services.
export type VisaConfigurationState = {
  effective: VisaConfiguration;
  pending: VisaConfiguration | null;
  /** True when visa_pending_config_state marks a seeded full pending candidate. */
  pendingConfigStateExists: boolean;
  /** True when pending Visa rows or the pending state marker exist. */
  hasPendingChanges: boolean;
  /** True when the pending candidate differs from the effective configuration. */
  pendingDiffersFromEffective: boolean;
  /** Pure-rule validation of the effective configuration. */
  effectiveComplete: boolean;
  effectiveValidationErrors: string[];
  /** Pure-rule validation of the pending candidate; false when none exists. */
  pendingComplete: boolean;
  pendingValidationErrors: string[];
};

export type ServiceWorkspaceData = {
  id: string;
  nationalityId: string;
  nationalityName: string;
  destinationCountryId: string;
  destinationCountryName: string;
  serviceType: ServiceType;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  effectiveConfig: ServiceConfigValues;
  effectivePriceRules: AgePriceRule[];
  pendingConfig: ServiceConfigValues | null;
  pendingPriceRules: AgePriceRule[] | null;
  requirementDraft: ServiceRequirement[];
  appliedRequirementVersion: AppliedRequirementVersion | null;
  requirementDraftDiffers: boolean;
  documentTypes: DocumentTypeOption[];
  documentCategories: DocumentCategoryOption[];
  hasPendingChanges: boolean;
  pendingSections: ServicePendingSections;
  /** Normalized Visa configuration for Visa services; null for Digital Arrival Cards. */
  visaConfig: VisaConfigurationState | null;
  /**
   * True when an inactive service still has residual pending rows that must be
   * discarded through service_discard_inactive_pending_changes before it can
   * be activated.
   */
  pendingRecoveryRequired: boolean;
  /**
   * Configuration-level readiness for service_apply_pending_changes. Active
   * package compatibility and requirement-apply checks remain authoritative
   * in the database.
   */
  applyPendingReady: boolean;
};

export type ServiceWorkspaceState =
  | { status: "forbidden" }
  | { status: "unavailable" }
  | { status: "not_found" }
  | { status: "ready"; service: ServiceWorkspaceData };

export type RoutesListState =
  | { status: "forbidden" }
  | { status: "unavailable" }
  | {
      status: "ready";
      routes: RouteSummary[];
      nationalities: ServiceOption[];
      countries: ServiceOption[];
    };

export type RouteServiceCreateResult =
  | { ok: true; serviceId: string; message: string }
  | {
      ok: false;
      message: string;
      fieldErrors?: Record<string, string>;
    };

export type RouteCreateResult =
  | {
      ok: true;
      routeId: string;
      nationalityId: string;
      destinationCountryId: string;
      message: string;
    }
  | {
      ok: false;
      message: string;
      fieldErrors?: Record<string, string>;
    };

export type RouteActiveResult =
  | { ok: true; routeId: string; message: string }
  | { ok: false; message: string };

export type RouteWorkspaceState =
  | { status: "forbidden" }
  | { status: "unavailable" }
  | { status: "not_found" }
  | {
      status: "ready";
      routeId: string;
      routeIsActive: boolean;
      nationalityId: string;
      nationalityName: string;
      destinationCountryId: string;
      destinationCountryName: string;
      visa: RouteServiceRow | null;
      digitalArrivalCard: RouteServiceRow | null;
    };

export type WorkspaceMutationResult =
  | {
      ok: true;
      message: string;
      mode?: "effective" | "pending";
      applied?: boolean;
      discarded?: boolean;
      discardedRows?: number;
    }
  | {
      ok: false;
      message: string;
      fieldErrors?: Record<string, string>;
    };

export type RouteCreateState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors?: Record<string, string> };

export type ServiceSaveStatus = "idle" | "saving" | "saved" | "failed";

export type ServicePriceRuleInput = {
  minAge: number;
  maxAge: number | null;
  governmentFee: string;
  serviceFee: string;
};

/** Form-friendly Visa age price rule input, converted to integer cents. */
export type VisaPriceRuleInput = ServicePriceRuleInput;

export type ServiceRequirementInput = {
  key: string;
  category: ServiceRequirement["category"];
  nameEn: string;
  nameAr: string | null;
  fieldType: ServiceRequirement["fieldType"];
  documentTypeKey: string | null;
  sharingScope: ServiceRequirement["sharingScope"];
  allowedFormats: string[];
  maxFileSizeMb: number | null;
  maxFileCount: number | null;
  displayOrder: number;
  conditions: ServiceRequirement["conditions"];
  options: ServiceRequirement["options"];
};

export type ServiceGeneralInput = {
  titleEn: string;
  titleAr: string;
  descriptionEn: string;
  descriptionAr: string;
};

export type ServiceProcessingInput = {
  processingTimeMinDays: string;
  processingTimeMaxDays: string;
  processingTimeUnit: string;
  visaValidityDays: string;
  permittedStayDays: string;
  entryType: string;
};
