import type { AdminRole } from "@/lib/auth/admin-roles";

import { getNavigationForRole } from "./navigation";

export const DASHBOARD_ACTIVITY_WINDOW_DAYS = 7;
export const DASHBOARD_RECENT_ACTIVITY_LIMIT = 8;

export type DashboardMetricId =
  | "active_admins"
  | "active_services"
  | "active_packages"
  | "activity_last_7_days";

export type DashboardMetric = {
  id: DashboardMetricId;
  label: string;
  /** null means the data source is unavailable; it is never shown as zero. */
  value: number | null;
  hint: string;
};

export type DashboardActivityScope = "all" | "own";

export type DashboardActivityEntry = {
  id: string;
  occurredAt: string;
  action: string;
  actionLabel: string;
  actorName: string;
  actorRoleLabel: string | null;
  entityType: string;
  entityLabel: string;
  entityId: string | null;
};

export type DashboardActivityState =
  | {
      status: "ready";
      scope: DashboardActivityScope;
      entries: DashboardActivityEntry[];
    }
  | {
      status: "unavailable";
      scope: DashboardActivityScope;
    };

export type DashboardUpcomingModule = {
  id: string;
  label: string;
  description: string;
};

export type DashboardQuickAction = {
  id: string;
  label: string;
  href: string;
};

export type DashboardData = {
  role: AdminRole;
  adminName: string;
  metrics: DashboardMetric[];
  activity: DashboardActivityState;
  upcomingModules: DashboardUpcomingModule[];
  quickActions: DashboardQuickAction[];
};

const ACTION_LABELS: Record<string, string> = {
  admin_login_locked: "Login locked",
  admin_session_timeout: "Session timed out",
};

export function humanizeIdentifier(value: string): string {
  const normalized = value.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!normalized) return "Unknown";
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

export function formatActionLabel(action: string): string {
  return ACTION_LABELS[action] ?? humanizeIdentifier(action);
}

export function formatEntityLabel(entityType: string): string {
  return humanizeIdentifier(entityType);
}

const numberFormatter = new Intl.NumberFormat("en-US");

export function formatDashboardCount(value: number): string {
  return numberFormatter.format(value);
}

const dateTimeFormatter = new Intl.DateTimeFormat("en-US", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

export function formatDashboardTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Unknown time";
  return `${dateTimeFormatter.format(date)} UTC`;
}

// Modules that are planned but not implemented. They are shown as
// "Coming soon" cards without links or fake metrics.
export const DASHBOARD_UPCOMING_MODULES: Record<
  AdminRole,
  readonly DashboardUpcomingModule[]
> = {
  super_admin: [],
  sales_admin: [
    {
      id: "orders",
      label: "Orders",
      description: "Customer orders and sales follow-up.",
    },
    {
      id: "customers",
      label: "Customers",
      description: "Customer records and contact details.",
    },
    {
      id: "support-tickets",
      label: "Support Tickets",
      description: "Support ticket queue and replies.",
    },
  ],
  operations_admin: [
    {
      id: "assigned-orders",
      label: "Assigned orders",
      description: "Only orders assigned to you will appear here.",
    },
    {
      id: "documents",
      label: "Documents",
      description: "Document review and processing.",
    },
    {
      id: "support-tickets",
      label: "Support Tickets",
      description: "Tickets referred to Operations.",
    },
    {
      id: "packages",
      label: "Packages",
      description: "Catalog management for packages.",
    },
  ],
  marketing_admin: [
    {
      id: "content-pages",
      label: "Content Pages",
      description: "Public page content.",
    },
    {
      id: "seo-metadata",
      label: "SEO Metadata",
      description: "Search metadata.",
    },
    {
      id: "faqs",
      label: "FAQs",
      description: "Frequently asked questions.",
    },
  ],
};

export function getDashboardUpcomingModules(
  role: AdminRole,
): DashboardUpcomingModule[] {
  return [...(DASHBOARD_UPCOMING_MODULES[role] ?? [])];
}

// Quick actions are derived from the navigation configuration and include
// only modules marked as available. Dashboard itself is excluded, so no link
// points to an unimplemented detail page or to the current page.
export function getDashboardQuickActions(
  role: AdminRole,
): DashboardQuickAction[] {
  return getNavigationForRole(role)
    .flatMap((group) => group.items)
    .filter((item) => item.available && item.href !== "/dashboard")
    .map((item) => ({
      id: item.id,
      label: item.label,
      href: item.href,
    }));
}
