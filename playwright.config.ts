import { defineConfig } from "@playwright/test";

// The default run tests the app as it ships: the redesigned UI.
// The classic UI is kept and tested separately: npm run test:e2e:classic.
// Specs read this to know which UI they are testing, so it must match the server below.
process.env.NEW_UI_ENABLED = "true";

export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts$/,
  testIgnore: [/(csp-violations|visual-shell|auth-recovery-visual|projects-visual|project-persistence-visual|source-reconnect-visual)\.spec\.ts$/],
  // The dev server shares one mutable project fixture store across all specs.
  // Running spec files in parallel lets them overwrite each other's fixtures
  // (see tests/support/supabase-auth-stub.mjs), so keep the suite serial.
  workers: 1,
  timeout: 60000,
  use: {
    baseURL: "http://localhost:3000",
    headless: true,
    // Basic is the default editor. Most specs were written for the full editor
    // (timeline, every panel), so they open it in Advanced. Basic has its own specs in tests/v2.
    storageState: {
      cookies: [],
      origins: [{
        origin: "http://localhost:3000",
        // The first-visit tip is covered by tests/v2/start-hint.spec.ts; everywhere else it is already seen.
        localStorage: [{ name: "captiondeck:editor-mode", value: "advanced" }, { name: "captiondeck:start-hint", value: "done" }],
      }],
    },
  },
  webServer: {
    command: "node scripts/run-playwright-dev-server.mjs",
    url: "http://localhost:3000",
    reuseExistingServer: false,
    timeout: 120000,
    env: {
      ...(process.env as Record<string, string>),
      NEW_UI_ENABLED: "true",
      // A stub key, so tests never use a real one from .env.local.
      SUPABASE_SERVICE_ROLE_KEY: "eyStubServiceKey",
    },
  },
});
