"use client";

import { useActionState, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog } from "@base-ui/react/dialog";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createRouteServiceAction,
  setServiceActiveAction,
} from "@/lib/services/actions";
import {
  ROUTE_SERVICE_STATE_LABELS,
  serviceRowState,
  type RouteServiceRow,
} from "@/lib/services/route-rules";
import {
  VISA_PRICING_LABEL,
  visaPricingSummaryText,
} from "@/lib/services/service-pricing-display";
import {
  formatServiceTimestamp,
  SERVICE_TYPE_LABELS,
  type ServiceType,
} from "@/lib/services/service-rules";
import type {
  RouteCreateState,
  ServiceStatusState,
} from "@/lib/services/types";
import { cn } from "@/lib/utils";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";
const INITIAL_CREATE: RouteCreateState = { status: "idle" };
const INITIAL_STATUS: ServiceStatusState = { status: "idle" };

type RouteServiceCardProps = {
  serviceType: ServiceType;
  routeId: string;
  routeIsActive: boolean;
  nationalityName: string;
  destinationCountryName: string;
  service: RouteServiceRow | null;
};

export function RouteServiceCard({
  serviceType,
  routeId,
  routeIsActive,
  nationalityName,
  destinationCountryName,
  service,
}: RouteServiceCardProps) {
  const router = useRouter();
  const label = SERVICE_TYPE_LABELS[serviceType];
  const state = serviceRowState(service);

  const [createState, createAction, createPending] = useActionState(
    createRouteServiceAction,
    INITIAL_CREATE,
  );
  const [statusState, setStatusState] = useState<ServiceStatusState>(INITIAL_STATUS);
  const [governmentFee, setGovernmentFee] = useState("");
  const [serviceFee, setServiceFee] = useState("");
  const [pending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  function submitStatus(nextActive: boolean) {
    if (pending || !service) return;
    const formData = new FormData();
    formData.set("serviceId", service.id);
    formData.set("isActive", nextActive ? "true" : "false");
    setStatusState(INITIAL_STATUS);
    startTransition(async () => {
      const result = await setServiceActiveAction(INITIAL_STATUS, formData);
      setStatusState(result);
      if (result.status === "success") {
        setConfirmOpen(false);
        router.refresh();
      }
    });
  }

  function handleDeactivate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    submitStatus(false);
  }

  const createErrors =
    createState.status === "error" ? (createState.fieldErrors ?? {}) : {};

  return (
    <Card
      className={CARD_CLASS}
      data-service-type={serviceType}
      data-route-service-state={state}
    >
      <CardHeader className="gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base font-semibold text-brand-navy">
            {label} Service
          </CardTitle>
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold",
              state === "active"
                ? "bg-primary/10 text-brand-navy"
                : state === "inactive"
                  ? "bg-muted text-muted-foreground"
                  : "border border-dashed border-border text-muted-foreground",
            )}
          >
            {ROUTE_SERVICE_STATE_LABELS[state]}
          </span>
        </div>
        <CardDescription>
          {state === "not_created"
            ? `No ${label} service exists for ${nationalityName} → ${destinationCountryName}.`
            : service?.titleEn}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {service ? (
          <>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div className="flex flex-col gap-0.5">
                <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Last Updated
                </dt>
                <dd className="text-xs text-muted-foreground tabular-nums">
                  <time dateTime={service.updatedAt}>
                    {formatServiceTimestamp(service.updatedAt)}
                  </time>
                </dd>
              </div>
              {service.serviceType === "visa" ? (
                <div className="flex flex-col gap-0.5">
                  <dt className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Pricing
                  </dt>
                  <dd
                    data-service-pricing="visa_per_combination"
                    className="flex flex-col gap-0.5"
                  >
                    <span className="font-medium text-brand-navy">
                      {VISA_PRICING_LABEL}
                    </span>
                    {service.pricing ? (
                      <span
                        data-visa-pricing-complete={
                          service.pricing.pricingComplete ? "true" : "false"
                        }
                        className="text-xs text-muted-foreground"
                      >
                        {visaPricingSummaryText(service.pricing)}
                      </span>
                    ) : null}
                  </dd>
                </div>
              ) : null}
            </dl>

            {statusState.status === "error" ? (
              <Alert variant="destructive">
                <AlertTitle>Could not update service status</AlertTitle>
                <AlertDescription>{statusState.message}</AlertDescription>
              </Alert>
            ) : null}
            {statusState.status === "success" ? (
              <p role="status" className="text-xs text-muted-foreground">
                {statusState.message}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`/services/${service.id}`}
                className={buttonVariants({ variant: "outline", size: "sm" })}
              >
                Edit Service
              </Link>
              {service.isActive ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setConfirmOpen(true)}
                  disabled={pending}
                >
                  Deactivate
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => submitStatus(true)}
                  disabled={pending}
                >
                  {pending ? "Activating..." : "Activate"}
                </Button>
              )}
            </div>

            <Dialog.Root open={confirmOpen} onOpenChange={setConfirmOpen}>
              <Dialog.Portal>
                <Dialog.Backdrop
                  data-slot="confirm-dialog-backdrop"
                  className="fixed inset-0 z-50 bg-brand-navy/40 transition-opacity duration-150 ease-out data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none"
                />
                <Dialog.Popup
                  data-slot="confirm-dialog-popup"
                  className="fixed start-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border/70 bg-card p-5 text-card-foreground shadow-lg outline-none rtl:translate-x-1/2"
                >
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-col gap-1.5">
                      <Dialog.Title className="text-base font-semibold text-brand-navy">
                        Deactivate service?
                      </Dialog.Title>
                      <Dialog.Description className="text-sm text-muted-foreground">
                        {service.titleEn} will no longer be available for sale.
                        It is not deleted: existing records and package
                        references are kept, and you can reactivate it later.
                      </Dialog.Description>
                    </div>
                    {statusState.status === "error" ? (
                      <Alert variant="destructive">
                        <AlertTitle>Could not deactivate service</AlertTitle>
                        <AlertDescription>{statusState.message}</AlertDescription>
                      </Alert>
                    ) : null}
                    <form
                      onSubmit={handleDeactivate}
                      className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"
                    >
                      <Button
                        type="button"
                        variant="outline"
                        disabled={pending}
                        onClick={() => setConfirmOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button type="submit" variant="destructive" disabled={pending}>
                        {pending ? "Deactivating..." : "Deactivate service"}
                      </Button>
                    </form>
                  </div>
                </Dialog.Popup>
              </Dialog.Portal>
            </Dialog.Root>
          </>
        ) : !routeIsActive ? (
          <p
            data-service-creation-blocked="inactive-route"
            className="rounded-xl border border-dashed border-border/70 bg-muted/30 px-3 py-2.5 text-xs leading-5 text-muted-foreground"
          >
            This route is inactive. Activate the route before adding a {label}{" "}
            service.
          </p>
        ) : (
          <form action={createAction} className="flex flex-col gap-3">
            <input type="hidden" name="routeId" value={routeId} />
            <input type="hidden" name="serviceType" value={serviceType} />
            <input type="hidden" name="titleEn" value="" />

            {createState.status === "error" ? (
              <Alert variant="destructive">
                <AlertTitle>Could not create service</AlertTitle>
                <AlertDescription>{createState.message}</AlertDescription>
              </Alert>
            ) : null}
            {Object.keys(createErrors).length > 0 ? (
              <ul className="list-disc space-y-1 ps-5 text-xs text-destructive">
                {Array.from(new Set(Object.values(createErrors))).map(
                  (message) => (
                    <li key={message}>{message}</li>
                  ),
                )}
              </ul>
            ) : null}

            {serviceType === "digital_arrival_card" ? (
              <>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${serviceType}-governmentFee`}>
                      Government Fee (USD)
                    </Label>
                    <Input
                      id={`${serviceType}-governmentFee`}
                      name="governmentFee"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="Optional"
                      value={governmentFee}
                      onChange={(event) =>
                        setGovernmentFee(event.target.value)
                      }
                      aria-invalid={Boolean(createErrors.governmentFee)}
                    />
                    {createErrors.governmentFee ? (
                      <p className="text-xs font-medium text-destructive">
                        {createErrors.governmentFee}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${serviceType}-serviceFee`}>
                      Blu Visa Service Fee (USD)
                    </Label>
                    <Input
                      id={`${serviceType}-serviceFee`}
                      name="serviceFee"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder="Optional"
                      value={serviceFee}
                      onChange={(event) => setServiceFee(event.target.value)}
                      aria-invalid={Boolean(createErrors.serviceFee)}
                    />
                    {createErrors.serviceFee ? (
                      <p className="text-xs font-medium text-destructive">
                        {createErrors.serviceFee}
                      </p>
                    ) : null}
                  </div>
                </div>
                <p className="text-xs leading-5 text-muted-foreground">
                  Both initial fees are optional and must be provided together.
                  You can also set pricing later in the service workspace.
                </p>
              </>
            ) : (
              <p className="rounded-xl border border-dashed border-border/70 bg-muted/30 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
                Visa pricing is configured per processing level and entry type
                in the service workspace. Initial flat fees are not collected
                here.
              </p>
            )}

            <p className="text-xs leading-5 text-muted-foreground">
              The service starts inactive and opens in the service workspace so
              you can complete its configuration before activating it.
            </p>
            <div>
              <Button type="submit" size="sm" disabled={createPending}>
                {createPending ? "Creating..." : `Add ${label} Service`}
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
