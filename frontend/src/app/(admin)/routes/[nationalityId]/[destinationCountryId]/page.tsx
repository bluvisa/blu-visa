import { notFound } from "next/navigation";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { RouteWorkspaceView } from "@/components/admin/routes/route-workspace-view";
import { ServiceUnavailableState } from "@/components/admin/services/service-unavailable";
import { requireServiceManager } from "@/lib/services/guard";
import { isUuid } from "@/lib/services/route-rules";
import { loadRouteWorkspace } from "@/lib/services/service-data";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const metadata = {
  title: "Route | Blu Visa",
};

export const instant = false;

type RouteWorkspacePageProps = {
  params: Promise<{ nationalityId: string; destinationCountryId: string }>;
};

export default async function RouteWorkspacePage({
  params,
}: RouteWorkspacePageProps) {
  const admin = await requireServiceManager();
  const { nationalityId, destinationCountryId } = await params;

  if (!isUuid(nationalityId) || !isUuid(destinationCountryId)) notFound();

  const state = await loadRouteWorkspace(
    admin,
    createSupabaseAdminClient(),
    nationalityId,
    destinationCountryId,
  );

  if (state.status === "not_found") notFound();
  if (state.status !== "ready") {
    return (
      <div className="flex flex-col gap-6">
        <AdminPageHeader title="Route" />
        <ServiceUnavailableState
          title="Route is unavailable"
          description="The route could not be loaded right now. Please try again later."
          backHref="/routes"
          backLabel="Back to Routes"
        />
      </div>
    );
  }

  return <RouteWorkspaceView state={state} />;
}
