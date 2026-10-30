import "server-only";
import { createAdminClient } from "../supabase/admin";
import { ProviderKeyError } from "./config";
import type { EncryptedKey } from "./crypto";

export type KeyStatus = { last4: string; status: "active" | "rejected"; updated_at: string };
export type StoredKey = EncryptedKey & KeyStatus;
export type KeyRepository = {
  status(ownerId: string): Promise<KeyStatus | null>;
  save(ownerId: string, key: EncryptedKey & { last4: string }): Promise<void>;
  remove(ownerId: string): Promise<void>;
};
export function providerKeyRepository(): KeyRepository {
  const admin = createAdminClient();
  return {
    async status(ownerId) {
      const { data, error } = await admin.from("provider_keys").select("last4,status,updated_at").eq("user_id", ownerId).eq("provider", "gemini").maybeSingle();
      if (error) throw new ProviderKeyError("KEY_UNAVAILABLE");
      return data as KeyStatus | null;
    },
    async save(ownerId, key) {
      const at = new Date().toISOString();
      const { error } = await admin.from("provider_keys").upsert({ user_id: ownerId, provider: "gemini", ...key, status: "active", updated_at: at, last_validated_at: at }, { onConflict: "user_id,provider" });
      if (error) throw new ProviderKeyError("KEY_UNAVAILABLE");
    },
    async remove(ownerId) {
      const { error } = await admin.from("provider_keys").delete().eq("user_id", ownerId).eq("provider", "gemini");
      if (error) throw new ProviderKeyError("KEY_UNAVAILABLE");
    },
  };
}
