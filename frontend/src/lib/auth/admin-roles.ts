// Client-safe role definitions. Kept separate from admin-account.ts (which is
// server-only) so client components and tests can use role labels without
// importing server code. Authorization still always reads the role from
// admin_users on the server.

export const ADMIN_ROLES = [
  "super_admin",
  "sales_admin",
  "operations_admin",
  "marketing_admin",
] as const;

export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: "Super Admin",
  sales_admin: "Sales Admin",
  operations_admin: "Operations Admin",
  marketing_admin: "Marketing Admin",
};

export function getRoleLabel(role: AdminRole): string {
  return ADMIN_ROLE_LABELS[role] ?? role;
}
