export const LOGIN_STATES = [
  "idle",
  "loading",
  "invalid-credentials",
  "rate-limited",
  "network-error",
  "shell-unavailable",
] as const;

export type LoginState = (typeof LOGIN_STATES)[number];
export type LoginFailureState = Exclude<LoginState, "idle" | "loading">;

export type LoginSuccess = {
  status: "success";
  redirectTo: string;
};

export type LoginAuthenticationResult = LoginFailureState | LoginSuccess;

export type LoginCredentials = {
  email: string;
  password: string;
};

export type LoginFieldErrors = Partial<Record<keyof LoginCredentials, string>>;

const LOGIN_STATE_COPY: Record<LoginState, string | null> = {
  idle: null,
  loading: "Signing in…",
  "invalid-credentials":
    "Sign-in failed. Check your email and password, then try again.",
  "rate-limited":
    "Sign-in is temporarily unavailable. Please wait and try again.",
  "network-error":
    "The sign-in service could not be reached. Check your connection and try again.",
  "shell-unavailable": "Sign-in is not available yet.",
};

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateLoginCredentials({
  email,
  password,
}: LoginCredentials): LoginFieldErrors {
  const errors: LoginFieldErrors = {};
  const normalizedEmail = email.trim();

  if (!normalizedEmail) {
    errors.email = "Enter your email address.";
  } else if (!EMAIL_PATTERN.test(normalizedEmail)) {
    errors.email = "Enter a valid email address.";
  }

  if (!password) {
    errors.password = "Enter your password.";
  }

  return errors;
}

export function hasLoginFieldErrors(errors: LoginFieldErrors): boolean {
  return Boolean(errors.email || errors.password);
}

export function getLoginStateMessage(state: LoginState): string | null {
  return LOGIN_STATE_COPY[state];
}

export function isLoginFailureState(
  value: unknown,
): value is LoginFailureState {
  return (
    value === "invalid-credentials" ||
    value === "rate-limited" ||
    value === "network-error" ||
    value === "shell-unavailable"
  );
}

export function shouldClearPassword(state: LoginFailureState): boolean {
  return (
    state === "invalid-credentials" ||
    state === "rate-limited" ||
    state === "network-error"
  );
}

export function mapSupabaseLoginError(error: {
  code?: string;
  status?: number;
}): LoginFailureState {
  if (error.status === 429 || error.code === "over_request_rate_limit") {
    return "rate-limited";
  }

  if (
    error.code === "invalid_credentials" ||
    error.code === "email_not_confirmed" ||
    error.code === "user_banned" ||
    error.status === 400 ||
    error.status === 401 ||
    error.status === 403
  ) {
    return "invalid-credentials";
  }

  return "network-error";
}
