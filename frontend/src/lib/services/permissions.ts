import { MODULE_ACCESS_ROLES } from "@/lib/admin/navigation";
import type { AdminRole } from "@/lib/auth/admin-roles";

// Services permission matrix: Super Admin and Operations Admin can view,
// create, edit, and activate/deactivate services. Sales and Marketing cannot.
// The navigation map is the single source and is also checked server-side.
export const SERVICE_MANAGEMENT_ROLES = MODULE_ACCESS_ROLES.catalog;

export function canManageServices(role: AdminRole): boolean {
  return (SERVICE_MANAGEMENT_ROLES as readonly AdminRole[]).includes(role);
}

// Document Categories and Document Types use the same catalog management
// permission: Super Admin and Operations Admin only. Sales and Marketing
// cannot manage the document library.
export const DOCUMENT_LIBRARY_MANAGEMENT_ROLES = MODULE_ACCESS_ROLES.catalog;

export function canManageDocumentLibrary(role: AdminRole): boolean {
  return (DOCUMENT_LIBRARY_MANAGEMENT_ROLES as readonly AdminRole[]).includes(
    role,
  );
}
