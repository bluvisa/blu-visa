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
import { ENTRY_TYPES } from "@/lib/services/pricing-rules";
import {
  VISA_ENTRY_TYPE_LABELS,
  type VisaEntryOptionForm,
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

export function VisaEntryTravelTab({
  value,
  errors,
  onChange,
}: {
  value: readonly VisaEntryOptionForm[];
  errors: Record<string, string>;
  onChange: (next: VisaEntryOptionForm[]) => void;
}) {
  const summaryError = errors.summary ?? errors.options;
  const options = ENTRY_TYPES.map(
    (entryType) =>
      value.find((option) => option.entryType === entryType) ?? {
        entryType,
        isEnabled: false,
        validityDays: "",
        permittedStayDays: "",
      },
  );

  function updateOption(
    entryType: string,
    patch: Partial<VisaEntryOptionForm>,
  ) {
    onChange(
      options.map((option) =>
        option.entryType === entryType ? { ...option, ...patch } : option,
      ),
    );
  }

  return (
    <Card className={CARD_CLASS}>
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          Entry &amp; travel options
        </CardTitle>
        <CardDescription>
          Visa validity and permitted stay belong to each entry type, not to
          processing levels. Every enabled entry type needs both values as whole
          numbers greater than zero. Disabling an entry type also disables its
          valid combinations.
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
            const entryType = option.entryType;
            const label = VISA_ENTRY_TYPE_LABELS[entryType];
            const prefix = `visa-entry-${entryType}`;
            const validityError = errors[`${entryType}.validity`];
            const stayError = errors[`${entryType}.stay`];
            return (
              <fieldset
                key={entryType}
                data-visa-entry-type={entryType}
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
                      name={`${entryType}Enabled`}
                      type="checkbox"
                      className="size-4 rounded border-border accent-primary"
                      checked={option.isEnabled}
                      onChange={(event) =>
                        updateOption(entryType, {
                          isEnabled: event.target.checked,
                        })
                      }
                    />
                    Enable {label}
                  </label>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`${prefix}-validity`}>
                        Validity (days)
                      </Label>
                      <Input
                        id={`${prefix}-validity`}
                        name={`${entryType}ValidityDays`}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={option.validityDays}
                        onChange={(event) =>
                          updateOption(entryType, {
                            validityDays: event.target.value,
                          })
                        }
                        aria-required={option.isEnabled}
                        aria-invalid={Boolean(validityError)}
                        aria-describedby={
                          validityError ? `${prefix}-validity-error` : undefined
                        }
                      />
                      <FieldError
                        id={`${prefix}-validity-error`}
                        message={validityError}
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor={`${prefix}-stay`}>
                        Permitted stay (days)
                      </Label>
                      <Input
                        id={`${prefix}-stay`}
                        name={`${entryType}PermittedStayDays`}
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        value={option.permittedStayDays}
                        onChange={(event) =>
                          updateOption(entryType, {
                            permittedStayDays: event.target.value,
                          })
                        }
                        aria-required={option.isEnabled}
                        aria-invalid={Boolean(stayError)}
                        aria-describedby={
                          stayError ? `${prefix}-stay-error` : undefined
                        }
                      />
                      <FieldError
                        id={`${prefix}-stay-error`}
                        message={stayError}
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
