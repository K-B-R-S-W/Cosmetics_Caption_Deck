import { afterEach, describe, expect, it, vi } from "vitest";
import { createJobKeySelection, type ExecutionKeyRepository } from "./execution";
import { encryptProviderKey } from "./crypto";
import { sanitizeEvent } from "../monitoring/schema";
import { getTranscriptionFailureMessage } from "../transcription/client";

const master = Buffer.alloc(32, 19).toString("base64");
const marker = "SENTINEL-OWN-EXECUTION-7c1e";
const row = () => ({ ...encryptProviderKey(marker, "account-a", master), last4: "7c1e", status: "active" as const, updated_at: "2026-10-30T00:00:00Z" });
function fixture(mode: "shared" | "own" = "own") {
  const repository: ExecutionKeyRepository = { jobMode: vi.fn(async () => mode), encrypted: vi.fn(async () => row()), reject: vi.fn(async () => undefined) };
  const sharedKey = vi.fn(() => "SENTINEL-SHARED-EXECUTION-7c1e");
  return { repository, sharedKey, input: { ownerId: "account-a", jobId: "job-a", repository, sharedKey, enabled: () => true, master: () => master } };
}
afterEach(() => vi.restoreAllMocks());
describe("recorded executor payer selection", () => {
  it("decrypts an own job only for its verified owner and never reads shared credentials", async () => {
    const f = fixture(); const selection = createJobKeySelection(f.input);
    expect(await selection.get()).toEqual({ apiKey: marker, mode: "own" });
    expect(f.repository.jobMode).toHaveBeenCalledWith("account-a", "job-a"); expect(f.repository.encrypted).toHaveBeenCalledWith("account-a"); expect(f.sharedKey).not.toHaveBeenCalled();
  });
  it("shared jobs use the shared key without reading ciphertext, even if the account has a key", async () => {
    const f = fixture("shared"); const selection = createJobKeySelection(f.input);
    expect((await selection.get()).mode).toBe("shared"); expect(f.sharedKey).toHaveBeenCalledOnce(); expect(f.repository.encrypted).not.toHaveBeenCalled();
  });
  it.each(["removed", "rejected", "decrypt", "disabled", "missing-master"])("an own %s failure never falls back", async kind => {
    const f = fixture();
    if (kind === "removed") vi.mocked(f.repository.encrypted).mockResolvedValue(null);
    if (kind === "rejected") vi.mocked(f.repository.encrypted).mockResolvedValue({ ...row(), status: "rejected" });
    const selection = createJobKeySelection({ ...f.input, enabled: () => kind !== "disabled", master: () => kind === "decrypt" ? Buffer.alloc(32, 20).toString("base64") : kind === "missing-master" ? "" : master });
    await expect(selection.get()).rejects.toThrow(kind === "rejected" ? "KEY_REJECTED" : "KEY_UNAVAILABLE");
    expect(f.sharedKey).not.toHaveBeenCalled(); expect(selection.mode()).toBe("own");
  });
  it.each([402, 429, 500, 503, 400, undefined])("HTTP %s does not mark an own key rejected", async status => {
    const f = fixture(); const selection = createJobKeySelection(f.input); await selection.get();
    await expect(selection.rejectIfUnauthorized(status)).resolves.toBeUndefined(); expect(f.repository.reject).not.toHaveBeenCalled(); expect(f.sharedKey).not.toHaveBeenCalled();
  });
  it.each([401, 403])("clear unauthorized/forbidden HTTP %s marks only the selected encrypted version", async status => {
    const f = fixture(); const stored = row(); vi.mocked(f.repository.encrypted).mockResolvedValue(stored);
    const selection = createJobKeySelection(f.input); await selection.get();
    await expect(selection.rejectIfUnauthorized(status)).rejects.toThrow("KEY_REJECTED");
    expect(f.repository.reject).toHaveBeenCalledExactlyOnceWith("account-a", stored.ciphertext); expect(f.sharedKey).not.toHaveBeenCalled();
  });
  it("own monitoring events drop complete and fragment sentinels", () => {
    const event = sanitizeEvent("provider_own", { code: "PROVIDER_FAILED", stage: "gemini", key_mode: "own", providerStatus: 429, providerAttempts: 3, apiKey: marker, last4: "7c1e", message: marker, stack: marker });
    expect(event.category).toBe("transcription_own"); expect(event.key_mode).toBe("own"); expect(event.providerAttempts).toBe(3);
    expect(JSON.stringify(event)).not.toContain(marker); expect(JSON.stringify(event)).not.toContain("7c1e");
  });
  it("client failures explicitly explain no shared fallback and rejected-key recovery", () => {
    expect(getTranscriptionFailureMessage("OWN_KEY_REJECTED")).toContain("please update");
    for (const code of ["OWN_KEY_REJECTED", "OWN_KEY_FAILED"]) expect(getTranscriptionFailureMessage(code)).toContain("No shared-key fallback was used");
  });
});
