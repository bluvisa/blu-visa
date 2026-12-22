import { z } from "zod";

import {
  ENTRY_TYPES,
  PROCESSING_TIME_UNITS,
} from "./pricing-rules";
import {
  GENDERS,
  REQUIREMENT_CATEGORIES,
  SHARING_SCOPES,
  TRAVELER_FIELD_TYPES,
} from "./requirement-rules";
import { SERVICE_TYPES } from "./service-rules";

// Validation happens on the server for every mutation.

const requiredIdField = (message: string) =>
  z
    .string()
    .trim()
    .min(1, message)
    .pipe(z.uuid(message));

const serviceTypeField = z.enum(SERVICE_TYPES, {
  error: "Select a valid service type.",
});

export const createRouteSchema = z.object({
  nationalityId: requiredIdField("Select an applicant nationality."),
  destinationCountryId: requiredIdField("Select a destination country."),
});

export const createRouteServiceSchema = z.object({
  routeId: requiredIdField("Select a route before creating a service."),
  serviceType: serviceTypeField,
  titleEn: z
    .string()
    .trim()
    .max(200, "Title must be 200 characters or fewer.")
    .optional()
    .default(""),
});

export const serviceIdSchema = z.object({
  serviceId: requiredIdField("Invalid service."),
});

export const routeIdSchema = z.object({
  routeId: requiredIdField("Invalid route."),
});

// ---------------------------------------------------------------------------
// Service workspace schemas
// ---------------------------------------------------------------------------

const optionalWholeNumber = z
  .string()
  .trim()
  .transform((value, ctx) => {
    if (value === "") return null;
    if (!/^\d+$/.test(value)) {
      ctx.addIssue({ code: "custom", message: "Enter a whole number." });
      return z.NEVER;
    }
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed)) {
      ctx.addIssue({ code: "custom", message: "Enter a whole number." });
      return z.NEVER;
    }
    return parsed;
  });

export const generalConfigSchema = z.object({
  titleEn: z
    .string()
    .trim()
    .min(1, "Enter a service title.")
    .max(200, "Title must be 200 characters or fewer."),
  titleAr: z.string().max(200, "Arabic title must be 200 characters or fewer."),
  descriptionEn: z
    .string()
    .max(5000, "Description must be 5000 characters or fewer."),
  descriptionAr: z
    .string()
    .max(5000, "Arabic description must be 5000 characters or fewer."),
});

export const processingConfigSchema = z
  .object({
    processingTimeMinDays: optionalWholeNumber,
    processingTimeMaxDays: optionalWholeNumber,
    processingTimeUnit: z.string().trim().max(20),
    visaValidityDays: optionalWholeNumber,
    permittedStayDays: optionalWholeNumber,
    entryType: z.string().trim().max(20),
  })
  .superRefine((value, ctx) => {
    if (
      value.processingTimeUnit !== "" &&
      !(PROCESSING_TIME_UNITS as readonly string[]).includes(
        value.processingTimeUnit,
      )
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["processingTimeUnit"],
        message: "Select a valid processing time unit.",
      });
    }
    if (
      value.processingTimeMinDays !== null &&
      value.processingTimeMinDays < 1
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["processingTimeMinDays"],
        message: "Minimum processing time must be greater than zero.",
      });
    }
    if (
      value.processingTimeMaxDays !== null &&
      value.processingTimeMaxDays < 1
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["processingTimeMaxDays"],
        message: "Maximum processing time must be greater than zero.",
      });
    }
    if (
      value.processingTimeMinDays !== null &&
      value.processingTimeMaxDays !== null &&
      value.processingTimeMaxDays < value.processingTimeMinDays
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["processingTimeMaxDays"],
        message:
          "Maximum processing time must be greater than or equal to the minimum.",
      });
    }
    if (value.visaValidityDays !== null && value.visaValidityDays < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["visaValidityDays"],
        message: "Visa validity must be greater than zero days.",
      });
    }
    if (value.permittedStayDays !== null && value.permittedStayDays < 1) {
      ctx.addIssue({
        code: "custom",
        path: ["permittedStayDays"],
        message: "Permitted stay must be greater than zero days.",
      });
    }
    if (
      value.entryType !== "" &&
      !(ENTRY_TYPES as readonly string[]).includes(value.entryType)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["entryType"],
        message: "Select a valid entry type.",
      });
    }
  });

export const priceRuleInputSchema = z.object({
  minAge: z.number().int().min(0).max(150),
  maxAge: z.number().int().min(0).max(150).nullable(),
  governmentFee: z.string(),
  serviceFee: z.string(),
});

export const priceRulesInputSchema = z
  .array(priceRuleInputSchema)
  .min(1, "Add at least one age price rule.");

const requirementConditionInputSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("gender"), gender: z.enum(GENDERS) }),
  z.object({ type: z.literal("min_age"), age: z.number().int().min(0) }),
  z.object({ type: z.literal("max_age"), age: z.number().int().min(0) }),
]);

const requirementOptionInputSchema = z.object({
  key: z.string(),
  labelEn: z.string(),
  labelAr: z.string().nullable().optional().default(null),
  displayOrder: z.number().int().optional(),
});

export const requirementInputSchema = z.object({
  key: z.string(),
  category: z.enum(REQUIREMENT_CATEGORIES),
  nameEn: z.string(),
  nameAr: z.string().nullable().optional().default(null),
  fieldType: z.enum(TRAVELER_FIELD_TYPES).nullable(),
  documentTypeKey: z.string().nullable(),
  sharingScope: z.enum(SHARING_SCOPES),
  allowedFormats: z.array(z.string()),
  maxFileSizeMb: z.number().int().nullable(),
  maxFileCount: z.number().int().nullable(),
  displayOrder: z.number().int(),
  conditions: z.array(requirementConditionInputSchema),
  options: z.array(requirementOptionInputSchema),
});

export const requirementsInputSchema = z.array(requirementInputSchema);

export type GeneralConfigParsed = z.infer<typeof generalConfigSchema>;
export type ProcessingConfigParsed = z.infer<typeof processingConfigSchema>;
export type PriceRuleInputParsed = z.infer<typeof priceRuleInputSchema>;
export type RequirementInputParsed = z.infer<typeof requirementInputSchema>;

export function firstZodMessage(error: z.ZodError, fallback: string): string {
  return error.issues[0]?.message ?? fallback;
}

export function zodFieldErrors(
  error: z.ZodError,
): Record<string, string> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path[0];
    if (typeof key === "string" && !(key in fieldErrors)) {
      fieldErrors[key] = issue.message;
    }
  }
  return fieldErrors;
}
