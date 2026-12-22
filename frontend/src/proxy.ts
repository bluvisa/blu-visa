import { NextResponse, type NextRequest } from "next/server";

import { refreshSupabaseSession } from "@/lib/supabase/proxy";

// Runs before /dashboard routes. It refreshes the Supabase session cookies and
// sends signed-out visitors to /login. This is only a fast redirect. It is not
// the authorization check: every protected page calls requireAdmin(), which
// verifies the account and the inactivity timeout against the database.
export async function proxy(request: NextRequest) {
  const { response, user } = await refreshSupabaseSession(request);
  if (user) return response;

  const redirect = NextResponse.redirect(new URL("/login", request.url));
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  return redirect;
}

export const config = {
  matcher: ["/dashboard/:path*"],
};
