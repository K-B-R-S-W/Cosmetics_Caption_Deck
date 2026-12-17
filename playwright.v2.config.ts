import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

// The redesigned UI is behind NEW_UI_ENABLED, so its specs need their own server.
export default defineConfig({
  ...base,
  testDir: "./tests/v2",
  testIgnore: [],
  webServer: {
    ...base.webServer,
    command: "node scripts/run-playwright-dev-server.mjs",
    url: "http://localhost:3000",
    env: {
      ...(process.env as Record<string, string>),
      NEW_UI_ENABLED: "true",
      SUPABASE_SERVICE_ROLE_KEY: "eyStubServiceKey",
    },
  },
});
