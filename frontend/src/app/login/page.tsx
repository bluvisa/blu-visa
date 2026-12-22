import { Suspense } from "react";
import { Info } from "lucide-react";

import { BrandMark } from "@/components/brand/brand-mark";
import { LoginForm } from "@/components/auth/login-form";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata = {
  title: "Admin Sign In | Blu Visa",
};

type LoginPageProps = {
  searchParams: Promise<{ reason?: string | string[] }>;
};

async function SessionNotice({ searchParams }: LoginPageProps) {
  const { reason } = await searchParams;
  if (reason !== "timeout") return null;

  return (
    <Alert
      role="status"
      className="border-primary/20 bg-primary/5 text-foreground"
    >
      <Info aria-hidden="true" className="text-primary" />
      <AlertDescription className="text-foreground">
        Your session ended after 30 minutes of inactivity. Sign in again to
        continue.
      </AlertDescription>
    </Alert>
  );
}

export default function LoginPage({ searchParams }: LoginPageProps) {
  return (
    <main className="flex min-h-dvh flex-1 flex-col bg-muted/40">
      <div className="flex flex-1 items-center justify-center px-4 py-12 sm:px-6">
        <div className="flex w-full max-w-md flex-col items-center gap-8">
          <BrandMark />

          <Card className="w-full rounded-2xl border border-border/70 bg-card p-2 shadow-sm ring-0 sm:p-4">
            <CardHeader className="gap-1.5 px-4 pt-4 sm:px-4">
              <CardTitle className="text-xl font-bold tracking-tight text-brand-navy">
                Sign in to your account
              </CardTitle>
              <CardDescription className="text-sm text-muted-foreground">
                Use the email and password issued by your Super Admin.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-5 px-4 pb-4 sm:px-4">
              <Suspense fallback={null}>
                <SessionNotice searchParams={searchParams} />
              </Suspense>
              <LoginForm />
            </CardContent>
          </Card>

          <p className="max-w-sm text-center text-xs leading-relaxed text-muted-foreground">
            Authorized Blu Visa staff only. Account activity is recorded. For
            security, your session ends after 30 minutes of inactivity.
          </p>
        </div>
      </div>
    </main>
  );
}
