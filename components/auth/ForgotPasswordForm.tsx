"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { requestPasswordResetAction } from "@/app/auth/passwordActions";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  RESET_PASSWORD_COPY as copy,
  resetCooldownRemaining,
  validateResetEmail,
  type ResetRequestState,
} from "@/lib/auth/passwordState";

export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<ResetRequestState>({ status: "idle" });
  const [acceptedAt, setAcceptedAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [revision, setRevision] = useState(0);
  const summary = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const id = useId();
  const emailId = `${id}-email`;
  const pending = state.status === "loading";
  const errors = state.status === "validation-error" ? state.errors : {};
  const remaining =
    acceptedAt === null ? 0 : resetCooldownRemaining(acceptedAt, now);
  useEffect(() => {
    if (revision) summary.current?.focus();
  }, [revision]);
  useEffect(() => {
    if (acceptedAt === null) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [acceptedAt]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (
      busy.current ||
      (acceptedAt !== null &&
        resetCooldownRemaining(acceptedAt, Date.now()) > 0)
    )
      return;
    const validation = validateResetEmail(email);
    if (validation.email) {
      setState({ status: "validation-error", errors: validation });
      setRevision((value) => value + 1);
      return;
    }
    busy.current = true;
    setState({ status: "loading" });
    try {
      const result = await requestPasswordResetAction(email.trim());
      setState(result);
      if (result.status === "accepted") {
        const time = Date.now();
        setAcceptedAt(time);
        setNow(time);
      } else setRevision((value) => value + 1);
    } catch {
      setState({ status: "failure" });
      setRevision((value) => value + 1);
    } finally {
      busy.current = false;
    }
  }

  return (
    <form
      className="cd-login-form"
      aria-label="Reset password"
      aria-busy={pending}
      noValidate
      onSubmit={submit}
    >
      {state.status !== "accepted" && (
        <p className="cd-login-sub">{copy.description}</p>
      )}
      {(state.status === "validation-error" || state.status === "failure") && (
        <div
          className="cd-login-alert cd-login-error-summary cd-alert-error"
          role="alert"
          tabIndex={-1}
          ref={summary}
        >
          {errors.email ? (
            <div>
              <p className="cd-login-summary-title">{copy.summary}</p>
              <a
                href={`#${emailId}`}
                onClick={(event) => {
                  event.preventDefault();
                  document.getElementById(emailId)?.focus();
                }}
              >
                {errors.email}
              </a>
            </div>
          ) : (
            copy.failure
          )}
        </div>
      )}
      {state.status === "accepted" ? (
        <>
          <div role="status">
            <h2>{copy.acceptedTitle}</h2>
            <p>{copy.accepted}</p>
          </div>
          {remaining > 0 && (
            <p className="cd-login-help">
              {copy.cooldown} ({remaining}s)
            </p>
          )}
          <Button type="submit" disabled={remaining > 0}>
            {copy.resend}
          </Button>
        </>
      ) : (
        <>
          <Input
            id={emailId}
            label={copy.emailLabel}
            type="email"
            autoComplete="email"
            required
            value={email}
            error={errors.email}
            disabled={pending}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Button
            type="submit"
            variant="primary"
            size="lg"
            className="cd-login-submit"
            disabled={pending}
          >
            {pending
              ? copy.loading
              : state.status === "failure"
                ? copy.retry
                : copy.submit}
          </Button>
        </>
      )}
      {pending && <span role="status">{copy.loading}</span>}
      <a href="/login" className="cd-btn cd-btn-ghost cd-btn-md">
        {copy.back}
      </a>
    </form>
  );
}
