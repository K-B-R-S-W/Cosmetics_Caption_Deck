import "server-only";
import { ownKeyEnabled, ProviderKeyError } from "./config";
import type { KeyMode } from "./execution";

export async function reservationKeyMode(input: { existing: () => Promise<KeyMode | null>; active: () => Promise<boolean>; enabled?: () => boolean }): Promise<KeyMode> {
  if (!(input.enabled ?? ownKeyEnabled)()) return "shared";
  // A replay keeps its original payer. Removal/replacement cannot reclassify it.
  const existing = await input.existing();
  if (existing === "shared" || existing === "own") return existing;
  if (existing !== null) throw new ProviderKeyError("KEY_UNAVAILABLE");
  return await input.active() ? "own" : "shared";
}
