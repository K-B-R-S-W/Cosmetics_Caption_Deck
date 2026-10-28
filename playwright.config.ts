import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts$/,
  testIgnore: /(csp-violations|visual-shell|auth-recovery-visual|projects-visual|project-persistence-visual|source-reconnect-visual)\.spec\.ts$/,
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
