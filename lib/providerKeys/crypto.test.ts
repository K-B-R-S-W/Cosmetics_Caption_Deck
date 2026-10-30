import { describe, expect, it } from "vitest";
import { decryptProviderKey, encryptProviderKey, requireEncryptionConfiguration } from "./crypto";
const master = Buffer.alloc(32, 7).toString("base64");
const sentinel = "offline-provider-key-sentinel-123456";
describe("server authenticated provider encryption", () => {
  it("round trips only for the same owner and version", () => {
    const row = encryptProviderKey(sentinel, "owner", master);
    expect(decryptProviderKey(row, "owner", master)).toBe(sentinel);
    expect(JSON.stringify(row)).not.toContain(sentinel);
    expect(() => decryptProviderKey(row, "other-owner", master)).toThrow("KEY_UNAVAILABLE");
    expect(() => decryptProviderKey({ ...row, key_version: 2 }, "owner", master)).toThrow("KEY_UNAVAILABLE");
  });
  it("rejects the wrong master and tampered ciphertext, tag and IV", () => {
    const row = encryptProviderKey(sentinel, "owner", master);
    expect(() => decryptProviderKey(row, "owner", Buffer.alloc(32, 8).toString("base64"))).toThrow("KEY_UNAVAILABLE");
    for (const field of ["ciphertext", "auth_tag", "iv"] as const) {
      const bytes = Buffer.from(row[field], "base64"); bytes[0] ^= 1;
      expect(() => decryptProviderKey({ ...row, [field]: bytes.toString("base64") }, "owner", master)).toThrow("KEY_UNAVAILABLE");
    }
  });
  it("uses fresh 96-bit IVs and 128-bit tags for every encryption", () => {
    const rows = Array.from({ length: 30 }, () => encryptProviderKey(sentinel, "owner", master));
    expect(new Set(rows.map(row => row.iv)).size).toBe(30);
    for (const row of rows) { expect(Buffer.from(row.iv, "base64")).toHaveLength(12); expect(Buffer.from(row.auth_tag, "base64")).toHaveLength(16); }
  });
  it.each(["", "bad", Buffer.alloc(31).toString("base64"), Buffer.alloc(33).toString("base64")])("fails closed for malformed configuration case %s", value => {
    expect(() => requireEncryptionConfiguration(value)).toThrow("KEY_UNAVAILABLE");
    expect(() => encryptProviderKey(sentinel, "owner", value)).toThrow("KEY_UNAVAILABLE");
  });
});
