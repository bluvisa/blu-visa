import Link from "next/link";

import { AdminPageHeader } from "@/components/admin/admin-page-header";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  formatDashboardCount,
  formatDashboardTimestamp,
  type DashboardActivityEntry,
  type DashboardActivityState,
  type DashboardData,
  type DashboardMetric,
  type DashboardQuickAction,
  type DashboardUpcomingModule,
} from "@/lib/admin/dashboard";
import { getRoleLabel, type AdminRole } from "@/lib/auth/admin-roles";
import { cn } from "@/lib/utils";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

const WORKSPACE_TITLES: Partial<Record<AdminRole, string>> = {
  sales_admin: "Sales workspace",
  operations_admin: "Operations workspace",
  marketing_admin: "Marketing workspace",
};

function metricGridClass(count: number): string {
  if (count >= 4) return "sm:grid-cols-2 xl:grid-cols-4";
  if (count === 2) return "sm:grid-cols-2";
  return "sm:grid-cols-2 lg:grid-cols-3";
}

function MetricCard({ metric }: { metric: DashboardMetric }) {
  const value = metric.value;

  return (
    <Card
      data-metric={metric.id}
      data-state={value === null ? "unavailable" : "ready"}
      className={CARD_CLASS}
    >
      <CardHeader className="gap-1">
        <CardTitle className="text-sm font-medium text-muted-foreground">
          {metric.label}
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
          {value === null ? "Data source unavailable" : metric.hint}
        </p>
      </CardContent>
    </Card>
  );
}

function ActivityMeta({ entry }: { entry: DashboardActivityEntry }) {
  return (
    <p className="text-xs leading-5 text-muted-foreground">
      <span>
        {entry.actorName}
        {entry.actorRoleLabel ? ` (${entry.actorRoleLabel})` : null}
      </span>
      <span aria-hidden="true"> · </span>
      <span>{entry.entityLabel}</span>
      {entry.entityId ? (
        <>
          <span aria-hidden="true"> · </span>
          <span
            className="font-mono text-[0.6875rem]"
            title={`Resource ID: ${entry.entityId}`}
          >
            {entry.entityId.slice(0, 8)}
          </span>
        </>
      ) : null}
    </p>
  );
}

function ActivityContent({ activity }: { activity: DashboardActivityState }) {
  if (activity.status === "unavailable") {
    return (
      <div
        role="status"
        className="rounded-xl border border-dashed border-border/70 bg-muted/30 px-4 py-6 text-sm text-muted-foreground"
      >
        Activity is unavailable right now. Please try again later.
      </div>
    );
  }

  if (activity.entries.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border/70 bg-muted/30 px-4 py-6 text-sm text-muted-foreground">
        {activity.scope === "all"
          ? "No administrative activity has been recorded yet."
          : "No activity has been recorded under your account yet."}
      </div>
    );
  }

  return (
    <ul className="flex flex-col divide-y divide-border/70">
      {activity.entries.map((entry) => (
        <li
          key={entry.id}
          className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between sm:gap-4"
        >
          <div className="min-w-0">
            <p className="text-sm font-medium text-brand-navy">
              {entry.actionLabel}
            </p>
            <ActivityMeta entry={entry} />
          </div>
          <time
            dateTime={entry.occurredAt}
            className="shrink-0 whitespace-nowrap text-xs text-muted-foreground tabular-nums"
          >
            {formatDashboardTimestamp(entry.occurredAt)}
          </time>
        </li>
      ))}
    </ul>
  );
}

function ActivityCard({ activity }: { activity: DashboardActivityState }) {
  const title =
    activity.scope === "all" ? "Recent activity" : "Your recent activity";
  const description =
    activity.scope === "all"
      ? "Latest administrative activity across the workspace."
      : "Latest activity recorded under your account.";

  return (
    <Card className={CARD_CLASS}>
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <ActivityContent activity={activity} />
      </CardContent>
    </Card>
  );
}

function UpcomingModulesCard({
  role,
  modules,
}: {
  role: AdminRole;
  modules: DashboardUpcomingModule[];
}) {
  const title = WORKSPACE_TITLES[role] ?? "Workspace modules";

  return (
    <Card className={CARD_CLASS}>
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          {title}
        </CardTitle>
        <CardDescription>
          These modules are not available yet.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {modules.map((module) => (
          <div
            key={module.id}
            data-upcoming-module={module.id}
            className="flex items-start justify-between gap-3 rounded-xl border border-border/70 bg-muted/20 px-3 py-2.5"
          >
            <div className="min-w-0">
              <p className="text-sm font-medium text-brand-navy">
                {module.label}
              </p>
              <p className="text-xs text-muted-foreground">
                {module.description}
              </p>
            </div>
            <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-muted-foreground">
              Coming soon
            </span>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function QuickActions({
  actions,
}: {
  actions: DashboardQuickAction[];
}) {
  if (actions.length === 0) return null;

  return (
    <section aria-labelledby="quick-actions-title" className="flex flex-col gap-3">
      <h2
        id="quick-actions-title"
        className="text-sm font-semibold text-brand-navy"
      >
        Quick actions
      </h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {actions.map((action) => (
          <Link
            key={action.id}
            href={action.href}
            className="flex items-center rounded-xl border border-border/70 bg-card px-4 py-3 text-sm font-medium text-brand-navy shadow-sm outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none"
          >
            {action.label}
          </Link>
        ))}
      </div>
    </section>
  );
}

export function DashboardView({ data }: { data: DashboardData }) {
  const hasUpcomingModules = data.upcomingModules.length > 0;

  return (
    <div
      data-dashboard-role={data.role}
      className="flex flex-col gap-6"
    >
      <AdminPageHeader
        title="Dashboard"
        description={`Welcome back, ${data.adminName}.`}
        actions={
          <span className="inline-flex items-center rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-brand-navy">
            {getRoleLabel(data.role)}
          </span>
        }
      />

      <section aria-label="Overview">
        <div className={cn("grid gap-4", metricGridClass(data.metrics.length))}>
          {data.metrics.map((metric) => (
            <MetricCard key={metric.id} metric={metric} />
          ))}
        </div>
      </section>

      <section
        aria-label="Activity and workspace"
        className={cn(
          "grid gap-6",
          hasUpcomingModules && "lg:grid-cols-3",
        )}
      >
        <div className={cn(hasUpcomingModules && "lg:col-span-2")}>
          <ActivityCard activity={data.activity} />
        </div>
        {hasUpcomingModules ? (
          <UpcomingModulesCard
            role={data.role}
            modules={data.upcomingModules}
          />
        ) : null}
      </section>

      <QuickActions actions={data.quickActions} />
    </div>
  );
}
