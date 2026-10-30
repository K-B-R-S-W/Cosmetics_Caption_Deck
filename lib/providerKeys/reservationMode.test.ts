import { afterEach, describe, expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { reservationKeyMode } from "./reservationMode";
const mocks = vi.hoisted(() => ({ admin: vi.fn(), report: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.admin }));
vi.mock("@/lib/monitoring/server", () => ({ reportServer: mocks.report }));
import { createReservationPost } from "../../app/api/transcription/reservations/route";
import { createJobStatusGet } from "../../app/api/transcription/jobs/[jobId]/route";
import { SAFE_JOB_STATUS_COLUMNS } from "../transcription/jobStatus";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });
const owner = "11111111-1111-4111-8111-111111111111", project = "22222222-2222-4222-8222-222222222222", job = "33333333-3333-4333-8333-333333333333";
const verify = async () => ({ id: owner } as User);
const payload = { projectId: project, idempotencyKey: "44444444-4444-4444-8444-444444444444", expectedAudioBytes: 200, source: { sourceBytes: 1000, sourceType: "video/mp4", durationSeconds: 2 } };
const upload = { outcome_code: "RESERVED", reserved_job_id: job, reserved_project_id: project, reserved_audio_path: "offline/path", reserved_expected_audio_bytes: 200, reserved_status: "reserved", reserved_upload_deadline_at: "2050-01-01T00:00:00Z", reserved_expires_at: "2050-01-02T00:00:00Z", replayed: false };
function adapter(enabled: boolean, options: { statusRow?: Record<string, unknown>; active?: boolean; rpcRow?: unknown } = {}) {
  vi.stubEnv("OWN_KEY_ENABLED", enabled ? "true" : "false");
  vi.stubEnv("GEMINI_MODEL", "gemini-3.1-pro-preview");
  mocks.report.mockReset();
  const selects: Array<[string, string]> = [], tables: string[] = [];
  const rpc = vi.fn((_name: string, _args: Record<string, unknown>) => ({ single: async () => ({ data: options.rpcRow ?? upload, error: null }) }));
  mocks.admin.mockReturnValue({ rpc, storage: { from: () => ({ createSignedUploadUrl: async () => ({ data: { token: "offline-upload-capability" }, error: null }) }) }, from(table: string) {
    tables.push(table); let columns = "";
    const builder = { select(value: string) { columns = value; selects.push([table, value]); return builder; }, eq: () => builder, is: () => builder, in: () => builder, async maybeSingle() {
      if (table === "provider_keys") return { data: { status: options.active === false ? "rejected" : "active" }, error: null };
      if (table === "projects") return { data: { id: project }, error: null };
      if (columns === "key_mode") return { data: null, error: null };
      if (columns === "id,upload_deadline_at") return { data: { id: job, upload_deadline_at: upload.reserved_upload_deadline_at }, error: null };
      const row = options.statusRow ?? { id: job, status: "failed", error_code: "PROVIDER_FAILED", attempt_count: 1, cleanup_pending: true, retry_available_until: null, key_mode: "own" };
      return { data: Object.fromEntries(Object.entries(row).filter(([key]) => columns.split(",").includes(key))), error: null };
    } }; return builder;
  } });
  return { selects, tables, rpc };
}
const reserveRequest = () => new Request("https://offline.invalid/api/transcription/reservations", { method: "POST", body: JSON.stringify(payload) });
const expectedRpcArguments = { p_user_id: owner, p_project_id: project, p_expected_audio_bytes: payload.expectedAudioBytes, p_idempotency_key: payload.idempotencyKey, p_model: "gemini-3.1-pro-preview", p_source_bytes: payload.source.sourceBytes, p_source_type: payload.source.sourceType, p_duration_seconds: payload.source.durationSeconds };

