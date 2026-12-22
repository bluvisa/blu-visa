"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { EntryType } from "@/lib/services/pricing-rules";
import { combinationKey } from "@/lib/services/visa-config-rules";
import {
  VISA_ENTRY_TYPE_LABELS,
  VISA_PROCESSING_LEVEL_LABELS,
  enabledVisaPriceRuleSets,
  type VisaProcessingLevel,
  type VisaWorkspaceFormState,
} from "@/lib/services/visa-workspace-form";
import type { PriceRuleFormRow } from "@/lib/services/workspace-form";

import { AgePriceRuleEditor } from "./age-price-rule-editor";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

export function VisaPricingTab({
  form,
  errors,
  onChange,
}: {
  form: VisaWorkspaceFormState;
  errors: Record<string, string>;
  onChange: (
    processingLevel: VisaProcessingLevel,
    entryType: EntryType,
    rows: PriceRuleFormRow[],
  ) => void;
}) {
  const enabledSets = enabledVisaPriceRuleSets(form);

  return (
    <div className="flex flex-col gap-4">
      <Card className={CARD_CLASS}>
        <CardHeader className="gap-1">
          <CardTitle className="text-base font-semibold text-brand-navy">
            Age-based pricing per combination (USD)
          </CardTitle>
          <CardDescription>
            Configured per combination: each enabled processing and entry
            combination has its own age bands.
            All fees are in USD. Bands must cover every age from 0 with no gaps
            or overlaps using inclusive boundaries, and the final band must have
            no maximum age. Age is calculated in completed years at order
            creation. Totals are calculated automatically and never stored.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {enabledSets.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/70 bg-muted/30 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
              No combinations are enabled yet. Enable processing options, entry
              types, and valid combinations before configuring age pricing.
            </p>
          ) : (
            <p className="text-xs font-medium text-muted-foreground">
              {enabledSets.length} enabled combination
              {enabledSets.length === 1 ? "" : "s"} need complete age pricing in
              USD.
            </p>
          )}
        </CardContent>
      </Card>

      {enabledSets.map((set) => {
        const key = combinationKey(set.processingLevel, set.entryType);
        const label = `${VISA_PROCESSING_LEVEL_LABELS[set.processingLevel]} + ${VISA_ENTRY_TYPE_LABELS[set.entryType]}`;
        const summaryError = errors[`${key}.rules`];
        return (
          <Card
            key={key}
            className={CARD_CLASS}
            data-visa-pricing-combination={key}
          >
            <CardHeader className="gap-1">
              <CardTitle className="text-base font-semibold text-brand-navy">
                {label}
              </CardTitle>
              <CardDescription>
                Age-based government fee and Blu Visa service fee in USD for this
                combination.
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
              <AgePriceRuleEditor
                rows={set.rows}
                errors={errors}
                errorPrefix={`${key}.rules`}
                onChange={(rows) =>
                  onChange(set.processingLevel, set.entryType, rows)
                }
              />
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
