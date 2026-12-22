import "server-only";

import { notFound } from "next/navigation";

import { requireAdmin, type AuthorizedAdmin } from "@/lib/auth/require-admin";

import { canManageDocumentLibrary, canManageServices } from "./permissions";

// Page-level gate for the Services module. requireAdmin() establishes the
// authenticated admin and reads the role from admin_users; this adds the
// module permission check. Unauthorized roles receive the same 404 as an
// unknown route, so the module's existence is not disclosed.
export async function requireServiceManager(): Promise<AuthorizedAdmin> {
  const admin = await requireAdmin();
  if (!canManageServices(admin.role)) notFound();
  return admin;
}

// Page-level gate for the Document Library module. Only Super Admin and
// Operations Admin can view or manage document categories and document types.
export async function requireDocumentLibraryManager(): Promise<AuthorizedAdmin> {
  const admin = await requireAdmin();
  if (!canManageDocumentLibrary(admin.role)) notFound();
  return admin;
}
