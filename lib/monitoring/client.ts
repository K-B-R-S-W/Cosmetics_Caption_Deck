"use client";
import { ErrorReporter } from "./reporter";
import { causeClass } from "./schema";
import type { ErrorSource } from "./config";
import { transportEvent } from "./sentryOptions";

const reporter = new ErrorReporter("client", async event => {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  const sentry = await import("@sentry/nextjs");
  sentry.captureEvent(transportEvent(event));
});
export function reportClient(source: ErrorSource, input: Record<string, unknown>) {
  void reporter.report(source, { ...input, environment: process.env.NEXT_PUBLIC_VERCEL_ENV ?? (process.env.NODE_ENV === "production" ? "production" : "development"), release: process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA });
}
export function reportClientException(source: "client_exception" | "client_rejection" | "error_boundary", error: unknown) {
  reportClient(source, { code: "RUNTIME_ERROR", stage: "runtime", cause_class: causeClass(error) });
}
export function installClientReporting() {
  const error = (event: ErrorEvent) => reportClientException("client_exception", event.error);
  const rejection = (event: PromiseRejectionEvent) => reportClientException("client_rejection", event.reason);
  const flush = () => { void reporter.flush(); };
  window.addEventListener("error", error); window.addEventListener("unhandledrejection", rejection); window.addEventListener("pagehide", flush);
  return () => { window.removeEventListener("error", error); window.removeEventListener("unhandledrejection", rejection); window.removeEventListener("pagehide", flush); reporter.dispose(); };
}
