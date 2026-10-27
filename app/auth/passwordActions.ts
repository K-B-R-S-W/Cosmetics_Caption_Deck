"use server";

import {
  requestPasswordReset,
  updatePassword,
} from "@/lib/auth/passwordServer";
import {
  acceptedResetRequest,
  validateResetEmail,
  validatePasswordConfirmation,
  type ResetRequestResult,
  type PasswordUpdateResult,
} from "@/lib/auth/passwordState";

export async function requestPasswordResetAction(
  email: unknown,
): Promise<ResetRequestResult> {
  const errors = validateResetEmail(email);
  if (errors.email) return { status: "validation-error", errors };
  try {
    return await requestPasswordReset(email);
  } catch {
    return acceptedResetRequest();
  }
}

export async function updatePasswordAction(
  input: unknown,
): Promise<PasswordUpdateResult> {
  const fields = typeof input === "object" && input !== null ? input : {};
  const newPassword = "newPassword" in fields ? fields.newPassword : undefined;
  const confirmation =
    "confirmation" in fields ? fields.confirmation : undefined;
  const errors = validatePasswordConfirmation(newPassword, confirmation);
  if (Object.keys(errors).length) return { status: "validation-error", errors };
  try {
    return await updatePassword(newPassword);
  } catch {
    return { status: "failure" };
  }
}
