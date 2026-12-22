import Image from "next/image";

import { cn } from "@/lib/utils";

type AdminBrandProps = {
  collapsed?: boolean;
  className?: string;
};

// Compact sidebar branding built from the existing official logo asset.
export function AdminBrand({ collapsed = false, className }: AdminBrandProps) {
  return (
    <div
      className={cn(
        "flex min-w-0 items-center",
        collapsed ? "justify-center" : "gap-2.5",
        className,
      )}
    >
      <Image
        src="/brand/blu-visa-logo.png"
        alt="Blu Visa"
        width={1924}
        height={1000}
        priority
        className={cn("w-auto shrink-0", collapsed ? "h-6" : "h-9")}
      />
      {collapsed ? null : (
        <span className="truncate border-s border-border/70 ps-2.5 text-[0.6875rem] font-bold uppercase tracking-[0.14em] text-muted-foreground">
          Admin Panel
        </span>
      )}
    </div>
  );
}
