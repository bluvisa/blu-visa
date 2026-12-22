import "server-only";

import type { AdminRole } from "@/lib/auth/admin-roles";
import type { SupabaseAdminClient } from "@/lib/supabase/admin";

import {
  sortDocumentCategories,
  validateDocumentCategoryInputDetailed,
  validateDocumentTypeInputDetailed,
} from "./document-library-rules";
import { canManageDocumentLibrary } from "./permissions";
import type {
  DocumentActiveInput,
  DocumentCategoryInput,
  DocumentCategoryRecord,
  DocumentLibraryMutationResult,
  DocumentLibraryState,
  DocumentTypeLibraryInput,
  DocumentTypeRecord,
} from "./types";

export type DocumentLibraryActor = {
  id: string;
  role: AdminRole;
};

type QueryError = { code?: string; message?: string } | null;
type RpcError = { code?: string; message?: string } | null;

type CategoryDbRow = {
  key: string;
  name_en: string;
  name_ar: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
};

type DocumentTypeDbRow = {
  key: string;
  name_en: string;
  name_ar: string | null;
  category_key: string;
  description_en: string | null;
  description_ar: string | null;
  icon: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
};

const CATEGORY_COLUMNS =
  "key, name_en, name_ar, is_active, created_at, updated_at";
const DOCUMENT_TYPE_COLUMNS =
  "key, name_en, name_ar, category_key, description_en, description_ar, icon, is_active, created_at, updated_at";

const UNAVAILABLE_MESSAGE =
  "The document library is unavailable right now. Please try again.";
const UNAUTHORIZED_MESSAGE =
  "You do not have permission to manage the document library.";
const GENERIC_MESSAGE = "Something went wrong. Please try again.";
const CATEGORY_NOT_FOUND_MESSAGE = "Document category not found.";
const DOCUMENT_TYPE_NOT_FOUND_MESSAGE = "Document type not found.";
const DUPLICATE_CATEGORY_MESSAGE = "A category with this key already exists.";
const DUPLICATE_DOCUMENT_TYPE_MESSAGE =
  "A document type with this key already exists.";

// Deliberate validation errors raised by the Migration 013 document library
// RPCs carry safe user-facing messages. Anything else is logged and replaced
// with a generic message so database internals never reach the browser.
const SAFE_RPC_CODES = new Set([
  "22023",
  "23514",
  "23505",
  "23503",
  "P0002",
  "42501",
]);

