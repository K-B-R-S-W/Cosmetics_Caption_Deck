import "server-only";
import { after } from "next/server";
import type { User } from "@supabase/supabase-js";
import { withVerifiedUser } from "../auth/routeHandler";
import { sameProjectOrigin } from "../projects/projectHttp";
import { readControlJson, readControlText } from "../security/controlBody";
import { reportServer } from "../monitoring/server";
import { ownKeyEnabled, ProviderKeyError } from "./config";
import { encryptProviderKey, requireEncryptionConfiguration } from "./crypto";
import { providerKeyRepository, type KeyRepository } from "./repository";
import { parseProviderKey, validateProviderKey } from "./validation";

export function createKeyChangeLimiter(now = Date.now) {
  const attempts = new Map<string, number[]>();
  return (ownerId: string) => {
    const at = now(); const recent = (attempts.get(ownerId) ?? []).filter(t => at - t < 60000);
    if (recent.length >= 5) return false;
    recent.push(at); attempts.set(ownerId, recent);
    if (attempts.size > 1000) attempts.delete(attempts.keys().next().value!);
    return true;
  };
}
const changesAllowed = createKeyChangeLimiter();
const HEADERS = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });
function scheduleKeyFault(method: "PUT" | "DELETE", code: "KEY_UNAVAILABLE" | "KEY_VALIDATION_UNAVAILABLE") {
  const report = async () => {
    try { await reportServer("provider_key_settings", { code, method, stage: "request", status: 503 }); }
    catch { /* Reporting must never alter the response or reject background work. */ }
  };
  try { after(report); }
  catch { void report(); /* No request scope: best-effort, without awaiting flush. */ }
}
export type ProviderKeySettingsOptions = {
  verify?: () => Promise<User>; enabled?: () => boolean; repository?: () => KeyRepository;
  validate?: (key: string) => Promise<void>; master?: () => string | undefined; allowChange?: (ownerId: string) => boolean;
};
export function createProviderKeyAction(method: "GET" | "PUT" | "DELETE", options: ProviderKeySettingsOptions = {}) {
  return async (request: Request, user: User) => {
    if (!(options.enabled ?? ownKeyEnabled)()) return json({ error: "Not available" }, 404);
    let input: Record<string, unknown> | undefined;
    let key = "";
    try {
      if (method !== "GET") {
        if (!sameProjectOrigin(request)) return json({ error: "Invalid request" }, 400);
        if (!(options.allowChange ?? changesAllowed)(user.id)) return json({ error: "Too many key changes. Wait a minute and try again.", errorCode: "KEY_CHANGE_RATE_LIMITED" }, 429);
      }
      const configured = options.master ? options.master() : process.env.PROVIDER_KEY_ENCRYPTION_KEY;
      requireEncryptionConfiguration(configured);
      const repository = (options.repository ?? providerKeyRepository)();
      if (method === "PUT") {
        if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(request.headers.get("content-type") ?? "")) throw new ProviderKeyError("KEY_INVALID");
        let raw: unknown;
        try { raw = await readControlJson(request); } catch { throw new ProviderKeyError("KEY_INVALID"); }
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ProviderKeyError("KEY_INVALID");
        input = raw as Record<string, unknown>;
        if (Object.keys(input).length !== 1 || !Object.hasOwn(input, "key")) throw new ProviderKeyError("KEY_INVALID");
        key = parseProviderKey(input.key); input.key = "";
        await (options.validate ?? validateProviderKey)(key);
        await repository.save(user.id, { ...encryptProviderKey(key, user.id, configured), last4: key.slice(-4) });
      } else if (method === "DELETE") {
        if ((await readControlText(request)).trim()) return json({ error: "Invalid request" }, 400);
        await repository.remove(user.id);
      }
      const row = await repository.status(user.id);
      if (row && (!/^[^\s\p{Cc}]{4}$/u.test(row.last4) || !["active", "rejected"].includes(row.status) || !Number.isFinite(Date.parse(row.updated_at)))) throw new ProviderKeyError("KEY_UNAVAILABLE");
      return json({ enabled: true, hasKey: Boolean(row), last4: row?.last4 ?? null, status: row?.status ?? null, updatedAt: row?.updated_at ?? null });
    } catch (error) {
      const code = error instanceof ProviderKeyError ? error.code : "KEY_UNAVAILABLE";
      const message = code === "KEY_INVALID" ? "Enter a valid API key." : code === "KEY_REJECTED" ? "Your key was rejected, please update it." : "API key settings are unavailable. Try again later.";
      const status = code === "KEY_INVALID" || code === "KEY_REJECTED" ? 400 : 503;
      if (method !== "GET" && (code === "KEY_UNAVAILABLE" || code === "KEY_VALIDATION_UNAVAILABLE")) {
        scheduleKeyFault(method, code);
      }
      return json({ error: message, errorCode: code }, status);
    } finally { key = ""; if (input) input.key = ""; }
  };
}
// Retained factory for callers/tests; production routes declare their auth
// wrappers explicitly in route.ts, following the API boundary convention.
export function createProviderKeyHandlers(options: ProviderKeySettingsOptions = {}) {
  return {
    GET: withVerifiedUser(createProviderKeyAction("GET", options), options.verify),
    PUT: withVerifiedUser(createProviderKeyAction("PUT", options), options.verify),
    DELETE: withVerifiedUser(createProviderKeyAction("DELETE", options), options.verify),
  };
}
