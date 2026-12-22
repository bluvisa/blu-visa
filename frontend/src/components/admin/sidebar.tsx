"use client";

import { Suspense } from "react";

import type { AdminRole } from "@/lib/auth/admin-roles";
import { cn } from "@/lib/utils";

import { AdminBrand } from "./admin-brand";
import { SidebarNav, SidebarNavView } from "./sidebar-nav";

export type SidebarPanelProps = {
  role: AdminRole;
  collapsed?: boolean;
  showBrandHeader?: boolean;
  onNavigate?: () => void;
};

export function SidebarPanel({
  role,
  collapsed = false,
  showBrandHeader = true,
  onNavigate,
}: SidebarPanelProps) {
  const nav = (
    // usePathname can suspend on routes with dynamic params not known at
    // build time; this boundary keeps the surrounding shell renderable.
    <Suspense
      fallback={
        <SidebarNavView
          role={role}
          collapsed={collapsed}
          pathname={null}
          onNavigate={onNavigate}
        />
      }
    >
      <SidebarNav role={role} collapsed={collapsed} onNavigate={onNavigate} />
    </Suspense>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      {showBrandHeader ? (
        <div
          className={cn(
            "flex h-16 shrink-0 items-center border-b border-border/70",
            collapsed ? "justify-center px-2" : "px-4",
          )}
        >
          <AdminBrand collapsed={collapsed} />
        </div>
      ) : null}
      {nav}
    </div>
  );
}

export function DesktopSidebar({
  role,
  collapsed,
}: {
  role: AdminRole;
  collapsed: boolean;
}) {
  return (
    <aside
      id="admin-sidebar"
      data-collapsed={collapsed ? "true" : "false"}
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col border-e border-border/70 bg-card transition-[width] duration-200 ease-out motion-reduce:transition-none lg:flex",
        collapsed ? "w-[4.5rem]" : "w-[17rem]",
      )}
    >
      <SidebarPanel role={role} collapsed={collapsed} />
    </aside>
  );
}
