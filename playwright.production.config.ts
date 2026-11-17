import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: /(csp-violations|visual-shell|auth-recovery-visual|projects-visual|project-persistence-visual|source-reconnect-visual)\.spec\.ts$/,
  // Visual specs share the same mutable dev fixture store; serialize them so
  // one spec's fixture setup cannot leak into another spec's screenshots.
  workers: 1,
  timeout: 120000,
  expect: {
    timeout: 15000,
  },
  projects: [
    {
      name: "production-csp",
      use: {
        baseURL: "http://127.0.0.1:3100",
        headless: true,
      },
    },
  ],
  webServer: {
    command: "node scripts/run-csp-production-server.mjs",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: false,
    timeout: 240000,
  },
});
