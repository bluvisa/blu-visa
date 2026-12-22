import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ notFound: mocks.notFound }));
vi.mock("@/lib/auth/require-admin", () => ({
  requireAdmin: mocks.requireAdmin,
}));

const { requireDocumentLibraryManager, requireServiceManager } =
  await import("./guard");

function adminWithRole(role: string) {
  return {
    id: `admin-${role}`,
    email: `${role}@example.com`,
    fullName: "Test Admin",
    role,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("requireServiceManager page guard", () => {
  it("allows Super Admin and Operations Admin", async () => {
    for (const role of ["super_admin", "operations_admin"]) {
      const admin = adminWithRole(role);
      mocks.requireAdmin.mockResolvedValue(admin);
      await expect(requireServiceManager()).resolves.toBe(admin);
      expect(mocks.notFound).not.toHaveBeenCalled();
    }
  });

  it("returns 404 for Sales Admin and Marketing Admin", async () => {
    for (const role of ["sales_admin", "marketing_admin"]) {
      mocks.requireAdmin.mockResolvedValue(adminWithRole(role));
      await expect(requireServiceManager()).rejects.toThrow("NEXT_NOT_FOUND");
      expect(mocks.notFound).toHaveBeenCalledTimes(role === "marketing_admin" ? 2 : 1);
    }
  });

  it("propagates the authentication redirect from requireAdmin", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT:/login"));
    await expect(requireServiceManager()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(mocks.notFound).not.toHaveBeenCalled();
  });
});

describe("requireDocumentLibraryManager page guard", () => {
  it("allows Super Admin and Operations Admin", async () => {
    for (const role of ["super_admin", "operations_admin"]) {
      vi.clearAllMocks();
      const admin = adminWithRole(role);
      mocks.requireAdmin.mockResolvedValue(admin);
      await expect(requireDocumentLibraryManager()).resolves.toBe(admin);
      expect(mocks.notFound).not.toHaveBeenCalled();
    }
  });

  it("returns 404 for Sales Admin and Marketing Admin", async () => {
    for (const role of ["sales_admin", "marketing_admin"]) {
      vi.clearAllMocks();
      mocks.requireAdmin.mockResolvedValue(adminWithRole(role));
      await expect(requireDocumentLibraryManager()).rejects.toThrow(
        "NEXT_NOT_FOUND",
      );
      expect(mocks.notFound).toHaveBeenCalledTimes(1);
    }
  });

  it("propagates the authentication redirect from requireAdmin", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT:/login"));
    await expect(requireDocumentLibraryManager()).rejects.toThrow(
      "NEXT_REDIRECT:/login",
    );
    expect(mocks.notFound).not.toHaveBeenCalled();
  });
});
