import { NextResponse, type NextRequest } from "next/server";

import { clearAdminActivity } from "@/lib/auth/admin-account";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

// Ends the Supabase session for a request that was refused by requireAdmin().
// Route Handlers may write cookies, so the session is cleared here and the
// browser is sent to the login page. Clearing is safe to repeat.
export async function GET(request: NextRequest) {
  const supabase = await createSupabaseServerClient();
  const admin = createSupabaseAdminClient();

  if (supabase) {
    if (admin) {
      try {
        const { data } = await supabase.auth.getUser();
        if (data.user) await clearAdminActivity(admin, data.user.id);
      } catch {
        // The auth cookies are still cleared below.
      }
    }
    await supabase.auth.signOut({ scope: "local" });
  }

  const reason = request.nextUrl.searchParams.get("reason");
  const target = new URL("/login", request.url);
  if (reason === "timeout") {
    target.searchParams.set("reason", "timeout");
  }
  return NextResponse.redirect(target);
}
