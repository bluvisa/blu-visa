// Approved admin login and session rules.
// Source: docs/database/admin-roles-permissions.md Section 6 and
// docs/architecture/ADMIN_PANEL_ARCHITECTURE.md Section 5.
//
// This module is pure (no I/O) so the rules can be unit tested. The SQL in
// migration 011 enforces the same numbers. Keep them in step.

export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MINUTES = 15;
export const SESSION_IDLE_TIMEOUT_MINUTES = 30;

const MINUTE_MS = 60_000;

/** True while the lock is in force. Checked before any password verification. */
export function isAccountLocked(lockedUntil: Date | null, now: Date): boolean {
  return lockedUntil !== null && lockedUntil.getTime() > now.getTime();
}

/**
 * True when the admin has been inactive for the full timeout, or has no recorded
 * activity. A missing timestamp is treated as expired, so the session fails closed.
 */
export function isSessionIdle(lastActivityAt: Date | null, now: Date): boolean {
  if (lastActivityAt === null) return true;
  const idleMs = now.getTime() - lastActivityAt.getTime();
  return idleMs >= SESSION_IDLE_TIMEOUT_MINUTES * MINUTE_MS;
}
