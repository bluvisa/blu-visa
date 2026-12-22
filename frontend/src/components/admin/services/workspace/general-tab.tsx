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
import type { ServiceGeneralInput } from "@/lib/services/types";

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

const TEXTAREA_CLASS =
  "min-h-24 w-full rounded-lg border border-input bg-transparent px-2.5 py-2 text-base outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-sm dark:bg-input/30";

export function GeneralTab({
  value,
  errors,
  onChange,
}: {
  value: ServiceGeneralInput;
  errors: Record<string, string>;
  onChange: (next: ServiceGeneralInput) => void;
}) {
  return (
    <Card className={CARD_CLASS}>
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          General information
        </CardTitle>
        <CardDescription>
          The English title is required. Arabic title and descriptions are
          optional.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="service-title-en">
              Title (English)
              <span aria-hidden="true" className="text-destructive">
                *
              </span>
            </Label>
            <Input
              id="service-title-en"
              name="titleEn"
              type="text"
              autoComplete="off"
              maxLength={200}
              value={value.titleEn}
              onChange={(event) =>
                onChange({ ...value, titleEn: event.target.value })
              }
              aria-required="true"
              aria-invalid={Boolean(errors.titleEn)}
              aria-describedby={
                errors.titleEn ? "service-title-en-error" : undefined
              }
            />
            <FieldError id="service-title-en-error" message={errors.titleEn} />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="service-title-ar">Title (Arabic)</Label>
            <Input
              id="service-title-ar"
              name="titleAr"
              type="text"
              autoComplete="off"
              maxLength={200}
              dir="rtl"
              lang="ar"
              value={value.titleAr}
              onChange={(event) =>
                onChange({ ...value, titleAr: event.target.value })
              }
              aria-invalid={Boolean(errors.titleAr)}
              aria-describedby={
                errors.titleAr ? "service-title-ar-error" : undefined
              }
            />
            <FieldError id="service-title-ar-error" message={errors.titleAr} />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="service-description-en">
              Description (English)
            </Label>
            <textarea
              id="service-description-en"
              name="descriptionEn"
              maxLength={5000}
              value={value.descriptionEn}
              onChange={(event) =>
                onChange({ ...value, descriptionEn: event.target.value })
              }
              aria-invalid={Boolean(errors.descriptionEn)}
              aria-describedby={
                errors.descriptionEn
                  ? "service-description-en-error"
                  : undefined
              }
              className={TEXTAREA_CLASS}
            />
            <FieldError
              id="service-description-en-error"
              message={errors.descriptionEn}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="service-description-ar">
              Description (Arabic)
            </Label>
            <textarea
              id="service-description-ar"
              name="descriptionAr"
              maxLength={5000}
              dir="rtl"
              lang="ar"
              value={value.descriptionAr}
              onChange={(event) =>
                onChange({ ...value, descriptionAr: event.target.value })
              }
              aria-invalid={Boolean(errors.descriptionAr)}
              aria-describedby={
                errors.descriptionAr
                  ? "service-description-ar-error"
                  : undefined
              }
              className={TEXTAREA_CLASS}
            />
            <FieldError
              id="service-description-ar-error"
              message={errors.descriptionAr}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
