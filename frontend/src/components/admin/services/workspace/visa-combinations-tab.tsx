"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { ENTRY_TYPES } from "@/lib/services/pricing-rules";
import {
  VISA_PROCESSING_LEVEL_LABELS,
  VISA_PROCESSING_LEVELS,
  VISA_ENTRY_TYPE_LABELS,
  isVisaCombinationAvailable,
  type VisaCombinationForm,
  type VisaEntryOptionForm,
  type VisaProcessingOptionForm,
} from "@/lib/services/visa-workspace-form";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

export function VisaCombinationsTab({
  combinations,
  processingOptions,
  entryOptions,
  errors,
  onToggle,
}: {
  combinations: readonly VisaCombinationForm[];
  processingOptions: readonly VisaProcessingOptionForm[];
  entryOptions: readonly VisaEntryOptionForm[];
  errors: Record<string, string>;
  onToggle: (
    processingLevel: VisaCombinationForm["processingLevel"],
    entryType: VisaCombinationForm["entryType"],
    enabled: boolean,
  ) => void;
}) {
  const summaryError = errors.summary ?? errors.combinations;
  const enabledCount = combinations.filter(
    (combination) =>
      combination.isEnabled &&
      isVisaCombinationAvailable(
        processingOptions,
        entryOptions,
        combination.processingLevel,
        combination.entryType,
      ),
  ).length;

  return (
    <Card className={CARD_CLASS}>
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          Valid combinations
        </CardTitle>
        <CardDescription>
          Choose which combinations of processing level and entry type this Visa
          offers. A combination is available only when both its processing level
          and entry type are enabled. Disabling an option disables its
          combinations automatically, and every enabled combination needs
          complete age pricing.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {summaryError ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs font-medium text-destructive"
          >
            {summaryError}
          </p>
        ) : null}

        <p className="text-xs font-medium text-muted-foreground">
          {enabledCount} combination{enabledCount === 1 ? "" : "s"} enabled
        </p>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-sm">
            <caption className="sr-only">
              Processing level and entry type combinations
            </caption>
            <thead>
              <tr>
                <th
                  scope="col"
                  className="border-b border-border/70 px-3 py-2 text-start text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                >
                  Processing level
                </th>
                {ENTRY_TYPES.map((entryType) => {
                  const entryOption = entryOptions.find(
                    (option) => option.entryType === entryType,
                  );
                  const entryEnabled = Boolean(entryOption?.isEnabled);
                  return (
                    <th
                      key={entryType}
                      scope="col"
                      data-entry-available={entryEnabled ? "true" : "false"}
                      className="border-b border-border/70 px-3 py-2 text-start text-xs font-semibold uppercase tracking-wide text-muted-foreground"
                    >
                      <span className="flex flex-col gap-0.5">
                        <span>{VISA_ENTRY_TYPE_LABELS[entryType]}</span>
                        <span
                          className={
                            entryEnabled
                              ? "normal-case text-brand-navy"
                              : "normal-case text-destructive"
                          }
                        >
                          {entryEnabled ? "Entry enabled" : "Entry disabled"}
                        </span>
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {VISA_PROCESSING_LEVELS.map((processingLevel) => {
                const processingOption = processingOptions.find(
                  (option) => option.processingLevel === processingLevel,
                );
                const processingEnabled = Boolean(processingOption?.isEnabled);
                return (
                  <tr key={processingLevel}>
                    <th
                      scope="row"
                      data-processing-available={
                        processingEnabled ? "true" : "false"
                      }
                      className="border-b border-border/70 px-3 py-3 text-start align-top font-medium text-brand-navy"
                    >
                      <span className="flex flex-col gap-0.5">
                        <span>
                          {VISA_PROCESSING_LEVEL_LABELS[processingLevel]}
                        </span>
                        <span
                          className={
                            processingEnabled
                              ? "text-xs font-normal text-brand-navy"
                              : "text-xs font-normal text-destructive"
                          }
                        >
                          {processingEnabled
                            ? "Processing enabled"
                            : "Processing disabled"}
                        </span>
                      </span>
                    </th>
                    {ENTRY_TYPES.map((entryType) => {
                      const combination = combinations.find(
                        (candidate) =>
                          candidate.processingLevel === processingLevel &&
                          candidate.entryType === entryType,
                      );
                      const available = isVisaCombinationAvailable(
                        processingOptions,
                        entryOptions,
                        processingLevel,
                        entryType,
                      );
                      const checked = Boolean(
                        available && combination?.isEnabled,
                      );
                      const label = `${VISA_PROCESSING_LEVEL_LABELS[processingLevel]} + ${VISA_ENTRY_TYPE_LABELS[entryType]}`;
                      const status = checked
                        ? "Available — enabled"
                        : !processingEnabled
                          ? "Unavailable — processing disabled"
                          : !entryEnabled(entryType, entryOptions)
                            ? "Unavailable — entry disabled"
                            : "Available";
                      return (
                        <td
                          key={entryType}
                          data-combination-key={`${processingLevel}:${entryType}`}
                          data-available={available ? "true" : "false"}
                          data-enabled={checked ? "true" : "false"}
                          className="border-b border-border/70 px-3 py-3 align-top"
                        >
                          <label className="flex items-start gap-2 text-sm">
                            <input
                              type="checkbox"
                              className="mt-0.5 size-4 rounded border-border accent-primary"
                              checked={checked}
                              disabled={!available}
                              onChange={(event) =>
                                onToggle(
                                  processingLevel,
                                  entryType,
                                  event.target.checked,
                                )
                              }
                              aria-label={`${label} combination`}
                            />
                            <span
                              className={
                                checked
                                  ? "font-medium text-brand-navy"
                                  : available
                                    ? "text-muted-foreground"
                                    : "text-muted-foreground/70"
                              }
                            >
                              {status}
                            </span>
                          </label>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function entryEnabled(
  entryType: string,
  entryOptions: readonly VisaEntryOptionForm[],
): boolean {
  return Boolean(
    entryOptions.find((option) => option.entryType === entryType)?.isEnabled,
  );
}
