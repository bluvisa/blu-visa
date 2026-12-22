import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { DashboardView } from "@/components/admin/dashboard-view";
import {
  getDashboardUpcomingModules,
  type DashboardData,
} from "@/lib/admin/dashboard";
import type { AdminRole } from "@/lib/auth/admin-roles";

const ENTRY = {
  id: "act-1",
  occurredAt: "2026-12-19T10:00:00.000Z",
  action: "admin_login_locked",
  actionLabel: "Login locked",
  actorName: "Ava Super",
  actorRoleLabel: "Super Admin",
  entityType: "admin_user",
  entityLabel: "Admin user",
  entityId: "11111111-1111-1111-1111-111111111111",
};

function makeData(
  role: AdminRole,
  overrides: Partial<DashboardData> = {},
): DashboardData {
  return {
    role,
    adminName: "Test Admin",
    metrics: [
      {
        id: "activity_last_7_days",
        label: "Your activity (last 7 days)",
        value: 0,
        hint: "Recorded under your account",
      },
    ],
    activity: { status: "ready", scope: "own", entries: [] },
    upcomingModules: getDashboardUpcomingModules(role),
    quickActions: [],
    ...overrides,
  };
}

function render(data: DashboardData): string {
  return renderToStaticMarkup(<DashboardView data={data} />);
}

describe("DashboardView role-specific rendering", () => {
  it("renders Super Admin metrics, all activity, and no coming-soon workspace", () => {
    const html = render(
      makeData("super_admin", {
        adminName: "Ava Super",
        metrics: [
          {
            id: "active_admins",
            label: "Active administrators",
            value: 4,
            hint: "Enabled admin accounts",
          },
          {
            id: "active_services",
            label: "Active services",
            value: 2,
            hint: "Services currently enabled for sale",
          },
          {
            id: "active_packages",
            label: "Active packages",
            value: 1,
            hint: "Packages currently enabled for sale",
          },
          {
            id: "activity_last_7_days",
            label: "Activity (last 7 days)",
            value: 5,
            hint: "Recorded across the workspace",
          },
        ],
        activity: { status: "ready", scope: "all", entries: [ENTRY] },
        upcomingModules: [],
      }),
    );

    expect(html).toContain('data-dashboard-role="super_admin"');
    expect(html).toContain("Dashboard");
    expect(html).toContain("Welcome back, Ava Super.");
    expect(html).toContain("Super Admin");
    expect(html).toContain("Active administrators");
    expect(html).toContain("Active services");
    expect(html).toContain("Active packages");
    expect(html).toContain("Activity (last 7 days)");
    expect(html).toContain("Recent activity");
    expect(html).toContain("Login locked");
    expect(html).toContain("Ava Super (Super Admin)");
    expect(html).toContain("Admin user");
    expect(html).toContain("11111111");
    expect(html).toContain("Dec 19, 2026");
    expect(html).toContain("UTC");
    expect(html).not.toContain("Coming soon");
    expect(html).not.toContain("Sales workspace");
  });

  it("renders Sales Admin only own activity and sales workspace placeholders", () => {
    const html = render(
      makeData("sales_admin", {
        adminName: "Sam Sales",
        activity: {
          status: "ready",
          scope: "own",
          entries: [
            {
              ...ENTRY,
              actorName: "Sam Sales",
              actorRoleLabel: "Sales Admin",
              actionLabel: "Session timed out",
            },
          ],
        },
      }),
    );

    expect(html).toContain('data-dashboard-role="sales_admin"');
    expect(html).toContain("Your activity (last 7 days)");
    expect(html).toContain("Your recent activity");
    expect(html).toContain("Session timed out");
    expect(html).toContain("Sales workspace");
    expect(html).toContain("Orders");
    expect(html).toContain("Customers");
    expect(html).toContain("Support Tickets");
    expect(html).toContain("Coming soon");

    for (const forbidden of [
      "Active administrators",
      "Active services",
      "Active packages",
      "Services",
      "Packages",
      "Admin Users",
      "Payments",
      "Refunds",
      "Quick actions",
    ]) {
      expect(html).not.toContain(forbidden);
    }
    expect(html).not.toContain("<a ");
  });

  it("renders Operations Admin catalog counts and no payment or refund content", () => {
    const html = render(
      makeData("operations_admin", {
        adminName: "Omar Ops",
        metrics: [
          {
            id: "active_services",
            label: "Active services",
            value: 2,
            hint: "Services currently enabled for sale",
          },
          {
            id: "active_packages",
            label: "Active packages",
            value: 1,
            hint: "Packages currently enabled for sale",
          },
          {
            id: "activity_last_7_days",
            label: "Your activity (last 7 days)",
            value: 1,
            hint: "Recorded under your account",
          },
        ],
      }),
    );

    expect(html).toContain('data-dashboard-role="operations_admin"');
    expect(html).toContain("Active services");
    expect(html).toContain("Active packages");
    expect(html).toContain("Your activity (last 7 days)");
    expect(html).toContain("Operations workspace");
    expect(html).toContain("Assigned orders");
    expect(html).toContain("Only orders assigned to you will appear here.");
    expect(html).toContain("Coming soon");

    for (const forbidden of [
      "Active administrators",
      "Admin Users",
      "Payments",
      "Refunds",
      "Customers",
      "Quick actions",
    ]) {
      expect(html).not.toContain(forbidden);
    }
    expect(html).not.toContain("<a ");
  });

  it("renders Marketing Admin with only own activity and marketing placeholders", () => {
    const html = render(
      makeData("marketing_admin", {
        adminName: "Mia Marketing",
      }),
    );

    expect(html).toContain('data-dashboard-role="marketing_admin"');
    expect(html).toContain("Your activity (last 7 days)");
    expect(html).toContain("Your recent activity");
    expect(html).toContain("Marketing workspace");
    expect(html).toContain("Content Pages");
    expect(html).toContain("SEO Metadata");
    expect(html).toContain("FAQs");
    expect(html).toContain("Coming soon");

    for (const forbidden of [
      "Customers",
      "Orders",
      "Travelers",
      "Documents",
      "Services",
      "Packages",
      "Payments",
      "Refunds",
      "Admin Users",
      "Quick actions",
    ]) {
      expect(html).not.toContain(forbidden);
    }
    expect(html).not.toContain("<a ");
  });
});

