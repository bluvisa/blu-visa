import Link from "next/link";
import { Plus } from "lucide-react";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import { ServiceStatusAction } from "@/components/admin/services/service-status-action";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { formatDashboardCount } from "@/lib/admin/dashboard";
import {
  VISA_PRICING_LABEL,
  visaPricingSummaryText,
} from "@/lib/services/service-pricing-display";
import {
  formatServiceTimestamp,
  formatUsdCents,
  hasActiveServiceFilters,
  SERVICE_TYPE_LABELS,
  SERVICE_TYPES,
  type ServiceFilters,
  type ServiceNotice,
} from "@/lib/services/service-rules";
import type { ServicesListState, ServicesSummary } from "@/lib/services/types";
import { cn } from "@/lib/utils";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

const NOTICE_TEXT: Record<ServiceNotice, string> = {
  created: "Service created. It is inactive until you activate it.",
  updated: "Service updated.",
};

function NoticeBanner({ notice }: { notice: ServiceNotice }) {
  return (
    <Alert className="bg-card">
      <AlertTitle>Success</AlertTitle>
      <AlertDescription>{NOTICE_TEXT[notice]}</AlertDescription>
    </Alert>
  );
}

function SummaryCard({
  id,
  label,
  value,
  hint,
}: {
  id: string;
  label: string;
  value: number | null;
  hint: string;
}) {
  return (
    <Card
      data-summary={id}
      data-state={value === null ? "unavailable" : "ready"}
      className={CARD_CLASS}
    >
      <CardHeader className="gap-1">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {label}
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-1">
        {value === null ? (
          <p className="text-base font-semibold text-muted-foreground">
            Unavailable
          </p>
        ) : (
          <p className="text-3xl font-semibold tracking-tight text-brand-navy tabular-nums">
            {formatDashboardCount(value)}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {value === null ? "Data source unavailable" : hint}
        </p>
      </CardContent>
    </Card>
  );
}

function SummarySection({ summary }: { summary: ServicesSummary }) {
  return (
    <section aria-label="Services summary">
      <div className="grid gap-4 sm:grid-cols-3">
        <SummaryCard
          id="total"
          label="Total services"
          value={summary.total}
          hint="All services in the catalog"
        />
        <SummaryCard
          id="active"
          label="Active services"
          value={summary.active}
          hint="Currently available for sale"
        />
        <SummaryCard
          id="inactive"
          label="Inactive services"
          value={summary.inactive}
          hint="Not currently available for sale"
        />
      </div>
    </section>
  );
}

function ServiceFiltersForm({ filters }: { filters: ServiceFilters }) {
  return (
    <Card className={CARD_CLASS}>
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          Search and filters
        </CardTitle>
        <CardDescription>
          Narrow the catalog by nationality, destination, type, or status.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form
          method="get"
          action="/services"
          className="grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end"
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="services-search">Search</Label>
            <Input
              id="services-search"
              name="q"
              type="search"
              placeholder="Nationality or destination"
              defaultValue={filters.query}
              maxLength={100}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="services-type">Service type</Label>
            <SelectNative
              id="services-type"
              name="type"
              defaultValue={filters.serviceType}
            >
              <option value="">All service types</option>
              {SERVICE_TYPES.map((type) => (
                <option key={type} value={type}>
                  {SERVICE_TYPE_LABELS[type]}
                </option>
              ))}
            </SelectNative>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="services-status">Status</Label>
            <SelectNative
              id="services-status"
              name="status"
              defaultValue={filters.status}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </SelectNative>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              className={buttonVariants({ size: "lg" })}
            >
              Apply filters
            </button>
            {hasActiveServiceFilters(filters) ? (
              <Link
                href="/services"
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

function StatusBadge({ isActive }: { isActive: boolean }) {
  return (
    <span
      data-status={isActive ? "active" : "inactive"}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold",
        isActive
          ? "bg-primary/10 text-brand-navy"
          : "bg-muted text-muted-foreground",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full",
          isActive ? "bg-primary" : "bg-muted-foreground/60",
        )}
      />
      {isActive ? "Active" : "Inactive"}
    </span>
  );
}

function UnavailableState() {
  return (
    <Card className={CARD_CLASS}>
      <CardContent className="pt-4">
        <div
          role="status"
          className="rounded-xl border border-dashed border-border/70 bg-muted/30 px-4 py-8 text-center text-sm text-muted-foreground"
        >
          Services are unavailable right now. Please try again later.
        </div>
      </CardContent>
    </Card>
  );
}

function EmptyState({ filtered }: { filtered: boolean }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border/70 bg-muted/30 px-4 py-10 text-center">
      <p className="text-sm font-semibold text-brand-navy">
        {filtered ? "No services match your filters." : "No services yet."}
      </p>
      <p className="text-sm text-muted-foreground">
        {filtered
          ? "Try a different search term or clear the filters."
          : "Add your first service to get started."}
      </p>
      {filtered ? (
        <Link
          href="/services"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Clear filters
        </Link>
      ) : null}
    </div>
  );
}

function ServicesTable({
  services,
}: {
  services: Extract<ServicesListState, { status: "ready" }>["services"];
}) {
  return (
    <Card className={CARD_CLASS}>
      <CardContent className="pt-4">
        <div className="overflow-x-auto rounded-xl border border-border/70">
          <table className="w-full min-w-[960px] border-collapse text-sm">
            <caption className="sr-only">Services catalog</caption>
            <thead className="bg-muted/40 text-start">
              <tr className="border-b border-border/70">
                {[
                  "Applicant Nationality",
                  "Destination Country",
                  "Service Type",
                  "Government Fee",
                  "Service Fee",
                  "Total Price",
                  "Status",
                  "Last Updated",
                  "Actions",
                ].map((heading) => {
                  const numeric =
                    heading === "Government Fee" ||
                    heading === "Service Fee" ||
                    heading === "Total Price";
                  return (
                    <th
                      key={heading}
                      scope="col"
                      className={cn(
                        "px-3 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground",
                        numeric ? "text-end" : "text-start",
                      )}
                    >
                      {heading}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {services.map((service) => (
                <tr key={service.id} data-service-id={service.id}>
                  <td className="px-3 py-3 font-medium text-brand-navy">
                    {service.nationalityName}
                  </td>
                  <td className="px-3 py-3 text-foreground">
                    {service.destinationCountryName}
                  </td>
                  <td className="px-3 py-3 text-foreground">
                    {SERVICE_TYPE_LABELS[service.serviceType]}
                  </td>
                  {service.serviceType === "visa" ? (
                    <td colSpan={3} className="px-3 py-3 text-end">
                      <div
                        data-service-pricing="visa_per_combination"
                        className="flex flex-col items-end gap-0.5"
                      >
                        <span className="font-semibold text-brand-navy">
                          {VISA_PRICING_LABEL}
                        </span>
                        <span
                          data-visa-pricing-complete={
                            service.pricing.pricingComplete ? "true" : "false"
                          }
                          className="text-xs text-muted-foreground"
                        >
                          {visaPricingSummaryText(service.pricing)}
                        </span>
                      </div>
                    </td>
                  ) : (
                    <>
                      <td className="px-3 py-3 text-end tabular-nums text-foreground">
                        {formatUsdCents(
                          service.pricing.governmentFeeUsdCents,
                        )}
                      </td>
                      <td className="px-3 py-3 text-end tabular-nums text-foreground">
                        {formatUsdCents(service.pricing.serviceFeeUsdCents)}
                      </td>
                      <td className="px-3 py-3 text-end font-semibold tabular-nums text-brand-navy">
                        {formatUsdCents(service.pricing.totalUsdCents)}
                      </td>
                    </>
                  )}
                  <td className="px-3 py-3">
                    <StatusBadge isActive={service.isActive} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-xs text-muted-foreground tabular-nums">
                    <time dateTime={service.updatedAt}>
                      {formatServiceTimestamp(service.updatedAt)}
                    </time>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap items-start gap-2">
                      <Link
                        href={`/services/${service.id}`}
                        className={buttonVariants({
                          variant: "outline",
                          size: "sm",
                        })}
                      >
                        Edit
                      </Link>
                      <ServiceStatusAction
                        serviceId={service.id}
                        serviceName={`${service.nationalityName} → ${service.destinationCountryName} (${SERVICE_TYPE_LABELS[service.serviceType]})`}
                        isActive={service.isActive}
                      />
                    </div>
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

type ServicesViewProps = {
  state: ServicesListState;
  filters: ServiceFilters;
  notice: ServiceNotice | null;
};

export function ServicesView({ state, filters, notice }: ServicesViewProps) {
  const summary =
    state.status === "forbidden"
      ? { total: null, active: null, inactive: null }
      : state.summary;

  return (
    <div data-services-view="" className="flex flex-col gap-6">
      <AdminPageHeader
        title="Services"
        description="Manage the visa and Digital Arrival Card services offered for each nationality and destination country."
        actions={
          <Link
            href="/routes/new"
            className={buttonVariants({ size: "lg" })}
          >
            <Plus aria-hidden="true" />
            Add Service
          </Link>
        }
      />

      {notice ? <NoticeBanner notice={notice} /> : null}

      <SummarySection summary={summary} />

      <ServiceFiltersForm filters={filters} />

      {state.status === "unavailable" || state.status === "forbidden" ? (
        <UnavailableState />
      ) : state.services.length === 0 ? (
        <EmptyState filtered={hasActiveServiceFilters(filters)} />
      ) : (
        <ServicesTable services={state.services} />
      )}
    </div>
  );
}
