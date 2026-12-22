"use client";

import { useState, type ReactNode } from "react";
import { DirectionProvider } from "@base-ui/react/direction-provider";

import { TooltipProvider } from "@/components/ui/tooltip";
import {
  SIDEBAR_COLLAPSED_COOKIE,
  SIDEBAR_COLLAPSED_COOKIE_MAX_AGE,
  serializeSidebarCollapsed,
} from "@/lib/admin/sidebar-preference";

import { MobileSidebar } from "./mobile-sidebar";
import { DesktopSidebar } from "./sidebar";
import { Topbar } from "./topbar";
import type { AdminIdentity } from "./user-menu";

type AdminShellProps = {
  admin: AdminIdentity;
  defaultSidebarCollapsed: boolean;
  children: ReactNode;
};

// Reusable authenticated frame for every admin page. The admin identity is
// passed in from the server layout after requireAdmin(); nothing here decides
// authorization. Direction is fixed to LTR for now, and layout classes use
// logical properties so RTL can be enabled later without rebuilding the shell.
export function AdminShell({
  admin,
  defaultSidebarCollapsed,
  children,
}: AdminShellProps) {
  const [collapsed, setCollapsed] = useState(defaultSidebarCollapsed);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    document.cookie = `${SIDEBAR_COLLAPSED_COOKIE}=${serializeSidebarCollapsed(
      next,
    )}; Path=/; Max-Age=${SIDEBAR_COLLAPSED_COOKIE_MAX_AGE}; SameSite=Lax`;
  }

  return (
    <DirectionProvider direction="ltr">
      <TooltipProvider>
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-[60] focus:rounded-lg focus:bg-card focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-brand-navy focus:shadow-md focus:ring-2 focus:ring-ring"
        >
          Skip to main content
        </a>
        <div
          dir="ltr"
          className="flex min-h-dvh flex-1 bg-muted/40 text-foreground"
        >
          <DesktopSidebar role={admin.role} collapsed={collapsed} />
          <div className="flex min-w-0 flex-1 flex-col">
            <Topbar
              admin={admin}
              collapsed={collapsed}
              mobileNavOpen={mobileNavOpen}
              onToggleCollapsed={toggleCollapsed}
              onOpenMobileNav={() => setMobileNavOpen(true)}
            />
            <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
              <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
                {children}
              </div>
            </main>
          </div>
          <MobileSidebar
            open={mobileNavOpen}
            onOpenChange={setMobileNavOpen}
            role={admin.role}
          />
        </div>
      </TooltipProvider>
    </DirectionProvider>
  );
}