describe("flag-off production adapters on the pre-migration schema", () => {
  it("uses exactly the legacy status projection and response without own fields or provider-key reads", async () => {
    const f = adapter(false);
    const response = await createJobStatusGet({ verify })(new Request("https://offline.invalid"), { params: Promise.resolve({ jobId: job }) });
    expect(response.status).toBe(200); expect(f.selects).toEqual([["transcription_jobs", SAFE_JOB_STATUS_COLUMNS]]); expect(f.tables).toEqual(["transcription_jobs"]);
    expect(await response.json()).toEqual({ job: { id: job, status: "failed", error_code: "PROVIDER_FAILED", attempt_count: 1, cleanup_pending: true, retry_available_until: null, retryAvailable: false } });
  });
  it("uses only the legacy reservation RPC and preserves the exact existing response shape", async () => {
    const f = adapter(false); const response = await createReservationPost({ verify })(reserveRequest());
    expect(response.status).toBe(201); expect(f.rpc).toHaveBeenCalledOnce(); expect(f.rpc.mock.calls[0][0]).toBe("reserve_transcription_media");
    expect(f.rpc.mock.calls[0][1]).toEqual(expectedRpcArguments);
    expect(f.tables).not.toContain("provider_keys"); expect(f.selects.every(([, columns]) => !columns.includes("key_mode"))).toBe(true);
    expect(await response.json()).toEqual({ jobId: job, projectId: project, bucket: "transcription-audio", objectPath: "offline/path", uploadToken: "offline-upload-capability", expiresInSeconds: 7200, uploadDeadlineAt: upload.reserved_upload_deadline_at, mediaExpiresAt: upload.reserved_expires_at, replayed: false });
  });
  it("flag on selects job mode and maps an own failure without returning key metadata", async () => {
    const f = adapter(true, { active: false });
    const response = await createJobStatusGet({ verify })(new Request("https://offline.invalid"), { params: Promise.resolve({ jobId: job }) });
    expect(f.selects).toEqual([["transcription_jobs", `${SAFE_JOB_STATUS_COLUMNS},key_mode`], ["provider_keys", "status"]]);
    expect(await response.json()).toEqual({ job: { id: job, status: "failed", error_code: "OWN_KEY_REJECTED", attempt_count: 1, cleanup_pending: true, retry_available_until: null, key_mode: "own", retryAvailable: false } });
  });
  it.each([true, false])("flag on chooses the own RPC only for an active key (%s)", async active => {
    const f = adapter(true, { active }); const response = await createReservationPost({ verify })(reserveRequest());
    expect(response.status).toBe(201); expect(f.rpc).toHaveBeenCalledOnce(); expect(f.rpc.mock.calls[0][0]).toBe(active ? "reserve_own_transcription_media" : "reserve_transcription_media");
    expect(f.rpc.mock.calls[0][1]).toEqual(expectedRpcArguments);
    expect(f.tables).toContain("provider_keys"); expect((await response.json()).key_mode).toBe(active ? "own" : "shared");
  });
  it.each([{ status: 7, key_mode: "own" }, { status: "failed", key_mode: "invalid" }])("malformed mode/status stays on the non-own mapping path: %j", async fields => {
    const row = { id: job, error_code: "PROVIDER_FAILED", ...fields }; const f = adapter(true, { statusRow: row });
    const response = await createJobStatusGet({ verify })(new Request("https://offline.invalid"), { params: Promise.resolve({ jobId: job }) });
    expect(response.status).toBe(200); expect(f.tables).not.toContain("provider_keys"); expect((await response.json()).job.error_code).toBe("PROVIDER_FAILED");
  });
  it("narrows OWN_KEY_UNAVAILABLE to a fixed safe own error without retrying a shared reservation", async () => {
    const f = adapter(true, { rpcRow: { outcome_code: "OWN_KEY_UNAVAILABLE" } }); const response = await createReservationPost({ verify })(reserveRequest());
    expect(response.status).toBe(503); expect(f.rpc).toHaveBeenCalledOnce(); expect(f.rpc.mock.calls[0][0]).toBe("reserve_own_transcription_media");
    expect(f.rpc.mock.calls[0][1]).toEqual(expectedRpcArguments);
    expect(await response.json()).toEqual({ error: "Your own API key is unavailable. Update it in Settings. No shared-key fallback was used.", errorCode: "OWN_KEY_UNAVAILABLE", key_mode: "own" });
    expect(mocks.report).toHaveBeenCalledWith("reservation_own", { code: "RESERVATION_FAILED", stage: "reservation", key_mode: "own", providerStatus: 503 });
  });
});
describe("reservation payer and replay fencing", () => {
  it("flag off uses the original shared path without provider-key reads", async () => {
    const existing = vi.fn(), active = vi.fn();
    expect(await reservationKeyMode({ existing, active, enabled: () => false })).toBe("shared"); expect(existing).not.toHaveBeenCalled(); expect(active).not.toHaveBeenCalled();
  });
  it.each([true, false])("new jobs select own only for an active account key (%s)", async active => {
    expect(await reservationKeyMode({ existing: async () => null, active: async () => active, enabled: () => true })).toBe(active ? "own" : "shared");
  });
  it.each(["shared", "own"] as const)("replays retain recorded %s mode despite removal/replacement", async mode => {
    const active = vi.fn(); expect(await reservationKeyMode({ existing: async () => mode, active, enabled: () => true })).toBe(mode); expect(active).not.toHaveBeenCalled();
  });
  it("selection failures never silently pick shared", async () => {
    const active = vi.fn(); await expect(reservationKeyMode({ existing: async () => { throw new Error("offline selection failure"); }, active, enabled: () => true })).rejects.toThrow(); expect(active).not.toHaveBeenCalled();
  });
});
