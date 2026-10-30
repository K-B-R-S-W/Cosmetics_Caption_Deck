import { afterEach, describe, expect, it, vi } from "vitest";
import { encryptProviderKey } from "./crypto";
import { withProviderRetry } from "../transcription/providerRetry";
const sdk = vi.hoisted(() => ({ construct: vi.fn(), generate: vi.fn(), admin: vi.fn() }));
vi.mock("@google/genai", async original => ({ ...await original<typeof import("@google/genai")>(), GoogleGenAI: class {
  models: { generateContent: (input: unknown) => Promise<unknown> };
  constructor({ apiKey }: { apiKey: string }) { sdk.construct(apiKey); this.models = { generateContent: input => sdk.generate(apiKey, input) }; }
} }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: sdk.admin }));
import { createSupabaseExecutorDependencies } from "../transcription/supabaseExecutor";

const master = Buffer.alloc(32, 21).toString("base64"), own = "SENTINEL-INTEGRATION-OWN-7c1e", shared = "SENTINEL-INTEGRATION-SHARED-7c1e";
function setup(mode: "own" | "shared" = "own", tampered = false) {
  vi.stubEnv("OWN_KEY_ENABLED", "true"); vi.stubEnv("PROVIDER_KEY_ENCRYPTION_KEY", master); vi.stubEnv("GEMINI_API_KEY", shared);
  const encrypted = { ...encryptProviderKey(own, "account-a", master), last4: "7c1e", status: "active", updated_at: "2026-10-30T00:00:00Z" };
  if (tampered) encrypted.auth_tag = Buffer.alloc(16).toString("base64");
  const reject = vi.fn(), queries: Array<[string, string, unknown]> = [];
  const rpc = vi.fn().mockReturnValue({ single: async () => ({ data: { outcome_code: "COMPLETED" }, error: null }) });
  sdk.admin.mockReturnValue({ rpc, from(table: string) {
    const builder = { select: () => builder, eq: (field: string, value: unknown) => { queries.push([table, field, value]); return builder; }, update: (value: unknown) => { reject(value); return builder; }, maybeSingle: async () => ({ data: table === "transcription_jobs" ? { key_mode: mode } : encrypted, error: null }), then: (resolve: (value: unknown) => unknown) => Promise.resolve({ error: null }).then(resolve) };
    return builder;
  } });
  sdk.construct.mockClear(); sdk.generate.mockReset();
  return { reject, rpc, queries };
}
const args = { audioBase64: "offline-audio", prompt: "offline-prompt", signal: new AbortController().signal, timeoutMs: 60000 };
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
describe("production adapter own-key execution", () => {
  it.each([402, 429, 500, 503])("HTTP %s including fallback-model attempts never constructs a shared client", async status => {
    const f = setup(); sdk.generate.mockRejectedValue({ status, message: own });
    const deps = createSupabaseExecutorDependencies({ userId: "account-a", jobId: "job-a" });
    await expect(withProviderRetry({ model: "primary", fallbackModel: "fallback", signal: args.signal, deadline: 235000, now: () => 0, sleep: async () => undefined, run: (model, timeoutMs) => deps.generate({ ...args, model, timeoutMs }) })).rejects.toBeDefined();
    expect(sdk.construct.mock.calls.map(([key]) => key)).toEqual([own]);
    expect(sdk.generate).toHaveBeenCalledTimes(status === 402 ? 1 : 4);
    for (const [key] of sdk.generate.mock.calls) expect(key).toBe(own);
    if (status !== 402) expect(sdk.generate.mock.calls.at(-1)![1].model).toBe("fallback");
    expect(deps.keyMode!()).toBe("own"); expect(f.reject).not.toHaveBeenCalled();
    expect(f.queries).toContainEqual(["transcription_jobs", "owner_id", "account-a"]); expect(f.queries).toContainEqual(["provider_keys", "user_id", "account-a"]);
  });
  it.each([401, 403])("HTTP %s rejects only the selected key version and never uses shared", async status => {
    const f = setup(); sdk.generate.mockRejectedValue({ status, message: own });
    const deps = createSupabaseExecutorDependencies({ userId: "account-a", jobId: "job-a" });
    await expect(deps.generate({ ...args, model: "primary" })).rejects.toThrow("KEY_REJECTED");
    expect(sdk.construct.mock.calls.map(([key]) => key)).toEqual([own]); expect(f.reject).toHaveBeenCalledOnce(); expect(f.queries.some(([table, field]) => table === "provider_keys" && field === "ciphertext")).toBe(true);
  });
  it("decrypt failure never constructs any provider client, including shared", async () => {
    setup("own", true); const deps = createSupabaseExecutorDependencies({ userId: "account-a", jobId: "job-a" });
    await expect(deps.generate({ ...args, model: "primary" })).rejects.toThrow("KEY_UNAVAILABLE"); expect(sdk.construct).not.toHaveBeenCalled(); expect(sdk.generate).not.toHaveBeenCalled(); expect(deps.keyMode!()).toBe("own");
  });
  it("recorded shared mode constructs only a shared client", async () => {
    setup("shared"); sdk.generate.mockResolvedValue({ text: "[]" }); const deps = createSupabaseExecutorDependencies({ userId: "account-a", jobId: "job-a" });
    await deps.generate({ ...args, model: "primary" }); expect(sdk.construct.mock.calls.map(([key]) => key)).toEqual([shared]); expect(deps.keyMode!()).toBe("shared");
  });
});
