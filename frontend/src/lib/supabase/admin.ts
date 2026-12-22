import "server-only";

import { createClient } from "@supabase/supabase-js";

import { getSupabasePublicConfig, getSupabaseServiceRoleKey } from "./config";

// Service-role client for backend-only tables (admin_users, activity_log).
// Bypasses RLS. Must never be imported by client code ("server-only" enforces
// this at build time). Returns null when the environment is not set.
export function createSupabaseAdminClient() {
  const config = getSupabasePublicConfig();
  const serviceRoleKey = getSupabaseServiceRoleKey();
  if (!config || !serviceRoleKey) return null;

  return createClient(config.url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

export type SupabaseAdminClient = NonNullable<
  ReturnType<typeof createSupabaseAdminClient>
>;
