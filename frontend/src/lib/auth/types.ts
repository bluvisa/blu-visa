export type SignInResult =
  | { status: "success" }
  // One generic result for unknown email, wrong password, inactive account,
  // and locked account. The UI must not tell these cases apart.
  | { status: "rejected" }
  | { status: "error" }
  | { status: "unavailable" };
