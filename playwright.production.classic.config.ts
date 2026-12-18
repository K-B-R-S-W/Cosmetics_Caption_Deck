import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3100";

// The classic UI is still in the app behind NEW_UI_ENABLED=false. This builds it for production
// and runs the original screenshot and CSP specs, with the baselines they always had.
process.env.NEW_UI_ENABLED = "false";

export default defineConfig({
  testDir: "./tests",
  testMatch: /(csp-violations|visual-shell|projects-visual|project-persistence-visual|source-reconnect-visual)\.spec\.ts$/,
  workers: 1,
  timeout: 120000,
  expect: { timeout: 15000 },
  projects: [{ name: "production-csp", use: { baseURL, headless: true } }],
  webServer: {
    command: "node scripts/run-csp-production-server.mjs",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 240000,
    env: { ...(process.env as Record<string, string>), NEW_UI_ENABLED: "false" },
  },
});
