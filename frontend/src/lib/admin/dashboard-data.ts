import "server-only";

import {
  DASHBOARD_ACTIVITY_WINDOW_DAYS,
  DASHBOARD_RECENT_ACTIVITY_LIMIT,
  formatActionLabel,
  formatEntityLabel,
  getDashboardQuickActions,
  getDashboardUpcomingModules,
  type DashboardActivityEntry,
  type DashboardActivityScope,
  type DashboardActivityState,
  type DashboardData,
  type DashboardMetric,
  type DashboardQuickAction,
  type DashboardUpcomingModule,
} from "@/lib/admin/dashboard";
import { MODULE_ACCESS_ROLES } from "@/lib/admin/navigation";
import { getRoleLabel, type AdminRole } from "@/lib/auth/admin-roles";
import type { SupabaseAdminClient } from "@/lib/supabase/admin";

export type DashboardAdmin = {
  id: string;
  fullName: string;
  role: AdminRole;
};

type ActivityLogRow = {
  id: string;
  occurred_at: string;
  actor_type: string;
  actor_admin_id: string | null;
  action: string;
  entity_type: string;
  entity_id: string | null;
};

type AdminActorRow = {
  id: string;
  full_name: string;
  role: string;
};

type QueryError = { code?: string } | null;

type CountResult = {
  count: number | null;
  error: QueryError;
};

const ACTIVITY_SELECT =
  "id, occurred_at, actor_type, actor_admin_id, action, entity_type, entity_id";
const ACTOR_SELECT = "id, full_name, role";

function logQueryError(label: string, error: QueryError): void {
  console.error(`[dashboard] ${label} failed: ${error?.code ?? "unknown"}`);
}

async function resolveCount(
  label: string,
  query: PromiseLike<CountResult>,
): Promise<number | null> {
  const { count, error } = await query;
  if (error) {
    logQueryError(label, error);
    return null;
  }
  return typeof count === "number" ? count : null;
}

function fetchActiveAdminCount(
  client: SupabaseAdminClient,
): Promise<number | null> {
  return resolveCount(
    "admin_users active count",
    client
      .from("admin_users")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true),
  );
}

function fetchActiveServiceCount(
  client: SupabaseAdminClient,
): Promise<number | null> {
  return resolveCount(
    "services active count",
    client
      .from("services")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true),
  );
}

function fetchActivePackageCount(
  client: SupabaseAdminClient,
): Promise<number | null> {
  return resolveCount(
    "packages active count",
    client
      .from("packages")
      .select("id", { count: "exact", head: true })
      .eq("is_active", true),
  );
}

function fetchActivityCount(
  client: SupabaseAdminClient,
  adminId: string,
  includeAllActivity: boolean,
  since: string,
): Promise<number | null> {
  const base = client
    .from("activity_log")
    .select("id", { count: "exact", head: true })
    .gte("occurred_at", since);
  const filtered = includeAllActivity
    ? base
    : base.eq("actor_admin_id", adminId);

  return resolveCount("activity_log recent count", filtered);
}

async function fetchActorDirectory(
  client: SupabaseAdminClient,
  actorIds: string[],
): Promise<Map<string, { fullName: string; roleLabel: string }>> {
  const directory = new Map<string, { fullName: string; roleLabel: string }>();
  if (actorIds.length === 0) return directory;

  const { data, error } = await client
    .from("admin_users")
    .select(ACTOR_SELECT)
    .in("id", actorIds);

  if (error) {
    logQueryError("activity actor lookup", error);
    return directory;
  }

  for (const row of (data ?? []) as AdminActorRow[]) {
    directory.set(row.id, {
      fullName: row.full_name,
      // Role labels fall back to the stored value if it is unrecognised.
      roleLabel: getRoleLabel(row.role as AdminRole),
    });
  }
  return directory;
}

function toActivityEntry(
  row: ActivityLogRow,
  admin: DashboardAdmin,
  scope: DashboardActivityScope,
  actors: Map<string, { fullName: string; roleLabel: string }>,
): DashboardActivityEntry {
  let actorName: string;
  let actorRoleLabel: string | null;

  if (row.actor_type === "system") {
    actorName = "System";
    actorRoleLabel = null;
  } else if (scope === "own") {
    actorName = admin.fullName;
    actorRoleLabel = getRoleLabel(admin.role);
  } else {
    const actor = row.actor_admin_id
      ? actors.get(row.actor_admin_id)
      : undefined;
    actorName = actor?.fullName ?? "Unknown administrator";
    actorRoleLabel = actor?.roleLabel ?? null;
  }

  return {
    id: row.id,
    occurredAt: row.occurred_at,
    action: row.action,
    actionLabel: formatActionLabel(row.action),
    actorName,
    actorRoleLabel,
    entityType: row.entity_type,
    entityLabel: formatEntityLabel(row.entity_type),
    entityId: row.entity_id,
  };
}

