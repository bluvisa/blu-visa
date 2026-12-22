import type { LoginInput } from "@/lib/auth/login-schema";
import { signInAction } from "@/lib/auth/actions";
import type { SignInResult } from "@/lib/auth/types";

export type { SignInResult } from "@/lib/auth/types";

// Client boundary for sign-in. The password is sent to a server action and is
// verified on the server. The browser never decides a lockout or an admin role.
export function signIn(input: LoginInput): Promise<SignInResult> {
  return signInAction(input);
}
