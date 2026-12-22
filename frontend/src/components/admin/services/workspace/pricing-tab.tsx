"use client";

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type { PriceRuleFormRow } from "@/lib/services/workspace-form";

import { AgePriceRuleEditor } from "./age-price-rule-editor";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

export function PricingTab({
  rows,
  errors,
  onChange,
}: {
  rows: readonly PriceRuleFormRow[];
  errors: Record<string, string>;
  onChange: (rows: PriceRuleFormRow[]) => void;
}) {
  return (
    <Card className={CARD_CLASS}>
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          Age-based pricing (USD)
        </CardTitle>
        <CardDescription>
          Each age band sets a government fee and a Blu Visa service fee. Rules
          must cover every age from 0 with no gaps or overlaps, using inclusive
          boundaries; the last rule has no maximum age. Age is calculated in
          completed years at order creation. Totals are calculated automatically
          and never stored.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {errors.rules ? (
          <p
            role="alert"
            className="rounded-xl border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs font-medium text-destructive"
          >
            {errors.rules}
          </p>
        ) : null}

        <AgePriceRuleEditor
          rows={rows}
          errors={errors}
          errorPrefix="rules"
          onChange={onChange}
        />
      </CardContent>
    </Card>
  );
}
