import { describe, expect, it, vi } from "vitest";
import { encryptProviderKey } from "./crypto";
import { createDirectKeySelection } from "./directKey";

const master = Buffer.alloc(32, 7).toString("base64");
const stored = () => ({ ...encryptProviderKey("personal-test-key", "owner", master), last4: "-key", status: "active" as const, updated_at: "" });
const repository = (mode: "own" | "shared") => ({
  jobMode: vi.fn().mockResolvedValue(mode), encrypted: vi.fn().mockImplementation(async () => stored()), reject: vi.fn(),
});
const make = (mode: "own" | "shared", enabled = true) => {
  const repo = repository(mode);
  return { repo, selection: createDirectKeySelection("owner", { sharedKey: () => "shared-test-key", repository: repo, enabled: () => enabled, master: () => master }) };
};

describe("createDirectKeySelection", () => {
  it("uses the shared key while own keys are off, without reading anyone's key", async () => {
    const { repo, selection } = make("own", false);
    expect(await selection.get()).toEqual({ apiKey: "shared-test-key", mode: "shared" });
    expect(repo.jobMode).not.toHaveBeenCalled();
  });
  it("uses the person's own key when they have one", async () => {
    expect(await make("own").selection.get()).toEqual({ apiKey: "personal-test-key", mode: "own" });
    expect((await make("shared").selection.get()).mode).toBe("shared");
  });
  it("marks a refused personal key as rejected and never falls back", async () => {
    const { repo, selection } = make("own");
    await selection.get();
    await expect(selection.rejectIfUnauthorized(403)).rejects.toMatchObject({ code: "KEY_REJECTED" });
    expect(repo.reject).toHaveBeenCalledOnce();
  });
});
