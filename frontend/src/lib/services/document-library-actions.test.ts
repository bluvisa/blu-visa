import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
  createDocumentCategory: vi.fn(),
  updateDocumentCategory: vi.fn(),
  setDocumentCategoryActive: vi.fn(),
  createDocumentType: vi.fn(),
  updateDocumentType: vi.fn(),
  setDocumentTypeActive: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/require-admin", () => ({
  requireAdmin: mocks.requireAdmin,
}));
vi.mock("@/lib/supabase/admin", () => ({
  createSupabaseAdminClient: mocks.createClient,
}));
vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}));
vi.mock("./document-library-data", () => ({
  createDocumentCategory: mocks.createDocumentCategory,
  updateDocumentCategory: mocks.updateDocumentCategory,
  setDocumentCategoryActive: mocks.setDocumentCategoryActive,
  createDocumentType: mocks.createDocumentType,
  updateDocumentType: mocks.updateDocumentType,
  setDocumentTypeActive: mocks.setDocumentTypeActive,
}));

const {
  createDocumentCategoryAction,
  updateDocumentCategoryAction,
  setDocumentCategoryActiveAction,
  createDocumentTypeAction,
  updateDocumentTypeAction,
  setDocumentTypeActiveAction,
} = await import("./document-library-actions");

const FAKE_CLIENT = { fake: true };

const SUPER_ADMIN = {
  id: "admin-super",
  email: "super@example.com",
  fullName: "Ava Super",
  role: "super_admin" as const,
};
const OPS_ADMIN = {
  id: "admin-ops",
  email: "ops@example.com",
  fullName: "Omar Ops",
  role: "operations_admin" as const,
};
const SALES_ADMIN = {
  id: "admin-sales",
  email: "sales@example.com",
  fullName: "Sam Sales",
  role: "sales_admin" as const,
};
const MARKETING_ADMIN = {
  id: "admin-marketing",
  email: "marketing@example.com",
  fullName: "Mia Marketing",
  role: "marketing_admin" as const,
};

const CATEGORY_INPUT = { key: "custom", nameEn: "Custom", nameAr: "" };
const TYPE_INPUT = {
  key: "custom_type",
  nameEn: "Custom type",
  nameAr: "",
  categoryKey: "other_documents",
};

const ACTIONS = [
  {
    name: "createDocumentCategoryAction",
    call: (input: unknown) =>
      createDocumentCategoryAction(input as typeof CATEGORY_INPUT),
    dataMock: mocks.createDocumentCategory,
    input: CATEGORY_INPUT,
  },
  {
    name: "updateDocumentCategoryAction",
    call: (input: unknown) =>
      updateDocumentCategoryAction(input as typeof CATEGORY_INPUT),
    dataMock: mocks.updateDocumentCategory,
    input: CATEGORY_INPUT,
  },
  {
    name: "setDocumentCategoryActiveAction",
    call: (input: unknown) =>
      setDocumentCategoryActiveAction(
        input as { key: string; isActive: boolean },
      ),
    dataMock: mocks.setDocumentCategoryActive,
    input: { key: "custom", isActive: false },
  },
  {
    name: "createDocumentTypeAction",
    call: (input: unknown) =>
      createDocumentTypeAction(input as typeof TYPE_INPUT),
    dataMock: mocks.createDocumentType,
    input: TYPE_INPUT,
  },
  {
    name: "updateDocumentTypeAction",
    call: (input: unknown) =>
      updateDocumentTypeAction(input as typeof TYPE_INPUT),
    dataMock: mocks.updateDocumentType,
    input: TYPE_INPUT,
  },
  {
    name: "setDocumentTypeActiveAction",
    call: (input: unknown) =>
      setDocumentTypeActiveAction(
        input as { key: string; isActive: boolean },
      ),
    dataMock: mocks.setDocumentTypeActive,
    input: { key: "custom_type", isActive: true },
  },
] as const;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createClient.mockReturnValue(FAKE_CLIENT);
  for (const action of ACTIONS) {
    action.dataMock.mockResolvedValue({ ok: true, message: "Saved." });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("document library server actions", () => {
  it("allows Super Admin and Operations Admin and revalidates on success", async () => {
    for (const admin of [SUPER_ADMIN, OPS_ADMIN]) {
      for (const action of ACTIONS) {
        vi.clearAllMocks();
        mocks.requireAdmin.mockResolvedValue(admin);
        mocks.createClient.mockReturnValue(FAKE_CLIENT);
        action.dataMock.mockResolvedValue({ ok: true, message: "Saved." });

        const result = await action.call(action.input);

        expect(result).toEqual({ ok: true, message: "Saved." });
        expect(action.dataMock).toHaveBeenCalledWith(
          admin,
          FAKE_CLIENT,
          action.input,
        );
        expect(mocks.revalidatePath).toHaveBeenCalledWith("/document-library");
        expect(mocks.revalidatePath).toHaveBeenCalledWith("/services");
      }
    }
  });

  it("denies Sales Admin and Marketing Admin before creating a client or mutating data", async () => {
    for (const admin of [SALES_ADMIN, MARKETING_ADMIN]) {
      for (const action of ACTIONS) {
        vi.clearAllMocks();
        mocks.requireAdmin.mockResolvedValue(admin);

        const result = await action.call(action.input);

        expect(result).toEqual({
          ok: false,
          message:
            "You do not have permission to manage the document library.",
        });
        expect(mocks.createClient).not.toHaveBeenCalled();
        expect(action.dataMock).not.toHaveBeenCalled();
        expect(mocks.revalidatePath).not.toHaveBeenCalled();
      }
    }
  });

  it("returns unavailable when the server client is missing", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.createClient.mockReturnValue(null);

    for (const action of ACTIONS) {
      const result = await action.call(action.input);
      expect(result).toEqual({
        ok: false,
        message:
          "The document library is unavailable right now. Please try again.",
      });
      expect(action.dataMock).not.toHaveBeenCalled();
    }
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("returns data layer failures without revalidating", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    for (const action of ACTIONS) {
      action.dataMock.mockResolvedValue({
        ok: false,
        message: "Validation failed.",
        fieldErrors: { key: "Validation failed." },
      });
      const result = await action.call(action.input);
      expect(result).toEqual({
        ok: false,
        message: "Validation failed.",
        fieldErrors: { key: "Validation failed." },
      });
    }
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("masks unexpected errors and does not leak details", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.createDocumentType.mockRejectedValue(
      new Error("secret database connection string"),
    );

    const result = await createDocumentTypeAction(TYPE_INPUT);

    expect(result).toEqual({
      ok: false,
      message: "Something went wrong. Please try again.",
    });
    expect(log).toHaveBeenCalledWith(
      "[document-library] action failed:",
      "Error",
    );
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
