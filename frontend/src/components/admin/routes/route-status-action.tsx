"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { setRouteActiveAction } from "@/lib/services/actions";
import type { ServiceStatusState } from "@/lib/services/types";

const INITIAL_STATUS: ServiceStatusState = { status: "idle" };

export function RouteStatusAction({
  routeId,
  isActive,
}: {
  routeId: string;
  isActive: boolean;
}) {
  const router = useRouter();
  const [statusState, setStatusState] =
    useState<ServiceStatusState>(INITIAL_STATUS);
  const [pending, startTransition] = useTransition();

  function submitStatus(nextActive: boolean) {
    if (pending) return;
    const formData = new FormData();
    formData.set("routeId", routeId);
    formData.set("isActive", nextActive ? "true" : "false");
    setStatusState(INITIAL_STATUS);
    startTransition(async () => {
      const result = await setRouteActiveAction(INITIAL_STATUS, formData);
      setStatusState(result);
      if (result.status === "success") {
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col items-start gap-2 sm:items-end">
      {statusState.status === "error" ? (
        <Alert variant="destructive">
          <AlertTitle>Could not update route status</AlertTitle>
          <AlertDescription>{statusState.message}</AlertDescription>
        </Alert>
      ) : null}
      {statusState.status === "success" ? (
        <p role="status" className="text-xs text-muted-foreground">
          {statusState.message}
        </p>
      ) : null}
      {isActive ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => submitStatus(false)}
          disabled={pending}
        >
          {pending ? "Deactivating..." : "Deactivate Route"}
        </Button>
      ) : (
        <Button
          type="button"
          size="sm"
          onClick={() => submitStatus(true)}
          disabled={pending}
        >
          {pending ? "Activating..." : "Activate Route"}
        </Button>
      )}
    </div>
  );
}
