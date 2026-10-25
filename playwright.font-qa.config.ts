import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: /legacy-font-qa\.spec\.ts$/,
  timeout: 180_000,
  use: {
    headless: true,
    viewport: { width: 1600, height: 900 },
  },
});
