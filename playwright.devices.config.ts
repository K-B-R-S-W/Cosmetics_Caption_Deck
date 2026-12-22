import { defineConfig, devices } from "@playwright/test";
import base from "./playwright.config";

// The redesigned editor on Safari's engine (WebKit) and on phone-sized screens.
// npm run test:e2e:devices
export default defineConfig({
  ...base,
  testDir: "./tests/v2",
  testMatch: /(editor-basic|editor-advanced|smart-styles|projects-v2)\.spec\.ts$/,
  testIgnore: undefined,
  projects: [
    { name: "safari", use: { ...devices["Desktop Safari"], storageState: base.use?.storageState } },
    { name: "iphone", use: { ...devices["iPhone 14"], storageState: base.use?.storageState } },
    { name: "android", use: { ...devices["Pixel 7"], storageState: base.use?.storageState } },
  ],
});
