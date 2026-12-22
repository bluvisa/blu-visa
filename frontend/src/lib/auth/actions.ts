"use server";

import { redirect } from "next/navigation";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

import { logSecurityEvent } from "./activity";
import {
  clearAdminActivity,
  findAdminByEmail,
  findAdminById,
  recordFailedLogin,
  recordSuccessfulLogin,
} from "./admin-account";
import {
  LOCKOUT_DURATION_MINUTES,
  MAX_FAILED_LOGIN_ATTEMPTS,
  isAccountLocked,
} from "./lockout-policy";
import { loginSchema } from "./login-schema";
import type { SignInResult } from "./types";

const REJECTED: SignInResult = { status: "rejected" };
const ERROR: SignInResult = { status: "error" };
const UNAVAILABLE: SignInResult = { status: "unavailable" };

// Server-side sign-in. Order matters:
//   1. Validate input on the server.
//   2. Look up a known, active admin. Unknown or inactive accounts stop here.
//   3. Refuse while locked, before any password check.
//   4. Verify the password with Supabase Auth.
//   5. On a wrong password for a known admin, count the failure.
//   6. On success, re-check the account is still active, then reset the counter.
export async function signInAction(input: unknown): Promise<SignInResult> {
  try {
    return await attemptSignIn(input);
  } catch (error) {
    // Log the error name only. Never log the email or the password.
    console.error(
      "[auth] sign-in failed:",
      error instanceof Error ? error.name : "unknown",
    );
    return ERROR;
  }
}

async function attemptSignIn(input: unknown): Promise<SignInResult> {
  const parsed = loginSchema.safeParse(input);
  if (!parsed.success) return REJECTED;
  const { email, password } = parsed.data;

  const admin = createSupabaseAdminClient();
  const supabase = await createSupabaseServerClient();
  if (!admin || !supabase) return UNAVAILABLE;

  const account = await findAdminByEmail(admin, email);
  // Unknown and inactive accounts are not counted and never reach Supabase Auth.
  if (!account || !account.isActive) return REJECTED;

  if (isAccountLocked(account.lockedUntil, new Date())) return REJECTED;

  const { data, error } = await supabase.auth.signInWithPassword({
    email: account.email,
    password,
  });

  if (error) {
    // Only a wrong password counts. Network errors, rate limits, and
    // unconfirmed accounts are not failed login attempts.
    if (error.code === "invalid_credentials") {
      const lockedUntil = await recordFailedLogin(
        admin,
        account.id,
        MAX_FAILED_LOGIN_ATTEMPTS,
        LOCKOUT_DURATION_MINUTES,
      );
      if (lockedUntil) {
        await logSecurityEvent(admin, {
          action: "admin_login_locked",
          entityId: account.id,
        });
      }
      return REJECTED;
    }
    return ERROR;
  }

  // The Auth user must be the admin row we checked. Otherwise end the session.
  if (!data.user || data.user.id !== account.id) {
    await supabase.auth.signOut({ scope: "local" });
    return REJECTED;
  }

  // Re-check the account after the password step. It may have been disabled.
  const current = await findAdminById(admin, account.id);
  if (!current || !current.isActive) {
    await supabase.auth.signOut({ scope: "local" });
    return REJECTED;
  }

  const recorded = await recordSuccessfulLogin(admin, account.id);
  if (!recorded) {
    await supabase.auth.signOut({ scope: "local" });
    return ERROR;
  }

  return { status: "success" };
}

export async function signOutAction(): Promise<void> {
  const admin = createSupabaseAdminClient();
  const supabase = await createSupabaseServerClient();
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
  redirect("/login");
}
