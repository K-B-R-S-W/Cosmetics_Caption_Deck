import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:3100";
const advanced = {
  cookies: [],
  origins: [{ origin: baseURL, localStorage: [{ name: "captiondeck:editor-mode", value: "advanced" }] }],
};

// Production build, enforced CSP, as the app ships: the redesigned UI.
// The classic UI keeps its own screenshots: playwright.production.classic.config.ts.
export default defineConfig({
  testDir: "./tests",
  // Visual specs share the same mutable dev fixture store; serialize them so
  // one spec's fixture setup cannot leak into another spec's screenshots.
  workers: 1,
  timeout: 120000,
  expect: {
    timeout: 15000,
  },
  projects: [
    {
      // Looks the same in both UIs, so it keeps the baselines it always had.
      name: "production-csp",
      testMatch: /auth-recovery-visual\.spec\.ts$/,
      use: { baseURL, headless: true },
    },
    {
      // The full editor and the Projects page. Baselines are named ...-production-csp-new-...
      name: "production-csp-new",
      testMatch: /(csp-violations|projects-visual|project-persistence-visual|source-reconnect-visual)\.spec\.ts$/,
      use: { baseURL, headless: true, storageState: advanced },
    },
    {
      // The editor as someone sees it the first time: Basic. Baselines are named ...-production-csp-basic-...
      name: "production-csp-basic",
      testMatch: /visual-shell\.spec\.ts$/,
      use: { baseURL, headless: true },
    },
  ],
  webServer: {
    command: "node scripts/run-csp-production-server.mjs",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 240000,
  },
});
