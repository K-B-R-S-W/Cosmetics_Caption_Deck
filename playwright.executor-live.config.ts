import { defineConfig } from "@playwright/test";

const enabled = process.env.RUN_LIVE_DB_TESTS === "1"
  && process.env.RUN_EXECUTOR_GATE === "1";
const baseURL = enabled && process.env.PREVIEW_URL
  ? process.env.PREVIEW_URL
  : "http://127.0.0.1:3000";
const bypassSecret = enabled
  ? process.env.VERCEL_AUTOMATION_BYPASS_SECRET
  : undefined;

export default defineConfig({
  testDir: "./tests",
  testMatch: /transcription-executor-gate\.spec\.ts$/,
  timeout: 30 * 60 * 1000,
  workers: 1,
  use: {
    baseURL,
    headless: true,
    extraHTTPHeaders: bypassSecret
      ? {
          "x-vercel-protection-bypass": bypassSecret,
          "x-vercel-set-bypass-cookie": "true",
        }
      : undefined,
  },
});
