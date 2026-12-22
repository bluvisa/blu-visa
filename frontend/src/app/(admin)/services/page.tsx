import { ServicesView } from "@/components/admin/services/services-view";
import { requireServiceManager } from "@/lib/services/guard";
import {
  loadServicesList,
} from "@/lib/services/service-data";
import {
  parseServiceFilters,
  parseServiceNotice,
} from "@/lib/services/service-rules";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const metadata = {
  title: "Services | Blu Visa",
};

export const instant = false;

type ServicesPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ServicesPage({ searchParams }: ServicesPageProps) {
  const admin = await requireServiceManager();
  const resolvedSearchParams = await searchParams;
  const filters = parseServiceFilters(resolvedSearchParams);
  const notice = parseServiceNotice(resolvedSearchParams.notice);
  const state = await loadServicesList(
    admin,
    createSupabaseAdminClient(),
    filters,
  );

  return <ServicesView state={state} filters={filters} notice={notice} />;
}
