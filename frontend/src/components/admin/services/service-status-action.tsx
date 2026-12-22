"use client";

import { useState, useTransition, type FormEvent } from "react";
import { Dialog } from "@base-ui/react/dialog";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { setServiceActiveAction } from "@/lib/services/actions";
import type { ServiceStatusState } from "@/lib/services/types";

const INITIAL_STATE: ServiceStatusState = { status: "idle" };

type ServiceStatusActionProps = {
  serviceId: string;
  serviceName: string;
  isActive: boolean;
};

// Activate is a single click. Deactivate opens a confirmation dialog, because
// it removes the service from sale. Both forms ignore submissions while one is
// pending, so a repeated click cannot submit twice.
export function ServiceStatusAction({
  serviceId,
  serviceName,
  isActive,
}: ServiceStatusActionProps) {
  const [state, setState] = useState<ServiceStatusState>(INITIAL_STATE);
  const [pending, startTransition] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const formData = new FormData(event.currentTarget);
    setState(INITIAL_STATE);
    startTransition(async () => {
      const result = await setServiceActiveAction(INITIAL_STATE, formData);
      setState(result);
      if (result.status === "success") setConfirmOpen(false);
    });
  }

  const successMessage = state.status === "success" ? state.message : null;

  if (!isActive) {
    return (
      <div className="flex min-w-[5.5rem] flex-col gap-1">
        <form onSubmit={handleSubmit}>
          <input type="hidden" name="serviceId" value={serviceId} />
          <input type="hidden" name="isActive" value="true" />
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "Activating..." : "Activate"}
          </Button>
        </form>
        {successMessage ? (
          <p role="status" className="text-xs text-muted-foreground">
            {successMessage}
          </p>
        ) : null}
        {state.status === "error" ? (
          <p role="alert" className="text-xs text-destructive">
            {state.message}
          </p>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex min-w-[5.5rem] flex-col gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => setConfirmOpen(true)}
      >
        Deactivate
      </Button>
      {successMessage ? (
        <p role="status" className="text-xs text-muted-foreground">
          {successMessage}
        </p>
      ) : null}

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
                  {serviceName} will no longer be available for sale. It is not
                  deleted: existing records and package references are kept,
                  and you can reactivate it later.
                </Dialog.Description>
              </div>

              {state.status === "error" ? (
                <Alert variant="destructive">
                  <AlertTitle>Could not deactivate service</AlertTitle>
                  <AlertDescription>{state.message}</AlertDescription>
                </Alert>
              ) : null}

              <form
                onSubmit={handleSubmit}
                className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"
              >
                <input type="hidden" name="serviceId" value={serviceId} />
                <input type="hidden" name="isActive" value="false" />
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
    </div>
  );
}
