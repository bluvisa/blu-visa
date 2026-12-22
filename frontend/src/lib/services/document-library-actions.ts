"use server";

import { revalidatePath } from "next/cache";

import { requireAdmin } from "@/lib/auth/require-admin";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

import {
  createDocumentCategory,
  createDocumentType,
  setDocumentCategoryActive,
  setDocumentTypeActive,
  updateDocumentCategory,
  updateDocumentType,
} from "./document-library-data";
import { canManageDocumentLibrary } from "./permissions";
import type {
  DocumentActiveInput,
  DocumentCategoryInput,
  DocumentLibraryMutationResult,
  DocumentTypeLibraryInput,
} from "./types";

const UNAUTHORIZED_MESSAGE =
  "You do not have permission to manage the document library.";
const UNAVAILABLE_MESSAGE =
  "The document library is unavailable right now. Please try again.";
const GENERIC_MESSAGE = "Something went wrong. Please try again.";

function logUnexpected(error: unknown): void {
  console.error(
    "[document-library] action failed:",
    error instanceof Error ? error.name : "unknown",
  );
}

function revalidateDocumentLibraryPaths(): void {
  revalidatePath("/document-library");
  // Requirements editors on service workspaces load the document library.
  revalidatePath("/services");
}

async function runDocumentLibraryMutation(
  operation: (
    admin: Awaited<ReturnType<typeof requireAdmin>>,
    client: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  ) => Promise<DocumentLibraryMutationResult>,
): Promise<DocumentLibraryMutationResult> {
  const admin = await requireAdmin();
  if (!canManageDocumentLibrary(admin.role)) {
    return { ok: false, message: UNAUTHORIZED_MESSAGE };
  }
  try {
    const client = createSupabaseAdminClient();
    if (!client) return { ok: false, message: UNAVAILABLE_MESSAGE };
    const result = await operation(admin, client);
    if (result.ok) revalidateDocumentLibraryPaths();
    return result;
  } catch (error) {
    logUnexpected(error);
    return { ok: false, message: GENERIC_MESSAGE };
  }
}

export async function createDocumentCategoryAction(
  input: DocumentCategoryInput,
): Promise<DocumentLibraryMutationResult> {
  return runDocumentLibraryMutation((admin, client) =>
    createDocumentCategory(admin, client, input),
  );
}

export async function updateDocumentCategoryAction(
  input: DocumentCategoryInput,
): Promise<DocumentLibraryMutationResult> {
  return runDocumentLibraryMutation((admin, client) =>
    updateDocumentCategory(admin, client, input),
  );
}

export async function setDocumentCategoryActiveAction(
  input: DocumentActiveInput,
): Promise<DocumentLibraryMutationResult> {
  return runDocumentLibraryMutation((admin, client) =>
    setDocumentCategoryActive(admin, client, input),
  );
}

export async function createDocumentTypeAction(
  input: DocumentTypeLibraryInput,
): Promise<DocumentLibraryMutationResult> {
  return runDocumentLibraryMutation((admin, client) =>
    createDocumentType(admin, client, input),
  );
}

export async function updateDocumentTypeAction(
  input: DocumentTypeLibraryInput,
): Promise<DocumentLibraryMutationResult> {
  return runDocumentLibraryMutation((admin, client) =>
    updateDocumentType(admin, client, input),
  );
}

export async function setDocumentTypeActiveAction(
  input: DocumentActiveInput,
): Promise<DocumentLibraryMutationResult> {
  return runDocumentLibraryMutation((admin, client) =>
    setDocumentTypeActive(admin, client, input),
  );
}
