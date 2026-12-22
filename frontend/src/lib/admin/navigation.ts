import {
  Briefcase,
  CircleHelp,
  ClipboardList,
  FileText,
  Files,
  History,
  LayoutDashboard,
  Library,
  LifeBuoy,
  Package,
  Route,
  Search,
  UserCog,
  Users,
  type LucideIcon,
} from "lucide-react";

import type { AdminRole } from "@/lib/auth/admin-roles";

export const ADMIN_NAVIGATION_GROUP_IDS = [
  "main",
  "catalog",
  "operations",
  "management",
  "marketing",
] as const;

export type NavGroupId = (typeof ADMIN_NAVIGATION_GROUP_IDS)[number];

export type NavItem = {
  id: string;
  label: string;
  /** Reserved route for when the module is built. */
  href: string;
  icon: LucideIcon;
  /** Roles allowed to see this entry, derived from the permission matrix. */
  allowedRoles: readonly AdminRole[];
  /** False until the module page exists, so no link to a missing page is rendered. */
  available: boolean;
};

export type NavGroup = {
  id: NavGroupId;
  label: string;
  items: readonly NavItem[];
};

const ALL_ROLES: readonly AdminRole[] = [
  "super_admin",
  "sales_admin",
  "operations_admin",
  "marketing_admin",
];

// Module visibility, taken from docs/database/admin-roles-permissions.md
// Section 3 (role-permission matrix). A permission is granted only when the
// matrix says Yes. This controls navigation visibility only; it is NOT
// authorization. Server-side checks (requireAdmin plus a role check per
// module) remain the source of truth.
export const MODULE_ACCESS_ROLES = {
  // Every authenticated admin has a dashboard.
  dashboard: ALL_ROLES,
  // Prices and catalog: create/edit/activate/deactivate services and packages.
  catalog: ["super_admin", "operations_admin"],
  // Manage orders (Super, Sales) plus Operations working assigned orders.
  orders: ["super_admin", "sales_admin", "operations_admin"],
  // Manage customers (Super, Sales). Operations sees customer details through
  // assigned orders, so the Customers module is not shown to it.
  customers: ["super_admin", "sales_admin"],
  // Sensitive documents: view/download/review (Super, Operations).
  documents: ["super_admin", "operations_admin"],
  // Manage all tickets (Super, Sales) plus referred tickets (Operations).
  supportTickets: ["super_admin", "sales_admin", "operations_admin"],
  // Admin accounts: create, change role, disable, reactivate (Super Admin only).
  adminUsers: ["super_admin"],
  // Activity Log: Super Admin sees all; other roles see their own entries.
  activityLog: ALL_ROLES,
  // Marketing content and SEO: Super Admin and Marketing Admin only.
  marketing: ["super_admin", "marketing_admin"],
} as const satisfies Record<string, readonly AdminRole[]>;

