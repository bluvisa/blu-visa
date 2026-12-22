import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { SupabaseAdminClient } from "@/lib/supabase/admin";

import {
  createDocumentCategory,
  createDocumentType,
  loadDocumentLibrary,
  setDocumentCategoryActive,
  setDocumentTypeActive,
  updateDocumentCategory,
  updateDocumentType,
  type DocumentLibraryActor,
} from "./document-library-data";
import { canManageDocumentLibrary } from "./permissions";

type FakeRow = Record<string, unknown>;
type TableFixture = {
  rows?: FakeRow[];
  selectError?: { code?: string };
};
type QueryRecord = {
  table: string;
  columns?: string;
  order?: { column: string; ascending: boolean };
};
type RpcRecord = { fn: string; args: Record<string, unknown> };
type RpcResult = {
  data: unknown;
  error: { code?: string; message?: string } | null;
};
type RpcHandler = (args: Record<string, unknown>) => RpcResult;

class FakeQuery implements PromiseLike<RpcResult> {
  private readonly record: QueryRecord;

  constructor(
    private readonly client: FakeClient,
    table: string,
  ) {
    this.record = { table };
    client.queries.push(this.record);
  }

  select(columns?: string) {
    this.record.columns = columns;
    return this;
  }

  order(column: string, options: { ascending?: boolean } = {}) {
    this.record.order = { column, ascending: options.ascending ?? true };
    return this;
  }

  delete() {
    throw new Error("Physical deletion must never be attempted");
  }

  private execute(): RpcResult {
    const fixture = this.client.tables[this.record.table] ?? { rows: [] };
    if (fixture.selectError) {
      return { data: null, error: fixture.selectError };
    }
    let rows = [...(fixture.rows ?? [])];
    if (this.record.order) {
      const { column, ascending } = this.record.order;
      rows = rows.sort((left, right) => {
        const a = String(left[column] ?? "");
        const b = String(right[column] ?? "");
        return ascending ? a.localeCompare(b) : b.localeCompare(a);
      });
    }
    return { data: rows, error: null };
  }

