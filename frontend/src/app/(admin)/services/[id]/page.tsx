import { notFound } from "next/navigation";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ServiceUnavailableState } from "@/components/admin/services/service-unavailable";
import { ServiceWorkspace } from "@/components/admin/services/workspace/service-workspace";
import { requireServiceManager } from "@/lib/services/guard";
import { loadServiceWorkspace } from "@/lib/services/service-data";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const metadata = {
  title: "Service Workspace | Blu Visa",
};

export const instant = false;

type ServiceWorkspacePageProps = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ServiceWorkspacePage({
  params,
  searchParams,
}: ServiceWorkspacePageProps) {
  const admin = await requireServiceManager();
  const { id } = await params;
  const resolvedSearchParams = await searchParams;
  const state = await loadServiceWorkspace(
    admin,
    createSupabaseAdminClient(),
    id,
  );

  if (state.status === "not_found") notFound();
  if (state.status !== "ready") {
    return (
      <div className="flex flex-col gap-6">
        <AdminPageHeader title="Service Workspace" />
        <ServiceUnavailableState
          title="Service is unavailable"
          description="The service could not be loaded right now. Please try again later."
          backHref="/routes"
          backLabel="Back to Routes"
        />
      </div>
    );
  }

  const notice =
    resolvedSearchParams.created === "1" ? ("created" as const) : null;

  return <ServiceWorkspace service={state.service} notice={notice} />;
}
