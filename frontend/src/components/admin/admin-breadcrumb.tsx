"use client";

import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";

import { getRouteMeta } from "@/lib/admin/navigation";

export function AdminBreadcrumbView({
  pathname,
}: {
  pathname: string | null;
}) {
  const meta = pathname
    ? getRouteMeta(pathname)
    : { group: null, title: "Admin" };

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-1.5 text-sm">
        {meta.group ? (
          <>
            <li className="hidden shrink-0 text-muted-foreground sm:block">
              {meta.group}
            </li>
            <li
              aria-hidden="true"
              className="hidden shrink-0 text-muted-foreground/60 sm:block"
            >
              <ChevronRight className="size-3.5 rtl:-scale-x-100" />
            </li>
          </>
        ) : null}
        <li
          aria-current="page"
          className="truncate font-semibold text-brand-navy"
        >
          {meta.title}
        </li>
      </ol>
    </nav>
  );
}

export function AdminBreadcrumb() {
  const pathname = usePathname();
  return <AdminBreadcrumbView pathname={pathname} />;
}
