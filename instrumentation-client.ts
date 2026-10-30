import * as Sentry from "@sentry/nextjs";
import { ERROR_ONLY_OPTIONS } from "./lib/monitoring/sentryOptions";
import { installClientReporting } from "./lib/monitoring/client";

try {
  if (process.env.NEXT_PUBLIC_SENTRY_DSN) {
    Sentry.init({ ...ERROR_ONLY_OPTIONS, dsn: process.env.NEXT_PUBLIC_SENTRY_DSN });
    installClientReporting();
  }
} catch { /* Monitoring setup must never prevent application startup. */ }
