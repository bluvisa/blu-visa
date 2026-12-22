"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/auth/require-admin";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

import { canManageServices } from "./permissions";
import {
  applyPendingChanges,
  applyRequirementDraft,
  createRoute,
  createRouteService,
  saveGeneralConfig,
  saveProcessingConfig,
  saveRequirementDraft,
  saveServicePriceRules,
  saveVisaCombinations,
  saveVisaEntryOptions,
  saveVisaPriceRules,
  saveVisaProcessingOptions,
  setRouteActive,
  setServiceActive,
} from "./service-data";
import type { ServiceType } from "./service-rules";
import type {
  RouteCreateState,
  ServiceGeneralInput,
  ServicePriceRuleInput,
  ServiceProcessingInput,
  ServiceRequirementInput,
  ServiceStatusState,
  VisaCombination,
  VisaEntryOption,
  VisaPriceRuleInput,
  VisaProcessingOption,
  WorkspaceMutationResult,
} from "./types";

const UNAUTHORIZED_MESSAGE =
  "You do not have permission to manage services.";
const UNAVAILABLE_MESSAGE =
  "Services are unavailable right now. Please try again.";
const GENERIC_MESSAGE = "Something went wrong. Please try again.";

function logUnexpected(error: unknown): void {
  console.error(
    "[services] action failed:",
    error instanceof Error ? error.name : "unknown",
  );
}

function revalidateServicePaths(serviceId?: string): void {
  revalidatePath("/services");
  revalidatePath("/routes");
  if (serviceId) revalidatePath(`/services/${serviceId}`);
}

export async function setServiceActiveAction(
  _previousState: ServiceStatusState,
  formData: FormData,
): Promise<ServiceStatusState> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { status: "error", message: UNAUTHORIZED_MESSAGE };
  }

  try {
    const client = createSupabaseAdminClient();
    if (!client) {
      return { status: "error", message: UNAVAILABLE_MESSAGE };
    }

    const serviceId = formData.get("serviceId");
    const activeValue = formData.get("isActive");
    if (typeof serviceId !== "string") {
      return { status: "error", message: GENERIC_MESSAGE };
    }
    if (activeValue !== "true" && activeValue !== "false") {
      return { status: "error", message: GENERIC_MESSAGE };
    }

    const result = await setServiceActive(admin, client, {
      serviceId,
      isActive: activeValue === "true",
    });
    if (!result.ok) {
      return { status: "error", message: result.message };
    }

    revalidateServicePaths(serviceId);
    return { status: "success", message: result.message };
  } catch (error) {
    logUnexpected(error);
    return { status: "error", message: GENERIC_MESSAGE };
  }
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

export async function createRouteAction(
  _previousState: RouteCreateState,
  formData: FormData,
): Promise<RouteCreateState> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { status: "error", message: UNAUTHORIZED_MESSAGE };
  }

  let destination: { nationalityId: string; destinationCountryId: string } | null =
    null;
  try {
    const client = createSupabaseAdminClient();
    if (!client) {
      return { status: "error", message: UNAVAILABLE_MESSAGE };
    }
    const result = await createRoute(admin, client, {
      nationalityId: String(formData.get("nationalityId") ?? ""),
      destinationCountryId: String(formData.get("destinationCountryId") ?? ""),
    });
    if (!result.ok) {
      return {
        status: "error",
        message: result.message,
        fieldErrors: result.fieldErrors,
      };
    }
    destination = {
      nationalityId: result.nationalityId,
      destinationCountryId: result.destinationCountryId,
    };
  } catch (error) {
    logUnexpected(error);
    return { status: "error", message: GENERIC_MESSAGE };
  }

  if (destination) {
    revalidateServicePaths();
    redirect(
      `/routes/${destination.nationalityId}/${destination.destinationCountryId}`,
    );
  }
  return { status: "error", message: GENERIC_MESSAGE };
}

export async function createRouteServiceAction(
  _previousState: RouteCreateState,
  formData: FormData,
): Promise<RouteCreateState> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { status: "error", message: UNAUTHORIZED_MESSAGE };
  }

  let serviceId: string | null = null;
  try {
    const client = createSupabaseAdminClient();
    if (!client) {
      return { status: "error", message: UNAVAILABLE_MESSAGE };
    }
    const result = await createRouteService(admin, client, {
      routeId: String(formData.get("routeId") ?? ""),
      serviceType: String(formData.get("serviceType") ?? ""),
      titleEn: String(formData.get("titleEn") ?? ""),
      governmentFee: String(formData.get("governmentFee") ?? ""),
      serviceFee: String(formData.get("serviceFee") ?? ""),
    });
    if (!result.ok) {
      return {
        status: "error",
        message: result.message,
        fieldErrors: result.fieldErrors,
      };
    }
    serviceId = result.serviceId;
  } catch (error) {
    logUnexpected(error);
    return { status: "error", message: GENERIC_MESSAGE };
  }

  if (serviceId) {
    revalidateServicePaths(serviceId);
    redirect(`/services/${serviceId}?created=1`);
  }
  return { status: "error", message: GENERIC_MESSAGE };
}

