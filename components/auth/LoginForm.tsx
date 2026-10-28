"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { authenticateWithPassword } from "@/app/auth/actions";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  getLoginStateMessage,
  hasLoginFieldErrors,
  isLoginFailureState,
  type LoginCredentials,
  type LoginAuthenticationResult,
  type LoginFailureState,
  type LoginFieldErrors,
  type LoginState,
  shouldClearPassword,
  validateLoginCredentials,
} from "@/lib/auth/loginState";

export type LoginAuthenticationAdapter = (
  credentials: LoginCredentials,
  redirectTo: string,
) => Promise<LoginAuthenticationResult>;

export type LoginFormProps = {
  authenticate?: LoginAuthenticationAdapter;
  initialState?: LoginState;
  redirectTo?: string;
};

export function LoginForm({
  authenticate = authenticateWithPassword,
  initialState = "idle",
  redirectTo = "/projects",
}: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [status, setStatus] = useState<LoginState>(initialState);
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});
  const [summaryRevision, setSummaryRevision] = useState(0);
  const summaryRef = useRef<HTMLDivElement>(null);
  const formId = useId();
  const emailId = `${formId}-email`;
  const passwordId = `${formId}-password`;
  const isLoading = status === "loading";
  const statusMessage = getLoginStateMessage(status);
  const hasFieldErrors = hasLoginFieldErrors(fieldErrors);
  const showSummary = hasFieldErrors || Boolean(statusMessage && !isLoading);

  useEffect(() => {
    if (summaryRevision > 0) summaryRef.current?.focus();
  }, [summaryRevision]);

  function focusField(event: React.MouseEvent<HTMLAnchorElement>, id: string) {
    event.preventDefault();
    document.getElementById(id)?.focus();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isLoading) return;

    const credentials = { email, password };
    const errors = validateLoginCredentials(credentials);
    setFieldErrors(errors);

    if (hasLoginFieldErrors(errors)) {
      setStatus("idle");
      setSummaryRevision((revision) => revision + 1);
      return;
    }

    setStatus("loading");

    let result: LoginAuthenticationResult;
    try {
      const adapterResult = await authenticate(
        {
          email: email.trim(),
          password,
        },
        redirectTo,
      );
      result = adapterResult;
    } catch {
      result = "network-error";
    }

    if (typeof result === "object" && result.status === "success") {
      router.replace(result.redirectTo);
      router.refresh();
      return;
    }

    if (!isLoginFailureState(result)) result = "network-error";

    if (shouldClearPassword(result)) setPassword("");
    setStatus(result);
    setSummaryRevision((revision) => revision + 1);
  }

  return (
    <form
      className="cd-login-form"
      onSubmit={handleSubmit}
      noValidate
      aria-busy={isLoading}
      aria-label="Sign in"
    >
      {showSummary && (
        <div
          ref={summaryRef}
          className={`cd-login-alert cd-login-error-summary ${status === "rate-limited" ? "cd-alert-warning" : "cd-alert-error"}`}
          role="alert"
          tabIndex={-1}
        >
          <span className="cd-alert-icon" aria-hidden="true">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
              <line x1="12" y1="9" x2="12" y2="13" />
              <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
          </span>
          {hasFieldErrors ? (
            <div>
              <p className="cd-login-summary-title">
                Check the highlighted fields.
              </p>
              <ul className="cd-login-summary-list">
                {fieldErrors.email && (
                  <li>
                    <a
                      href={`#${emailId}`}
                      onClick={(event) => focusField(event, emailId)}
                    >
                      {fieldErrors.email}
                    </a>
                  </li>
                )}
                {fieldErrors.password && (
                  <li>
                    <a
                      href={`#${passwordId}`}
                      onClick={(event) => focusField(event, passwordId)}
                    >
                      {fieldErrors.password}
                    </a>
                  </li>
                )}
              </ul>
            </div>
          ) : (
            <span>{statusMessage}</span>
          )}
        </div>
      )}

      <Input
        id={emailId}
        type="email"
        label="Email address"
        autoComplete="username"
        required
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="editor@cosmetics.lk"
        disabled={isLoading}
        error={fieldErrors.email}
      />

      <Input
        id={passwordId}
        type={showPassword ? "text" : "password"}
        label="Password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        placeholder="••••••••••••"
        disabled={isLoading}
        error={fieldErrors.password}
        endAdornment={
          <button
            type="button"
            className="cd-toggle-pw-btn"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            disabled={isLoading}
            onClick={() => setShowPassword((visible) => !visible)}
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        }
      />

      <Button
        type="submit"
        variant="primary"
        size="lg"
        disabled={isLoading}
        className="cd-login-submit"
      >
        {isLoading ? "Signing in…" : "Sign In"}
      </Button>
    </form>
  );
}
