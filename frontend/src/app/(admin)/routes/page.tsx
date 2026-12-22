import { RoutesView } from "@/components/admin/routes/routes-view";
import { requireServiceManager } from "@/lib/services/guard";
import { parseRouteFilters } from "@/lib/services/route-rules";
import { loadRoutesList } from "@/lib/services/service-data";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const metadata = {
  title: "Routes | Blu Visa",
};

export const instant = false;

type RoutesPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function RoutesPage({ searchParams }: RoutesPageProps) {
  const admin = await requireServiceManager();
  const filters = parseRouteFilters(await searchParams);
  const state = await loadRoutesList(
    admin,
    createSupabaseAdminClient(),
    filters,
  );

  return <RoutesView state={state} filters={filters} />;
}
