import "server-only";
import { ErrorReporter } from "./reporter";
import { causeClass } from "./schema";
import type { ErrorSource } from "./config";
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
    if (typeof body.errorCode !== "string" || jobs.has(jobId)) return;
    jobs.add(jobId);
    if (jobs.size > 500) jobs.delete(jobs.values().next().value!);
    await report(keyMode === "own" ? "provider_own" : "provider_shared", { code: body.errorCode, stage: body.stage, key_mode: keyMode, providerStatus: body.providerStatus ?? body.upstreamStatus, providerAttempts: body.providerAttempts, model: body.model, correlationId: body.correlationId, cause_class: body.cause_class });
  };
}
export const reportTerminalJob = createTerminalReporter();
export async function reportServerException(error: unknown) { await reportServer("server_exception", { code: "RUNTIME_ERROR", stage: "runtime", cause_class: causeClass(error) }); }