async function fetchRecentActivity(
  client: SupabaseAdminClient,
  admin: DashboardAdmin,
  includeAllActivity: boolean,
): Promise<DashboardActivityState> {
  const scope: DashboardActivityScope = includeAllActivity ? "all" : "own";
  const base = client.from("activity_log").select(ACTIVITY_SELECT);
  // Non-Super Admins only ever receive their own entries. The filter is part
  // of the database query, not a UI convenience.
  const filtered = includeAllActivity
    ? base
    : base.eq("actor_admin_id", admin.id);

  const { data, error } = await filtered
    .order("occurred_at", { ascending: false })
    .limit(DASHBOARD_RECENT_ACTIVITY_LIMIT);

  if (error) {
    logQueryError("activity_log recent entries", error);
    return { status: "unavailable", scope };
  }

  const rows = (data ?? []) as ActivityLogRow[];
  let actors = new Map<string, { fullName: string; roleLabel: string }>();

  if (includeAllActivity) {
    const actorIds = Array.from(
      new Set(
        rows
          .map((row) => row.actor_admin_id)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    actors = await fetchActorDirectory(client, actorIds);
  }

  return {
    status: "ready",
    scope,
    entries: rows.map((row) => toActivityEntry(row, admin, scope, actors)),
  };
}

function roleHasAccess(
  roles: readonly AdminRole[],
  role: AdminRole,
): boolean {
  return roles.includes(role);
}

function buildDashboardData(
  admin: DashboardAdmin,
  metrics: DashboardMetric[],
  activity: DashboardActivityState,
  upcomingModules: DashboardUpcomingModule[],
  quickActions: DashboardQuickAction[],
): DashboardData {
  return {
    role: admin.role,
    adminName: admin.fullName,
    metrics,
    activity,
    upcomingModules,
    quickActions,
  };
}

// Loads the dashboard for one authenticated admin. The role comes from the
// server-side admin record (requireAdmin); this function decides which
// queries run and which metrics are returned, so unauthorized data is never
// fetched or passed to the view.
export async function loadDashboardData(
  admin: DashboardAdmin,
  client: SupabaseAdminClient | null,
  now: Date = new Date(),
): Promise<DashboardData> {
  const includeAdminMetrics = roleHasAccess(
    MODULE_ACCESS_ROLES.adminUsers,
    admin.role,
  );
  const includeCatalogMetrics = roleHasAccess(
    MODULE_ACCESS_ROLES.catalog,
    admin.role,
  );
  const includeAllActivity = admin.role === "super_admin";
  const activityScope: DashboardActivityScope = includeAllActivity
    ? "all"
    : "own";

  const upcomingModules = getDashboardUpcomingModules(admin.role);
  const quickActions = getDashboardQuickActions(admin.role);

  if (!client) {
    const metrics = buildMetrics({
      includeAdminMetrics,
      includeCatalogMetrics,
      includeAllActivity,
      adminCount: null,
      serviceCount: null,
      packageCount: null,
      activityCount: null,
    });
    return buildDashboardData(
      admin,
      metrics,
      { status: "unavailable", scope: activityScope },
      upcomingModules,
      quickActions,
    );
  }

  const since = new Date(
    now.getTime() - DASHBOARD_ACTIVITY_WINDOW_DAYS * 86_400_000,
  ).toISOString();

  const [
    adminCount,
    serviceCount,
    packageCount,
    activityCount,
    activity,
  ] = await Promise.all([
    includeAdminMetrics
      ? fetchActiveAdminCount(client)
      : Promise.resolve(null),
    includeCatalogMetrics
      ? fetchActiveServiceCount(client)
      : Promise.resolve(null),
    includeCatalogMetrics
      ? fetchActivePackageCount(client)
      : Promise.resolve(null),
    fetchActivityCount(
      client,
      admin.id,
      includeAllActivity,
      since,
    ),
    fetchRecentActivity(client, admin, includeAllActivity),
  ]);

  const metrics = buildMetrics({
    includeAdminMetrics,
    includeCatalogMetrics,
    includeAllActivity,
    adminCount,
    serviceCount,
    packageCount,
    activityCount,
  });

  return buildDashboardData(
    admin,
    metrics,
    activity,
    upcomingModules,
    quickActions,
  );
}

function buildMetrics({
  includeAdminMetrics,
  includeCatalogMetrics,
  includeAllActivity,
  adminCount,
  serviceCount,
  packageCount,
  activityCount,
}: {
  includeAdminMetrics: boolean;
  includeCatalogMetrics: boolean;
  includeAllActivity: boolean;
  adminCount: number | null;
  serviceCount: number | null;
  packageCount: number | null;
  activityCount: number | null;
}): DashboardMetric[] {
  const metrics: DashboardMetric[] = [];

  if (includeAdminMetrics) {
    metrics.push({
      id: "active_admins",
      label: "Active administrators",
      value: adminCount,
      hint: "Enabled admin accounts",
    });
  }
  if (includeCatalogMetrics) {
    metrics.push(
      {
        id: "active_services",
        label: "Active services",
        value: serviceCount,
        hint: "Services currently enabled for sale",
      },
      {
        id: "active_packages",
        label: "Active packages",
        value: packageCount,
        hint: "Packages currently enabled for sale",
      },
    );
  }

  metrics.push({
    id: "activity_last_7_days",
    label: includeAllActivity
      ? "Activity (last 7 days)"
      : "Your activity (last 7 days)",
    value: activityCount,
    hint: includeAllActivity
      ? "Recorded across the workspace"
      : "Recorded under your account",
  });

  return metrics;
}
