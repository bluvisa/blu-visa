"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  findActiveNavItem,
  getNavigationForRole,
  isCollapsibleGroup,
  isNavItemActive,
  type NavGroup,
  type NavGroupId,
  type NavItem,
} from "@/lib/admin/navigation";
import type { AdminRole } from "@/lib/auth/admin-roles";
import { cn } from "@/lib/utils";

// Returns the collapsible group that contains the active page, but only when
// that group is visible to the current role. Main is not collapsible.
export function getActiveCollapsibleGroupId(
  groups: readonly NavGroup[],
  pathname: string | null,
): NavGroupId | null {
  if (!pathname) return null;
  const match = findActiveNavItem(pathname);
  if (!match || !isCollapsibleGroup(match.group.id)) return null;
  return groups.some((group) => group.id === match.group.id)
    ? match.group.id
    : null;
}

// Groups start collapsed, except the one holding the active page so the
// current location stays visible after a load or refresh.
export function getInitialExpandedGroups(
  groups: readonly NavGroup[],
  pathname: string | null,
): Set<NavGroupId> {
  const activeGroupId = getActiveCollapsibleGroupId(groups, pathname);
  return new Set(activeGroupId ? [activeGroupId] : []);
}

export function toggleExpandedGroup(
  expanded: ReadonlySet<NavGroupId>,
  groupId: NavGroupId,
): Set<NavGroupId> {
  const next = new Set(expanded);
  if (next.has(groupId)) {
    next.delete(groupId);
  } else {
    next.add(groupId);
  }
  return next;
}

type SidebarNavProps = {
  role: AdminRole;
  collapsed?: boolean;
  onNavigate?: () => void;
};

type SidebarNavViewProps = SidebarNavProps & {
  /** null while the active route is not yet known; nothing is highlighted. */
  pathname: string | null;
};

function navItemClassName(
  active: boolean,
  collapsed: boolean,
  available: boolean,
) {
  return cn(
    "relative flex h-10 w-full items-center gap-3 rounded-lg text-sm outline-none transition-colors motion-reduce:transition-none [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
    collapsed ? "justify-center px-0" : "px-3",
    available
      ? cn(
          "font-medium focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
          active
            ? "bg-primary/10 font-semibold text-brand-navy before:absolute before:inset-y-2 before:start-0 before:w-0.5 before:rounded-full before:bg-primary [&_svg]:text-brand-blue"
            : "text-muted-foreground hover:bg-muted hover:text-brand-navy",
        )
      : "cursor-not-allowed text-muted-foreground/70 select-none",
  );
}

function SidebarNavItem({
  item,
  active,
  collapsed,
  onNavigate,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  const Icon = item.icon;

  const content = (
    <>
      <Icon aria-hidden="true" />
      <span className={cn("truncate", collapsed && "sr-only")}>
        {item.label}
      </span>
      {item.available ? null : (
        <span
          className={cn(
            collapsed
              ? "sr-only"
              : "ms-auto rounded-full bg-muted px-1.5 py-0.5 text-[0.625rem] font-semibold uppercase tracking-wide text-muted-foreground",
          )}
        >
          {collapsed ? " — coming soon" : "Soon"}
        </span>
      )}
    </>
  );

  if (item.available) {
    const link = (
      <Link
        href={item.href}
        aria-current={active ? "page" : undefined}
        onClick={onNavigate}
        data-nav-item={item.id}
        data-active={active ? "true" : "false"}
        className={navItemClassName(active, collapsed, true)}
      >
        {content}
      </Link>
    );

    if (!collapsed) return link;

    return (
      <Tooltip>
        <TooltipTrigger render={link} />
        <TooltipContent>{item.label}</TooltipContent>
      </Tooltip>
    );
  }

  // Modules that are not built yet are shown without a link, so navigation
  // never points to a missing or fake page.
  const placeholder = (
    <div
      aria-disabled="true"
      data-nav-item={item.id}
      data-available="false"
      className={navItemClassName(false, collapsed, false)}
    >
      {content}
    </div>
  );

  if (!collapsed) return placeholder;

  return (
    <Tooltip>
      <TooltipTrigger render={placeholder} />
      <TooltipContent>{item.label} — coming soon</TooltipContent>
    </Tooltip>
  );
}

export function SidebarNavView({
  role,
  collapsed = false,
  pathname,
  onNavigate,
}: SidebarNavViewProps) {
  const groups = getNavigationForRole(role);
  const [expandedGroups, setExpandedGroups] = useState<Set<NavGroupId>>(() =>
    getInitialExpandedGroups(groups, pathname),
  );
  const [previousPathname, setPreviousPathname] = useState(pathname);

  // Navigating to a page in a collapsed group re-expands that group.
  if (pathname !== previousPathname) {
    setPreviousPathname(pathname);
    const activeGroupId = getActiveCollapsibleGroupId(groups, pathname);
    if (activeGroupId && !expandedGroups.has(activeGroupId)) {
      setExpandedGroups(new Set(expandedGroups).add(activeGroupId));
    }
  }

  function toggleGroup(groupId: NavGroupId) {
    setExpandedGroups((current) => toggleExpandedGroup(current, groupId));
  }

  return (
    <nav
      aria-label="Admin navigation"
      className="flex flex-1 flex-col gap-4 overflow-y-auto px-3 py-4 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
    >
      {groups.map((group, index) => {
        const collapsible = isCollapsibleGroup(group.id);
        // The icon-only rail has no room for group toggles, so its items stay
        // visible as before. Main is always expanded.
        const isExpanded =
          !collapsible || collapsed || expandedGroups.has(group.id);
        const listId = `admin-nav-group-${group.id}`;
        const headingClassName =
          "text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground";

        return (
          <div key={group.id} className="flex flex-col">
            {collapsible && !collapsed ? (
              <button
                type="button"
                onClick={() => toggleGroup(group.id)}
                aria-expanded={isExpanded}
                aria-controls={listId}
                data-nav-group-toggle={group.id}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-md px-3 pb-1.5 text-start outline-none transition-colors hover:text-brand-navy focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card motion-reduce:transition-none",
                  headingClassName,
                )}
              >
                <span>{group.label}</span>
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    "size-3.5 shrink-0 transition-transform duration-150 motion-reduce:transition-none",
                    !isExpanded && "-rotate-90 rtl:rotate-90",
                  )}
                />
              </button>
            ) : (
              <p
                className={cn(
                  "px-3 pb-1.5",
                  headingClassName,
                  collapsed && "sr-only",
                )}
              >
                {group.label}
              </p>
            )}
            {collapsed && index > 0 ? (
              <div
                aria-hidden="true"
                className="mx-auto mb-1.5 h-px w-8 bg-border/70"
              />
            ) : null}
            {isExpanded ? (
              <ul id={listId} className="flex flex-col gap-0.5">
                {group.items.map((item) => (
                  <li key={item.id}>
                    <SidebarNavItem
                      item={item}
                      active={pathname ? isNavItemActive(pathname, item.href) : false}
                      collapsed={collapsed}
                      onNavigate={onNavigate}
                    />
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}

export function SidebarNav(props: SidebarNavProps) {
  const pathname = usePathname();
  return <SidebarNavView {...props} pathname={pathname} />;
}
