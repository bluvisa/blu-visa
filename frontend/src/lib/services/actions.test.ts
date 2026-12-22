import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdmin: vi.fn(),
  createClient: vi.fn(),
  revalidatePath: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  createRoute: vi.fn(),
  createRouteService: vi.fn(),
  setRouteActive: vi.fn(),
  setServiceActive: vi.fn(),
  saveVisaProcessingOptions: vi.fn(),
  saveVisaEntryOptions: vi.fn(),
  saveVisaCombinations: vi.fn(),
  saveVisaPriceRules: vi.fn(),
  saveGeneralConfig: vi.fn(),
  saveProcessingConfig: vi.fn(),
  saveServicePriceRules: vi.fn(),
  saveRequirementDraft: vi.fn(),
  applyRequirementDraft: vi.fn(),
  applyPendingChanges: vi.fn(),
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
vi.mock("next/navigation", () => ({
  redirect: mocks.redirect,
}));
vi.mock("./service-data", () => ({
  createRoute: mocks.createRoute,
  createRouteService: mocks.createRouteService,
  setRouteActive: mocks.setRouteActive,
  setServiceActive: mocks.setServiceActive,
  saveVisaProcessingOptions: mocks.saveVisaProcessingOptions,
  saveVisaEntryOptions: mocks.saveVisaEntryOptions,
  saveVisaCombinations: mocks.saveVisaCombinations,
  saveVisaPriceRules: mocks.saveVisaPriceRules,
  saveGeneralConfig: mocks.saveGeneralConfig,
  saveProcessingConfig: mocks.saveProcessingConfig,
  saveServicePriceRules: mocks.saveServicePriceRules,
  saveRequirementDraft: mocks.saveRequirementDraft,
  applyRequirementDraft: mocks.applyRequirementDraft,
  applyPendingChanges: mocks.applyPendingChanges,
}));

const {
  applyPendingChangesAction,
  createRouteAction,
  createRouteServiceAction,
  saveProcessingConfigAction,
  saveVisaCombinationsAction,
  saveVisaEntryOptionsAction,
  saveVisaPriceRulesAction,
  saveVisaProcessingOptionsAction,
  setRouteActiveAction,
  setServiceActiveAction,
} = await import("./actions");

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

function formData(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) {
    data.set(key, value);
  }
  return data;
}

const IDLE_FORM = { status: "idle" as const };
const IDLE_STATUS = { status: "idle" as const };

const NAT_EG = "22222222-2222-4222-8222-222222222222";
const C_TH = "44444444-4444-4444-8444-444444444444";
const ROUTE_ID = "11111111-aaaa-4aaa-8aaa-111111111111";
const SERVICE_ID = "99999999-9999-4999-8999-999999999999";

const VALID_ROUTE_FORM = {
  nationalityId: NAT_EG,
  destinationCountryId: C_TH,
};

