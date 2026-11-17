"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { signOut } from "@/app/auth/actions";
import { updatePasswordAction } from "@/app/auth/passwordActions";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  SET_PASSWORD_COPY as copy,
  RESET_PASSWORD_COPY,
  PASSWORD_FLOW_DESTINATION,
  validatePasswordConfirmation,
  type SetPasswordState,
} from "@/lib/auth/passwordState";

export function SetPasswordForm({ email = "" }: { email?: string }) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState({
    newPassword: false,
    confirmation: false,
  });
  const [state, setState] = useState<SetPasswordState>({ status: "idle" });
  const [revision, setRevision] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);
  const summary = useRef<HTMLDivElement>(null);
  const busy = useRef(false);
  const id = useId();
  const ids = {
    newPassword: `${id}-new-password`,
    confirmation: `${id}-confirmation`,
  };
  const pending = state.status === "loading";
  const errors = state.status === "validation-error" ? state.errors : {};
  const errorMessage =
    state.status === "weak-password"
      ? copy.weakPassword
      : state.status === "same-password"
        ? copy.samePassword
        : state.status === "expired"
          ? copy.expired
          : state.status === "failure"
            ? copy.failure
            : null;
  useEffect(() => {
    if (revision) summary.current?.focus();
  }, [revision]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || state.status === "success") return;
    const validation = validatePasswordConfirmation(password, confirmation);
    if (Object.keys(validation).length) {
      setState({ status: "validation-error", errors: validation });
      setRevision((value) => value + 1);
      return;
    }
    busy.current = true;
    setState({ status: "loading" });
    try {
      const result = await updatePasswordAction({
        newPassword: password,
        confirmation,
      });
      if (result.status === "success") {
        setPassword("");
        setConfirmation("");
        setVisible({ newPassword: false, confirmation: false });
      }
      setState(result);
      if (result.status !== "success") setRevision((value) => value + 1);
    } catch {
      setState({ status: "failure" });
      setRevision((value) => value + 1);
    } finally {
      busy.current = false;
    }
  }

  async function back() {
    if (busy.current) return;
    busy.current = true;
    setLeaving(true);
    setSignOutFailed(false);
    try {
      await signOut();
    } catch {
      setLeaving(false);
      setSignOutFailed(true);
      busy.current = false;
    }
  }

  if (state.status === "success")
    return (
      <div className="cd-login-form">
        <div role="status">
          <h2>{copy.successTitle}</h2>
          <p>{copy.success}</p>
        </div>
        <a
          href={PASSWORD_FLOW_DESTINATION}
          className="cd-btn cd-btn-primary cd-btn-md"
        >
          {copy.continue}
        </a>
      </div>
    );

  return (
    <form
      className="cd-login-form"
      aria-label="Set password"
      aria-busy={pending || leaving}
      noValidate
      onSubmit={submit}
    >
      {email && (
        <input
          type="email"
          name="username"
          autoComplete="username"
          value={email}
          readOnly
          tabIndex={-1}
          aria-hidden="true"
          className="cd-visually-hidden"
        />
      )}
      {(state.status === "validation-error" || errorMessage) && (
        <div
          className="cd-login-alert cd-login-error-summary cd-alert-error"
          role="alert"
          tabIndex={-1}
          ref={summary}
        >
          {errorMessage ?? (
            <div>
              <p className="cd-login-summary-title">{copy.summary}</p>
              <ul className="cd-login-summary-list">
                {(["newPassword", "confirmation"] as const).map(
                  (key) =>
                    errors[key] && (
                      <li key={key}>
                        <a
                          href={`#${ids[key]}`}
                          onClick={(event) => {
                            event.preventDefault();
                            document.getElementById(ids[key])?.focus();
                          }}
                        >
                          {errors[key]}
                        </a>
                      </li>
                    ),
                )}
              </ul>
            </div>
          )}
        </div>
      )}
      {(["newPassword", "confirmation"] as const).map((key) => (
        <Input
          key={key}
          id={ids[key]}
          type={visible[key] ? "text" : "password"}
          label={
            key === "newPassword"
              ? copy.newPasswordLabel
              : copy.confirmationLabel
          }
          autoComplete="new-password"
          required
          value={key === "newPassword" ? password : confirmation}
          helperText={key === "newPassword" ? copy.passwordTooShort : undefined}
          error={errors[key]}
          disabled={pending || leaving}
          onChange={(event) =>
            (key === "newPassword" ? setPassword : setConfirmation)(
              event.target.value,
            )
          }
          endAdornment={
            <button
              type="button"
              className="cd-toggle-pw-btn"
              aria-label={`${visible[key] ? "Hide" : "Show"} ${key === "newPassword" ? "new password" : "confirm password"}`}
              aria-pressed={visible[key]}
              disabled={pending || leaving}
              onClick={() =>
                setVisible((value) => ({ ...value, [key]: !value[key] }))
              }
            >
              {visible[key] ? "Hide" : "Show"}
            </button>
          }
        />
      ))}
      {state.status === "expired" && (
        <a href="/forgot-password" className="cd-btn cd-btn-primary cd-btn-md">
          {copy.requestLink}
        </a>
      )}
      <Button
        type="submit"
        variant="primary"
        size="lg"
        className="cd-login-submit"
        disabled={pending || leaving || state.status === "expired"}
      >
        {pending
          ? copy.loading
          : state.status === "failure"
            ? RESET_PASSWORD_COPY.retry
            : copy.submit}
      </Button>
      {pending && <span role="status">{copy.loading}</span>}
      <Button
        type="button"
        variant="ghost"
        disabled={pending || leaving}
        onClick={back}
      >
        {RESET_PASSWORD_COPY.back}
      </Button>
      {signOutFailed && (
        <span role="status">Sign-out could not be completed. Try again.</span>
      )}
    </form>
  );
}
