import * as Sentry from "@sentry/nextjs";
import { ERROR_ONLY_OPTIONS } from "./lib/monitoring/sentryOptions";
try { if (process.env.SENTRY_DSN) Sentry.init({ ...ERROR_ONLY_OPTIONS, dsn: process.env.SENTRY_DSN }); } catch { /* Fail silent. */ }