describe("DashboardView states", () => {
  it("shows a real zero and an empty activity state separately", () => {
    const html = render(makeData("sales_admin"));

    expect(html).toContain('data-state="ready"');
    expect(html).toContain('tabular-nums">0</p>');
    expect(html).toContain("No activity has been recorded under your account yet.");
    expect(html).not.toContain("Unavailable");
  });

  it("shows unavailable states instead of zero when data is unavailable", () => {
    const html = render(
      makeData("sales_admin", {
        metrics: [
          {
            id: "activity_last_7_days",
            label: "Your activity (last 7 days)",
            value: null,
            hint: "Recorded under your account",
          },
        ],
        activity: { status: "unavailable", scope: "own" },
      }),
    );

    expect(html).toContain('data-state="unavailable"');
    expect(html).toContain("Unavailable");
    expect(html).toContain("Data source unavailable");
    expect(html).toContain("Activity is unavailable right now.");
    expect(html).not.toContain('tabular-nums">0</p>');
    expect(html).not.toContain("No activity has been recorded");
  });

  it("shows the empty workspace activity message for Super Admin", () => {
    const html = render(
      makeData("super_admin", {
        activity: { status: "ready", scope: "all", entries: [] },
      }),
    );

    expect(html).toContain("No administrative activity has been recorded yet.");
    expect(html).not.toContain("Your recent activity");
  });

  it("renders quick actions only when working destinations exist", () => {
    const withoutActions = render(makeData("super_admin"));
    expect(withoutActions).not.toContain("Quick actions");

    const withActions = render(
      makeData("super_admin", {
        quickActions: [{ id: "orders", label: "Orders", href: "/orders" }],
      }),
    );
    expect(withActions).toContain("Quick actions");
    expect(withActions).toContain('href="/orders"');
  });

  it("uses responsive layout classes and no fixed-direction utilities", () => {
    const html = render(makeData("operations_admin"));
    expect(html).toContain("sm:grid-cols-2");
    expect(html).toContain("lg:grid-cols-3");
    expect(html).toContain("sm:flex-row");
    expect(html).not.toMatch(/\b(?:ml|mr|pl|pr|left|right)-/);
    expect(html).not.toContain("text-left");
    expect(html).not.toContain("text-right");
  });
});
