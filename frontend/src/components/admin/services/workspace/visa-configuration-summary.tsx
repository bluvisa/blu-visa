"use client";

import {
  VISA_ENTRY_TYPE_LABELS,
  VISA_PROCESSING_DURATION_UNIT_LABELS,
  VISA_PROCESSING_LEVEL_LABELS,
  type VisaPricingCompleteness,
} from "@/lib/services/visa-workspace-form";
import type { VisaConfiguration } from "@/lib/services/types";
import { cn } from "@/lib/utils";

function formatDuration(option: VisaConfiguration["processingOptions"][number]) {
  if (
    option.processingDuration === null ||
    option.processingDuration === undefined ||
    !option.processingDurationUnit
  ) {
    return "not configured";
  }
  const unit =
    VISA_PROCESSING_DURATION_UNIT_LABELS[option.processingDurationUnit] ??
    option.processingDurationUnit;
  return `${option.processingDuration} ${unit}`;
}

export function VisaConfigurationSummary({
  config,
  pricingCompleteness,
  mode,
}: {
  config: VisaConfiguration;
  pricingCompleteness: readonly VisaPricingCompleteness[];
  mode: "effective" | "candidate";
}) {
  const enabledProcessing = config.processingOptions.filter(
    (option) => option.isEnabled,
  );
  const enabledEntry = config.entryOptions.filter((option) => option.isEnabled);
  const enabledCombinations = config.combinations.filter(
    (combination) => combination.isEnabled,
  );

  return (
    <dl
      data-visa-summary={mode}
      className="divide-y divide-border/70 text-sm"
    >
      <div className="grid gap-1 py-2.5 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.6fr)]">
        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Enabled processing options
        </dt>
        <dd className="text-foreground">
          {enabledProcessing.length === 0 ? (
            <span className="text-muted-foreground">None enabled</span>
          ) : (
            <ul className="flex flex-col gap-1" role="list">
              {enabledProcessing.map((option) => (
                <li
                  key={option.processingLevel}
                  data-enabled-processing={option.processingLevel}
                >
                  <span className="font-medium text-brand-navy">
                    {VISA_PROCESSING_LEVEL_LABELS[option.processingLevel] ??
                      option.processingLevel}
                  </span>{" "}
                  · {formatDuration(option)}
                </li>
              ))}
            </ul>
          )}
        </dd>
      </div>

      <div className="grid gap-1 py-2.5 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.6fr)]">
        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Enabled entry options
        </dt>
        <dd className="text-foreground">
          {enabledEntry.length === 0 ? (
            <span className="text-muted-foreground">None enabled</span>
          ) : (
            <ul className="flex flex-col gap-1" role="list">
              {enabledEntry.map((option) => (
                <li
                  key={option.entryType}
                  data-enabled-entry={option.entryType}
                >
                  <span className="font-medium text-brand-navy">
                    {VISA_ENTRY_TYPE_LABELS[option.entryType] ??
                      option.entryType}
                  </span>{" "}
                  · Validity {option.validityDays ?? "—"} days · Permitted stay{" "}
                  {option.permittedStayDays ?? "—"} days
                </li>
              ))}
            </ul>
          )}
        </dd>
      </div>

      <div className="grid gap-1 py-2.5 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.6fr)]">
        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Enabled combinations
        </dt>
        <dd className="text-foreground">
          {enabledCombinations.length === 0 ? (
            <span className="text-muted-foreground">None enabled</span>
          ) : (
            <ul className="flex flex-wrap gap-2" role="list">
              {enabledCombinations.map((combination) => (
                <li
                  key={`${combination.processingLevel}:${combination.entryType}`}
                  data-enabled-combination={`${combination.processingLevel}:${combination.entryType}`}
                  className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-brand-navy"
                >
                  {VISA_PROCESSING_LEVEL_LABELS[combination.processingLevel] ??
                    combination.processingLevel}{" "}
                  +{" "}
                  {VISA_ENTRY_TYPE_LABELS[combination.entryType] ??
                    combination.entryType}
                </li>
              ))}
            </ul>
          )}
        </dd>
      </div>

      <div className="grid gap-1 py-2.5 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.6fr)]">
        <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Pricing — Configured per combination (USD)
        </dt>
        <dd className="text-foreground">
          {pricingCompleteness.length === 0 ? (
            <span className="text-muted-foreground">
              No enabled combinations to price
            </span>
          ) : (
            <ul className="flex flex-col gap-1.5" role="list">
              {pricingCompleteness.map((entry) => (
                <li
                  key={entry.key}
                  data-pricing-completeness={entry.key}
                  data-complete={entry.complete ? "true" : "false"}
                  className="flex flex-wrap items-baseline gap-2"
                >
                  <span className="font-medium text-brand-navy">
                    {VISA_PROCESSING_LEVEL_LABELS[entry.processingLevel] ??
                      entry.processingLevel}{" "}
                    +{" "}
                    {VISA_ENTRY_TYPE_LABELS[entry.entryType] ??
                      entry.entryType}
                  </span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-xs font-semibold",
                      entry.complete
                        ? "bg-primary/10 text-brand-navy"
                        : "bg-destructive/10 text-destructive",
                    )}
                  >
                    {entry.complete
                      ? `Complete — ${entry.ruleCount} age band${
                          entry.ruleCount === 1 ? "" : "s"
                        }`
                      : "Incomplete"}
                  </span>
                  {!entry.complete && entry.errors.length > 0 ? (
                    <span className="text-xs text-destructive">
                      {entry.errors[0]}
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </dd>
      </div>
    </dl>
  );
}
