import type { Event, ErrorEvent } from "@sentry/nextjs";
import { fingerprint } from "./reporter";
import { scrubTransport, type SafeEvent } from "./schema";

export function transportEvent(payload: SafeEvent): ErrorEvent {
  // SDK 11 requires this discriminant; JSON serialization omits undefined.
  return { type: undefined, level: "error", message: payload.code, tags: { category: payload.category, code: payload.code, stage: payload.stage, ...(payload.key_mode ? { key_mode: payload.key_mode } : {}) }, fingerprint: fingerprint(payload), extra: { monitoring: payload } };
}
export function beforeSend(event: Event): ErrorEvent | null {
  // Implicit captures are dropped. Only explicit, budgeted reports are accepted.
  const payload = scrubTransport(event.extra?.monitoring);
  if (!payload) return null;
  return { ...transportEvent(payload), ...(payload.release ? { release: payload.release } : {}), ...(payload.environment ? { environment: payload.environment } : {}) };
}
export const ERROR_ONLY_OPTIONS = {
  sendDefaultPii: false, defaultIntegrations: false as const, integrations: [],
  tracesSampleRate: 0, profilesSampleRate: 0, replaysSessionSampleRate: 0, replaysOnErrorSampleRate: 0,
  enableLogs: false, enableMetrics: false, autoSessionTracking: false, sendClientReports: false,
  maxBreadcrumbs: 0, beforeBreadcrumb: () => null, beforeSend,
  transportOptions: { fetchOptions: { credentials: "omit" as const, referrerPolicy: "no-referrer" as const } },
};