  then<TResult1 = RpcResult, TResult2 = never>(
    onfulfilled?:
      | ((value: RpcResult) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

class FakeClient {
  queries: QueryRecord[] = [];
  rpcCalls: RpcRecord[] = [];
  tables: Record<string, TableFixture>;
  rpcHandlers: Record<string, RpcHandler>;

  constructor(
    tables: Record<string, TableFixture> = {},
    rpcHandlers: Record<string, RpcHandler> = {},
  ) {
    this.tables = tables;
    this.rpcHandlers = rpcHandlers;
  }

  from(table: string) {
    return new FakeQuery(this, table);
  }

  rpc(fn: string, args: Record<string, unknown> = {}) {
    this.rpcCalls.push({ fn, args });
    const handler = this.rpcHandlers[fn];
    if (!handler) {
      return Promise.resolve({
        data: null,
        error: { code: "P0002", message: `No fake handler for ${fn}` },
      });
    }
    return Promise.resolve(handler(args));
  }
}

function asClient(client: FakeClient): SupabaseAdminClient {
  return client as unknown as SupabaseAdminClient;
}

const SUPER: DocumentLibraryActor = {
  id: "admin-super",
  role: "super_admin",
};
const OPS: DocumentLibraryActor = { id: "admin-ops", role: "operations_admin" };
const SALES: DocumentLibraryActor = {
  id: "admin-sales",
  role: "sales_admin",
};
const MARKETING: DocumentLibraryActor = {
  id: "admin-marketing",
  role: "marketing_admin",
};

const NOW = "2026-12-20T09:00:00.000Z";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("document library permissions", () => {
  it("allows only Super Admin and Operations Admin", () => {
    expect(canManageDocumentLibrary("super_admin")).toBe(true);
    expect(canManageDocumentLibrary("operations_admin")).toBe(true);
    expect(canManageDocumentLibrary("sales_admin")).toBe(false);
    expect(canManageDocumentLibrary("marketing_admin")).toBe(false);
  });
});

describe("loadDocumentLibrary", () => {
  const tables = {
    document_categories: {
      rows: [
        {
          key: "other_documents",
          name_en: "Other Documents",
          name_ar: "وثائق أخرى",
          is_active: true,
          created_at: NOW,
          updated_at: NOW,
        },
        {
          key: "identity_documents",
          name_en: "Identity Documents",
          name_ar: null,
          is_active: false,
          created_at: NOW,
          updated_at: NOW,
        },
        {
          key: "custom_category",
          name_en: "Custom Category",
          name_ar: "تصنيف",
          is_active: true,
          created_at: NOW,
          updated_at: NOW,
        },
      ],
    },
    requirement_document_types: {
      rows: [
        {
          key: "second_type",
          name_en: "Second type",
          name_ar: null,
          category_key: "other_documents",
          description_en: "Description",
          description_ar: null,
          icon: "FileText",
          is_active: true,
          created_at: NOW,
          updated_at: NOW,
        },
        {
          key: "passport",
          name_en: "Passport",
          name_ar: "جواز سفر",
          category_key: "identity_documents",
          description_en: null,
          description_ar: null,
          icon: "IdCard",
          is_active: false,
          created_at: NOW,
          updated_at: NOW,
        },
      ],
    },
  };

  it("denies Sales and Marketing before running any query", async () => {
    for (const admin of [SALES, MARKETING]) {
      const client = new FakeClient(tables);
      expect(await loadDocumentLibrary(admin, asClient(client))).toEqual({
        status: "forbidden",
      });
      expect(client.queries).toEqual([]);
    }
  });

  it("returns unavailable when no client is configured", async () => {
    expect(await loadDocumentLibrary(SUPER, null)).toEqual({
      status: "unavailable",
    });
  });

  it("loads categories in seed order and document types sorted by name", async () => {
    const client = new FakeClient(tables);
    const state = await loadDocumentLibrary(OPS, asClient(client));
    expect(state).toEqual({
      status: "ready",
      categories: [
        {
          key: "identity_documents",
          nameEn: "Identity Documents",
          nameAr: null,
          isActive: false,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          key: "other_documents",
          nameEn: "Other Documents",
          nameAr: "وثائق أخرى",
          isActive: true,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          key: "custom_category",
          nameEn: "Custom Category",
          nameAr: "تصنيف",
          isActive: true,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
      documentTypes: [
        {
          key: "passport",
          nameEn: "Passport",
          nameAr: "جواز سفر",
          categoryKey: "identity_documents",
          descriptionEn: null,
          descriptionAr: null,
          icon: "IdCard",
          isActive: false,
          createdAt: NOW,
          updatedAt: NOW,
        },
        {
          key: "second_type",
          nameEn: "Second type",
          nameAr: null,
          categoryKey: "other_documents",
          descriptionEn: "Description",
          descriptionAr: null,
          icon: "FileText",
          isActive: true,
          createdAt: NOW,
          updatedAt: NOW,
        },
      ],
    });
    expect(client.queries.map((query) => query.table).sort()).toEqual([
      "document_categories",
      "requirement_document_types",
    ]);
    expect(client.queries.find((q) => q.table === "document_categories")?.columns)
      .toContain("is_active");
    expect(
      client.queries.find((q) => q.table === "requirement_document_types")
        ?.columns,
    ).toContain("category_key");
  });

  it("fails closed when either read fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(
      await loadDocumentLibrary(
        SUPER,
        asClient(
          new FakeClient({
            document_categories: { selectError: { code: "08006" } },
          }),
        ),
      ),
    ).toEqual({ status: "unavailable" });
    expect(
      await loadDocumentLibrary(
        SUPER,
        asClient(
          new FakeClient({
            requirement_document_types: { selectError: { code: "08006" } },
          }),
        ),
      ),
    ).toEqual({ status: "unavailable" });
    expect(log).toHaveBeenCalled();
  });
});

describe("category mutations", () => {
  it("creates a category with the exact document_category_create RPC arguments", async () => {
    const client = new FakeClient(
      {},
      { document_category_create: () => ({ data: null, error: null }) },
    );
    const result = await createDocumentCategory(SUPER, asClient(client), {
      key: "  financial_documents  ",
      nameEn: "  Financial Documents  ",
      nameAr: "   ",
    });
    expect(result).toEqual({ ok: true, message: "Category added." });
    expect(client.rpcCalls).toEqual([
      {
        fn: "document_category_create",
        args: {
          p_key: "financial_documents",
          p_name_en: "Financial Documents",
          p_name_ar: null,
          p_actor_admin_id: SUPER.id,
        },
      },
    ]);
  });

  it("updates a category with the exact document_category_update RPC arguments", async () => {
    const client = new FakeClient(
      {},
      { document_category_update: () => ({ data: null, error: null }) },
    );
    const result = await updateDocumentCategory(OPS, asClient(client), {
      key: "identity_documents",
      nameEn: "Identity",
      nameAr: "الهوية",
    });
    expect(result).toEqual({ ok: true, message: "Category updated." });
    expect(client.rpcCalls[0]).toEqual({
      fn: "document_category_update",
      args: {
        p_key: "identity_documents",
        p_name_en: "Identity",
        p_name_ar: "الهوية",
        p_actor_admin_id: OPS.id,
      },
    });
  });

  it("validates category input before calling the RPC", async () => {
    const client = new FakeClient();
    const invalid = await createDocumentCategory(SUPER, asClient(client), {
      key: "Bad Key",
      nameEn: "",
      nameAr: "",
    });
    expect(invalid).toEqual({
      ok: false,
      message:
        "Category key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.",
      fieldErrors: {
        key: "Category key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.",
        nameEn: "Enter a category name.",
      },
    });
    expect(client.rpcCalls).toEqual([]);

    const missingKey = await updateDocumentCategory(
      SUPER,
      asClient(client),
      { key: " ", nameEn: "Name", nameAr: "" },
    );
    expect(missingKey).toEqual({
      ok: false,
      message: "Document category not found.",
    });
    expect(client.rpcCalls).toEqual([]);
  });

  it("sets category active status using document_category_set_active", async () => {
    const client = new FakeClient(
      {},
      {
        document_category_set_active: ({ p_is_active }) => ({
          data: {
            changed: true,
            message: p_is_active ? "Category activated." : "Category deactivated.",
          },
          error: null,
        }),
      },
    );
    expect(
      await setDocumentCategoryActive(SUPER, asClient(client), {
        key: "identity_documents",
        isActive: false,
      }),
    ).toEqual({ ok: true, message: "Category deactivated." });
    expect(client.rpcCalls[0]).toEqual({
      fn: "document_category_set_active",
      args: {
        p_key: "identity_documents",
        p_is_active: false,
        p_actor_admin_id: SUPER.id,
      },
    });

    const fallbackClient = new FakeClient(
      {},
      { document_category_set_active: () => ({ data: null, error: null }) },
    );
    expect(
      await setDocumentCategoryActive(SUPER, asClient(fallbackClient), {
        key: "other_documents",
        isActive: true,
      }),
    ).toEqual({ ok: true, message: "Category activated." });
  });

  it("rejects invalid category status and missing key without an RPC", async () => {
    const client = new FakeClient();
    expect(
      await setDocumentCategoryActive(SUPER, asClient(client), {
        key: "identity_documents",
        isActive: "yes" as unknown as boolean,
      }),
    ).toEqual({ ok: false, message: "Invalid category status." });
    expect(
      await setDocumentCategoryActive(SUPER, asClient(client), {
        key: "",
        isActive: true,
      }),
    ).toEqual({ ok: false, message: "Document category not found." });
    expect(client.rpcCalls).toEqual([]);
  });
});

describe("document type mutations", () => {
  const validType = {
    key: " bank_statement ",
    nameEn: " Bank statement ",
    nameAr: " كشف حساب ",
    categoryKey: " financial_documents ",
    descriptionEn: " Recent statement ",
    descriptionAr: " ",
    icon: " Banknote ",
  };

  it("creates a document type with the exact document_type_create RPC arguments", async () => {
    const client = new FakeClient(
      {},
      { document_type_create: () => ({ data: null, error: null }) },
    );
    const result = await createDocumentType(SUPER, asClient(client), validType);
    expect(result).toEqual({ ok: true, message: "Document type added." });
    expect(client.rpcCalls).toEqual([
      {
        fn: "document_type_create",
        args: {
          p_key: "bank_statement",
          p_name_en: "Bank statement",
          p_name_ar: "كشف حساب",
          p_category_key: "financial_documents",
          p_description_en: "Recent statement",
          p_description_ar: null,
          p_icon: "Banknote",
          p_actor_admin_id: SUPER.id,
        },
      },
    ]);
  });

  it("updates a document type with the exact document_type_update RPC arguments", async () => {
    const client = new FakeClient(
      {},
      { document_type_update: () => ({ data: null, error: null }) },
    );
    const result = await updateDocumentType(OPS, asClient(client), validType);
    expect(result).toEqual({ ok: true, message: "Document type updated." });
    expect(client.rpcCalls).toEqual([
      {
        fn: "document_type_update",
        args: {
          p_key: "bank_statement",
          p_name_en: "Bank statement",
          p_name_ar: "كشف حساب",
          p_category_key: "financial_documents",
          p_description_en: "Recent statement",
          p_description_ar: null,
          p_icon: "Banknote",
          p_actor_admin_id: OPS.id,
        },
      },
    ]);
  });

  it("validates document type input before calling the RPC", async () => {
    const client = new FakeClient();
    const invalid = await createDocumentType(SUPER, asClient(client), {
      key: "Bad Key",
      nameEn: "",
      nameAr: "",
      categoryKey: "",
      icon: "x".repeat(101),
    });
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.fieldErrors).toEqual({
        key: "Document type key must start with a lowercase letter and use only lowercase letters, numbers, and underscores.",
        nameEn: "Enter a document type name.",
        icon: "Icon name must be 100 characters or fewer.",
        categoryKey: "Select a document category.",
      });
    }
    expect(client.rpcCalls).toEqual([]);

    expect(
      await updateDocumentType(SUPER, asClient(client), {
        ...validType,
        key: "",
      }),
    ).toEqual({ ok: false, message: "Document type not found." });
    expect(client.rpcCalls).toEqual([]);
  });

  it("sets document type active status using document_type_set_active", async () => {
    const client = new FakeClient(
      {},
      {
        document_type_set_active: () => ({
          data: { changed: true, message: "Document type activated." },
          error: null,
        }),
      },
    );
    expect(
      await setDocumentTypeActive(OPS, asClient(client), {
        key: "bank_statement",
        isActive: true,
      }),
    ).toEqual({ ok: true, message: "Document type activated." });
    expect(client.rpcCalls[0]).toEqual({
      fn: "document_type_set_active",
      args: {
        p_key: "bank_statement",
        p_is_active: true,
        p_actor_admin_id: OPS.id,
      },
    });

    const fallbackClient = new FakeClient(
      {},
      { document_type_set_active: () => ({ data: null, error: null }) },
    );
    expect(
      await setDocumentTypeActive(SUPER, asClient(fallbackClient), {
        key: "bank_statement",
        isActive: false,
      }),
    ).toEqual({ ok: true, message: "Document type deactivated." });
  });

  it("rejects invalid document type status and missing key without an RPC", async () => {
    const client = new FakeClient();
    expect(
      await setDocumentTypeActive(SUPER, asClient(client), {
        key: "bank_statement",
        isActive: "false" as unknown as boolean,
      }),
    ).toEqual({ ok: false, message: "Invalid document type status." });
    expect(
      await setDocumentTypeActive(SUPER, asClient(client), {
        key: "",
        isActive: false,
      }),
    ).toEqual({ ok: false, message: "Document type not found." });
    expect(client.rpcCalls).toEqual([]);
  });
});

describe("role authorization for every document library mutation", () => {
  it("denies Sales Admin and Marketing Admin before running queries or RPCs", async () => {
    for (const admin of [SALES, MARKETING]) {
      const client = new FakeClient();
      const results = [
        await createDocumentCategory(admin, asClient(client), {
          key: "custom",
          nameEn: "Custom",
          nameAr: "",
        }),
        await updateDocumentCategory(admin, asClient(client), {
          key: "custom",
          nameEn: "Custom",
          nameAr: "",
        }),
        await setDocumentCategoryActive(admin, asClient(client), {
          key: "custom",
          isActive: false,
        }),
        await createDocumentType(admin, asClient(client), {
          key: "custom_type",
          nameEn: "Custom type",
          nameAr: "",
          categoryKey: "other_documents",
        }),
        await updateDocumentType(admin, asClient(client), {
          key: "custom_type",
          nameEn: "Custom type",
          nameAr: "",
          categoryKey: "other_documents",
        }),
        await setDocumentTypeActive(admin, asClient(client), {
          key: "custom_type",
          isActive: false,
        }),
      ];
      for (const result of results) {
        expect(result).toEqual({
          ok: false,
          message: "You do not have permission to manage the document library.",
        });
      }
      expect(client.queries).toEqual([]);
      expect(client.rpcCalls).toEqual([]);
    }
  });

  it("returns unavailable for every mutation when no client is configured", async () => {
    const results = [
      await createDocumentCategory(SUPER, null, {
        key: "custom",
        nameEn: "Custom",
        nameAr: "",
      }),
      await updateDocumentCategory(SUPER, null, {
        key: "custom",
        nameEn: "Custom",
        nameAr: "",
      }),
      await setDocumentCategoryActive(SUPER, null, {
        key: "custom",
        isActive: false,
      }),
      await createDocumentType(SUPER, null, {
        key: "custom_type",
        nameEn: "Custom type",
        nameAr: "",
        categoryKey: "other_documents",
      }),
      await updateDocumentType(SUPER, null, {
        key: "custom_type",
        nameEn: "Custom type",
        nameAr: "",
        categoryKey: "other_documents",
      }),
      await setDocumentTypeActive(SUPER, null, {
        key: "custom_type",
        isActive: false,
      }),
    ];
    for (const result of results) {
      expect(result).toEqual({
        ok: false,
        message: "The document library is unavailable right now. Please try again.",
      });
    }
  });
});

describe("database error mapping", () => {
  const category = { key: "custom", nameEn: "Custom", nameAr: "" };
  const documentType = {
    key: "custom_type",
    nameEn: "Custom type",
    nameAr: "",
    categoryKey: "other_documents",
  };

  it("maps duplicate keys to friendly field errors", async () => {
    const client = new FakeClient(
      {},
      {
        document_category_create: () => ({
          data: null,
          error: { code: "23505", message: "duplicate key value" },
        }),
        document_type_create: () => ({
          data: null,
          error: { code: "23505", message: "duplicate key value" },
        }),
      },
    );
    expect(
      await createDocumentCategory(SUPER, asClient(client), category),
    ).toEqual({
      ok: false,
      message: "A category with this key already exists.",
      fieldErrors: { key: "A category with this key already exists." },
    });
    expect(
      await createDocumentType(SUPER, asClient(client), documentType),
    ).toEqual({
      ok: false,
      message: "A document type with this key already exists.",
      fieldErrors: { key: "A document type with this key already exists." },
    });
  });

  it("surfaces safe validation messages from the RPCs with field mapping", async () => {
    const inactiveMessage =
      "Inactive document categories cannot be used for new document types.";
    const client = new FakeClient(
      {},
      {
        document_type_create: () => ({
          data: null,
          error: { code: "23514", message: inactiveMessage },
        }),
        document_type_set_active: () => ({
          data: null,
          error: {
            code: "23514",
            message:
              "Document type cannot be deactivated while it is referenced by an active service's effective requirements.",
          },
        }),
        document_category_set_active: () => ({
          data: null,
          error: {
            code: "23514",
            message:
              "Move or deactivate the document types in this category before deactivating it.",
          },
        }),
      },
    );
    expect(
      await createDocumentType(SUPER, asClient(client), documentType),
    ).toEqual({
      ok: false,
      message: inactiveMessage,
      fieldErrors: { categoryKey: inactiveMessage },
    });
    expect(
      await setDocumentTypeActive(SUPER, asClient(client), {
        key: "passport",
        isActive: false,
      }),
    ).toEqual({
      ok: false,
      message:
        "Document type cannot be deactivated while it is referenced by an active service's effective requirements.",
    });
    expect(
      await setDocumentCategoryActive(SUPER, asClient(client), {
        key: "identity_documents",
        isActive: false,
      }),
    ).toEqual({
      ok: false,
      message:
        "Move or deactivate the document types in this category before deactivating it.",
    });
  });

  it("maps permission and not-found RPC errors safely", async () => {
    const client = new FakeClient(
      {},
      {
        document_category_update: () => ({
          data: null,
          error: { code: "42501", message: "permission denied for function" },
        }),
        document_type_update: () => ({
          data: null,
          error: { code: "P0002", message: "Document type not found." },
        }),
      },
    );
    expect(
      await updateDocumentCategory(SUPER, asClient(client), category),
    ).toEqual({
      ok: false,
      message: "You do not have permission to manage the document library.",
    });
    expect(
      await updateDocumentType(SUPER, asClient(client), documentType),
    ).toEqual({
      ok: false,
      message: "Document type not found.",
    });
  });

  it("masks unexpected database errors and logs them", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const client = new FakeClient(
      {},
      {
        document_category_create: () => ({
          data: null,
          error: { code: "XX000", message: "internal database stack trace" },
        }),
      },
    );
    expect(
      await createDocumentCategory(SUPER, asClient(client), category),
    ).toEqual({
      ok: false,
      message: "Something went wrong. Please try again.",
    });
    expect(log).toHaveBeenCalledWith(
      "[document-library] create document category failed: XX000",
    );
  });
});
