"use client";

import { useActionState, useState } from "react";
import Link from "next/link";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { SelectNative } from "@/components/ui/select-native";
import { createRouteAction } from "@/lib/services/actions";
import type { RouteCreateState, ServiceOption } from "@/lib/services/types";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

const INITIAL_STATE: RouteCreateState = { status: "idle" };

function FieldError({
  id,
  message,
}: {
  id: string;
  message: string | undefined;
}) {
  if (!message) return null;
  return (
    <p id={id} className="text-xs font-medium text-destructive">
      {message}
    </p>
  );
}

export function NewRouteForm({
  nationalities,
  countries,
}: {
  nationalities: readonly ServiceOption[];
  countries: readonly ServiceOption[];
}) {
  const [state, formAction, pending] = useActionState(
    createRouteAction,
    INITIAL_STATE,
  );
  const [nationalityId, setNationalityId] = useState("");
  const [destinationCountryId, setDestinationCountryId] = useState("");

  const fieldErrors = state.status === "error" ? (state.fieldErrors ?? {}) : {};

  return (
    <form action={formAction} noValidate className="flex flex-col gap-6">
      {state.status === "error" ? (
        <Alert variant="destructive">
          <AlertTitle>Could not create route</AlertTitle>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      ) : null}

      <Card className={CARD_CLASS}>
        <CardHeader className="gap-1">
          <CardTitle className="text-base font-semibold text-brand-navy">
            Route identity
          </CardTitle>
          <CardDescription>
            A route is defined by the applicant nationality and destination
            country. Add Visa and Digital Arrival Card services inside the route
            after it is created.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="nationalityId">Applicant Nationality</Label>
              <SelectNative
                id="nationalityId"
                name="nationalityId"
                value={nationalityId}
                onChange={(event) => setNationalityId(event.target.value)}
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.nationalityId)}
                aria-describedby={
                  fieldErrors.nationalityId ? "nationalityId-error" : undefined
                }
              >
                <option value="">Select nationality</option>
                {nationalities.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </SelectNative>
              <FieldError
                id="nationalityId-error"
                message={fieldErrors.nationalityId}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="destinationCountryId">Destination Country</Label>
              <SelectNative
                id="destinationCountryId"
                name="destinationCountryId"
                value={destinationCountryId}
                onChange={(event) =>
                  setDestinationCountryId(event.target.value)
                }
                aria-required="true"
                aria-invalid={Boolean(fieldErrors.destinationCountryId)}
                aria-describedby={
                  fieldErrors.destinationCountryId
                    ? "destinationCountryId-error"
                    : undefined
                }
              >
                <option value="">Select destination country</option>
                {countries.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </SelectNative>
              <FieldError
                id="destinationCountryId-error"
                message={fieldErrors.destinationCountryId}
              />
            </div>
          </div>
          <p className="mt-4 rounded-xl border border-dashed border-border/70 bg-muted/30 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
            Each nationality and destination pair can have only one route. After
            creation you will open the route workspace to add its Visa and
            Digital Arrival Card services.
          </p>
        </CardContent>
      </Card>

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Link
          href="/routes"
          className={buttonVariants({ variant: "outline", size: "lg" })}
        >
          Cancel
        </Link>
        <Button type="submit" size="lg" disabled={pending}>
          {pending ? "Creating..." : "Create Route"}
        </Button>
      </div>
    </form>
  );
}
