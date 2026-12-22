import "server-only";

import type { SupabaseAdminClient } from "@/lib/supabase/admin";

import { ADMIN_ROLES, type AdminRole } from "./admin-roles";

export { ADMIN_ROLES };
export type { AdminRole };

export type AdminAccount = {
  id: string;
  email: string;
  fullName: string;
  role: AdminRole;
  isActive: boolean;
  lockedUntil: Date | null;
  failedLoginCount: number;
  lastActivityAt: Date | null;
};

type AdminUserRow = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  is_active: boolean;
  locked_until: string | null;
  failed_login_count: number;
  last_activity_at: string | null;
};

const ADMIN_COLUMNS =
  "id, email, full_name, role, is_active, locked_until, failed_login_count, last_activity_at";

function toDate(value: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function isAdminRole(value: string): value is AdminRole {
  return (ADMIN_ROLES as readonly string[]).includes(value);
}

function toAdminAccount(row: AdminUserRow): AdminAccount | null {
  if (!isAdminRole(row.role)) return null;
  return {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    role: row.role,
    isActive: row.is_active,
    lockedUntil: toDate(row.locked_until),
    failedLoginCount: row.failed_login_count,
    lastActivityAt: toDate(row.last_activity_at),
  };
}

// Escape LIKE wildcards so an email is matched literally (case-insensitive).
function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}

export async function findAdminByEmail(
  admin: SupabaseAdminClient,
  email: string,
): Promise<AdminAccount | null> {
  const { data, error } = await admin
    .from("admin_users")
    .select(ADMIN_COLUMNS)
    .ilike("email", escapeLikePattern(email))
    .limit(1)
    .maybeSingle<AdminUserRow>();

  if (error) throw new Error(`admin_users lookup failed: ${error.code}`);
  return data ? toAdminAccount(data) : null;
}

export async function findAdminById(
  admin: SupabaseAdminClient,
  id: string,
): Promise<AdminAccount | null> {
  const { data, error } = await admin
    .from("admin_users")
    .select(ADMIN_COLUMNS)
    .eq("id", id)
    .maybeSingle<AdminUserRow>();

  if (error) throw new Error(`admin_users lookup failed: ${error.code}`);
  return data ? toAdminAccount(data) : null;
}

// Records one failed password attempt for a known admin. The database function
// locks the row, increments the counter, and sets locked_until on the 5th
// attempt. Returns the new locked_until, or null when not locked / not counted.
export async function recordFailedLogin(
  admin: SupabaseAdminClient,
  adminId: string,
  maxAttempts: number,
  lockMinutes: number,
): Promise<Date | null> {
  const { data, error } = await admin
    .rpc("admin_record_failed_login", {
      p_admin_id: adminId,
      p_max_attempts: maxAttempts,
      p_lock_minutes: lockMinutes,
    })
    .single<{ failed_login_count: number; locked_until: string | null }>();

  if (error) throw new Error(`admin_record_failed_login failed: ${error.code}`);
  return data ? toDate(data.locked_until) : null;
}

// Clears the failure counter and starts the inactivity clock. Returns false if
// the account is no longer active.
export async function recordSuccessfulLogin(
  admin: SupabaseAdminClient,
  adminId: string,
): Promise<boolean> {
  const { data, error } = await admin.rpc("admin_record_successful_login", {
    p_admin_id: adminId,
  });

  if (error) throw new Error(`admin_record_successful_login failed: ${error.code}`);
  return data === true;
}

// Marks the admin as active now (inactivity timeout is measured from this).
export async function touchAdminActivity(
  admin: SupabaseAdminClient,
  adminId: string,
  now: Date,
): Promise<void> {
  const { error } = await admin
    .from("admin_users")
    .update({ last_activity_at: now.toISOString() })
    .eq("id", adminId)
    .eq("is_active", true);

  if (error) throw new Error(`last_activity_at update failed: ${error.code}`);
}

// Ends the server-side session: with no recorded activity the next request is
// treated as timed out by requireAdmin(), even if a token still exists.
export async function clearAdminActivity(
  admin: SupabaseAdminClient,
  adminId: string,
): Promise<void> {
  const { error } = await admin
    .from("admin_users")
    .update({ last_activity_at: null })
    .eq("id", adminId);

  if (error) throw new Error(`last_activity_at clear failed: ${error.code}`);
}
