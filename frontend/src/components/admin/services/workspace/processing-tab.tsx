"use client";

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
  PROCESSING_TIME_UNITS,
  PROCESSING_TIME_UNIT_LABELS,
} from "@/lib/services/pricing-rules";
import type { ServiceProcessingInput } from "@/lib/services/types";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} className="text-xs font-medium text-destructive">
      {message}
    </p>
  );
}

// Digital Arrival Card processing configuration. Visa processing times,
// validity, stay, and entry type are configured on Visa services through the
// normalized processing options, entry options, and combinations tabs.
export function ProcessingTab({
  value,
  errors,
  onChange,
}: {
  value: ServiceProcessingInput;
  errors: Record<string, string>;
  onChange: (next: ServiceProcessingInput) => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <Card className={CARD_CLASS}>
        <CardHeader className="gap-1">
          <CardTitle className="text-base font-semibold text-brand-navy">
            Processing time
          </CardTitle>
          <CardDescription>
            Enter the minimum and maximum processing time and choose the unit.
            Minimum must be greater than zero and maximum must be greater than
            or equal to minimum.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="processing-min-days">Minimum processing time</Label>
              <Input
                id="processing-min-days"
                name="processingTimeMinDays"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={value.processingTimeMinDays}
                onChange={(event) =>
                  onChange({
                    ...value,
                    processingTimeMinDays: event.target.value,
                  })
                }
                aria-required="true"
                aria-invalid={Boolean(errors.processingTimeMinDays)}
                aria-describedby={
                  errors.processingTimeMinDays
                    ? "processing-min-days-error"
                    : undefined
                }
              />
              <FieldError
                id="processing-min-days-error"
                message={errors.processingTimeMinDays}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="processing-max-days">Maximum processing time</Label>
              <Input
                id="processing-max-days"
                name="processingTimeMaxDays"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={value.processingTimeMaxDays}
                onChange={(event) =>
                  onChange({
                    ...value,
                    processingTimeMaxDays: event.target.value,
                  })
                }
                aria-required="true"
                aria-invalid={Boolean(errors.processingTimeMaxDays)}
                aria-describedby={
                  errors.processingTimeMaxDays
                    ? "processing-max-days-error"
                    : undefined
                }
              />
              <FieldError
                id="processing-max-days-error"
                message={errors.processingTimeMaxDays}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="processing-unit">Unit</Label>
              <SelectNative
                id="processing-unit"
                name="processingTimeUnit"
                value={value.processingTimeUnit}
                onChange={(event) =>
                  onChange({
                    ...value,
                    processingTimeUnit: event.target.value,
                  })
                }
                aria-required="true"
                aria-invalid={Boolean(errors.processingTimeUnit)}
                aria-describedby={
                  errors.processingTimeUnit
                    ? "processing-unit-error"
                    : undefined
                }
              >
                <option value="">Select unit</option>
                {PROCESSING_TIME_UNITS.map((unit) => (
                  <option key={unit} value={unit}>
                    {PROCESSING_TIME_UNIT_LABELS[unit]}
                  </option>
                ))}
              </SelectNative>
              <FieldError
                id="processing-unit-error"
                message={errors.processingTimeUnit}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <p className="rounded-xl border border-dashed border-border/70 bg-muted/30 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
        Visa validity, permitted stay, and entry type do not apply to Digital
        Arrival Card services and are not shown for this service.
      </p>
    </div>
  );
}
