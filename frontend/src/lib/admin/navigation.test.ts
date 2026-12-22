import { describe, expect, it } from "vitest";

import { ADMIN_ROLES, type AdminRole } from "@/lib/auth/admin-roles";

import {
  ADMIN_NAVIGATION,
  findActiveNavItem,
  getNavigationForRole,
  getRouteMeta,
  isNavItemActive,
} from "./navigation";

function visibleItemIds(role: AdminRole): string[] {
  return getNavigationForRole(role).flatMap((group) =>
    group.items.map((item) => item.id),
  );
}

function visibleGroupIds(role: AdminRole): string[] {
  return getNavigationForRole(role).map((group) => group.id);
}

describe("admin navigation configuration", () => {
  it("defines the approved groups in order", () => {
    expect(ADMIN_NAVIGATION.map((group) => group.id)).toEqual([
      "main",
      "catalog",
      "operations",
      "management",
      "marketing",
    ]);
    expect(ADMIN_NAVIGATION.map((group) => group.label)).toEqual([
      "Main",
      "Catalog",
      "Operations",
      "Management",
      "Marketing",
    ]);
  });

  it("defines the approved items in each group", () => {
    const shape = ADMIN_NAVIGATION.map((group) => ({
      group: group.id,
      items: group.items.map((item) => [item.id, item.label, item.href]),
    }));

    expect(shape).toEqual([
      { group: "main", items: [["dashboard", "Dashboard", "/dashboard"]] },
      {
        group: "catalog",
        items: [
          ["routes", "Routes", "/routes"],
          ["services", "Services", "/services"],
          ["document-library", "Document Library", "/document-library"],
          ["packages", "Packages", "/packages"],
        ],
      },
      {
        group: "operations",
        items: [
          ["orders", "Orders", "/orders"],
          ["customers", "Customers", "/customers"],
          ["documents", "Documents", "/documents"],
          ["support-tickets", "Support Tickets", "/support-tickets"],
        ],
      },
      {
        group: "management",
        items: [
          ["admin-users", "Admin Users", "/admin-users"],
          ["activity-log", "Activity Log", "/activity-log"],
        ],
      },
      {
        group: "marketing",
        items: [
          ["content-pages", "Content Pages", "/content-pages"],
          ["seo-metadata", "SEO Metadata", "/seo-metadata"],
          ["faqs", "FAQs", "/faqs"],
        ],
      },
    ]);
  });

  it("uses unique ids and unique absolute hrefs", () => {
    const items = ADMIN_NAVIGATION.flatMap((group) => group.items);
    const ids = items.map((item) => item.id);
    const hrefs = items.map((item) => item.href);

    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    for (const href of hrefs) {
      expect(href.startsWith("/")).toBe(true);
    }
  });

  it("marks Dashboard, Routes, Services, and Document Library as available", () => {
    const available = ADMIN_NAVIGATION.flatMap((group) => group.items)
      .filter((item) => item.available)
      .map((item) => item.id);

    expect(available).toEqual([
      "dashboard",
      "routes",
      "services",
      "document-library",
    ]);
  });
});

