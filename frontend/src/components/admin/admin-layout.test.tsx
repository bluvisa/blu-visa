import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AdminBreadcrumbView } from "@/components/admin/admin-breadcrumb";
import {
  getActiveCollapsibleGroupId,
  getInitialExpandedGroups,
  SidebarNavView,
  toggleExpandedGroup,
} from "@/components/admin/sidebar-nav";
import { DesktopSidebar } from "@/components/admin/sidebar";
import { getNavigationForRole } from "@/lib/admin/navigation";
import { ADMIN_ROLES } from "@/lib/auth/admin-roles";

function renderNav(role: (typeof ADMIN_ROLES)[number], pathname: string, collapsed = false) {
  return renderToStaticMarkup(
    <SidebarNavView role={role} pathname={pathname} collapsed={collapsed} />,
  );
}

function linkTargets(html: string): string[] {
  return [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
}

describe("SidebarNavView rendering", () => {
  it("renders only Dashboard as a link until other modules exist", () => {
    const html = renderNav("super_admin", "/dashboard");
    expect(linkTargets(html)).toEqual(["/dashboard"]);
    // No link to any unfinished module.
    for (const href of [
      "/services",
      "/packages",
      "/orders",
      "/customers",
      "/documents",
      "/support-tickets",
      "/admin-users",
      "/activity-log",
      "/content-pages",
      "/seo-metadata",
      "/faqs",
    ]) {
      expect(linkTargets(html)).not.toContain(href);
    }
  });

  it("shows every group heading and Dashboard for Super Admin, with groups collapsed", () => {
    const html = renderNav("super_admin", "/dashboard");
    for (const label of [
      "Main",
      "Catalog",
      "Operations",
      "Management",
      "Marketing",
      "Dashboard",
    ]) {
      expect(html).toContain(label);
    }
    // Groups start collapsed, so their items are not rendered yet.
    for (const label of [
      "Services",
      "Orders",
      "Admin Users",
      "Content Pages",
    ]) {
      expect(html).not.toContain(label);
    }
    for (const group of ["catalog", "operations", "management", "marketing"]) {
      expect(html).toContain(`data-nav-group-toggle="${group}"`);
    }
    expect(html).not.toContain('data-nav-group-toggle="main"');
    expect(html.match(/aria-expanded="true"/g)).toBeNull();
  });

  it("omits items and empty groups a role cannot see", () => {
    const sales = renderNav("sales_admin", "/dashboard");
    expect(sales).not.toContain('data-nav-group-toggle="catalog"');
    expect(sales).not.toContain('data-nav-group-toggle="marketing"');
    expect(sales).toContain('data-nav-group-toggle="operations"');
    expect(sales).toContain('data-nav-group-toggle="management"');
    expect(sales).not.toContain("Marketing");

    const ops = renderNav("operations_admin", "/dashboard");
    expect(ops).not.toContain('data-nav-group-toggle="marketing"');
    expect(ops).toContain('data-nav-group-toggle="catalog"');
    expect(ops).toContain('data-nav-group-toggle="operations"');
    expect(ops).toContain('data-nav-group-toggle="management"');
    expect(ops).not.toContain("Marketing");

    const marketing = renderNav("marketing_admin", "/dashboard");
    expect(marketing).toContain("Dashboard");
    expect(marketing).toContain("Management");
    expect(marketing).toContain('data-nav-group-toggle="marketing"');
    expect(marketing).not.toContain('data-nav-group-toggle="catalog"');
    expect(marketing).not.toContain('data-nav-group-toggle="operations"');
    expect(marketing).not.toContain("Catalog");
    expect(marketing).not.toContain("Operations");
  });

  it("marks the active item with aria-current", () => {
    const html = renderNav("super_admin", "/dashboard");
    const dashboardLink = html.match(/<a[^>]*href="\/dashboard"[^>]*>/)?.[0] ?? "";
    expect(dashboardLink).toContain('aria-current="page"');
    expect(dashboardLink).toContain('data-active="true"');

    const other = renderNav("super_admin", "/not-a-module");
    expect(other).not.toContain('aria-current="page"');
    expect(other).not.toContain('data-active="true"');
  });

  it("marks unavailable items as disabled and not focusable links", () => {
    const html = renderNav("super_admin", "/packages");
    const packages =
      html.match(/<div[^>]*data-nav-item="packages"[^>]*>/)?.[0] ?? "";
    expect(packages).toContain('aria-disabled="true"');
    expect(packages).toContain('data-available="false"');
    expect(html).not.toMatch(/<a[^>]*data-nav-item="packages"/);
  });

  it("renders Services as a link in the Catalog group for catalog roles", () => {
    const html = renderNav("super_admin", "/services");
    const services =
      html.match(/<a[^>]*data-nav-item="services"[^>]*>/)?.[0] ?? "";
    expect(services).toContain('href="/services"');
    expect(services).toContain('aria-current="page"');
    expect(services).not.toContain('data-available="false"');

    const sales = renderNav("sales_admin", "/dashboard");
    expect(sales).not.toMatch(/data-nav-item="services"/);
  });

  it("renders all Marketing items as non-clickable Soon placeholders", () => {
    const html = renderNav("marketing_admin", "/content-pages");
    for (const item of ["content-pages", "seo-metadata", "faqs"]) {
      const placeholder =
        html.match(new RegExp(`<div[^>]*data-nav-item="${item}"[^>]*>`))?.[0] ??
        "";
      expect(placeholder).toContain('aria-disabled="true"');
      expect(placeholder).toContain('data-available="false"');
      expect(html).not.toMatch(new RegExp(`<a[^>]*data-nav-item="${item}"`));
    }
    expect(html).toContain("Soon");
  });

  it("expands only the group containing the active page", () => {
    const html = renderNav("marketing_admin", "/content-pages");
    expect(html).toContain('data-nav-group-toggle="marketing"');
    expect(html).toMatch(
      /<button[^>]*data-nav-group-toggle="marketing"[^>]*aria-expanded="true"|<button[^>]*aria-expanded="true"[^>]*data-nav-group-toggle="marketing"/,
    );
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("Content Pages");
    expect(html).not.toContain("Activity Log");
  });

  it("hides the scrollbar visually without disabling scrolling", () => {
    const html = renderNav("super_admin", "/dashboard");
    expect(html).toContain("overflow-y-auto");
    expect(html).toContain("[scrollbar-width:none]");
    expect(html).toContain("[&amp;::-webkit-scrollbar]:hidden");
  });

  it("renders collapsed navigation with screen-reader labels", () => {
    const html = renderNav("super_admin", "/dashboard", true);
    // Labels stay available to assistive tech while visually hidden.
    expect(html).toContain("sr-only");
    expect(html).toContain("Dashboard");
    // Group headings are collapsed to divider lines, not rendered as visible text.
    expect(html).toContain("aria-label=\"Admin navigation\"");
    // The icon rail has no room for toggles, so every item stays visible.
    expect(linkTargets(html)).toEqual([
      "/dashboard",
      "/routes",
      "/services",
      "/document-library",
    ]);
    expect(html).toContain('data-nav-item="packages"');
    expect(html).toContain('data-nav-item="faqs"');
    expect(html).not.toContain("data-nav-group-toggle");
  });
});

describe("collapsible navigation groups", () => {
  const superAdminGroups = getNavigationForRole("super_admin");

  it("starts with all groups collapsed on a route outside them", () => {
    expect([...getInitialExpandedGroups(superAdminGroups, "/dashboard")]).toEqual(
      [],
    );
    expect([...getInitialExpandedGroups(superAdminGroups, null)]).toEqual([]);
  });

  it("expands the group containing the active page", () => {
    expect(getActiveCollapsibleGroupId(superAdminGroups, "/orders")).toBe(
      "operations",
    );
    expect(getActiveCollapsibleGroupId(superAdminGroups, "/faqs")).toBe(
      "marketing",
    );
    expect(getActiveCollapsibleGroupId(superAdminGroups, "/services")).toBe(
      "catalog",
    );
    expect(getActiveCollapsibleGroupId(superAdminGroups, "/dashboard")).toBeNull();
    expect(getActiveCollapsibleGroupId(superAdminGroups, "/unknown")).toBeNull();
  });

  it("only expands active groups the role can see", () => {
    const marketingGroups = getNavigationForRole("marketing_admin");
    expect(getActiveCollapsibleGroupId(marketingGroups, "/faqs")).toBe(
      "marketing",
    );
    expect(getActiveCollapsibleGroupId(marketingGroups, "/orders")).toBeNull();
    expect([...getInitialExpandedGroups(marketingGroups, "/faqs")]).toEqual([
      "marketing",
    ]);
  });

  it("toggles a group open and closed without mutating the input", () => {
    const initial = new Set<"marketing">();
    const opened = toggleExpandedGroup(initial, "marketing");
    expect([...opened]).toEqual(["marketing"]);
    expect(initial.size).toBe(0);

    const closed = toggleExpandedGroup(opened, "marketing");
    expect([...closed]).toEqual([]);
  });

  it("supports multiple expanded groups", () => {
    const opened = toggleExpandedGroup(
      toggleExpandedGroup(new Set(), "catalog"),
      "operations",
    );
    expect([...opened].sort()).toEqual(["catalog", "operations"]);
  });
});

describe("DesktopSidebar rendering", () => {
  it("renders the expanded width by default", () => {
    const html = renderToStaticMarkup(
      <DesktopSidebar role="super_admin" collapsed={false} />,
    );
    expect(html).toContain('id="admin-sidebar"');
    expect(html).toContain('data-collapsed="false"');
    expect(html).toContain("w-[17rem]");
    expect(html).toContain("hidden");
    expect(html).toContain("lg:flex");
  });

  it("renders the collapsed width when collapsed", () => {
    const html = renderToStaticMarkup(
      <DesktopSidebar role="super_admin" collapsed />,
    );
    expect(html).toContain('data-collapsed="true"');
    expect(html).toContain("w-[4.5rem]");
  });
});

describe("AdminBreadcrumbView rendering", () => {
  it("shows the group and current page for a known route", () => {
    const html = renderToStaticMarkup(
      <AdminBreadcrumbView pathname="/dashboard" />,
    );
    expect(html).toContain("Main");
    expect(html).toContain("Dashboard");
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('aria-label="Breadcrumb"');
  });

  it("shows the matching module for a nested route", () => {
    const html = renderToStaticMarkup(
      <AdminBreadcrumbView pathname="/orders/123" />,
    );
    expect(html).toContain("Operations");
    expect(html).toContain("Orders");
  });

  it("falls back to a generic title before the route is known", () => {
    const html = renderToStaticMarkup(<AdminBreadcrumbView pathname={null} />);
    expect(html).toContain("Admin");
  });
});
