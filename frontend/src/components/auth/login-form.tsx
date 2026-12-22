"use client";

import Link from "next/link";
import { useId, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Info, LoaderCircle, TriangleAlert } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { loginSchema } from "@/lib/auth/login-schema";
import { signIn, type SignInResult } from "@/lib/auth/sign-in";

type FieldName = "email" | "password";
type FieldErrors = Partial<Record<FieldName, string>>;

const FORM_MESSAGES: Record<
  Exclude<SignInResult["status"], "success">,
  { variant: "error" | "notice"; text: string }
> = {
  // One generic message for every refusal, so the form never reveals whether
  // an account exists, is disabled, or is locked.
  rejected: {
    variant: "error",
    text: "We couldn't sign you in. Check your email and password, or try again later.",
  },
  error: {
    variant: "error",
    text: "Something went wrong. Please try again.",
  },
  unavailable: {
    variant: "error",
    text: "Sign-in is temporarily unavailable. Please try again later.",
  },
};

export function LoginForm() {
  const emailId = useId();
  const passwordId = useId();
  const emailErrorId = `${emailId}-error`;
  const passwordErrorId = `${passwordId}-error`;

  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formMessage, setFormMessage] = useState<
    (typeof FORM_MESSAGES)[keyof typeof FORM_MESSAGES] | null
  >(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const router = useRouter();

  function clearFieldError(field: FieldName) {
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting) return;

    setFormMessage(null);

    const parsed = loginSchema.safeParse({ email, password });
    if (!parsed.success) {
      const errors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if ((field === "email" || field === "password") && !errors[field]) {
          errors[field] = issue.message;
        }
      }
      setFieldErrors(errors);
      if (errors.email) {
        emailRef.current?.focus();
      } else if (errors.password) {
        passwordRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);
    const result = await signIn(parsed.data);

    if (result.status === "success") {
      // Keep the button in its loading state while the Dashboard loads.
      setFormMessage({ variant: "notice", text: "Signed in. Opening dashboard…" });
      router.replace("/dashboard");
      return;
    }

    setIsSubmitting(false);
    setFormMessage(FORM_MESSAGES[result.status]);
    if (result.status === "rejected") {
      setPassword("");
      passwordRef.current?.focus();
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
      {formMessage ? (
        <Alert
          variant={formMessage.variant === "error" ? "destructive" : "default"}
          role={formMessage.variant === "error" ? "alert" : "status"}
          className={
            formMessage.variant === "notice"
              ? "border-primary/20 bg-primary/5 text-foreground"
              : undefined
          }
        >
          {formMessage.variant === "error" ? (
            <TriangleAlert aria-hidden="true" />
          ) : (
            <Info aria-hidden="true" className="text-primary" />
          )}
          <AlertDescription className="text-foreground">
            {formMessage.text}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-col gap-2">
        <Label htmlFor={emailId}>Email address</Label>
        <Input
          ref={emailRef}
          id={emailId}
          name="email"
          type="email"
          autoComplete="username"
          inputMode="email"
          spellCheck={false}
          placeholder="name@company.com"
          value={email}
          disabled={isSubmitting}
          aria-invalid={fieldErrors.email ? true : undefined}
          aria-describedby={fieldErrors.email ? emailErrorId : undefined}
          onChange={(event) => {
            setEmail(event.target.value);
            clearFieldError("email");
          }}
          className="h-10 px-3 text-sm"
        />
        {fieldErrors.email ? (
          <p id={emailErrorId} className="text-sm text-destructive">
            {fieldErrors.email}
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor={passwordId}>Password</Label>
          <Link
            href="/forgot-password"
            className="text-sm font-medium text-primary underline-offset-4 hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <div className="relative">
          <Input
            ref={passwordRef}
            id={passwordId}
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            value={password}
            disabled={isSubmitting}
            aria-invalid={fieldErrors.password ? true : undefined}
            aria-describedby={
              fieldErrors.password ? passwordErrorId : undefined
            }
            onChange={(event) => {
              setPassword(event.target.value);
              clearFieldError("password");
            }}
            className="h-10 px-3 pe-11 text-sm"
          />
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={isSubmitting}
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((current) => !current)}
            className="absolute inset-y-0 end-1.5 my-auto text-muted-foreground hover:text-foreground"
          >
            {showPassword ? (
              <EyeOff aria-hidden="true" />
            ) : (
              <Eye aria-hidden="true" />
            )}
          </Button>
        </div>
        {fieldErrors.password ? (
          <p id={passwordErrorId} className="text-sm text-destructive">
            {fieldErrors.password}
          </p>
        ) : null}
      </div>

      <Button
        type="submit"
        size="lg"
        disabled={isSubmitting}
        aria-busy={isSubmitting}
        className="mt-1 h-11 w-full border-0 text-sm font-semibold text-primary-foreground brand-gradient shadow-sm transition-[filter,box-shadow] hover:brightness-110 hover:shadow focus-visible:ring-brand-primary/60 active:brightness-95 disabled:opacity-70"
      >
        {isSubmitting ? (
          <>
            <LoaderCircle className="animate-spin" aria-hidden="true" />
            Signing in…
          </>
        ) : (
          "Sign in"
        )}
      </Button>
    </form>
  );
}
