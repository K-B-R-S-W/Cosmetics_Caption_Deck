import "server-only";
export function ownKeyEnabled(): boolean { return process.env.OWN_KEY_ENABLED === "true"; }
export const OWN_KEY_VERSION = 1;
export class ProviderKeyError extends Error {
  constructor(readonly code: "KEY_UNAVAILABLE" | "KEY_INVALID" | "KEY_REJECTED" | "KEY_VALIDATION_UNAVAILABLE") {
    super(code); this.name = "ProviderKeyError";
  }
}
