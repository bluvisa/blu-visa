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
  VISA_PROCESSING_DURATION_UNITS,
  VISA_PROCESSING_DURATION_UNIT_LABELS,
  VISA_PROCESSING_LEVEL_LABELS,
  VISA_PROCESSING_LEVELS,
  type VisaProcessingOptionForm,
} from "@/lib/services/visa-workspace-form";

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

export function VisaProcessingTab({
  value,
  errors,
  onChange,
}: {
  value: readonly VisaProcessingOptionForm[];
  errors: Record<string, string>;
  onChange: (next: VisaProcessingOptionForm[]) => void;
}) {
  const summaryError = errors.summary ?? errors.options;
  const options = VISA_PROCESSING_LEVELS.map(
    (processingLevel) =>
      value.find((option) => option.processingLevel === processingLevel) ?? {
        processingLevel,
        isEnabled: false,
        processingDuration: "",
        processingDurationUnit: "",
      },
  );

  function updateOption(
    processingLevel: string,
    patch: Partial<VisaProcessingOptionForm>,
  ) {
    onChange(
      options.map((option) =>
        option.processingLevel === processingLevel
          ? { ...option, ...patch }
          : option,
      ),
    );
  }

  return (
    <Card className={CARD_CLASS}>
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          Processing options
        </CardTitle>
        <CardDescription>
          Choose which processing levels this Visa offers. Every enabled level
          needs a processing duration as a whole number greater than zero and a
          duration unit. Disabling a processing level also disables its valid
          combinations.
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

        <div className="flex flex-col gap-3">
          {options.map((option) => {
            const level = option.processingLevel;
            const label = VISA_PROCESSING_LEVEL_LABELS[level];
            const prefix = `visa-processing-${level}`;
            const durationError = errors[`${level}.duration`];
            const unitError = errors[`${level}.unit`];
            return (
              <fieldset
                key={level}
                data-visa-processing-level={level}
                data-enabled={option.isEnabled ? "true" : "false"}
                className="rounded-xl border border-border/70 p-3"
              >
                <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {label}
                </legend>
                <div className="flex flex-col gap-3">
                  <label
                    htmlFor={`${prefix}-enabled`}
                    className="flex items-center gap-2 text-sm font-medium text-brand-navy"
                  >
                    <input
                      id={`${prefix}-enabled`}
                      name={`${level}Enabled`}
                      type="checkbox"
                      className="size-4 rounded border-border accent-primary"
                      checked={option.isEnabled}
                      onChange={(event) =>
                        updateOption(level, {
                          isEnabled: event.target.checked,
                        })
                      }
                    />
                    Enable {label}
                  </label>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`${prefix}-duration`}>
                        Processing duration
                      </Label>
                      <Input
                        id={`${prefix}-duration`}
                        name={`${level}Duration`}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={option.processingDuration}
                        onChange={(event) =>
                          updateOption(level, {
                            processingDuration: event.target.value,
                          })
                        }
                        aria-required={option.isEnabled}
                        aria-invalid={Boolean(durationError)}
                        aria-describedby={
                          durationError ? `${prefix}-duration-error` : undefined
                        }
                      />
                      <FieldError
                        id={`${prefix}-duration-error`}
                        message={durationError}
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`${prefix}-unit`}>Duration unit</Label>
                      <SelectNative
                        id={`${prefix}-unit`}
                        name={`${level}Unit`}
                        value={option.processingDurationUnit}
                        onChange={(event) =>
                          updateOption(level, {
                            processingDurationUnit: event.target.value,
                          })
                        }
                        aria-required={option.isEnabled}
                        aria-invalid={Boolean(unitError)}
                        aria-describedby={
                          unitError ? `${prefix}-unit-error` : undefined
                        }
                      >
                        <option value="">Select unit</option>
                        {VISA_PROCESSING_DURATION_UNITS.map((unit) => (
                          <option key={unit} value={unit}>
                            {VISA_PROCESSING_DURATION_UNIT_LABELS[unit]}
                          </option>
                        ))}
                      </SelectNative>
                      <FieldError
                        id={`${prefix}-unit-error`}
                        message={unitError}
                      />
                    </div>
                  </div>
                </div>
              </fieldset>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
