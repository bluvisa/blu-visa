"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SelectNative } from "@/components/ui/select-native";
import {
  activeDocumentTypeKeys,
  documentTypeOptionLabel,
  groupDocumentTypesByCategory,
  sortDocumentCategories,
} from "@/lib/services/document-library-rules";
import {
  GENDERS,
  GENDER_LABELS,
  REQUIREMENT_CATEGORY_LABELS,
  SHARING_SCOPES,
  SHARING_SCOPE_LABELS,
  TRAVELER_FIELD_TYPES,
  TRAVELER_FIELD_TYPE_LABELS,
  type Gender,
  type RequirementCondition,
  type RequirementOption,
} from "@/lib/services/requirement-rules";
import {
  createRequirementInput,
} from "@/lib/services/workspace-form";
import type {
  DocumentCategoryOption,
  DocumentTypeOption,
  ServiceRequirementInput,
  WorkspaceMutationResult,
} from "@/lib/services/types";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

const TEXTAREA_CLASS =
  "min-h-20 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-xs font-medium text-destructive">
      {message}
    </p>
  );
}

function getCondition<K extends RequirementCondition["type"]>(
  requirement: ServiceRequirementInput,
  type: K,
): Extract<RequirementCondition, { type: K }> | undefined {
  return requirement.conditions.find((condition) => condition.type === type) as
    | Extract<RequirementCondition, { type: K }>
    | undefined;
}

function setCondition(
  requirement: ServiceRequirementInput,
  next: RequirementCondition | null,
  type: RequirementCondition["type"],
): ServiceRequirementInput {
  const others = requirement.conditions.filter(
    (condition) => condition.type !== type,
  );
  return {
    ...requirement,
    conditions: next ? [...others, next] : others,
  };
}

function optionsToText(options: readonly RequirementOption[]): string {
  return options
    .map((option) =>
      option.labelAr
        ? `${option.key}: ${option.labelEn} | ${option.labelAr}`
        : `${option.key}: ${option.labelEn}`,
    )
    .join("\n");
}

function textToOptions(text: string): RequirementOption[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line, index) => {
      const colonIndex = line.indexOf(":");
      const key = (colonIndex >= 0 ? line.slice(0, colonIndex) : line)
        .trim()
        .toLowerCase()
        .replace(/\s+/g, "_");
      const rest = colonIndex >= 0 ? line.slice(colonIndex + 1) : "";
      const [labelEnRaw = "", labelArRaw = ""] = rest.split("|");
      return {
        key,
        labelEn: labelEnRaw.trim(),
        labelAr: labelArRaw.trim() || null,
        displayOrder: index,
      };
    });
}

function parseOptionalInteger(raw: string): number | null {
  const value = raw.trim();
  if (value === "") return null;
  if (!/^\d+$/.test(value)) return null;
  return Number(value);
}

