import { expect, it } from "vitest";
import { readProviderFailureDiagnostics } from "./providerFailureDiagnostics";

it("allowlists diagnostic data for failure responses and gate reports", () => {
  const input = { providerStatus: 504, providerAttempts: 3, fallbackTried: false, body: "private body", url: "private URL", key: "private key" };
  const expected = { providerStatus: 504, providerAttempts: 3, fallbackTried: false };
  expect(readProviderFailureDiagnostics(input)).toEqual(expected);
});
it.each([null, {}, { providerAttempts: 5, fallbackTried: true }, { providerAttempts: "3", fallbackTried: false }, { providerAttempts: 1, fallbackTried: "false" }])("rejects malformed attempt/fallback diagnostics %#", (input) => {
  expect(readProviderFailureDiagnostics(input)).toBeUndefined();
});
it.each(["504", 99, 600, NaN, "private value"])("drops invalid provider status %s", (providerStatus) => {
  expect(readProviderFailureDiagnostics({ providerStatus, providerAttempts: 1, fallbackTried: false })).toEqual({ providerAttempts: 1, fallbackTried: false });
});
