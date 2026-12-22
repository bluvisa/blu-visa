// Supabase environment configuration.
//
// Only NEXT_PUBLIC_* values may reach browser code. The service-role key is
// read through getSupabaseServiceRoleKey() and is never prefixed NEXT_PUBLIC_.
// Source: docs/architecture/ADMIN_PANEL_ARCHITECTURE.md Sections 2 and 4.

export type SupabasePublicConfig = {
  url: string;
  anonKey: string;
};

export function getSupabasePublicConfig(): SupabasePublicConfig | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

export function getSupabaseServiceRoleKey(): string | null {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return key || null;
}
