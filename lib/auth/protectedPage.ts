import "server-only";

import { redirect } from "next/navigation";
import { AuthenticationRequiredError, requireVerifiedUser } from "./session";
import { sanitizeRedirectTarget } from "./redirectTarget";

export async function requirePageUser(returnTarget: string) {
  try {
    return await requireVerifiedUser();
  } catch (error) {
    if (!(error instanceof AuthenticationRequiredError)) throw error;
  }
  const target = sanitizeRedirectTarget(returnTarget);
  redirect(`/login?${new URLSearchParams({ next: target })}`);
}
