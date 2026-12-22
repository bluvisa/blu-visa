import Link from "next/link";
import { Plus } from "lucide-react";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectNative } from "@/components/ui/select-native";
import {
  hasActiveRouteFilters,
  ROUTE_SERVICE_STATE_LABELS,
  routeHref,
  type RouteFilters,
  type RouteServiceState,
  type RouteSummary,
} from "@/lib/services/route-rules";
import { formatServiceTimestamp } from "@/lib/services/service-rules";
import type { RoutesListState, ServiceOption } from "@/lib/services/types";
import { cn } from "@/lib/utils";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

function RouteStatusBadge({
  status,
  label,
  kind = "service",
}: {
  status: RouteServiceState;
  label: string;
  kind?: "route" | "service";
}) {
  return (
    <span
      data-route-status={status}
      data-status-kind={kind}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold",
        status === "active"
          ? "bg-primary/10 text-brand-navy"
          : status === "inactive"
            ? "bg-muted text-muted-foreground"
            : "border border-dashed border-border bg-transparent text-muted-foreground",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          status === "active"
            ? "bg-primary"
            : status === "inactive"
              ? "bg-muted-foreground/60"
              : "bg-transparent ring-1 ring-muted-foreground/40",
        )}
      />
      <span className="sr-only">{label}: </span>
      {ROUTE_SERVICE_STATE_LABELS[status]}
    </span>
  );
}

function RouteFiltersForm({
  filters,
  nationalities,
  countries,
}: {
  filters: RouteFilters;
  nationalities: readonly ServiceOption[];
  countries: readonly ServiceOption[];
}) {
  return (
    <Card className={CARD_CLASS}>
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          Search and filters
        </CardTitle>
        <CardDescription>
          Narrow routes by applicant nationality or destination country.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          method="get"
          action="/routes"
          className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end"
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="routes-search">Search</Label>
            <Input
              id="routes-search"
              name="q"
              type="search"
              placeholder="Nationality or destination"
              defaultValue={filters.query}
              maxLength={100}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="routes-nationality">Applicant nationality</Label>
            <SelectNative
              id="routes-nationality"
              name="nationality"
              defaultValue={filters.nationalityId}
            >
              <option value="">All nationalities</option>
              {nationalities.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </SelectNative>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="routes-destination">Destination country</Label>
            <SelectNative
              id="routes-destination"
              name="destination"
              defaultValue={filters.destinationCountryId}
            >
              <option value="">All destinations</option>
              {countries.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.name}
                </option>
              ))}
            </SelectNative>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className={buttonVariants({ size: "lg" })}
            >
              Apply filters
            </button>
            {hasActiveRouteFilters(filters) ? (
              <Link
                href="/routes"
                className={buttonVariants({ variant: "outline", size: "lg" })}
              >
                Clear
              </Link>
            ) : null}
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function RoutesTable({ routes }: { routes: readonly RouteSummary[] }) {
  return (
    <Card className={CARD_CLASS}>
      <CardContent className="pt-4">
        <div className="overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full min-w-[1040px] border-collapse text-sm">
            <caption className="sr-only">Routes</caption>
            <thead className="bg-muted/40 text-start">
              <tr className="border-b border-border/70">
                {[
                  "Applicant Nationality",
                  "Destination Country",
                  "Route Status",
                  "Visa Service Status",
                  "Digital Arrival Card Status",
                  "Last Updated",
                  "Actions",
                ].map((heading) => (
                  <th
                    key={heading}
                    scope="col"
                    className="px-3 py-2.5 text-start text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    {heading}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {routes.map((route) => (
                <tr
                  key={route.routeId}
                  data-route-id={route.routeId}
                  data-route-key={`${route.nationalityId}:${route.destinationCountryId}`}
                  data-route-active={route.routeIsActive ? "true" : "false"}
                >
                  <td className="px-3 py-3 font-medium text-brand-navy">
                    {route.nationalityName}
                  </td>
                  <td className="px-3 py-3 text-foreground">
                    {route.destinationCountryName}
                  </td>
                  <td className="px-3 py-3">
                    <RouteStatusBadge
                      status={route.routeIsActive ? "active" : "inactive"}
                      label="Route"
                      kind="route"
                    />
                  </td>
                  <td className="px-3 py-3">
                    <RouteStatusBadge
                      status={route.visaStatus}
                      label="Visa Service"
                    />
                  </td>
                  <td className="px-3 py-3">
                    <RouteStatusBadge
                      status={route.digitalArrivalCardStatus}
                      label="Digital Arrival Card"
                    />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-foreground tabular-nums">
                    {route.lastUpdated ? (
                      <time dateTime={route.lastUpdated}>
                        {formatServiceTimestamp(route.lastUpdated)}
                      </time>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <Link
                      href={routeHref(
                        route.nationalityId,
                        route.destinationCountryId,
                      )}
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                      })}
                    >
                      Open Route
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function EmptyState({ filtered }: { filtered: boolean }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/70 bg-muted/30 px-4 py-10 text-center">
      <p className="text-sm font-semibold text-brand-navy">
        {filtered ? "No routes match your filters." : "No routes yet."}
      </p>
      <p className="text-sm text-muted-foreground">
        {filtered
          ? "Try a different search term or clear the filters."
          : "Add a route by selecting an applicant nationality and destination country."}
      </p>
      {filtered ? (
        <Link
          href="/routes"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Clear filters
        </Link>
      ) : (
        <Link
          href="/routes/new"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Add New Route
        </Link>
      )}
    </div>
  );
}

export function RoutesView({
  state,
  filters,
}: {
  state: RoutesListState;
  filters: RouteFilters;
}) {
  return (
    <div data-routes-view="" className="flex flex-col gap-6">
      <AdminPageHeader
        title="Routes"
        description="Each route is an applicant nationality and destination country pair. Add its Visa and Digital Arrival Card services inside the route."
        actions={
          <Link
            href="/routes/new"
            className={buttonVariants({ size: "lg" })}
          >
            <Plus aria-hidden="true" />
            Add New Route
          </Link>
        }
      />

      {state.status === "ready" ? (
        <RouteFiltersForm
          filters={filters}
          nationalities={state.nationalities}
          countries={state.countries}
        />
      ) : null}

      {state.status !== "ready" ? (
        <Card className={CARD_CLASS}>
          <CardContent className="pt-4">
            <div
              role="status"
              className="rounded-xl border border-dashed border-border/70 bg-muted/30 px-4 py-8 text-center text-sm text-muted-foreground"
            >
              Routes are unavailable right now. Please try again later.
            </div>
          </CardContent>
        </Card>
      ) : state.routes.length === 0 ? (
        <EmptyState filtered={hasActiveRouteFilters(filters)} />
      ) : (
        <RoutesTable routes={state.routes} />
      )}
    </div>
  );
}
