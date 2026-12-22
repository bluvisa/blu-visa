import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { NewRouteForm } from "@/components/admin/routes/new-route-form";
import { ServiceUnavailableState } from "@/components/admin/services/service-unavailable";
import { buttonVariants } from "@/components/ui/button";
import { requireServiceManager } from "@/lib/services/guard";
import { loadServiceFormOptions } from "@/lib/services/service-data";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const metadata = {
  title: "Add New Route | Blu Visa",
};

export const instant = false;

export default async function NewRoutePage() {
  const admin = await requireServiceManager();
  const optionsState = await loadServiceFormOptions(
    admin,
    createSupabaseAdminClient(),
  );

  return (
    <div className="flex flex-col gap-6">
      <AdminPageHeader
        title="Add New Route"
        description="Create a route for an applicant nationality and destination country. Add Visa and Digital Arrival Card services inside the route."
        actions={
          <Link
            href="/routes"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <ArrowLeft aria-hidden="true" />
            Back to Routes
          </Link>
        }
      />
      {optionsState.status === "ready" ? (
        <NewRouteForm
          nationalities={optionsState.nationalities}
          countries={optionsState.countries}
        />
      ) : (
        <ServiceUnavailableState
          title="Route options are unavailable"
          description="The nationality and country lists could not be loaded right now. Please try again later."
          backHref="/routes"
          backLabel="Back to Routes"
        />
      )}
    </div>
  );
}
