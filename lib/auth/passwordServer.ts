import "server-only";

import { createServerClient, type CookieMethodsServer } from "@supabase/ssr";
import { createClient } from "@/lib/supabase/server";
import { getPublicSupabaseConfig } from "@/lib/supabase/config";
import {
  acceptedResetRequest,
  PASSWORD_FLOW_DESTINATION,
  validateNewPassword,
  validateResetEmail,
  type PasswordUpdateResult,
  type ResetRequestResult,
} from "./passwordState";

export type PasswordLinkType = "recovery" | "invite";
export type VerifyLinkResult = { status: "verified" | "invalid" | "network" };
export type PasswordLinkInput = { tokenHash: unknown; type: unknown };

export function isPasswordLinkType(type: unknown): type is PasswordLinkType {
  return type === "recovery" || type === "invite";
}

export function isPasswordLinkInput(
  input: PasswordLinkInput,
): input is { tokenHash: string; type: PasswordLinkType } {
  // This is a bounded transport-safety check, not a claim about the provider's
  // TokenHash format. verifyOtp performs the actual credential validation.
  return (
    isPasswordLinkType(input.type) &&
    typeof input.tokenHash === "string" &&
    /^[A-Za-z0-9_-]{20,200}$/.test(input.tokenHash)
  );
}

function authCode(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null || !("code" in error)) return;
  return typeof error.code === "string" ? error.code : undefined;
}

function authStatus(error: unknown): number | undefined {
  if (typeof error !== "object" || error === null || !("status" in error))
    return;
  return typeof error.status === "number" ? error.status : undefined;
}

function isNetworkError(error: unknown): boolean {
  const status = authStatus(error);
  return (
    (status !== undefined && status >= 500) ||
    ["request_timeout", "unexpected_failure"].includes(authCode(error) ?? "")
  );
}

export async function requestPasswordReset(
  email: unknown,
): Promise<ResetRequestResult> {
  const errors = validateResetEmail(email);
  if (errors.email) return { status: "validation-error", errors };
  try {
    const client = await createClient();
    // No redirectTo, account lookup, admin client or provider error disclosure.
    await client.auth.resetPasswordForEmail((email as string).trim());
  } catch {
    // Even a thrown/configuration/provider error must not identify an account.
    // Accepted means instructions MAY arrive, not a promise of successful mail.
  }
  return acceptedResetRequest();
}

export async function verifyLink(
  input: PasswordLinkInput,
  cookies?: CookieMethodsServer,
): Promise<VerifyLinkResult> {
  if (!isPasswordLinkInput(input)) return { status: "invalid" };
  try {
    // A route adapter captures every SDK cookie chunk/removal directly onto its
    // final redirect. Other callers use the existing request-scoped SSR client.
    const client = cookies
      ? createServerClient(
          getPublicSupabaseConfig().url,
          getPublicSupabaseConfig().publishableKey,
          { cookies },
        )
      : await createClient();
    const { data, error } = await client.auth.verifyOtp({
      token_hash: input.tokenHash,
      type: input.type,
    });
    if (error) return { status: isNetworkError(error) ? "network" : "invalid" };
    if (!data.user?.id || !data.session?.access_token)
      return { status: "invalid" };
    // Never return the bearer hash, user details or SDK session to an action/UI.
    return { status: "verified" };
  } catch {
    return { status: "network" };
  }
}

function passwordError(error: unknown): PasswordUpdateResult {
  const code = authCode(error);
  if (code === "weak_password") return { status: "weak-password" };
  if (code === "same_password") return { status: "same-password" };
  if (
    authStatus(error) === 401 ||
    [
      "session_not_found",
      "session_expired",
      "refresh_token_not_found",
      "refresh_token_already_used",
      "bad_jwt",
      "user_not_found",
      "reauthentication_needed",
      "reauthentication_not_valid",
    ].includes(code ?? "")
  ) {
    return { status: "expired" };
  }
  return { status: "failure" };
}

export async function updatePassword(
  newPassword: unknown,
): Promise<PasswordUpdateResult> {
  const errors = validateNewPassword(newPassword);
  if (errors.newPassword) return { status: "validation-error", errors };
  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error) return { status: isNetworkError(error) ? "failure" : "expired" };
    if (!data.user?.id) return { status: "expired" };
    const updated = await client.auth.updateUser({
      password: newPassword as string,
    });
    if (updated.error) return passwordError(updated.error);
    if (!updated.data.user?.id) return { status: "failure" };
    return { status: "success", redirectTo: PASSWORD_FLOW_DESTINATION };
  } catch (error) {
    return passwordError(error);
  }
}
