import { cookies } from "next/headers";

import { AdminShell } from "@/components/admin/admin-shell";
import {
  SIDEBAR_COLLAPSED_COOKIE,
  parseSidebarCollapsed,
} from "@/lib/admin/sidebar-preference";
import { requireAdmin } from "@/lib/auth/require-admin";

// The admin area is rendered per request: it waits for requireAdmin() before
// any admin UI is sent, so instant-navigation validation is opted out here.
export const instant = false;

// Shared authenticated layout for every admin page. It verifies the admin once
// for the shell; each page keeps its own requireAdmin() check and any
// role-specific authorization. Sidebar visibility is not authorization.
export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await requireAdmin();
  const cookieStore = await cookies();
  const defaultSidebarCollapsed = parseSidebarCollapsed(
    cookieStore.get(SIDEBAR_COLLAPSED_COOKIE)?.value,
  );

  return (
    <AdminShell
      admin={{
        fullName: admin.fullName,
        email: admin.email,
        role: admin.role,
      }}
      defaultSidebarCollapsed={defaultSidebarCollapsed}
    >
      {children}
    </AdminShell>
  );
}
