import { describe, expect, it } from "vitest";

import {
  LOCKOUT_DURATION_MINUTES,
  MAX_FAILED_LOGIN_ATTEMPTS,
  SESSION_IDLE_TIMEOUT_MINUTES,
  isAccountLocked,
  isSessionIdle,
} from "./lockout-policy";

const NOW = new Date("2026-12-19T10:00:00.000Z");
const minutesBefore = (minutes: number) =>
  new Date(NOW.getTime() - minutes * 60_000);
const minutesAfter = (minutes: number) =>
  new Date(NOW.getTime() + minutes * 60_000);

describe("approved admin login rules", () => {
  it("uses the approved numbers", () => {
    expect(MAX_FAILED_LOGIN_ATTEMPTS).toBe(5);
    expect(LOCKOUT_DURATION_MINUTES).toBe(15);
    expect(SESSION_IDLE_TIMEOUT_MINUTES).toBe(30);
  });
});

describe("isAccountLocked", () => {
  it("is locked while locked_until is in the future", () => {
    expect(isAccountLocked(minutesAfter(1), NOW)).toBe(true);
  });

  it("is not locked when locked_until is in the past", () => {
    expect(isAccountLocked(minutesBefore(1), NOW)).toBe(false);
  });

  it("is not locked when locked_until is null", () => {
    expect(isAccountLocked(null, NOW)).toBe(false);
  });

  it("is not locked at the exact expiry instant", () => {
    expect(isAccountLocked(NOW, NOW)).toBe(false);
  });
});

describe("isSessionIdle", () => {
  it("is not idle just inside the timeout", () => {
    expect(isSessionIdle(minutesBefore(29), NOW)).toBe(false);
  });

  it("is idle at exactly the timeout", () => {
    expect(isSessionIdle(minutesBefore(30), NOW)).toBe(true);
  });

  it("is idle well past the timeout", () => {
    expect(isSessionIdle(minutesBefore(120), NOW)).toBe(true);
  });

  it("treats missing activity as idle", () => {
    expect(isSessionIdle(null, NOW)).toBe(true);
  });

  it("does not treat a future timestamp (clock skew) as idle", () => {
    expect(isSessionIdle(minutesAfter(2), NOW)).toBe(false);
  });
});
