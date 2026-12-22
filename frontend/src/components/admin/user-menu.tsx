"use client";

import { useFormStatus } from "react-dom";
import { ChevronDown, LoaderCircle, LogOut } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { signOutAction } from "@/lib/auth/actions";
import { getRoleLabel, type AdminRole } from "@/lib/auth/admin-roles";

export type AdminIdentity = {
  fullName: string;
  email: string;
  role: AdminRole;
};

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return `${first}${last}`.toUpperCase() || "?";
}

function SignOutMenuItem() {
  const { pending } = useFormStatus();
  return (
    <DropdownMenuItem
      closeOnClick={false}
      nativeButton
      render={<button type="submit" disabled={pending} aria-busy={pending} />}
      className="text-brand-navy"
    >
      {pending ? (
        <LoaderCircle className="animate-spin" aria-hidden="true" />
      ) : (
        <LogOut aria-hidden="true" />
      )}
      {pending ? "Signing out…" : "Sign out"}
    </DropdownMenuItem>
  );
}

export function UserMenu({ admin }: { admin: AdminIdentity }) {
  const roleLabel = getRoleLabel(admin.role);
  const initials = getInitials(admin.fullName);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Account menu: ${admin.fullName} (${roleLabel})`}
        className="h-10 gap-2 px-1.5 text-start hover:bg-muted sm:gap-2.5 sm:pe-2"
      >
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-bold text-brand-navy"
        >
          {initials}
        </span>
        <span className="hidden min-w-0 flex-col items-start leading-tight md:flex">
          <span className="max-w-40 truncate text-sm font-semibold text-brand-navy">
            {admin.fullName}
          </span>
          <span className="max-w-40 truncate text-xs text-muted-foreground">
            {roleLabel}
          </span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className="hidden size-4 shrink-0 text-muted-foreground md:block"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <div className="flex flex-col gap-0.5 px-2.5 py-2">
          <p className="truncate text-sm font-semibold text-brand-navy">
            {admin.fullName}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {admin.email}
          </p>
          <span className="mt-1.5 inline-flex w-fit items-center rounded-full bg-primary/10 px-2 py-0.5 text-[0.6875rem] font-semibold text-brand-navy">
            {roleLabel}
          </span>
        </div>
        <DropdownMenuSeparator />
        <form action={signOutAction}>
          <SignOutMenuItem />
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
