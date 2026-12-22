import { describe, expect, it } from "vitest";

import {
  SIDEBAR_COLLAPSED_COOKIE,
  parseSidebarCollapsed,
  serializeSidebarCollapsed,
} from "./sidebar-preference";

describe("sidebar collapse preference", () => {
  it("uses a dedicated cookie name", () => {
    expect(SIDEBAR_COLLAPSED_COOKIE).toBe("blu_visa_admin_sidebar_collapsed");
  });

  it("treats only the explicit collapsed value as collapsed", () => {
    expect(parseSidebarCollapsed("1")).toBe(true);
    expect(parseSidebarCollapsed("0")).toBe(false);
    expect(parseSidebarCollapsed(undefined)).toBe(false);
    expect(parseSidebarCollapsed("")).toBe(false);
    expect(parseSidebarCollapsed("true")).toBe(false);
  });

  it("round-trips both states", () => {
    expect(parseSidebarCollapsed(serializeSidebarCollapsed(true))).toBe(true);
    expect(parseSidebarCollapsed(serializeSidebarCollapsed(false))).toBe(false);
  });
});
