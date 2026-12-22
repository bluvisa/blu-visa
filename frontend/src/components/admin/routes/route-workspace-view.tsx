import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { RouteServiceCard } from "@/components/admin/routes/route-service-card";
import { RouteStatusAction } from "@/components/admin/routes/route-status-action";
import { buttonVariants } from "@/components/ui/button";
import type { RouteWorkspaceState } from "@/lib/services/types";
import { cn } from "@/lib/utils";

export function RouteWorkspaceView({
  state,
}: {
  state: Extract<RouteWorkspaceState, { status: "ready" }>;
}) {
  return (
    <div data-route-workspace="" className="flex flex-col gap-6">
      <AdminPageHeader
        title={`${state.nationalityName} → ${state.destinationCountryName}`}
        description="Manage the Visa and Digital Arrival Card services for this route. Each route can have at most one of each service type."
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

      <div
        data-route-status-panel=""
        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card px-4 py-3 shadow-sm ring-0"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Route Status
          </span>
          <span
            data-route-active={state.routeIsActive ? "true" : "false"}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold",
              state.routeIsActive
                ? "bg-primary/10 text-brand-navy"
                : "bg-muted text-muted-foreground",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-1.5 rounded-full",
                state.routeIsActive
                  ? "bg-primary"
                  : "bg-muted-foreground/60",
              )}
            />
            {state.routeIsActive ? "Active" : "Inactive"}
          </span>
          {!state.routeIsActive ? (
            <span className="text-xs text-muted-foreground">
              Activate the route before adding services.
            </span>
          ) : null}
        </div>
        <RouteStatusAction
          routeId={state.routeId}
          isActive={state.routeIsActive}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <RouteServiceCard
          serviceType="visa"
          routeId={state.routeId}
          routeIsActive={state.routeIsActive}
          nationalityName={state.nationalityName}
          destinationCountryName={state.destinationCountryName}
          service={state.visa}
        />
        <RouteServiceCard
          serviceType="digital_arrival_card"
          routeId={state.routeId}
          routeIsActive={state.routeIsActive}
          nationalityName={state.nationalityName}
          destinationCountryName={state.destinationCountryName}
          service={state.digitalArrivalCard}
        />
      </div>
    </div>
  );
}
