import "server-only";

import { redirect } from "next/navigation";
import { connection } from "next/server";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { logSecurityEvent } from "./activity";
import { findAdminById, touchAdminActivity, type AdminRole } from "./admin-account";
import { isSessionIdle } from "./lockout-policy";

export type AuthorizedAdmin = {
  id: string;
  email: string;
  fullName: string;
  role: AdminRole;
};

// Server-side gate for every protected page and action. Verifies the Supabase
// Auth user, then re-reads the admin row from the database on every call. The
// role comes from admin_users only, never from the token, cookies, or input.
//
// Must be called from Server Components, Server Actions, or Route Handlers.
// It redirects (throws) when the request is not authorized.
export async function requireAdmin(): Promise<AuthorizedAdmin> {
  // Fail closed at build time: never prerender or cache a protected page,
  // even when the environment is missing and the checks below short-circuit.
  await connection();

  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();
  if (!supabase || !admin) redirect("/login");

  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) redirect("/login");

  const account = await findAdminById(admin, data.user.id);
  // Unknown or disabled admin. The session is cleared in a Route Handler,
  // because Server Components are not allowed to write cookies.
  if (!account || !account.isActive) redirect("/auth/end-session");

  const now = new Date();
  if (isSessionIdle(account.lastActivityAt, now)) {
    await logSecurityEvent(admin, {
      action: "admin_session_timeout",
      entityId: account.id,
    });
    redirect("/auth/end-session?reason=timeout");
  }

  await touchAdminActivity(admin, account.id, now);

  return {
    id: account.id,
    email: account.email,
    fullName: account.fullName,
    role: account.role,
  };
}
