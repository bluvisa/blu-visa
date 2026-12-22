import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

const CARD_CLASS =
  "rounded-2xl border border-border/70 bg-card shadow-sm ring-0";

type ServiceUnavailableStateProps = {
  title?: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
};

// Shared unavailable state for the Services form pages, so a failed
// reference-data query never renders an empty or misleading form.
export function ServiceUnavailableState({
  title = "Services are unavailable",
  description = "The services data could not be loaded right now. Please try again later.",
  backHref = "/services",
  backLabel = "Back to Services",
}: ServiceUnavailableStateProps) {
  return (
    <Card className={CARD_CLASS}>
      <CardHeader className="gap-1">
        <CardTitle className="text-base font-semibold text-brand-navy">
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <Link
          href={backHref}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <ArrowLeft aria-hidden="true" />
          {backLabel}
        </Link>
      </CardContent>
    </Card>
  );
}
