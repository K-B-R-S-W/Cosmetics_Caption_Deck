import { validateLoginCredentials } from "./loginState";

export const PASSWORD_FLOW_DESTINATION = "/projects" as const;
export const NEW_PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 1024;
export const RESET_REQUEST_COOLDOWN_SECONDS = 60 as const;

export const RESET_PASSWORD_COPY = {
  title: "Reset your password",
  description:
    "Enter your work email address to request password-reset instructions.",
  emailLabel: "Email address",
  submit: "Send reset instructions",
  back: "Back to sign in",
  summary: "Check the highlighted fields.",
  emailRequired: "Enter your email address.",
  emailInvalid: "Enter a valid email address.",
  loading: "Sending instructions…",
  acceptedTitle: "Check your email",
  accepted:
    "If this address belongs to an account, you will receive password-reset instructions. Delivery can take a few minutes. If nothing arrives, contact your administrator.",
  resend: "Request instructions again",
  cooldown: "Please wait before requesting instructions again.",
  failure:
    "We could not complete the request. Try again, or contact your administrator.",
  retry: "Try again",
} as const;

export const SET_PASSWORD_COPY = {
  recoveryTitle: "Set a new password",
  inviteTitle: "Set your password",
  newPasswordLabel: "New password",
  confirmationLabel: "Confirm password",
  submit: "Save password",
  summary: "Check the highlighted fields.",
  passwordRequired: "Enter a new password.",
  passwordTooShort: "Use at least 12 characters.",
  passwordTooLong: "Use no more than 1,024 characters.",
  confirmationRequired: "Confirm your new password.",
  confirmationMismatch: "The passwords do not match.",
  weakPassword:
    "Choose a stronger password that meets the account security requirements.",
  samePassword: "Choose a password you have not used for this account.",
  loading: "Saving password…",
  expired:
    "Your password link is no longer active. Request a new link, or contact your administrator.",
  requestLink: "Request a new link",
  failure:
    "Your password could not be updated. Try again, or request a new link.",
  successTitle: "Password updated",
  success: "Your password has been updated. You can continue to CaptionDeck.",
  continue: "Continue to projects",
  successSignInRequired:
    "Your password has been updated. Sign in with your new password to continue.",
  signIn: "Sign in",
} as const;

export type ResetFieldErrors = { email?: string };
export type PasswordFieldErrors = {
  newPassword?: string;
  confirmation?: string;
};
export type ResetRequestResult =
  | { status: "validation-error"; errors: ResetFieldErrors }
  | {
      status: "accepted";
      cooldownSeconds: typeof RESET_REQUEST_COOLDOWN_SECONDS;
    };
export type ResetRequestState =
  | ResetRequestResult
  | {
      status: "idle" | "loading" | "cooldown" | "failure";
    };
export type PasswordUpdateResult =
  | { status: "validation-error"; errors: PasswordFieldErrors }
  | { status: "weak-password" | "same-password" | "expired" | "failure" }
  | { status: "success"; redirectTo: typeof PASSWORD_FLOW_DESTINATION };
export type SetPasswordState =
  PasswordUpdateResult | { status: "idle" | "loading" };

export function validateResetEmail(email: unknown): ResetFieldErrors {
  if (typeof email !== "string")
    return { email: RESET_PASSWORD_COPY.emailRequired };
  const error = validateLoginCredentials({ email, password: "unused" }).email;
  if (error) return { email: error };
  if (email.trim().length > 320)
    return { email: RESET_PASSWORD_COPY.emailInvalid };
  return {};
}

export function validateNewPassword(password: unknown): PasswordFieldErrors {
  if (typeof password !== "string" || !password.length) {
    return { newPassword: SET_PASSWORD_COPY.passwordRequired };
  }
  // Count code points for the minimum, retaining the login action's bounded
  // string-length ceiling. Never trim or normalize a user's password.
  if (password.length > PASSWORD_MAX_LENGTH)
    return { newPassword: SET_PASSWORD_COPY.passwordTooLong };
  if (Array.from(password).length < NEW_PASSWORD_MIN_LENGTH)
    return { newPassword: SET_PASSWORD_COPY.passwordTooShort };
  return {};
}

export function validatePasswordConfirmation(
  password: unknown,
  confirmation: unknown,
): PasswordFieldErrors {
  const errors = validateNewPassword(password);
  if (typeof confirmation !== "string" || !confirmation.length) {
    errors.confirmation = SET_PASSWORD_COPY.confirmationRequired;
  } else if (confirmation !== password) {
    errors.confirmation = SET_PASSWORD_COPY.confirmationMismatch;
  }
  return errors;
}

// A uniform UI courtesy after EVERY valid request; not a server rate limiter or
// a provider Retry-After/account-existence signal. Inputs/times stay local.
export function resetCooldownRemaining(
  acceptedAtMs: number,
  nowMs: number,
): number {
  if (!Number.isFinite(acceptedAtMs) || !Number.isFinite(nowMs))
    return RESET_REQUEST_COOLDOWN_SECONDS;
  return Math.max(
    0,
    Math.min(
      RESET_REQUEST_COOLDOWN_SECONDS,
      Math.ceil(
        (acceptedAtMs + RESET_REQUEST_COOLDOWN_SECONDS * 1000 - nowMs) / 1000,
      ),
    ),
  );
}

export function acceptedResetRequest(): ResetRequestResult {
  return {
    status: "accepted",
    cooldownSeconds: RESET_REQUEST_COOLDOWN_SECONDS,
  };
}
