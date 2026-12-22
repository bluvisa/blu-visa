import Image from "next/image";

import { cn } from "@/lib/utils";

type BrandMarkProps = {
  className?: string;
};

// The official logo is used as supplied (PNG, 1924x1000, transparent
// background). It is scaled by height only, so its proportions are preserved.
export function BrandMark({ className }: BrandMarkProps) {
  return (
    <div className={cn("flex flex-col items-center gap-2", className)}>
      <Image
        src="/brand/blu-visa-logo.png"
        alt="Blu Visa"
        width={1924}
        height={1000}
        priority
        className="h-24 w-auto"
      />
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-muted-foreground">
        Admin Panel
      </p>
    </div>
  );
}