export const ADMIN_NAVIGATION: readonly NavGroup[] = [
  {
    id: "main",
    label: "Main",
    items: [
      {
        id: "dashboard",
        label: "Dashboard",
        href: "/dashboard",
        icon: LayoutDashboard,
        allowedRoles: MODULE_ACCESS_ROLES.dashboard,
        available: true,
      },
    ],
  },
  {
    id: "catalog",
    label: "Catalog",
    items: [
      {
        id: "routes",
        label: "Routes",
        href: "/routes",
        icon: Route,
        allowedRoles: MODULE_ACCESS_ROLES.catalog,
        available: true,
      },
      {
        id: "services",
        label: "Services",
        href: "/services",
        icon: Briefcase,
        allowedRoles: MODULE_ACCESS_ROLES.catalog,
        available: true,
      },
      {
        id: "document-library",
        label: "Document Library",
        href: "/document-library",
        icon: Library,
        allowedRoles: MODULE_ACCESS_ROLES.catalog,
        available: true,
      },
      {
        id: "packages",
        label: "Packages",
        href: "/packages",
        icon: Package,
        allowedRoles: MODULE_ACCESS_ROLES.catalog,
        available: false,
      },
    ],
  },
  {
    id: "operations",
    label: "Operations",
    items: [
      {
        id: "orders",
        label: "Orders",
        href: "/orders",
        icon: ClipboardList,
        allowedRoles: MODULE_ACCESS_ROLES.orders,
        available: false,
      },
      {
        id: "customers",
        label: "Customers",
        href: "/customers",
        icon: Users,
        allowedRoles: MODULE_ACCESS_ROLES.customers,
        available: false,
      },
      {
        id: "documents",
        label: "Documents",
        href: "/documents",
        icon: Files,
        allowedRoles: MODULE_ACCESS_ROLES.documents,
        available: false,
      },
      {
        id: "support-tickets",
        label: "Support Tickets",
        href: "/support-tickets",
        icon: LifeBuoy,
        allowedRoles: MODULE_ACCESS_ROLES.supportTickets,
        available: false,
      },
    ],
  },
  {
    id: "management",
    label: "Management",
    items: [
      {
        id: "admin-users",
        label: "Admin Users",
        href: "/admin-users",
        icon: UserCog,
        allowedRoles: MODULE_ACCESS_ROLES.adminUsers,
        available: false,
      },
      {
        id: "activity-log",
        label: "Activity Log",
        href: "/activity-log",
        icon: History,
        allowedRoles: MODULE_ACCESS_ROLES.activityLog,
        available: false,
      },
    ],
  },
  {
    id: "marketing",
    label: "Marketing",
    items: [
      {
        id: "content-pages",
        label: "Content Pages",
        href: "/content-pages",
        icon: FileText,
        allowedRoles: MODULE_ACCESS_ROLES.marketing,
        available: false,
      },
      {
        id: "seo-metadata",
        label: "SEO Metadata",
        href: "/seo-metadata",
        icon: Search,
        allowedRoles: MODULE_ACCESS_ROLES.marketing,
        available: false,
      },
      {
        id: "faqs",
        label: "FAQs",
        href: "/faqs",
        icon: CircleHelp,
        allowedRoles: MODULE_ACCESS_ROLES.marketing,
        available: false,
      },
    ],
  },
];

// The Main group holds only Dashboard and is always visible. Every other group
// is a collapsible section in the sidebar.
export function isCollapsibleGroup(groupId: NavGroupId): boolean {
  return groupId !== "main";
}

function normalizePathname(pathname: string): string {
  const withoutQuery = pathname.split(/[?#]/, 1)[0] ?? "";
  const withLeadingSlash = withoutQuery.startsWith("/")
    ? withoutQuery
    : `/${withoutQuery}`;
  if (withLeadingSlash.length > 1) {
    return withLeadingSlash.replace(/\/+$/, "");
  }
  return withLeadingSlash;
}

// Returns the navigation groups and items the role may see. Empty groups are
// dropped so no orphan section heading is rendered.
export function getNavigationForRole(role: AdminRole): NavGroup[] {
  return ADMIN_NAVIGATION.map((group) => ({
    ...group,
    items: group.items.filter((item) => item.allowedRoles.includes(role)),
  })).filter((group) => group.items.length > 0);
}

export function isNavItemActive(pathname: string, href: string): boolean {
  const current = normalizePathname(pathname);
  const target = normalizePathname(href);
  if (target === "/") return current === "/";
  return current === target || current.startsWith(`${target}/`);
}

// Longest matching href wins, so a more specific route would take precedence
// over a parent route if one is added later.
export function findActiveNavItem(
  pathname: string,
): { group: NavGroup; item: NavItem } | null {
  let best: { group: NavGroup; item: NavItem } | null = null;
  for (const group of ADMIN_NAVIGATION) {
    for (const item of group.items) {
      if (!isNavItemActive(pathname, item.href)) continue;
      if (!best || item.href.length > best.item.href.length) {
        best = { group, item };
      }
    }
  }
  return best;
}

export function getRouteMeta(pathname: string): {
  group: string | null;
  title: string;
} {
  const match = findActiveNavItem(pathname);
  if (!match) return { group: null, title: "Admin" };
  return { group: match.group.label, title: match.item.label };
}
