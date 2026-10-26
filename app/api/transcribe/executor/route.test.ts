import { afterEach, expect, it, vi } from "vitest";
import { POST } from "./route";
afterEach(() => vi.unstubAllEnvs());
it.each([["production", 403], ["preview", 410], ["development", 410]] as const)("closes the obsolete spike in %s", async (environment, status) => {
  vi.stubEnv("VERCEL_ENV", environment);
  const response = await POST();
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({ errorCode: "SPIKE_EXECUTOR_DISABLED", error: "Use the authenticated transcription flow." });
});
