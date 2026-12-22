"use client";

import { Suspense } from "react";
import { Menu, PanelLeftClose, PanelLeftOpen } from "lucide-react";

import { Button } from "@/components/ui/button";

import { AdminBreadcrumb, AdminBreadcrumbView } from "./admin-breadcrumb";
import { UserMenu, type AdminIdentity } from "./user-menu";

type TopbarProps = {
  admin: AdminIdentity;
  collapsed: boolean;
  mobileNavOpen: boolean;
  onToggleCollapsed: () => void;
  onOpenMobileNav: () => void;
};

export function Topbar({
  admin,
  collapsed,
  mobileNavOpen,
  onToggleCollapsed,
  onOpenMobileNav,
}: TopbarProps) {
  return (
    <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-1.5 border-b border-border/70 bg-card px-3 sm:gap-2 sm:px-4 lg:px-6">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-muted-foreground lg:hidden"
        onClick={onOpenMobileNav}
        aria-label="Open navigation menu"
        aria-haspopup="dialog"
        aria-expanded={mobileNavOpen}
      >
        <Menu aria-hidden="true" className="size-5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="hidden text-muted-foreground lg:inline-flex"
        onClick={onToggleCollapsed}
        aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
        aria-controls="admin-sidebar"
      >
        {collapsed ? (
          <PanelLeftOpen aria-hidden="true" className="size-5 rtl:-scale-x-100" />
        ) : (
          <PanelLeftClose aria-hidden="true" className="size-5 rtl:-scale-x-100" />
        )}
      </Button>
      <div className="min-w-0 flex-1">
        <Suspense fallback={<AdminBreadcrumbView pathname={null} />}>
          <AdminBreadcrumb />
        </Suspense>
      </div>
      <UserMenu admin={admin} />
    </header>
  );
}
