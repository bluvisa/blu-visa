import { DashboardView } from "@/components/admin/dashboard-view";
import { loadDashboardData } from "@/lib/admin/dashboard-data";
import { requireAdmin } from "@/lib/auth/require-admin";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const metadata = {
  title: "Dashboard | Blu Visa",
};

export const instant = false;

export default async function DashboardPage() {
  const admin = await requireAdmin();
  const data = await loadDashboardData(admin, createSupabaseAdminClient());

  return <DashboardView data={data} />;
}