describe("role-based navigation visibility", () => {
  it("shows every item to Super Admin", () => {
    expect(visibleItemIds("super_admin")).toEqual([
      "dashboard",
      "routes",
      "services",
      "document-library",
      "packages",
      "orders",
      "customers",
      "documents",
      "support-tickets",
      "admin-users",
      "activity-log",
      "content-pages",
      "seo-metadata",
      "faqs",
    ]);
  });

  it("limits Sales Admin according to the permission matrix", () => {
    expect(visibleItemIds("sales_admin")).toEqual([
      "dashboard",
      "orders",
      "customers",
      "support-tickets",
      "activity-log",
    ]);
    // No catalog access: the empty Catalog group is dropped.
    expect(visibleGroupIds("sales_admin")).toEqual([
      "main",
      "operations",
      "management",
    ]);
  });

  it("limits Operations Admin according to the permission matrix", () => {
    expect(visibleItemIds("operations_admin")).toEqual([
      "dashboard",
      "routes",
      "services",
      "document-library",
      "packages",
      "orders",
      "documents",
      "support-tickets",
      "activity-log",
    ]);
    expect(visibleGroupIds("operations_admin")).toEqual([
      "main",
      "catalog",
      "operations",
      "management",
    ]);
  });

  it("shows Marketing Admin only Dashboard, Activity Log, and Marketing", () => {
    expect(visibleItemIds("marketing_admin")).toEqual([
      "dashboard",
      "activity-log",
      "content-pages",
      "seo-metadata",
      "faqs",
    ]);
    expect(visibleGroupIds("marketing_admin")).toEqual([
      "main",
      "management",
      "marketing",
    ]);
  });

  it("hides the Marketing group from Sales and Operations Admins", () => {
    expect(visibleGroupIds("sales_admin")).not.toContain("marketing");
    expect(visibleGroupIds("operations_admin")).not.toContain("marketing");
    expect(visibleItemIds("sales_admin")).not.toContain("content-pages");
    expect(visibleItemIds("sales_admin")).not.toContain("seo-metadata");
    expect(visibleItemIds("sales_admin")).not.toContain("faqs");
    expect(visibleItemIds("operations_admin")).not.toContain("content-pages");
    expect(visibleItemIds("operations_admin")).not.toContain("seo-metadata");
    expect(visibleItemIds("operations_admin")).not.toContain("faqs");
  });

  it("covers all four approved roles", () => {
    expect(ADMIN_ROLES).toHaveLength(4);
    for (const role of ADMIN_ROLES) {
      expect(visibleItemIds(role)).toContain("dashboard");
      expect(visibleItemIds(role)).toContain("activity-log");
    }
  });

  it("returns no groups for an unrecognised role", () => {
    expect(getNavigationForRole("unknown" as AdminRole)).toEqual([]);
  });
});

describe("isNavItemActive", () => {
  it("matches the exact item path", () => {
    expect(isNavItemActive("/dashboard", "/dashboard")).toBe(true);
    expect(isNavItemActive("/orders", "/orders")).toBe(true);
  });

  it("ignores a trailing slash", () => {
    expect(isNavItemActive("/dashboard/", "/dashboard")).toBe(true);
    expect(isNavItemActive("/orders/", "/orders")).toBe(true);
  });

  it("matches nested routes below the item", () => {
    expect(isNavItemActive("/orders/123", "/orders")).toBe(true);
    expect(isNavItemActive("/orders/123/items", "/orders")).toBe(true);
    expect(isNavItemActive("/dashboard/settings", "/dashboard")).toBe(true);
  });

  it("does not match a path that only shares a prefix", () => {
    expect(isNavItemActive("/orders-archive", "/orders")).toBe(false);
    expect(isNavItemActive("/dashboard-other", "/dashboard")).toBe(false);
  });

  it("does not match an unrelated path", () => {
    expect(isNavItemActive("/dashboard", "/orders")).toBe(false);
    expect(isNavItemActive("/", "/dashboard")).toBe(false);
  });

  it("ignores query strings and hashes", () => {
    expect(isNavItemActive("/orders?page=2", "/orders")).toBe(true);
    expect(isNavItemActive("/orders/123#documents", "/orders")).toBe(true);
  });

  it("is case-sensitive", () => {
    expect(isNavItemActive("/Dashboard", "/dashboard")).toBe(false);
  });
});

describe("findActiveNavItem", () => {
  it("finds the group and item for a top-level route", () => {
    const match = findActiveNavItem("/dashboard");
    expect(match?.group.id).toBe("main");
    expect(match?.item.id).toBe("dashboard");
  });

  it("finds the item for a nested route", () => {
    const match = findActiveNavItem("/customers/42");
    expect(match?.group.id).toBe("operations");
    expect(match?.item.id).toBe("customers");
  });

  it("returns null for an unknown route", () => {
    expect(findActiveNavItem("/not-a-module")).toBeNull();
  });
});

describe("getRouteMeta", () => {
  it("returns the group label and page title for a known route", () => {
    expect(getRouteMeta("/dashboard")).toEqual({
      group: "Main",
      title: "Dashboard",
    });
    expect(getRouteMeta("/orders/123")).toEqual({
      group: "Operations",
      title: "Orders",
    });
  });

  it("falls back to a generic title for an unknown route", () => {
    expect(getRouteMeta("/not-a-module")).toEqual({
      group: null,
      title: "Admin",
    });
  });
});