function logQueryError(operation: string, error: QueryError): void {
  console.error(
    `[document-library] ${operation} failed: ${error?.code ?? "unknown"}`,
  );
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function normalizedNullable(value: unknown): string | null {
  const trimmed = text(value).trim();
  return trimmed.length > 0 ? trimmed : null;
}

function readRpcObject(data: unknown): Record<string, unknown> | null {
  if (data && typeof data === "object" && !Array.isArray(data)) {
    return data as Record<string, unknown>;
  }
  return null;
}

function rpcErrorMessage(
  operation: string,
  error: RpcError,
  fallback: string,
): string {
  if (error?.code === "42501") return UNAUTHORIZED_MESSAGE;
  if (error?.code === "P0002") {
    return error.message?.trim() || fallback;
  }
  if (
    error?.code &&
    SAFE_RPC_CODES.has(error.code) &&
    typeof error.message === "string" &&
    error.message.trim().length > 0
  ) {
    return error.message.trim();
  }
  logQueryError(operation, error);
  return fallback;
}

function categoryFieldErrorsFromMessage(
  message: string,
): Record<string, string> {
  const lower = message.toLowerCase();
  if (lower.includes("key")) return { key: message };
  if (lower.includes("arabic category name")) return { nameAr: message };
  if (lower.includes("category name")) return { nameEn: message };
  return {};
}

function documentTypeFieldErrorsFromMessage(
  message: string,
): Record<string, string> {
  const lower = message.toLowerCase();
  if (lower.includes("document type key")) return { key: message };
  if (lower.includes("arabic document type name")) return { nameAr: message };
  if (lower.includes("document type name")) return { nameEn: message };
  if (lower.includes("icon")) return { icon: message };
  if (
    lower.includes("document category") ||
    lower.includes("inactive document categories")
  ) {
    return { categoryKey: message };
  }
  if (lower.includes("key")) return { key: message };
  return {};
}

function withFieldErrors(
  message: string,
  fieldErrors: Record<string, string>,
): DocumentLibraryMutationResult {
  return Object.keys(fieldErrors).length > 0
    ? { ok: false, message, fieldErrors }
    : { ok: false, message };
}

function toCategoryRecord(row: CategoryDbRow): DocumentCategoryRecord {
  return {
    key: row.key,
    nameEn: row.name_en,
    nameAr: row.name_ar ?? null,
    isActive: row.is_active === true,
    createdAt: row.created_at ?? "",
    updatedAt: row.updated_at ?? "",
  };
}

function toDocumentTypeRecord(row: DocumentTypeDbRow): DocumentTypeRecord {
  return {
    key: row.key,
    nameEn: row.name_en,
    nameAr: row.name_ar ?? null,
    categoryKey: row.category_key ?? "",
    isActive: row.is_active === true,
    descriptionEn: row.description_en ?? null,
    descriptionAr: row.description_ar ?? null,
    icon: row.icon ?? null,
    createdAt: row.created_at ?? "",
    updatedAt: row.updated_at ?? "",
  };
}

export async function loadDocumentLibrary(
  admin: DocumentLibraryActor,
  client: SupabaseAdminClient | null,
): Promise<DocumentLibraryState> {
  if (!canManageDocumentLibrary(admin.role)) return { status: "forbidden" };
  if (!client) return { status: "unavailable" };

  const [categoryResult, documentTypeResult] = await Promise.all([
    client
      .from("document_categories")
      .select(CATEGORY_COLUMNS)
      .order("key", { ascending: true }),
    client
      .from("requirement_document_types")
      .select(DOCUMENT_TYPE_COLUMNS)
      .order("name_en", { ascending: true }),
  ]);

  if (categoryResult.error) {
    logQueryError("document categories list", categoryResult.error);
    return { status: "unavailable" };
  }
  if (documentTypeResult.error) {
    logQueryError("document types list", documentTypeResult.error);
    return { status: "unavailable" };
  }

  const categories = sortDocumentCategories(
    ((categoryResult.data ?? []) as CategoryDbRow[]).map(toCategoryRecord),
  );
  const documentTypes = (
    (documentTypeResult.data ?? []) as DocumentTypeDbRow[]
  )
    .map(toDocumentTypeRecord)
    .sort(
      (left, right) =>
        left.nameEn.localeCompare(right.nameEn) ||
        left.key.localeCompare(right.key),
    );

  return { status: "ready", categories, documentTypes };
}

export async function createDocumentCategory(
  admin: DocumentLibraryActor,
  client: SupabaseAdminClient | null,
  input: DocumentCategoryInput,
): Promise<DocumentLibraryMutationResult> {
  if (!canManageDocumentLibrary(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };

  const key = text(input?.key).trim();
  const nameEn = text(input?.nameEn).trim();
  const nameAr = text(input?.nameAr).trim();
  const validation = validateDocumentCategoryInputDetailed(
    { key, nameEn, nameAr },
    { requireKey: true },
  );
  if (!validation.ok) {
    return {
      ok: false,
      message: validation.errors[0]?.message ?? GENERIC_MESSAGE,
      fieldErrors: validation.fieldErrors,
    };
  }

  const { error } = await client.rpc("document_category_create", {
    p_key: key,
    p_name_en: nameEn,
    p_name_ar: normalizedNullable(nameAr),
    p_actor_admin_id: admin.id,
  });

  if (error) {
    if (error.code === "23505") {
      return {
        ok: false,
        message: DUPLICATE_CATEGORY_MESSAGE,
        fieldErrors: { key: DUPLICATE_CATEGORY_MESSAGE },
      };
    }
    const message = rpcErrorMessage(
      "create document category",
      error,
      GENERIC_MESSAGE,
    );
    return withFieldErrors(
      message,
      error.code === "22023" || error.code === "23514"
        ? categoryFieldErrorsFromMessage(message)
        : {},
    );
  }

  return { ok: true, message: "Category added." };
}

export async function updateDocumentCategory(
  admin: DocumentLibraryActor,
  client: SupabaseAdminClient | null,
  input: DocumentCategoryInput,
): Promise<DocumentLibraryMutationResult> {
  if (!canManageDocumentLibrary(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };

  const key = text(input?.key).trim();
  const nameEn = text(input?.nameEn).trim();
  const nameAr = text(input?.nameAr).trim();
  if (key.length === 0) {
    return { ok: false, message: CATEGORY_NOT_FOUND_MESSAGE };
  }
  const validation = validateDocumentCategoryInputDetailed(
    { key, nameEn, nameAr },
    { requireKey: false },
  );
  if (!validation.ok) {
    return {
      ok: false,
      message: validation.errors[0]?.message ?? GENERIC_MESSAGE,
      fieldErrors: validation.fieldErrors,
    };
  }

  const { error } = await client.rpc("document_category_update", {
    p_key: key,
    p_name_en: nameEn,
    p_name_ar: normalizedNullable(nameAr),
    p_actor_admin_id: admin.id,
  });

  if (error) {
    const message = rpcErrorMessage(
      "update document category",
      error,
      GENERIC_MESSAGE,
    );
    return withFieldErrors(
      message,
      error.code === "22023" || error.code === "23514"
        ? categoryFieldErrorsFromMessage(message)
        : {},
    );
  }

  return { ok: true, message: "Category updated." };
}

export async function setDocumentCategoryActive(
  admin: DocumentLibraryActor,
  client: SupabaseAdminClient | null,
  input: DocumentActiveInput,
): Promise<DocumentLibraryMutationResult> {
  if (!canManageDocumentLibrary(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };

  const key = text(input?.key).trim();
  if (key.length === 0) {
    return { ok: false, message: CATEGORY_NOT_FOUND_MESSAGE };
  }
  if (typeof input?.isActive !== "boolean") {
    return { ok: false, message: "Invalid category status." };
  }

  const { data, error } = await client.rpc("document_category_set_active", {
    p_key: key,
    p_is_active: input.isActive,
    p_actor_admin_id: admin.id,
  });

  if (error) {
    return {
      ok: false,
      message: rpcErrorMessage(
        "update document category status",
        error,
        GENERIC_MESSAGE,
      ),
    };
  }

  const result = readRpcObject(data);
  const message =
    typeof result?.message === "string"
      ? result.message
      : input.isActive
        ? "Category activated."
        : "Category deactivated.";
  return { ok: true, message };
}

export async function createDocumentType(
  admin: DocumentLibraryActor,
  client: SupabaseAdminClient | null,
  input: DocumentTypeLibraryInput,
): Promise<DocumentLibraryMutationResult> {
  if (!canManageDocumentLibrary(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };

  const key = text(input?.key).trim();
  const nameEn = text(input?.nameEn).trim();
  const nameAr = text(input?.nameAr).trim();
  const categoryKey = text(input?.categoryKey).trim();
  const descriptionEn = text(input?.descriptionEn).trim();
  const descriptionAr = text(input?.descriptionAr).trim();
  const icon = text(input?.icon).trim();

  const validation = validateDocumentTypeInputDetailed(
    {
      key,
      nameEn,
      nameAr,
      categoryKey,
      descriptionEn,
      descriptionAr,
      icon,
    },
    { requireKey: true },
  );
  if (!validation.ok) {
    return {
      ok: false,
      message: validation.errors[0]?.message ?? GENERIC_MESSAGE,
      fieldErrors: validation.fieldErrors,
    };
  }

  const { error } = await client.rpc("document_type_create", {
    p_key: key,
    p_name_en: nameEn,
    p_name_ar: normalizedNullable(nameAr),
    p_category_key: categoryKey,
    p_description_en: normalizedNullable(descriptionEn),
    p_description_ar: normalizedNullable(descriptionAr),
    p_icon: normalizedNullable(icon),
    p_actor_admin_id: admin.id,
  });

  if (error) {
    if (error.code === "23505") {
      return {
        ok: false,
        message: DUPLICATE_DOCUMENT_TYPE_MESSAGE,
        fieldErrors: { key: DUPLICATE_DOCUMENT_TYPE_MESSAGE },
      };
    }
    const message = rpcErrorMessage(
      "create document type",
      error,
      GENERIC_MESSAGE,
    );
    return withFieldErrors(
      message,
      error.code === "22023" || error.code === "23514"
        ? documentTypeFieldErrorsFromMessage(message)
        : {},
    );
  }

  return { ok: true, message: "Document type added." };
}

export async function updateDocumentType(
  admin: DocumentLibraryActor,
  client: SupabaseAdminClient | null,
  input: DocumentTypeLibraryInput,
): Promise<DocumentLibraryMutationResult> {
  if (!canManageDocumentLibrary(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };

  const key = text(input?.key).trim();
  const nameEn = text(input?.nameEn).trim();
  const nameAr = text(input?.nameAr).trim();
  const categoryKey = text(input?.categoryKey).trim();
  const descriptionEn = text(input?.descriptionEn).trim();
  const descriptionAr = text(input?.descriptionAr).trim();
  const icon = text(input?.icon).trim();

  if (key.length === 0) {
    return { ok: false, message: DOCUMENT_TYPE_NOT_FOUND_MESSAGE };
  }
  const validation = validateDocumentTypeInputDetailed(
    {
      key,
      nameEn,
      nameAr,
      categoryKey,
      descriptionEn,
      descriptionAr,
      icon,
    },
    { requireKey: false },
  );
  if (!validation.ok) {
    return {
      ok: false,
      message: validation.errors[0]?.message ?? GENERIC_MESSAGE,
      fieldErrors: validation.fieldErrors,
    };
  }

  const { error } = await client.rpc("document_type_update", {
    p_key: key,
    p_name_en: nameEn,
    p_name_ar: normalizedNullable(nameAr),
    p_category_key: categoryKey,
    p_description_en: normalizedNullable(descriptionEn),
    p_description_ar: normalizedNullable(descriptionAr),
    p_icon: normalizedNullable(icon),
    p_actor_admin_id: admin.id,
  });

  if (error) {
    const message = rpcErrorMessage(
      "update document type",
      error,
      GENERIC_MESSAGE,
    );
    return withFieldErrors(
      message,
      error.code === "22023" || error.code === "23514"
        ? documentTypeFieldErrorsFromMessage(message)
        : {},
    );
  }

  return { ok: true, message: "Document type updated." };
}

export async function setDocumentTypeActive(
  admin: DocumentLibraryActor,
  client: SupabaseAdminClient | null,
  input: DocumentActiveInput,
): Promise<DocumentLibraryMutationResult> {
  if (!canManageDocumentLibrary(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };

  const key = text(input?.key).trim();
  if (key.length === 0) {
    return { ok: false, message: DOCUMENT_TYPE_NOT_FOUND_MESSAGE };
  }
  if (typeof input?.isActive !== "boolean") {
    return { ok: false, message: "Invalid document type status." };
  }

  const { data, error } = await client.rpc("document_type_set_active", {
    p_key: key,
    p_is_active: input.isActive,
    p_actor_admin_id: admin.id,
  });

  if (error) {
    return {
      ok: false,
      message: rpcErrorMessage(
        "update document type status",
        error,
        GENERIC_MESSAGE,
      ),
    };
  }

  const result = readRpcObject(data);
  const message =
    typeof result?.message === "string"
      ? result.message
      : input.isActive
        ? "Document type activated."
        : "Document type deactivated.";
  return { ok: true, message };
}