export async function setRouteActiveAction(
  _previousState: ServiceStatusState,
  formData: FormData,
): Promise<ServiceStatusState> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { status: "error", message: UNAUTHORIZED_MESSAGE };
  }

  try {
    const client = createSupabaseAdminClient();
    if (!client) {
      return { status: "error", message: UNAVAILABLE_MESSAGE };
    }

    const routeId = formData.get("routeId");
    const activeValue = formData.get("isActive");
    if (typeof routeId !== "string") {
      return { status: "error", message: GENERIC_MESSAGE };
    }
    if (activeValue !== "true" && activeValue !== "false") {
      return { status: "error", message: GENERIC_MESSAGE };
    }

    const result = await setRouteActive(admin, client, {
      routeId,
      isActive: activeValue === "true",
    });
    if (!result.ok) {
      return { status: "error", message: result.message };
    }

    revalidatePath("/routes");
    return { status: "success", message: result.message };
  } catch (error) {
    logUnexpected(error);
    return { status: "error", message: GENERIC_MESSAGE };
  }
}

// ---------------------------------------------------------------------------
// Service workspace autosave and review actions
// ---------------------------------------------------------------------------

export async function saveGeneralConfigAction(
  serviceId: string,
  input: ServiceGeneralInput,
): Promise<WorkspaceMutationResult> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await saveGeneralConfig(admin, client, serviceId, input);
    if (result.ok) revalidateServicePaths(serviceId);
    return result;
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}

export async function saveProcessingConfigAction(
  serviceId: string,
  serviceType: ServiceType,
  input: ServiceProcessingInput,
): Promise<WorkspaceMutationResult> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await saveProcessingConfig(
      admin,
      client,
      serviceId,
      serviceType,
      input,
    );
    if (result.ok) revalidateServicePaths(serviceId);
    return result;
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}

export async function savePriceRulesAction(
  serviceId: string,
  rules: ServicePriceRuleInput[],
): Promise<WorkspaceMutationResult> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await saveServicePriceRules(admin, client, serviceId, rules);
    if (result.ok) revalidateServicePaths(serviceId);
    return result;
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}

// ---------------------------------------------------------------------------
// Normalized Visa configuration actions (Migration 013)
// ---------------------------------------------------------------------------

export async function saveVisaProcessingOptionsAction(
  serviceId: string,
  options: VisaProcessingOption[],
): Promise<WorkspaceMutationResult> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await saveVisaProcessingOptions(
      admin,
      client,
      serviceId,
      options,
    );
    if (result.ok) revalidateServicePaths(serviceId);
    return result;
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}

export async function saveVisaEntryOptionsAction(
  serviceId: string,
  options: VisaEntryOption[],
): Promise<WorkspaceMutationResult> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await saveVisaEntryOptions(
      admin,
      client,
      serviceId,
      options,
    );
    if (result.ok) revalidateServicePaths(serviceId);
    return result;
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}

export async function saveVisaCombinationsAction(
  serviceId: string,
  combinations: VisaCombination[],
): Promise<WorkspaceMutationResult> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await saveVisaCombinations(
      admin,
      client,
      serviceId,
      combinations,
    );
    if (result.ok) revalidateServicePaths(serviceId);
    return result;
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}

export async function saveVisaPriceRulesAction(
  serviceId: string,
  processingLevel: string,
  entryType: string,
  rules: VisaPriceRuleInput[],
): Promise<WorkspaceMutationResult> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await saveVisaPriceRules(
      admin,
      client,
      serviceId,
      processingLevel,
      entryType,
      rules,
    );
    if (result.ok) revalidateServicePaths(serviceId);
    return result;
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}

export async function saveRequirementDraftAction(
  serviceId: string,
  requirements: ServiceRequirementInput[],
): Promise<WorkspaceMutationResult> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await saveRequirementDraft(
      admin,
      client,
      serviceId,
      requirements,
    );
    if (result.ok) revalidateServicePaths(serviceId);
    return result;
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}

export async function applyRequirementDraftAction(
  serviceId: string,
): Promise<WorkspaceMutationResult> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await applyRequirementDraft(admin, client, serviceId);
    if (result.ok) revalidateServicePaths(serviceId);
    return result;
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}

export async function applyPendingChangesAction(
  serviceId: string,
): Promise<WorkspaceMutationResult> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await applyPendingChanges(admin, client, serviceId);
    if (result.ok) revalidateServicePaths(serviceId);
    return result;
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}

export async function setServiceActiveManagedAction(
  serviceId: string,
  isActive: boolean,
): Promise<WorkspaceMutationResult> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await setServiceActive(admin, client, {
      serviceId,
      isActive,
    });
    if (!result.ok) return { ok: false, message: result.message };
    revalidateServicePaths(serviceId);
    return { ok: true, message: result.message };
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}
