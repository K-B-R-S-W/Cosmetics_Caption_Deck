import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { OWN_KEY_VERSION, ProviderKeyError } from "./config";

export type EncryptedKey = { ciphertext: string; iv: string; auth_tag: string; key_version: number };
function masterKey(configured = process.env.PROVIDER_KEY_ENCRYPTION_KEY): Buffer {
  if (!configured || !/^[A-Za-z0-9+/]{43}=$/.test(configured)) throw new ProviderKeyError("KEY_UNAVAILABLE");
  const value = Buffer.from(configured, "base64");
  if (value.length !== 32 || value.toString("base64") !== configured) { value.fill(0); throw new ProviderKeyError("KEY_UNAVAILABLE"); }
  return value;
}
export function requireEncryptionConfiguration(configured = process.env.PROVIDER_KEY_ENCRYPTION_KEY) {
  const key = masterKey(configured); key.fill(0);
}
export function encryptProviderKey(plaintext: string, ownerId: string, configured = process.env.PROVIDER_KEY_ENCRYPTION_KEY): EncryptedKey {
  const key = masterKey(configured);
  const bytes = Buffer.from(plaintext, "utf8");
  try {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(`gemini:${ownerId}:${OWN_KEY_VERSION}`));
    return { ciphertext: Buffer.concat([cipher.update(bytes), cipher.final()]).toString("base64"), iv: iv.toString("base64"), auth_tag: cipher.getAuthTag().toString("base64"), key_version: OWN_KEY_VERSION };
  } catch { throw new ProviderKeyError("KEY_UNAVAILABLE"); }
  finally { key.fill(0); bytes.fill(0); }
}
// Call only inside the server executor selection path; settings never decrypt.
export function decryptProviderKey(value: EncryptedKey, ownerId: string, configured = process.env.PROVIDER_KEY_ENCRYPTION_KEY): string {
  const key = masterKey(configured);
  let bytes: Buffer | undefined;
  try {
    if (value.key_version !== OWN_KEY_VERSION) throw new Error();
    const iv = Buffer.from(value.iv, "base64"), tag = Buffer.from(value.auth_tag, "base64");
    if (iv.length !== 12 || tag.length !== 16) throw new Error();
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(`gemini:${ownerId}:${value.key_version}`)); decipher.setAuthTag(tag);
    bytes = Buffer.concat([decipher.update(Buffer.from(value.ciphertext, "base64")), decipher.final()]);
    return bytes.toString("utf8");
  } catch { throw new ProviderKeyError("KEY_UNAVAILABLE"); }
  finally { key.fill(0); bytes?.fill(0); }
}
