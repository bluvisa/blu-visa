"use client";

import { useState } from "react";
import { Dialog } from "@base-ui/react/dialog";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  validateServiceForActivation,
  type ServiceValidationIssue,
  type ServiceWorkspaceTab,
} from "@/lib/services/pricing-rules";
import {
  validateRequirementDraft,
  type ServiceRequirement,
} from "@/lib/services/requirement-rules";
import {
  validateVisaConfiguration,
  type VisaConfiguration,
} from "@/lib/services/visa-config-rules";
import {
  validateVisaWorkspaceForm,
  visaPricingCompletenessForConfiguration,
  type VisaWorkspaceFormState,
  type VisaWorkspaceIssue,
} from "@/lib/services/visa-workspace-form";
import type {
  ServiceGeneralInput,
  ServicePendingSections,
  ServiceProcessingInput,
  ServiceRequirementInput,
  ServiceWorkspaceData,
} from "@/lib/services/types";
import {
  parsePriceRuleRows,
  type PriceRuleFormRow,
} from "@/lib/services/workspace-form";
import { cn } from "@/lib/utils";

import { VisaConfigurationSummary } from "./visa-configuration-summary";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

function toNullableInteger(raw: string): number | null {
  const value = raw.trim();
  if (value === "") return null;
  if (!/^-?\d+$/.test(value)) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function VisaValidationIssues({
  title,
  issues,
  onGoToTab,
}: {
  title: string;
  issues: readonly VisaWorkspaceIssue[];
  onGoToTab: (tab: ServiceWorkspaceTab) => void;
}) {
  if (issues.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" role="alert">
      <p className="text-sm font-semibold text-destructive">{title}</p>
      <ul className="flex flex-col gap-2" role="list">
        {issues.map((issue, index) => (
          <li
            key={`${issue.tab}-${issue.field ?? "general"}-${index}`}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            <span>{issue.message}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onGoToTab(issue.tab)}
            >
              Go to section
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function EffectiveVisaSummary({
  config,
  errors,
}: {
  config: VisaConfiguration;
  errors: readonly string[];
}) {
  return (
    <Card className={CARD_CLASS}>
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          Current effective configuration
        </CardTitle>
        <CardDescription>
          Configuration currently used by orders. Saving changes on an active
          service does not alter this live configuration until you apply them.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <VisaConfigurationSummary
          config={config}
          pricingCompleteness={visaPricingCompletenessForConfiguration(config)}
          mode="effective"
        />
        {errors.length > 0 ? (
          <div
            className="flex flex-col gap-1 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            role="alert"
          >
            <p className="font-semibold">Effective configuration issues</p>
            <ul className="flex list-disc flex-col gap-1 ps-5" role="list">
              {errors.map((error, index) => (
                <li key={`${error}-${index}`}>{error}</li>
              ))}
            </ul>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function ReviewTab({
  service,
  general,
  processing,
  priceRows,
  requirements,
  pendingSections,
  requirementDraftDiffers,
  savingOrDirty,
  actionPending,
  actionError,
  actionMessage,
  onGoToTab,
  onApplyPending,
  onApplyRequirements,
  onActivate,
  onDeactivate,
  visaState = null,
  visaPendingStateReady = true,
}: {
  service: ServiceWorkspaceData;
  general: ServiceGeneralInput;
  processing: ServiceProcessingInput;
  priceRows: readonly PriceRuleFormRow[];
  requirements: readonly ServiceRequirementInput[];
  pendingSections: ServicePendingSections;
  requirementDraftDiffers: boolean;
  savingOrDirty: boolean;
  actionPending: boolean;
  actionError: string | null;
  actionMessage: string | null;
  onGoToTab: (tab: ServiceWorkspaceTab) => void;
  onApplyPending: () => void;
  onApplyRequirements: () => void;
  onActivate: () => void;
  onDeactivate: () => void;
  visaState?: VisaWorkspaceFormState | null;
  visaPendingStateReady?: boolean;
}) {
  const [confirmOpen, setConfirmOpen] = useState(false);

  const normalizedVisa = Boolean(
    service.serviceType === "visa" && service.visaConfig && visaState,
  );
  const visaValidation =
    normalizedVisa && visaState ? validateVisaWorkspaceForm(visaState) : null;
  const effectiveVisaConfig =
    normalizedVisa && service.visaConfig ? service.visaConfig.effective : null;
  const effectiveVisaValidation = effectiveVisaConfig
    ? validateVisaConfiguration(effectiveVisaConfig)
    : null;

  const issues: ServiceValidationIssue[] = [];
  let parsedRules: ReturnType<typeof parsePriceRuleRows> | null = null;

  const applied = service.appliedRequirementVersion;
  const hasAppliedRequirementVersion = Boolean(
    applied && applied.requirements.length > 0,
  );
  const normalizedRequirements = requirements as unknown as ServiceRequirement[];

  if (normalizedVisa && visaValidation) {
    if (general.titleEn.trim().length === 0) {
      issues.push({
        tab: "general",
        field: "titleEn",
        message: "Enter a service title.",
      });
    }
    for (const issue of visaValidation.issues) {
      issues.push({
        tab: issue.tab,
        field: issue.field,
        message: issue.message,
      });
    }
    if (!hasAppliedRequirementVersion) {
      issues.push({
        tab: "requirements",
        message: "Apply a requirement version before activating this service.",
      });
    }
    if (normalizedRequirements.length === 0) {
      issues.push({
        tab: "requirements",
        message: "Add at least one requirement.",
      });
    } else {
      const requirementValidation = validateRequirementDraft(
        normalizedRequirements,
      );
      for (const error of requirementValidation.errors) {
        issues.push({
          tab: "requirements",
          field: "requirements",
          message: error.message,
        });
      }
    }
    if (requirementDraftDiffers) {
      issues.push({
        tab: "requirements",
        field: "requirements",
        message: "Apply the requirement working copy before activating.",
      });
    }
  } else {
    parsedRules = parsePriceRuleRows(priceRows);
    if (!parsedRules.ok) {
      for (const message of parsedRules.errors) {
        issues.push({ tab: "pricing", field: "priceRules", message });
      }
    }
    const activationIssues = validateServiceForActivation({
      serviceType: service.serviceType,
      titleEn: general.titleEn,
      processing: {
        minDays: toNullableInteger(processing.processingTimeMinDays),
        maxDays: toNullableInteger(processing.processingTimeMaxDays),
        unit: processing.processingTimeUnit || null,
      },
      visaTravel: {
        visaValidityDays: toNullableInteger(processing.visaValidityDays),
        permittedStayDays: toNullableInteger(processing.permittedStayDays),
        entryType: processing.entryType || null,
      },
      priceRules: parsedRules.parsed,
      requirements: normalizedRequirements,
      hasAppliedRequirementVersion,
    });
    for (const issue of activationIssues) issues.push(issue);
    if (requirementDraftDiffers) {
      issues.push({
        tab: "requirements",
        field: "requirements",
        message: "Apply the requirement working copy before activating.",
      });
    }
  }

  const pendingLabels: string[] = [];
  if (pendingSections.general) pendingLabels.push("General");
  if (normalizedVisa) {
    if (pendingSections.processing) pendingLabels.push("Processing");
    if (pendingSections.entry) pendingLabels.push("Entry & Travel");
    if (pendingSections.combinations) pendingLabels.push("Combinations");
    if (pendingSections.pricing) pendingLabels.push("Pricing");
  } else {
    if (pendingSections.processing) pendingLabels.push("Processing & Travel");
    if (pendingSections.pricing) pendingLabels.push("Pricing");
  }
  if (pendingSections.requirements) pendingLabels.push("Requirements");

  const hasConfigOrPricingPending =
    pendingSections.general ||
    pendingSections.processing ||
    pendingSections.entry === true ||
    pendingSections.combinations === true ||
    pendingSections.pricing;

  const visaApplyBlocked = Boolean(
    normalizedVisa &&
      visaValidation &&
      (!visaValidation.ok || !visaPendingStateReady),
  );

  return (
    <div className="flex flex-col gap-4">
      {actionError ? (
        <Alert variant="destructive">
          <AlertTitle>Action failed</AlertTitle>
          <AlertDescription>{actionError}</AlertDescription>
        </Alert>
      ) : null}
      {actionMessage ? (
        <p
          role="status"
          className="rounded-xl border border-border/70 bg-card px-3 py-2.5 text-sm text-foreground"
        >
          {actionMessage}
        </p>
      ) : null}

      {normalizedVisa && effectiveVisaConfig ? (
        <EffectiveVisaSummary
          config={effectiveVisaConfig}
          errors={effectiveVisaValidation?.errors ?? []}
        />
      ) : null}

      {normalizedVisa && visaValidation ? (
        <Card className={CARD_CLASS}>
          <CardHeader className="gap-1">
            <CardTitle className="text-base font-semibold text-brand-navy">
              {service.isActive
                ? "Pending Visa configuration"
                : "Configuration summary"}
            </CardTitle>
            <CardDescription>
              {service.isActive
                ? "Candidate configuration that would become effective when applied. It must be complete and valid before Apply Changes is allowed."
                : "Summary of the Visa configuration being edited. Complete every section before activation."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <VisaConfigurationSummary
              config={visaValidation.configuration}
              pricingCompleteness={visaValidation.pricingCompleteness}
              mode="candidate"
            />
            {visaValidation.issues.length === 0 ? (
              <p className="text-sm font-medium text-brand-navy">
                Visa configuration is complete and valid.
              </p>
            ) : (
              <VisaValidationIssues
                title="Validation errors"
                issues={visaValidation.issues}
                onGoToTab={onGoToTab}
              />
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className={CARD_CLASS}>
          <CardHeader className="gap-1">
            <CardTitle className="text-base font-semibold text-brand-navy">
              Configuration summary
            </CardTitle>
            <CardDescription>
              Review each section before activating the service or applying
              changes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y divide-border/70">
              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    General
                  </dt>
                  <dd className="text-sm font-medium text-brand-navy">
                    {general.titleEn.trim() || "No title yet"}
                  </dd>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onGoToTab("general")}
                >
                  Edit
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Processing time
                  </dt>
                  <dd className="text-sm font-medium text-brand-navy">
                    {processing.processingTimeMinDays || "—"}–
                    {processing.processingTimeMaxDays || "—"}{" "}
                    {processing.processingTimeUnit === "business_days"
                      ? "business days"
                      : processing.processingTimeUnit === "calendar_days"
                        ? "calendar days"
                        : "unit not selected"}
                  </dd>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onGoToTab("processing")}
                >
                  Edit
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Pricing
                  </dt>
                  <dd className="text-sm font-medium text-brand-navy">
                    {priceRows.length} age band
                    {priceRows.length === 1 ? "" : "s"}
                  </dd>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onGoToTab("pricing")}
                >
                  Edit
                </Button>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="flex flex-col gap-0.5">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Requirements
                  </dt>
                  <dd className="text-sm font-medium text-brand-navy">
                    {requirements.length} requirement
                    {requirements.length === 1 ? "" : "s"} in the working copy
                    {applied
                      ? ` · Applied version v${applied.versionNumber} (${applied.requirements.length} requirement${
                          applied.requirements.length === 1 ? "" : "s"
                        })`
                      : " · No applied version yet"}
                  </dd>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => onGoToTab("requirements")}
                >
                  Edit
                </Button>
              </div>
            </dl>
          </CardContent>
        </Card>
      )}

      {service.isActive ? (
        <Card className={CARD_CLASS}>
          <CardHeader className="gap-1">
            <CardTitle className="text-base font-semibold text-brand-navy">
              Pending changes
            </CardTitle>
            <CardDescription>
              This service is active. Saved changes stay pending and never alter
              the configuration used by existing orders until you apply them.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {pendingLabels.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No pending changes. The active configuration is up to date.
              </p>
            ) : (
              <>
                <p className="text-sm text-foreground">
                  Pending sections:{" "}
                  <span className="font-medium text-brand-navy">
                    {pendingLabels.join(", ")}
                  </span>
                </p>
                <div className="flex flex-wrap gap-2">
                  {hasConfigOrPricingPending ? (
                    <Button
                      type="button"
                      onClick={onApplyPending}
                      disabled={
                        actionPending ||
                        savingOrDirty ||
                        visaApplyBlocked
                      }
                    >
                      {actionPending ? "Applying..." : "Apply pending changes"}
                    </Button>
                  ) : null}
                  {requirementDraftDiffers ? (
                    <Button
                      type="button"
                      variant={
                        hasConfigOrPricingPending ? "outline" : "default"
                      }
                      onClick={onApplyRequirements}
                      disabled={actionPending || savingOrDirty}
                    >
                      {actionPending
                        ? "Applying..."
                        : "Apply requirement changes"}
                    </Button>
                  ) : null}
                </div>
                {hasConfigOrPricingPending && normalizedVisa && visaApplyBlocked ? (
                  <p
                    className="text-xs font-medium text-destructive"
                    data-apply-blocked-reason="visa-invalid"
                  >
                    {!visaPendingStateReady
                      ? "Save the Visa configuration again so a valid pending state exists before applying changes."
                      : "Fix the Visa validation errors and complete pricing for every enabled combination before applying changes."}
                  </p>
                ) : null}
                {hasConfigOrPricingPending && requirementDraftDiffers ? (
                  <p className="text-xs text-muted-foreground">
                    Applying pending changes also applies the requirement
                    working copy as a new version.
                  </p>
                ) : null}
              </>
            )}
            {normalizedVisa && visaValidation && visaValidation.issues.length > 0 && pendingLabels.length === 0 ? (
              <VisaValidationIssues
                title="Unsaved configuration validation errors"
                issues={visaValidation.issues}
                onGoToTab={onGoToTab}
              />
            ) : null}
          </CardContent>
        </Card>
      ) : (
        <Card className={CARD_CLASS}>
          <CardHeader className="gap-1">
            <CardTitle className="text-base font-semibold text-brand-navy">
              Activation checklist
            </CardTitle>
            <CardDescription>
              A service can be activated only when its configuration is
              complete.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {issues.length === 0 ? (
              <p className="text-sm font-medium text-brand-navy">
                Configuration is complete and ready to activate.
              </p>
            ) : (
              <ul className="flex flex-col gap-2" role="list">
                {issues.map((issue, index) => (
                  <li
                    key={`${issue.tab}-${issue.field ?? "general"}-${index}`}
                    className={cn(
                      "flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive",
                    )}
                  >
                    <span>{issue.message}</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => onGoToTab(issue.tab)}
                    >
                      Go to section
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {requirementDraftDiffers ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={onApplyRequirements}
                  disabled={actionPending || savingOrDirty}
                >
                  {actionPending ? "Applying..." : "Apply requirement changes"}
                </Button>
                <p className="text-xs text-muted-foreground">
                  Applying creates a new requirement version. Existing orders
                  keep their current version.
                </p>
              </div>
            ) : null}
            <div>
              <Button
                type="button"
                onClick={onActivate}
                disabled={
                  issues.length > 0 ||
                  actionPending ||
                  savingOrDirty ||
                  hasConfigOrPricingPending ||
                  pendingSections.requirements
                }
              >
                {actionPending ? "Activating..." : "Activate Service"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {service.isActive ? (
        <Card className={CARD_CLASS}>
          <CardHeader className="gap-1">
            <CardTitle className="text-base font-semibold text-brand-navy">
              Service status
            </CardTitle>
            <CardDescription>
              Deactivating removes the service from sale without deleting it.
              Existing records and package references are kept.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              type="button"
              variant="outline"
              onClick={() => setConfirmOpen(true)}
              disabled={actionPending}
            >
              Deactivate Service
            </Button>

            <Dialog.Root open={confirmOpen} onOpenChange={setConfirmOpen}>
              <Dialog.Portal>
                <Dialog.Backdrop
                  data-slot="confirm-dialog-backdrop"
                  className="fixed inset-0 z-50 bg-brand-navy/40 transition-opacity duration-150 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none"
                />
                <Dialog.Popup
                  data-slot="confirm-dialog-popup"
                  className="fixed start-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border/70 bg-card p-5 text-card-foreground shadow-lg outline-none rtl:translate-x-1/2"
                >
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                      <Dialog.Title className="text-base font-semibold text-brand-navy">
                        Deactivate service?
                      </Dialog.Title>
                      <Dialog.Description className="text-sm text-muted-foreground">
                        {general.titleEn.trim() || service.effectiveConfig.titleEn}{" "}
                        will no longer be available for sale. Pending changes
                        will be discarded. You can reactivate it later.
                      </Dialog.Description>
                    </div>
                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={actionPending}
                        onClick={() => setConfirmOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        disabled={actionPending}
                        onClick={() => {
                          setConfirmOpen(false);
                          onDeactivate();
                        }}
                      >
                        {actionPending ? "Deactivating..." : "Deactivate service"}
                      </Button>
                    </div>
                  </div>
                </Dialog.Popup>
              </Dialog.Portal>
            </Dialog.Root>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