const VALID_ROUTE_SERVICE_FORM = {
  routeId: ROUTE_ID,
  serviceType: "visa",
  titleEn: "",
  governmentFee: "",
  serviceFee: "",
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.createClient.mockReturnValue(FAKE_CLIENT);
  mocks.redirect.mockImplementation((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("server action authorization", () => {
  it("rejects Sales Admin and Marketing Admin on every mutation before any data access", async () => {
    for (const admin of [SALES_ADMIN, MARKETING_ADMIN]) {
      mocks.requireAdmin.mockResolvedValue(admin);

      expect(
        await createRouteAction(IDLE_FORM, formData(VALID_ROUTE_FORM)),
      ).toEqual({
        status: "error",
        message: "You do not have permission to manage services.",
      });

      expect(
        await createRouteServiceAction(
          IDLE_FORM,
          formData(VALID_ROUTE_SERVICE_FORM),
        ),
      ).toEqual({
        status: "error",
        message: "You do not have permission to manage services.",
      });

      expect(
        await setRouteActiveAction(
          IDLE_STATUS,
          formData({ routeId: ROUTE_ID, isActive: "false" }),
        ),
      ).toEqual({
        status: "error",
        message: "You do not have permission to manage services.",
      });

      expect(
        await setServiceActiveAction(
          IDLE_STATUS,
          formData({
            serviceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
            isActive: "false",
          }),
        ),
      ).toEqual({
        status: "error",
        message: "You do not have permission to manage services.",
      });

      expect(mocks.createClient).not.toHaveBeenCalled();
      expect(mocks.createRoute).not.toHaveBeenCalled();
      expect(mocks.createRouteService).not.toHaveBeenCalled();
      expect(mocks.setRouteActive).not.toHaveBeenCalled();
      expect(mocks.setServiceActive).not.toHaveBeenCalled();
      expect(mocks.revalidatePath).not.toHaveBeenCalled();
      expect(mocks.redirect).not.toHaveBeenCalled();
    }
  });

  it("lets the authentication redirect through instead of masking it", async () => {
    mocks.requireAdmin.mockRejectedValue(new Error("NEXT_REDIRECT:/login"));
    await expect(
      createRouteAction(IDLE_FORM, formData(VALID_ROUTE_FORM)),
    ).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("returns unavailable when the server client is not configured", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.createClient.mockReturnValue(null);

    expect(
      await createRouteAction(IDLE_FORM, formData(VALID_ROUTE_FORM)),
    ).toEqual({
      status: "error",
      message: "Services are unavailable right now. Please try again.",
    });
    expect(
      await createRouteServiceAction(
        IDLE_FORM,
        formData(VALID_ROUTE_SERVICE_FORM),
      ),
    ).toEqual({
      status: "error",
      message: "Services are unavailable right now. Please try again.",
    });
    expect(
      await setRouteActiveAction(
        IDLE_STATUS,
        formData({ routeId: ROUTE_ID, isActive: "false" }),
      ),
    ).toEqual({
      status: "error",
      message: "Services are unavailable right now. Please try again.",
    });
    expect(mocks.createRoute).not.toHaveBeenCalled();
    expect(mocks.createRouteService).not.toHaveBeenCalled();
    expect(mocks.setRouteActive).not.toHaveBeenCalled();
  });
});

describe("createRouteAction", () => {
  it("creates the route and redirects to its workspace", async () => {
    for (const admin of [SUPER_ADMIN, OPS_ADMIN]) {
      vi.clearAllMocks();
      mocks.createClient.mockReturnValue(FAKE_CLIENT);
      mocks.requireAdmin.mockResolvedValue(admin);
      mocks.redirect.mockImplementation((url: string) => {
        throw new Error(`NEXT_REDIRECT:${url}`);
      });
      mocks.createRoute.mockResolvedValue({
        ok: true,
        routeId: ROUTE_ID,
        nationalityId: NAT_EG,
        destinationCountryId: C_TH,
        message: "Route created.",
      });

      await expect(
        createRouteAction(IDLE_FORM, formData(VALID_ROUTE_FORM)),
      ).rejects.toThrow(`NEXT_REDIRECT:/routes/${NAT_EG}/${C_TH}`);

      expect(mocks.createRoute).toHaveBeenCalledWith(
        admin,
        FAKE_CLIENT,
        VALID_ROUTE_FORM,
      );
      expect(mocks.revalidatePath).toHaveBeenCalledWith("/routes");
      expect(mocks.redirect).toHaveBeenCalledWith(
        `/routes/${NAT_EG}/${C_TH}`,
      );
    }
  });

  it("returns duplicate and validation errors without redirecting", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.createRoute.mockResolvedValue({
      ok: false,
      message: "A route already exists for this nationality and destination.",
    });

    const state = await createRouteAction(
      IDLE_FORM,
      formData(VALID_ROUTE_FORM),
    );
    expect(state).toEqual({
      status: "error",
      message: "A route already exists for this nationality and destination.",
      fieldErrors: undefined,
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("handles an unexpected failure without exposing details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.createRoute.mockRejectedValue(new Error("secret db detail"));

    const state = await createRouteAction(
      IDLE_FORM,
      formData(VALID_ROUTE_FORM),
    );
    expect(state).toEqual({
      status: "error",
      message: "Something went wrong. Please try again.",
    });
  });
});

describe("createRouteServiceAction", () => {
  it("passes route_id, service type, and optional fees to the data layer", async () => {
    for (const admin of [SUPER_ADMIN, OPS_ADMIN]) {
      vi.clearAllMocks();
      mocks.createClient.mockReturnValue(FAKE_CLIENT);
      mocks.requireAdmin.mockResolvedValue(admin);
      mocks.redirect.mockImplementation((url: string) => {
        throw new Error(`NEXT_REDIRECT:${url}`);
      });
      mocks.createRouteService.mockResolvedValue({
        ok: true,
        serviceId: SERVICE_ID,
        message: "Service created. It is inactive until you activate it.",
      });

      const values = {
        routeId: ROUTE_ID,
        serviceType: "digital_arrival_card",
        titleEn: "",
        governmentFee: "10",
        serviceFee: "5.5",
      };
      await expect(
        createRouteServiceAction(IDLE_FORM, formData(values)),
      ).rejects.toThrow(`NEXT_REDIRECT:/services/${SERVICE_ID}?created=1`);

      expect(mocks.createRouteService).toHaveBeenCalledWith(
        admin,
        FAKE_CLIENT,
        values,
      );
      expect(mocks.revalidatePath).toHaveBeenCalledWith("/services");
      expect(mocks.revalidatePath).toHaveBeenCalledWith("/routes");
      expect(mocks.redirect).toHaveBeenCalledWith(
        `/services/${SERVICE_ID}?created=1`,
      );
    }
  });

  it("returns duplicate and inactive-route errors without redirecting", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.createRouteService.mockResolvedValue({
      ok: false,
      message:
        "Route is inactive. Activate the route before creating a service.",
    });

    const state = await createRouteServiceAction(
      IDLE_FORM,
      formData(VALID_ROUTE_SERVICE_FORM),
    );
    expect(state).toEqual({
      status: "error",
      message:
        "Route is inactive. Activate the route before creating a service.",
      fieldErrors: undefined,
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });

  it("handles an unexpected failure without exposing details", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.createRouteService.mockRejectedValue(new Error("secret db detail"));

    expect(
      await createRouteServiceAction(
        IDLE_FORM,
        formData(VALID_ROUTE_SERVICE_FORM),
      ),
    ).toEqual({
      status: "error",
      message: "Something went wrong. Please try again.",
    });
  });
});

describe("setRouteActiveAction", () => {
  it("maps the submitted status flag and returns a success message", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.setRouteActive.mockResolvedValue({
      ok: true,
      routeId: ROUTE_ID,
      message: "Route deactivated.",
    });

    const state = await setRouteActiveAction(
      IDLE_STATUS,
      formData({ routeId: ROUTE_ID, isActive: "false" }),
    );
    expect(state).toEqual({
      status: "success",
      message: "Route deactivated.",
    });
    expect(mocks.setRouteActive).toHaveBeenCalledWith(
      SUPER_ADMIN,
      FAKE_CLIENT,
      { routeId: ROUTE_ID, isActive: false },
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/routes");
  });

  it("maps activation requests to true", async () => {
    mocks.requireAdmin.mockResolvedValue(OPS_ADMIN);
    mocks.setRouteActive.mockResolvedValue({
      ok: true,
      routeId: ROUTE_ID,
      message: "Route activated.",
    });
    await setRouteActiveAction(
      IDLE_STATUS,
      formData({ routeId: ROUTE_ID, isActive: "true" }),
    );
    expect(mocks.setRouteActive).toHaveBeenCalledWith(OPS_ADMIN, FAKE_CLIENT, {
      routeId: ROUTE_ID,
      isActive: true,
    });
  });

  it("returns a clear error when the RPC rejects the change", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.setRouteActive.mockResolvedValue({
      ok: false,
      message: "Route not found.",
    });
    const state = await setRouteActiveAction(
      IDLE_STATUS,
      formData({ routeId: ROUTE_ID, isActive: "false" }),
    );
    expect(state).toEqual({ status: "error", message: "Route not found." });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects missing route ids and malformed status flags before data access", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    expect(
      await setRouteActiveAction(
        IDLE_STATUS,
        formData({ isActive: "false" }),
      ),
    ).toEqual({
      status: "error",
      message: "Something went wrong. Please try again.",
    });
    expect(
      await setRouteActiveAction(
        IDLE_STATUS,
        formData({ routeId: ROUTE_ID, isActive: "yes" }),
      ),
    ).toEqual({
      status: "error",
      message: "Something went wrong. Please try again.",
    });
    expect(mocks.setRouteActive).not.toHaveBeenCalled();
  });
});

describe("saveProcessingConfigAction", () => {
  it("delegates Digital Arrival Card processing configuration and revalidates", async () => {
    mocks.requireAdmin.mockResolvedValue(OPS_ADMIN);
    mocks.saveProcessingConfig.mockResolvedValue({
      ok: true,
      mode: "effective",
      message: "Processing and travel details saved.",
    });
    const input = {
      processingTimeMinDays: "1",
      processingTimeMaxDays: "2",
      processingTimeUnit: "calendar_days",
      visaValidityDays: "",
      permittedStayDays: "",
      entryType: "",
    };
    await expect(
      saveProcessingConfigAction(SERVICE_ID, "digital_arrival_card", input),
    ).resolves.toMatchObject({ ok: true });
    expect(mocks.saveProcessingConfig).toHaveBeenCalledWith(
      OPS_ADMIN,
      FAKE_CLIENT,
      SERVICE_ID,
      "digital_arrival_card",
      input,
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/services/${SERVICE_ID}`);
  });

  it("denies unauthorized roles before any data access", async () => {
    mocks.requireAdmin.mockResolvedValue(SALES_ADMIN);
    expect(
      await saveProcessingConfigAction(SERVICE_ID, "digital_arrival_card", {
        processingTimeMinDays: "1",
        processingTimeMaxDays: "2",
        processingTimeUnit: "calendar_days",
        visaValidityDays: "",
        permittedStayDays: "",
        entryType: "",
      }),
    ).toEqual({
      ok: false,
      message: "You do not have permission to manage services.",
    });
    expect(mocks.saveProcessingConfig).not.toHaveBeenCalled();
  });
});

describe("setServiceActiveAction", () => {
  it("maps the submitted status flag and returns a success message", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.setServiceActive.mockResolvedValue({
      ok: true,
      serviceId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      message: "Service deactivated.",
    });

    const state = await setServiceActiveAction(
      IDLE_STATUS,
      formData({
        serviceId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        isActive: "false",
      }),
    );
    expect(state).toEqual({
      status: "success",
      message: "Service deactivated.",
    });
    expect(mocks.setServiceActive).toHaveBeenCalledWith(
      SUPER_ADMIN,
      FAKE_CLIENT,
      {
        serviceId: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
        isActive: false,
      },
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/services");
  });

  it("maps activation requests to true", async () => {
    mocks.requireAdmin.mockResolvedValue(OPS_ADMIN);
    mocks.setServiceActive.mockResolvedValue({
      ok: true,
      serviceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      message: "Service activated.",
    });
    await setServiceActiveAction(
      IDLE_STATUS,
      formData({
        serviceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        isActive: "true",
      }),
    );
    expect(mocks.setServiceActive).toHaveBeenCalledWith(
      OPS_ADMIN,
      FAKE_CLIENT,
      {
        serviceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        isActive: true,
      },
    );
  });

  it("returns a clear error when deactivation is blocked by an active package", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.setServiceActive.mockResolvedValue({
      ok: false,
      message:
        'Cannot deactivate this service because it is included in active package "Thailand Arrival Bundle". Deactivate the package first.',
    });
    const state = await setServiceActiveAction(
      IDLE_STATUS,
      formData({
        serviceId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
        isActive: "false",
      }),
    );
    expect(state).toEqual({
      status: "error",
      message:
        'Cannot deactivate this service because it is included in active package "Thailand Arrival Bundle". Deactivate the package first.',
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects missing ids and malformed status flags before data access", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    expect(
      await setServiceActiveAction(
        IDLE_STATUS,
        formData({ isActive: "false" }),
      ),
    ).toEqual({
      status: "error",
      message: "Something went wrong. Please try again.",
    });
    expect(
      await setServiceActiveAction(
        IDLE_STATUS,
        formData({
          serviceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
          isActive: "yes",
        }),
      ),
    ).toEqual({
      status: "error",
      message: "Something went wrong. Please try again.",
    });
    expect(mocks.setServiceActive).not.toHaveBeenCalled();
  });
});

describe("normalized Visa workspace actions", () => {
  const SERVICE_ID = "99999999-9999-4999-8999-999999999999";
  const PROCESSING = [
    {
      processingLevel: "standard" as const,
      isEnabled: true,
      processingDuration: 5,
      processingDurationUnit: "business_days" as const,
    },
  ];
  const ENTRY = [
    {
      entryType: "single" as const,
      isEnabled: true,
      validityDays: 90,
      permittedStayDays: 30,
    },
  ];
  const COMBINATIONS = [
    {
      processingLevel: "standard" as const,
      entryType: "single" as const,
      isEnabled: true,
    },
  ];
  const PRICE_RULES = [
    {
      minAge: 0,
      maxAge: null,
      governmentFee: "80",
      serviceFee: "20",
    },
  ];

  it("rejects non-managers before any data access", async () => {
    mocks.requireAdmin.mockResolvedValue(SALES_ADMIN);
    expect(
      await saveVisaProcessingOptionsAction(SERVICE_ID, PROCESSING),
    ).toEqual({
      ok: false,
      message: "You do not have permission to manage services.",
    });
    expect(await saveVisaEntryOptionsAction(SERVICE_ID, ENTRY)).toEqual({
      ok: false,
      message: "You do not have permission to manage services.",
    });
    expect(await saveVisaCombinationsAction(SERVICE_ID, COMBINATIONS)).toEqual({
      ok: false,
      message: "You do not have permission to manage services.",
    });
    expect(
      await saveVisaPriceRulesAction(
        SERVICE_ID,
        "standard",
        "single",
        PRICE_RULES,
      ),
    ).toEqual({
      ok: false,
      message: "You do not have permission to manage services.",
    });
    expect(await applyPendingChangesAction(SERVICE_ID)).toEqual({
      ok: false,
      message: "You do not have permission to manage services.",
    });
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.saveVisaProcessingOptions).not.toHaveBeenCalled();
    expect(mocks.saveVisaEntryOptions).not.toHaveBeenCalled();
    expect(mocks.saveVisaCombinations).not.toHaveBeenCalled();
    expect(mocks.saveVisaPriceRules).not.toHaveBeenCalled();
    expect(mocks.applyPendingChanges).not.toHaveBeenCalled();
  });

  it("delegates Visa save actions to the Phase 2 data layer and revalidates on success", async () => {
    mocks.requireAdmin.mockResolvedValue(OPS_ADMIN);
    mocks.saveVisaProcessingOptions.mockResolvedValue({
      ok: true,
      mode: "pending",
      message: "Processing options saved as pending changes.",
    });
    mocks.saveVisaEntryOptions.mockResolvedValue({
      ok: true,
      mode: "pending",
      message: "Entry options saved as pending changes.",
    });
    mocks.saveVisaCombinations.mockResolvedValue({
      ok: true,
      mode: "pending",
      message: "Combinations saved as pending changes.",
    });
    mocks.saveVisaPriceRules.mockResolvedValue({
      ok: true,
      mode: "pending",
      message: "Visa price changes saved as pending changes.",
    });

    expect(
      await saveVisaProcessingOptionsAction(SERVICE_ID, PROCESSING),
    ).toMatchObject({ ok: true, mode: "pending" });
    expect(mocks.saveVisaProcessingOptions).toHaveBeenCalledWith(
      OPS_ADMIN,
      FAKE_CLIENT,
      SERVICE_ID,
      PROCESSING,
    );

    expect(await saveVisaEntryOptionsAction(SERVICE_ID, ENTRY)).toMatchObject({
      ok: true,
      mode: "pending",
    });
    expect(mocks.saveVisaEntryOptions).toHaveBeenCalledWith(
      OPS_ADMIN,
      FAKE_CLIENT,
      SERVICE_ID,
      ENTRY,
    );

    expect(
      await saveVisaCombinationsAction(SERVICE_ID, COMBINATIONS),
    ).toMatchObject({ ok: true, mode: "pending" });
    expect(mocks.saveVisaCombinations).toHaveBeenCalledWith(
      OPS_ADMIN,
      FAKE_CLIENT,
      SERVICE_ID,
      COMBINATIONS,
    );

    expect(
      await saveVisaPriceRulesAction(
        SERVICE_ID,
        "standard",
        "single",
        PRICE_RULES,
      ),
    ).toMatchObject({ ok: true, mode: "pending" });
    expect(mocks.saveVisaPriceRules).toHaveBeenCalledWith(
      OPS_ADMIN,
      FAKE_CLIENT,
      SERVICE_ID,
      "standard",
      "single",
      PRICE_RULES,
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/services");
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/services/${SERVICE_ID}`);
  });

  it("returns database validation failures from Visa saves without revalidating", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.saveVisaCombinations.mockResolvedValue({
      ok: false,
      message:
        "Disable dependent Visa combinations before disabling this processing level.",
      fieldErrors: {
        combinations:
          "Disable dependent Visa combinations before disabling this processing level.",
      },
    });
    const result = await saveVisaCombinationsAction(SERVICE_ID, COMBINATIONS);
    expect(result).toEqual({
      ok: false,
      message:
        "Disable dependent Visa combinations before disabling this processing level.",
      fieldErrors: {
        combinations:
          "Disable dependent Visa combinations before disabling this processing level.",
      },
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("applies pending changes successfully and reports apply failures", async () => {
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.applyPendingChanges.mockResolvedValueOnce({
      ok: true,
      applied: true,
      message: "Pending changes applied.",
    });
    expect(await applyPendingChangesAction(SERVICE_ID)).toEqual({
      ok: true,
      applied: true,
      message: "Pending changes applied.",
    });
    expect(mocks.applyPendingChanges).toHaveBeenCalledWith(
      SUPER_ADMIN,
      FAKE_CLIENT,
      SERVICE_ID,
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith(`/services/${SERVICE_ID}`);

    vi.clearAllMocks();
    mocks.requireAdmin.mockResolvedValue(SUPER_ADMIN);
    mocks.createClient.mockReturnValue(FAKE_CLIENT);
    mocks.applyPendingChanges.mockResolvedValue({
      ok: false,
      message:
        "Add complete age pricing for express:single before activating or applying changes.",
    });
    expect(await applyPendingChangesAction(SERVICE_ID)).toEqual({
      ok: false,
      message:
        "Add complete age pricing for express:single before activating or applying changes.",
    });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });
});
