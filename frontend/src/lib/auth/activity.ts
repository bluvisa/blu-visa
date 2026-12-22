import "server-only";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";

// Security events recorded in public.activity_log (migration 004, Section 8.1
// item 8 of admin-roles-permissions.md: login lockouts and session timeouts).
// The attempted email and password are never stored.
export type AdminSecurityEvent = "admin_login_locked" | "admin_session_timeout";

type LogInput = {
  action: AdminSecurityEvent;
  entityId: string;
};

// Best-effort. A logging failure is written to the server log but does not
// change the authentication outcome. Failed-login logging for unknown or
// wrong-password attempts is not implemented: its rules are still open
// (admin-roles-permissions.md Section 8.4 a and b).
export async function logSecurityEvent(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  { action, entityId }: LogInput,
): Promise<void> {
  const { error } = await admin.from("activity_log").insert({
    actor_type: "system",
    actor_admin_id: null,
    action,
    entity_type: "admin_user",
    entity_id: entityId,
  });
  if (error) {
    console.error(`[auth] activity_log insert failed: ${error.code}`);
  }
}
