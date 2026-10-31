import "server-only";
import { after } from "next/server";
import { ErrorReporter } from "./reporter";
import { causeClass } from "./schema";
import { SHARED_PROVIDER_STATUS_CODES, type ErrorSource } from "./config";
import { transportEvent } from "./sentryOptions";

const reporter = new ErrorReporter("server", async event => {
  if (!process.env.SENTRY_DSN) return;
  const sentry = await import("@sentry/nextjs");
  sentry.captureEvent(transportEvent(event));
  await sentry.flush(1000);
});
export async function reportServer(source: ErrorSource, input: Record<string, unknown>) {
  await reporter.report(source, { ...input, environment: process.env.VERCEL_ENV ?? (process.env.NODE_ENV === "production" ? "production" : "development"), release: process.env.VERCEL_GIT_COMMIT_SHA });
}
// Job identifiers never leave this bounded, best-effort process-local set.
export function createTerminalReporter(report: typeof reportServer = reportServer) {
  const jobs = new Set<string>();
  return async (jobId: string, body: Record<string, unknown>, keyMode: "shared" | "own" = "shared") => {
    try {
      if (keyMode === "own" || typeof body.errorCode !== "string" || jobs.has(jobId)) return;
      jobs.add(jobId);
      if (jobs.size > 500) jobs.delete(jobs.values().next().value!);
      const status = body.providerStatus ?? body.upstreamStatus;
      const providerStatus = typeof status === "number" && Number.isSafeInteger(status) && status >= 100 && status <= 599 ? status : undefined;
      const providerFailure = ["PROVIDER_FAILED", "PROVIDER_TIMEOUT", "PROVIDER_BUDGET_EXHAUSTED"].includes(body.errorCode);
      const code = providerFailure && providerStatus !== undefined
        ? SHARED_PROVIDER_STATUS_CODES[providerStatus] ?? (providerStatus >= 500 ? "SHARED_PROVIDER_UNAVAILABLE" : body.errorCode)
        : body.errorCode;
      // Capture only fixed/numeric metadata; never retain the job body in background work.
      const input = { code, key_mode: "shared", ...(providerStatus === undefined ? {} : { providerStatus }) };
      const send = async () => {
        try { await report("provider_shared", input); }
        catch { /* A reporter failure cannot change a completed executor result. */ }
      };
      try { after(send); }
      catch { void send(); /* Outside request scope: non-blocking best effort. */ }
    } catch { /* Reporting must never throw into a route's outcome path. */ }
  };
}
export const reportTerminalJob = createTerminalReporter();
export async function reportServerException(error: unknown) { await reportServer("server_exception", { code: "RUNTIME_ERROR", stage: "runtime", cause_class: causeClass(error) }); }
