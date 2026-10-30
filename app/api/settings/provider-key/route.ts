import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { createProviderKeyAction, type ProviderKeySettingsOptions } from "@/lib/providerKeys/settings";
export const runtime = "nodejs";
export function createProviderKeyGet(options: ProviderKeySettingsOptions = {}) {
  return withVerifiedUser(createProviderKeyAction("GET", options), options.verify);
}
export function createProviderKeyPut(options: ProviderKeySettingsOptions = {}) {
  return withVerifiedUser(createProviderKeyAction("PUT", options), options.verify);
}
export function createProviderKeyDelete(options: ProviderKeySettingsOptions = {}) {
  return withVerifiedUser(createProviderKeyAction("DELETE", options), options.verify);
}
export const GET = createProviderKeyGet();
export const PUT = createProviderKeyPut();
export const DELETE = createProviderKeyDelete();
