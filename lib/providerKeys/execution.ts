import "server-only";
import { ownKeyEnabled, ProviderKeyError } from "./config";
import { decryptProviderKey } from "./crypto";
import type { StoredKey } from "./repository";

export type KeyMode = "shared" | "own";
export type ExecutionKeyRepository = {
  jobMode(ownerId: string, jobId: string): Promise<KeyMode>;
  encrypted(ownerId: string): Promise<StoredKey | null>;
  reject(ownerId: string, ciphertext: string): Promise<void>;
};
export function createJobKeySelection(input: { ownerId: string; jobId: string; repository: ExecutionKeyRepository; sharedKey: () => string; enabled?: () => boolean; master?: () => string | undefined }) {
  let mode: KeyMode = "shared";
  let row: StoredKey | null = null;
  let selected: { apiKey: string; mode: KeyMode } | undefined;
  return {
    mode: () => mode,
    async get(): Promise<{ apiKey: string; mode: KeyMode }> {
      if (selected) return selected;
      mode = await input.repository.jobMode(input.ownerId, input.jobId);
      if (mode === "shared") { selected = { apiKey: input.sharedKey(), mode }; return selected; }
      // Never consult the shared credential on an own path, even when disabled,
      // removed, rejected, malformed, or unable to decrypt.
      if (!(input.enabled ?? ownKeyEnabled)()) throw new ProviderKeyError("KEY_UNAVAILABLE");
      row = await input.repository.encrypted(input.ownerId);
      if (!row || row.status !== "active") throw new ProviderKeyError(row?.status === "rejected" ? "KEY_REJECTED" : "KEY_UNAVAILABLE");
      const apiKey = input.master ? decryptProviderKey(row, input.ownerId, input.master()) : decryptProviderKey(row, input.ownerId);
      selected = { apiKey, mode }; return selected;
    },
    async rejectIfUnauthorized(status: number | undefined) {
      if (mode === "own" && row && (status === 401 || status === 403)) {
        await input.repository.reject(input.ownerId, row.ciphertext);
        throw Object.assign(new ProviderKeyError("KEY_REJECTED"), { status });
      }
    },
  };
}
