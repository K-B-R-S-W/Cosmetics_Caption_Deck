import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// The classic UI is still in the app behind NEW_UI_ENABLED=false. This runs the original
// specs against it, with their original screenshots, so it stays working until it is removed.
process.env.NEW_UI_ENABLED = "false";

export default defineConfig({
  ...base,
  testIgnore: [...(base.testIgnore as RegExp[]), /[\\/]tests[\\/]v2[\\/]/],
  use: { baseURL: "http://localhost:3000", headless: true },
  webServer: {
    ...base.webServer,
    command: "node scripts/run-playwright-dev-server.mjs",
    url: "http://localhost:3000",
    env: {
      ...(process.env as Record<string, string>),
      NEW_UI_ENABLED: "false",
      SUPABASE_SERVICE_ROLE_KEY: "eyStubServiceKey",
    },
  },
});
