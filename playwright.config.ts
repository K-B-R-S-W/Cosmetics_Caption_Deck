import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts$/,
  testIgnore: [/[\\/]tests[\\/]v2[\\/]/, /(csp-violations|visual-shell|auth-recovery-visual|projects-visual|project-persistence-visual|source-reconnect-visual)\.spec\.ts$/],
  // The dev server shares one mutable project fixture store across all specs.
  // Running spec files in parallel lets them overwrite each other's fixtures
  // (see tests/support/supabase-auth-stub.mjs), so keep the suite serial.
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: "http://localhost:3000",
    headless: true,
  },
  webServer: {
    command: "node scripts/run-playwright-dev-server.mjs",
    url: "http://localhost:3000",
    reuseExistingServer: false,
    timeout: 120000,
  },
});