function RequirementEditor({
  requirement,
  index,
  errors,
  documentTypes,
  documentCategories,
  onChange,
  onRemove,
}: {
  requirement: ServiceRequirementInput;
  index: number;
  errors: Record<string, string>;
  documentTypes: readonly DocumentTypeOption[];
  documentCategories: readonly DocumentCategoryOption[];
  onChange: (next: ServiceRequirementInput) => void;
  onRemove: () => void;
}) {
  const prefix = `requirement-${index}`;
  const err = (field: string) => errors[`requirements.${index}.${field}`];
  const isDocument = requirement.category === "document";
  const isSelect =
    requirement.fieldType === "single_select" ||
    requirement.fieldType === "multi_select";
  const genderCondition = getCondition(requirement, "gender");
  const minAgeCondition = getCondition(requirement, "min_age");
  const maxAgeCondition = getCondition(requirement, "max_age");
  const documentTypeGroups = isDocument
    ? groupDocumentTypesByCategory(documentTypes, documentCategories, {
        selectedKey: requirement.documentTypeKey,
      })
    : [];
  const selectedDocumentType =
    requirement.documentTypeKey !== null
      ? (documentTypes.find(
          (type) => type.key === requirement.documentTypeKey,
        ) ?? null)
      : null;
  const selectedInactiveDocumentType =
    selectedDocumentType !== null && !selectedDocumentType.isActive;
  const [optionsText, setOptionsText] = useState(() =>
    optionsToText(requirement.options),
  );

  return (
    <fieldset
      className="rounded-xl border border-border/70 p-3"
      data-requirement-index={index}
      data-requirement-category={requirement.category}
    >
      <legend className="flex items-center gap-2 px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <span>
          {REQUIREMENT_CATEGORY_LABELS[requirement.category]} {index + 1}
        </span>
      </legend>

      <div className="flex flex-col gap-4">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${prefix}-key`}>Key</Label>
            <Input
              id={`${prefix}-key`}
              type="text"
              autoComplete="off"
              maxLength={100}
              value={requirement.key}
              onChange={(event) =>
                onChange({ ...requirement, key: event.target.value })
              }
              aria-invalid={Boolean(err("key"))}
              aria-describedby={err("key") ? `${prefix}-key-error` : undefined}
            />
            <FieldError id={`${prefix}-key-error`} message={err("key")} />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${prefix}-name-en`}>Name (English)</Label>
            <Input
              id={`${prefix}-name-en`}
              type="text"
              autoComplete="off"
              maxLength={150}
              value={requirement.nameEn}
              onChange={(event) =>
                onChange({ ...requirement, nameEn: event.target.value })
              }
              aria-invalid={Boolean(err("nameEn"))}
              aria-describedby={
                err("nameEn") ? `${prefix}-name-en-error` : undefined
              }
            />
            <FieldError id={`${prefix}-name-en-error`} message={err("nameEn")} />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${prefix}-name-ar`}>Name (Arabic)</Label>
            <Input
              id={`${prefix}-name-ar`}
              type="text"
              autoComplete="off"
              maxLength={150}
              dir="rtl"
              lang="ar"
              value={requirement.nameAr ?? ""}
              onChange={(event) =>
                onChange({ ...requirement, nameAr: event.target.value })
              }
              aria-invalid={Boolean(err("nameAr"))}
              aria-describedby={
                err("nameAr") ? `${prefix}-name-ar-error` : undefined
              }
            />
            <FieldError id={`${prefix}-name-ar-error`} message={err("nameAr")} />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${prefix}-sharing`}>Sharing</Label>
            <SelectNative
              id={`${prefix}-sharing`}
              value={requirement.sharingScope}
              onChange={(event) =>
                onChange({
                  ...requirement,
                  sharingScope: event.target.value as ServiceRequirementInput["sharingScope"],
                })
              }
              aria-invalid={Boolean(err("sharingScope"))}
              aria-describedby={
                err("sharingScope") ? `${prefix}-sharing-error` : undefined
              }
            >
              {SHARING_SCOPES.map((scope) => (
                <option key={scope} value={scope}>
                  {SHARING_SCOPE_LABELS[scope]}
                </option>
              ))}
            </SelectNative>
            <FieldError
              id={`${prefix}-sharing-error`}
              message={err("sharingScope")}
            />
          </div>
        </div>

        {isDocument ? (
          <div className="grid gap-3 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${prefix}-doc-type`}>Document type</Label>
              <SelectNative
                id={`${prefix}-doc-type`}
                value={requirement.documentTypeKey ?? ""}
                onChange={(event) =>
                  onChange({
                    ...requirement,
                    documentTypeKey: event.target.value || null,
                  })
                }
                aria-invalid={Boolean(err("documentTypeKey"))}
                aria-describedby={
                  err("documentTypeKey")
                    ? `${prefix}-doc-type-error`
                    : undefined
                }
              >
                <option value="">Select document type</option>
                {documentTypeGroups.map((group) => (
                  <optgroup
                    key={group.categoryKey || "uncategorized"}
                    label={group.categoryNameEn}
                  >
                    {group.types.map((type) => (
                      <option key={type.key} value={type.key}>
                        {documentTypeOptionLabel(type)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </SelectNative>
              {selectedInactiveDocumentType ? (
                <p
                  data-inactive-document-type={selectedDocumentType?.key}
                  className="rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-medium text-amber-900"
                >
                  Inactive document type — kept from an existing requirement.
                </p>
              ) : null}
              <FieldError
                id={`${prefix}-doc-type-error`}
                message={err("documentTypeKey")}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${prefix}-formats`}>
                Allowed formats (comma-separated)
              </Label>
              <Input
                id={`${prefix}-formats`}
                type="text"
                autoComplete="off"
                placeholder="pdf, jpg, jpeg, png"
                value={requirement.allowedFormats.join(", ")}
                onChange={(event) =>
                  onChange({
                    ...requirement,
                    allowedFormats: event.target.value
                      .split(",")
                      .map((format) => format.trim().toLowerCase())
                      .filter((format) => format.length > 0),
                  })
                }
                aria-invalid={Boolean(err("allowedFormats"))}
                aria-describedby={
                  err("allowedFormats")
                    ? `${prefix}-formats-error`
                    : undefined
                }
              />
              <FieldError
                id={`${prefix}-formats-error`}
                message={err("allowedFormats")}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${prefix}-max-size`}>
                Maximum file size (MB)
              </Label>
              <Input
                id={`${prefix}-max-size`}
                type="number"
                min={1}
                max={100}
                step={1}
                value={requirement.maxFileSizeMb ?? ""}
                onChange={(event) =>
                  onChange({
                    ...requirement,
                    maxFileSizeMb:
                      event.target.value === ""
                        ? null
                        : Number(event.target.value),
                  })
                }
                aria-invalid={Boolean(err("maxFileSizeMb"))}
                aria-describedby={
                  err("maxFileSizeMb") ? `${prefix}-max-size-error` : undefined
                }
              />
              <FieldError
                id={`${prefix}-max-size-error`}
                message={err("maxFileSizeMb")}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${prefix}-max-count`}>
                Maximum file count
              </Label>
              <Input
                id={`${prefix}-max-count`}
                type="number"
                min={1}
                step={1}
                value={requirement.maxFileCount ?? ""}
                onChange={(event) =>
                  onChange({
                    ...requirement,
                    maxFileCount:
                      event.target.value === ""
                        ? null
                        : Number(event.target.value),
                  })
                }
                aria-invalid={Boolean(err("maxFileCount"))}
                aria-describedby={
                  err("maxFileCount")
                    ? `${prefix}-max-count-error`
                    : undefined
                }
              />
              <FieldError
                id={`${prefix}-max-count-error`}
                message={err("maxFileCount")}
              />
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5 md:max-w-sm">
              <Label htmlFor={`${prefix}-field-type`}>Field type</Label>
              <SelectNative
                id={`${prefix}-field-type`}
                value={requirement.fieldType ?? "text"}
                onChange={(event) =>
                  onChange({
                    ...requirement,
                    fieldType: event.target
                      .value as ServiceRequirementInput["fieldType"],
                  })
                }
                aria-invalid={Boolean(err("fieldType"))}
                aria-describedby={
                  err("fieldType") ? `${prefix}-field-type-error` : undefined
                }
              >
                {TRAVELER_FIELD_TYPES.map((fieldType) => (
                  <option key={fieldType} value={fieldType}>
                    {TRAVELER_FIELD_TYPE_LABELS[fieldType]}
                  </option>
                ))}
              </SelectNative>
              <FieldError
                id={`${prefix}-field-type-error`}
                message={err("fieldType")}
              />
            </div>

            {isSelect ? (
              <div className="flex flex-col gap-1.5 md:max-w-lg">
                <Label htmlFor={`${prefix}-options`}>
                  Options (one per line: key: Label | Arabic label)
                </Label>
                <textarea
                  id={`${prefix}-options`}
                  value={optionsText}
                  onChange={(event) => {
                    setOptionsText(event.target.value);
                    onChange({
                      ...requirement,
                      options: textToOptions(event.target.value),
                    });
                  }}
                  aria-invalid={Boolean(err("options"))}
                  aria-describedby={
                    err("options") ? `${prefix}-options-error` : undefined
                  }
                  className={TEXTAREA_CLASS}
                />
                <FieldError
                  id={`${prefix}-options-error`}
                  message={err("options")}
                />
              </div>
            ) : null}
          </div>
        )}

        <div>
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Conditions (combined with AND; leave blank for everyone)
          </p>
          <div className="grid gap-3 md:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${prefix}-gender`}>Gender</Label>
              <SelectNative
                id={`${prefix}-gender`}
                value={genderCondition?.gender ?? ""}
                onChange={(event) =>
                  onChange(
                    setCondition(
                      requirement,
                      event.target.value
                        ? {
                            type: "gender",
                            gender: event.target.value as Gender,
                          }
                        : null,
                      "gender",
                    ),
                  )
                }
              >
                <option value="">Any gender</option>
                {GENDERS.map((gender) => (
                  <option key={gender} value={gender}>
                    {GENDER_LABELS[gender]}
                  </option>
                ))}
              </SelectNative>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${prefix}-min-age`}>Minimum age</Label>
              <Input
                id={`${prefix}-min-age`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="Any age"
                value={minAgeCondition ? String(minAgeCondition.age) : ""}
                onChange={(event) => {
                  const age = parseOptionalInteger(event.target.value);
                  onChange(
                    setCondition(
                      requirement,
                      age === null ? null : { type: "min_age", age },
                      "min_age",
                    ),
                  );
                }}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${prefix}-max-age`}>Maximum age</Label>
              <Input
                id={`${prefix}-max-age`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="Any age"
                value={maxAgeCondition ? String(maxAgeCondition.age) : ""}
                onChange={(event) => {
                  const age = parseOptionalInteger(event.target.value);
                  onChange(
                    setCondition(
                      requirement,
                      age === null ? null : { type: "max_age", age },
                      "max_age",
                    ),
                  );
                }}
              />
            </div>
          </div>
          <FieldError
            id={`${prefix}-conditions-error`}
            message={err("conditions")}
          />
        </div>

        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRemove}
            aria-label={`Remove requirement ${index + 1}`}
          >
            <Trash2 aria-hidden="true" />
            Remove requirement
          </Button>
        </div>
      </div>
    </fieldset>
  );
}

export function RequirementsTab({
  requirements,
  errors,
  documentTypes,
  documentCategories,
  appliedVersionNumber,
  draftDiffers,
  onChange,
  onCreateDocumentType,
}: {
  requirements: readonly ServiceRequirementInput[];
  errors: Record<string, string>;
  documentTypes: readonly DocumentTypeOption[];
  documentCategories: readonly DocumentCategoryOption[];
  appliedVersionNumber: number | null;
  draftDiffers: boolean;
  onChange: (next: ServiceRequirementInput[]) => void;
  onCreateDocumentType: (input: {
    key: string;
    nameEn: string;
    nameAr: string;
    categoryKey: string;
  }) => Promise<WorkspaceMutationResult>;
}) {
  const [docTypeKey, setDocTypeKey] = useState("");
  const [docTypeNameEn, setDocTypeNameEn] = useState("");
  const [docTypeNameAr, setDocTypeNameAr] = useState("");
  const [docTypeCategoryKey, setDocTypeCategoryKey] = useState("");
  const [docTypePending, setDocTypePending] = useState(false);
  const [docTypeError, setDocTypeError] = useState<string | null>(null);
  const [docTypeFieldErrors, setDocTypeFieldErrors] = useState<
    Record<string, string>
  >({});

  const docTypeKeys = activeDocumentTypeKeys(documentTypes);
  const activeCategories = sortDocumentCategories(documentCategories).filter(
    (category) => category.isActive,
  );
  const groupedDocumentTypes = groupDocumentTypesByCategory(
    documentTypes,
    documentCategories,
    { includeInactive: true },
  );
  const travelerRequirements = requirements
    .map((requirement, index) => ({ requirement, index }))
    .filter(({ requirement }) => requirement.category === "traveler_information");
  const documentRequirements = requirements
    .map((requirement, index) => ({ requirement, index }))
    .filter(({ requirement }) => requirement.category === "document");

  const errorList = Object.entries(errors).filter(([key]) =>
    key.startsWith("requirements"),
  );

  function updateAt(index: number, next: ServiceRequirementInput) {
    onChange(
      requirements.map((requirement, current) =>
        current === index ? next : requirement,
      ),
    );
  }

  function removeAt(index: number) {
    onChange(
      requirements
        .filter((_, current) => current !== index)
        .map((requirement, order) => ({
          ...requirement,
          displayOrder: order,
        })),
    );
  }

  function addRequirement(category: ServiceRequirementInput["category"]) {
    const next = createRequirementInput(category, requirements, docTypeKeys);
    onChange([...requirements, next]);
  }

  async function handleCreateDocumentType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (docTypePending) return;
    setDocTypePending(true);
    setDocTypeError(null);
    setDocTypeFieldErrors({});
    try {
      const result = await onCreateDocumentType({
        key: docTypeKey,
        nameEn: docTypeNameEn,
        nameAr: docTypeNameAr,
        categoryKey: docTypeCategoryKey,
      });
      if (result.ok) {
        setDocTypeKey("");
        setDocTypeNameEn("");
        setDocTypeNameAr("");
        setDocTypeCategoryKey("");
      } else {
        setDocTypeError(result.message);
        setDocTypeFieldErrors(result.fieldErrors ?? {});
      }
    } finally {
      setDocTypePending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className={CARD_CLASS}>
        <CardHeader className="gap-1">
          <CardTitle className="text-base font-semibold text-brand-navy">
            Requirements
          </CardTitle>
          <CardDescription>
            Define the Traveler Information fields and Required Documents for
            this service. Base traveler information (name, date of birth,
            gender) is collected separately. Every requirement you add is
            required; conditions restrict who a requirement applies to and are
            combined with AND. Saving updates the editable working copy.
            {appliedVersionNumber !== null
              ? ` Applied version v${appliedVersionNumber} stays unchanged until you apply.`
              : " No requirement version has been applied yet."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {errorList.length > 0 ? (
            <ul
              role="alert"
              className="list-disc space-y-1 rounded-xl border border-destructive/40 bg-destructive/5 px-6 py-2 text-xs text-destructive"
            >
              {errorList.map(([key, message]) => (
                <li key={key}>{message}</li>
              ))}
            </ul>
          ) : null}
          {draftDiffers ? (
            <p className="rounded-xl border border-dashed border-border/70 bg-muted/30 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
              The working copy has changes that are not applied yet. Apply them
              from the Review tab to create a new requirement version. Existing
              orders keep the configuration they were created with.
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card className={CARD_CLASS}>
        <CardHeader className="gap-1">
          <CardTitle className="text-base font-semibold text-brand-navy">
            Traveler Information
          </CardTitle>
          <CardDescription>
            Additional traveler fields required for this service.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {travelerRequirements.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No traveler information requirements yet.
            </p>
          ) : (
            travelerRequirements.map(({ requirement, index }) => (
              <RequirementEditor
                key={`${index}-${requirement.category}`}
                requirement={requirement}
                index={index}
                errors={errors}
                documentTypes={documentTypes}
                documentCategories={documentCategories}
                onChange={(next) => updateAt(index, next)}
                onRemove={() => removeAt(index)}
              />
            ))
          )}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => addRequirement("traveler_information")}
            >
              <Plus aria-hidden="true" />
              Add Traveler Information Field
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className={CARD_CLASS}>
        <CardHeader className="gap-1">
          <CardTitle className="text-base font-semibold text-brand-navy">
            Required Documents
          </CardTitle>
          <CardDescription>
            Document requirements with their type, sharing classification, file
            constraints, and conditions. File size and file count are configured
            per requirement.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {documentRequirements.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No document requirements yet.
            </p>
          ) : (
            documentRequirements.map(({ requirement, index }) => (
              <RequirementEditor
                key={`${index}-${requirement.category}`}
                requirement={requirement}
                index={index}
                errors={errors}
                documentTypes={documentTypes}
                documentCategories={documentCategories}
                onChange={(next) => updateAt(index, next)}
                onRemove={() => removeAt(index)}
              />
            ))
          )}
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => addRequirement("document")}
            >
              <Plus aria-hidden="true" />
              Add Required Document
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className={CARD_CLASS}>
        <CardHeader className="gap-1">
          <CardTitle className="text-base font-semibold text-brand-navy">
            Document types
          </CardTitle>
          <CardDescription>
            Administrators can extend the list of document types available for
            document requirements. Inactive document types stay visible on
            existing requirements but are not offered for new ones.{" "}
            <Link
              href="/document-library"
              className="font-medium text-brand-blue underline-offset-2 hover:underline"
            >
              Manage document library
            </Link>
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-3">
            {groupedDocumentTypes.map((group) => (
              <div
                key={group.categoryKey || "uncategorized"}
                data-document-type-group={group.categoryKey}
                className="flex flex-col gap-1.5"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {group.categoryNameEn}
                  {!group.categoryIsActive ? " (Inactive category)" : ""}
                </p>
                <ul className="flex flex-wrap gap-2">
                  {group.types.map((type) => (
                    <li
                      key={type.key}
                      data-document-type-chip={type.key}
                      data-document-type-active={
                        type.isActive ? "true" : "false"
                      }
                      className="rounded-full border border-border/70 bg-muted/30 px-2.5 py-0.5 text-xs text-foreground"
                    >
                      {documentTypeOptionLabel(type)}{" "}
                      <span className="text-muted-foreground">({type.key})</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          {docTypeError ? (
            <Alert variant="destructive">
              <AlertTitle>Could not add document type</AlertTitle>
              <AlertDescription>{docTypeError}</AlertDescription>
            </Alert>
          ) : null}

          {activeCategories.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No active document categories are available. Reactivate or create
              a category in the document library before adding document types.
            </p>
          ) : null}

          <form
            onSubmit={handleCreateDocumentType}
            noValidate
            className="grid gap-3 md:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-start"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-doc-type-key">Key</Label>
              <Input
                id="new-doc-type-key"
                type="text"
                autoComplete="off"
                maxLength={60}
                placeholder="bank_statement"
                value={docTypeKey}
                onChange={(event) => setDocTypeKey(event.target.value)}
                aria-invalid={Boolean(docTypeFieldErrors.key)}
                aria-describedby={
                  docTypeFieldErrors.key ? "new-doc-type-key-error" : undefined
                }
              />
              <FieldError
                id="new-doc-type-key-error"
                message={docTypeFieldErrors.key}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-doc-type-category">Category</Label>
              <SelectNative
                id="new-doc-type-category"
                name="categoryKey"
                value={docTypeCategoryKey}
                onChange={(event) =>
                  setDocTypeCategoryKey(event.target.value)
                }
                aria-invalid={Boolean(docTypeFieldErrors.categoryKey)}
                aria-describedby={
                  docTypeFieldErrors.categoryKey
                    ? "new-doc-type-category-error"
                    : undefined
                }
              >
                <option value="">Select category</option>
                {activeCategories.map((category) => (
                  <option key={category.key} value={category.key}>
                    {category.nameEn}
                  </option>
                ))}
              </SelectNative>
              <FieldError
                id="new-doc-type-category-error"
                message={docTypeFieldErrors.categoryKey}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-doc-type-name-en">Name (English)</Label>
              <Input
                id="new-doc-type-name-en"
                type="text"
                autoComplete="off"
                maxLength={150}
                value={docTypeNameEn}
                onChange={(event) => setDocTypeNameEn(event.target.value)}
                aria-invalid={Boolean(docTypeFieldErrors.nameEn)}
                aria-describedby={
                  docTypeFieldErrors.nameEn
                    ? "new-doc-type-name-en-error"
                    : undefined
                }
              />
              <FieldError
                id="new-doc-type-name-en-error"
                message={docTypeFieldErrors.nameEn}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-doc-type-name-ar">Name (Arabic)</Label>
              <Input
                id="new-doc-type-name-ar"
                type="text"
                autoComplete="off"
                maxLength={150}
                dir="rtl"
                lang="ar"
                value={docTypeNameAr}
                onChange={(event) => setDocTypeNameAr(event.target.value)}
                aria-invalid={Boolean(docTypeFieldErrors.nameAr)}
                aria-describedby={
                  docTypeFieldErrors.nameAr
                    ? "new-doc-type-name-ar-error"
                    : undefined
                }
              />
              <FieldError
                id="new-doc-type-name-ar-error"
                message={docTypeFieldErrors.nameAr}
              />
            </div>
            <Button
              type="submit"
              variant="outline"
              size="lg"
              disabled={docTypePending || activeCategories.length === 0}
            >
              {docTypePending ? "Adding..." : "Add document type"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

