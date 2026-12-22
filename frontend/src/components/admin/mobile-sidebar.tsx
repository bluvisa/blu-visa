"use client";

import { X } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import type { AdminRole } from "@/lib/auth/admin-roles";
import { cn } from "@/lib/utils";

import { AdminBrand } from "./admin-brand";
import { SidebarPanel } from "./sidebar";

type MobileSidebarProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  role: AdminRole;
};

export function MobileSidebar({ open, onOpenChange, role }: MobileSidebarProps) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetTitle className="sr-only">Navigation menu</SheetTitle>
        <SheetDescription className="sr-only">
          Admin panel navigation
        </SheetDescription>
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-border/70 ps-4 pe-2">
            <AdminBrand />
            <SheetClose
              aria-label="Close navigation menu"
              className={cn(
                buttonVariants({ variant: "ghost", size: "icon-sm" }),
                "shrink-0 text-muted-foreground",
              )}
            >
              <X aria-hidden="true" />
            </SheetClose>
          </div>
          <SidebarPanel
            role={role}
            showBrandHeader={false}
            onNavigate={() => onOpenChange(false)}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}
