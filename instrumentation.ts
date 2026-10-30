import type { Instrumentation } from "next";
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") await import("./sentry.server.config");
  else if (process.env.NEXT_RUNTIME === "edge") await import("./sentry.edge.config");
}
export const onRequestError: Instrumentation.onRequestError = async error => {
  try { const { reportServerException } = await import("./lib/monitoring/server"); await reportServerException(error); } catch { /* Never alter the original response. */ }
};
