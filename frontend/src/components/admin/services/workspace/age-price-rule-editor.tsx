"use client";

import { Plus, Trash2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatUsdCents, parseUsdToCents } from "@/lib/services/service-rules";
import {
  nextPriceRowId,
  type PriceRuleFormRow,
} from "@/lib/services/workspace-form";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-xs font-medium text-destructive">
      {message}
    </p>
  );
}

function rowTotalCents(row: PriceRuleFormRow): number | null {
  const government = parseUsdToCents(row.governmentFee);
  const service = parseUsdToCents(row.serviceFee);
  if (!government.ok || !service.ok) return null;
  return government.cents + service.cents;
}

export function AgePriceRuleEditor({
  rows,
  errors,
  errorPrefix = "rules",
  onChange,
  addLabel = "Add age band",
}: {
  rows: readonly PriceRuleFormRow[];
  errors: Record<string, string>;
  errorPrefix?: string;
  onChange: (rows: PriceRuleFormRow[]) => void;
  addLabel?: string;
}) {
  function updateRow(rowId: string, patch: Partial<PriceRuleFormRow>) {
    onChange(
      rows.map((row) => (row.rowId === rowId ? { ...row, ...patch } : row)),
    );
  }

  function addRow() {
    const sorted = [...rows].sort(
      (a, b) => Number(a.minAge || 0) - Number(b.minAge || 0),
    );
    const last = sorted[sorted.length - 1];
    let nextMin = "0";
    if (last) {
      const lastMax = Number(last.maxAge);
      if (last.maxAge.trim() !== "" && Number.isInteger(lastMax)) {
        nextMin = String(lastMax + 1);
      }
    }
    onChange([
      ...rows,
      {
        rowId: nextPriceRowId(),
        minAge: nextMin,
        maxAge: "",
        governmentFee: "",
        serviceFee: "",
      },
    ]);
  }

  function removeRow(rowId: string) {
    onChange(rows.filter((row) => row.rowId !== rowId));
  }

  const errorKey = (suffix: string) => `${errorPrefix}.${suffix}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3">
        {rows.map((row, index) => {
          const total = rowTotalCents(row);
          const prefix = `rule-${row.rowId}`;
          const minError = errors[errorKey(`${index}.minAge`)];
          const maxError = errors[errorKey(`${index}.maxAge`)];
          const governmentError = errors[errorKey(`${index}.governmentFee`)];
          const serviceError = errors[errorKey(`${index}.serviceFee`)];
          return (
            <fieldset
              key={row.rowId}
              className="rounded-xl border border-border/70 p-3"
              data-price-rule-index={index}
            >
              <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Age band {index + 1}
              </legend>
              <div className="grid gap-3 md:grid-cols-[minmax(0,0.7fr)_minmax(0,0.7fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,0.9fr)_auto] md:items-start">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${prefix}-min`}>Minimum age</Label>
                  <Input
                    id={`${prefix}-min`}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    value={row.minAge}
                    onChange={(event) =>
                      updateRow(row.rowId, { minAge: event.target.value })
                    }
                    aria-invalid={Boolean(minError)}
                    aria-describedby={
                      minError ? `${prefix}-min-error` : undefined
                    }
                  />
                  <FieldError id={`${prefix}-min-error`} message={minError} />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${prefix}-max`}>Maximum age</Label>
                  <Input
                    id={`${prefix}-max`}
                    type="text"
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="No maximum"
                    value={row.maxAge}
                    onChange={(event) =>
                      updateRow(row.rowId, { maxAge: event.target.value })
                    }
                    aria-invalid={Boolean(maxError)}
                    aria-describedby={
                      maxError ? `${prefix}-max-error` : undefined
                    }
                  />
                  <FieldError id={`${prefix}-max-error`} message={maxError} />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${prefix}-government`}>
                    Government Fee (USD)
                  </Label>
                  <Input
                    id={`${prefix}-government`}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0.00"
                    value={row.governmentFee}
                    onChange={(event) =>
                      updateRow(row.rowId, {
                        governmentFee: event.target.value,
                      })
                    }
                    aria-invalid={Boolean(governmentError)}
                    aria-describedby={
                      governmentError ? `${prefix}-government-error` : undefined
                    }
                  />
                  <FieldError
                    id={`${prefix}-government-error`}
                    message={governmentError}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <Label htmlFor={`${prefix}-service`}>
                    Blu Visa Service Fee (USD)
                  </Label>
                  <Input
                    id={`${prefix}-service`}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="0.00"
                    value={row.serviceFee}
                    onChange={(event) =>
                      updateRow(row.rowId, { serviceFee: event.target.value })
                    }
                    aria-invalid={Boolean(serviceError)}
                    aria-describedby={
                      serviceError ? `${prefix}-service-error` : undefined
                    }
                  />
                  <FieldError
                    id={`${prefix}-service-error`}
                    message={serviceError}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium leading-none">
                    Total (calculated)
                  </span>
                  <output
                    aria-label={`Total price for age band ${index + 1}`}
                    className="flex h-8 items-center rounded-lg border border-dashed border-border bg-muted/40 px-2.5 text-sm font-semibold tabular-nums text-brand-navy"
                  >
                    {total === null ? "—" : formatUsdCents(total)}
                  </output>
                </div>

                <div className="flex flex-col gap-1.5">
                  <span className="hidden text-sm md:block" aria-hidden="true">
                    &nbsp;
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={() => removeRow(row.rowId)}
                    disabled={rows.length <= 1}
                    aria-label={`Remove age band ${index + 1}`}
                    title={
                      rows.length <= 1
                        ? "At least one age band is required"
                        : "Remove age band"
                    }
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </fieldset>
          );
        })}
      </div>

      <div>
        <Button type="button" variant="outline" size="sm" onClick={addRow}>
          <Plus aria-hidden="true" />
          {addLabel}
        </Button>
      </div>
    </div>
  );
}
