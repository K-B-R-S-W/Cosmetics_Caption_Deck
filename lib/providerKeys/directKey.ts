import "server-only";

import { createAdminClient } from "../supabase/admin";
import { ownKeyEnabled, ProviderKeyError } from "./config";
import { createJobKeySelection, type ExecutionKeyRepository } from "./execution";
import type { StoredKey } from "./repository";

function adminRepository(): ExecutionKeyRepository {
  const admin = createAdminClient();
  const row = async (ownerId: string): Promise<StoredKey | null> => {
    const { data, error } = await admin.from("provider_keys").select("ciphertext,iv,auth_tag,key_version,last4,status,updated_at").eq("user_id", ownerId).eq("provider", "gemini").maybeSingle();
    if (error) throw new ProviderKeyError("KEY_UNAVAILABLE");
    return data as StoredKey | null;
  };
  return {
    // There is no job here: a person with a saved, working key pays with it.
    jobMode: async (ownerId) => (await row(ownerId))?.status === "active" ? "own" : "shared",
    encrypted: row,
    async reject(ownerId, ciphertext) {
      const { error } = await admin.from("provider_keys").update({ status: "rejected", updated_at: new Date().toISOString() }).eq("user_id", ownerId).eq("provider", "gemini").eq("ciphertext", ciphertext);
      if (error) throw new ProviderKeyError("KEY_UNAVAILABLE");
    },
  };
}

/** The key for a single request made straight from a route (no transcription job). */
export function createDirectKeySelection(
  ownerId: string,
  options: Readonly<{ sharedKey: () => string; repository?: ExecutionKeyRepository; enabled?: () => boolean; master?: () => string | undefined }>,
) {
  const enabled = options.enabled ?? ownKeyEnabled;
  let repository = options.repository;
  const lazy: ExecutionKeyRepository = {
    jobMode: async (owner) => enabled() ? (repository ??= adminRepository()).jobMode(owner, "") : "shared",
    encrypted: (owner) => (repository ??= adminRepository()).encrypted(owner),
    reject: (owner, ciphertext) => (repository ??= adminRepository()).reject(owner, ciphertext),
  };
  return createJobKeySelection({ ownerId, jobId: "", repository: lazy, sharedKey: options.sharedKey, enabled, master: options.master });
}
