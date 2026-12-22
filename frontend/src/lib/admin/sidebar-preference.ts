// Persisted collapse state for the desktop sidebar. Stored in a cookie so the
// server layout can render the right width on first paint without a flash.

export const SIDEBAR_COLLAPSED_COOKIE = "blu_visa_admin_sidebar_collapsed";
export const SIDEBAR_COLLAPSED_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function parseSidebarCollapsed(value: string | undefined): boolean {
  return value === "1";
}

export function serializeSidebarCollapsed(collapsed: boolean): string {
  return collapsed ? "1" : "0";
}
