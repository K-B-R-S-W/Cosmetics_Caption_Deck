import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import {
  assertLiveTestEnvironment,
  isLiveDatabaseTestEnabled,
} from "@/lib/security/liveTestGate";
import { DEFAULT_GEMINI_MODEL } from "@/lib/transcription/geminiModel";

function loadEnv(): void {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) process.loadEnvFile(envPath);
}

const liveEnabled = isLiveDatabaseTestEnabled(process.env);
if (liveEnabled) {
  loadEnv();
  assertLiveTestEnvironment(
    process.env,
    [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
    ],
    "Step 7 executor lifecycle live suite",
  );
}

const suite = liveEnabled ? describe : describe.skip;
const AUDIO_BYTES = 44;

type ReservationRow = {
  outcome_code: string;
  reserved_job_id: string;
  reserved_audio_path: string;
};

type OutcomeRow = { outcome_code: string };
type FailureOutcomeRow = OutcomeRow & {
  retry_until: string | null;
  cleanup_audio_path: string | null;
};
type CompletionOutcomeRow = OutcomeRow & { cleanup_token: string };

function emptyPcmWav(): Buffer {
  const bytes = Buffer.alloc(AUDIO_BYTES);
  bytes.write("RIFF", 0);
  bytes.writeUInt32LE(36, 4);
  bytes.write("WAVE", 8);
  bytes.write("fmt ", 12);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(16_000, 24);
  bytes.writeUInt32LE(32_000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  return bytes;
}

suite("Step 7 executor lifecycle", () => {
  let admin: SupabaseClient;
  let anon: SupabaseClient;
  let userClient: SupabaseClient;
  let userId = "";
  let otherUserId = "";
  let projectId = "";
  let originalCapacity: Record<string, unknown>;
  const password = "Step7LiveTest!123";

  async function reserve(): Promise<ReservationRow> {
    const { data, error } = await admin.rpc("reserve_transcription_job", {
      p_user_id: userId,
      p_project_id: projectId,
      p_expected_audio_bytes: AUDIO_BYTES,
      p_idempotency_key: randomUUID(),
      p_model: DEFAULT_GEMINI_MODEL,
    }).single();
    if (error) throw error;
    return data as ReservationRow;
  }

  async function upload(job: ReservationRow): Promise<void> {
    const uploaded = await admin.storage
      .from("transcription-audio")
      .upload(job.reserved_audio_path, emptyPcmWav(), {
        contentType: "audio/wav",
        upsert: false,
      });
    if (uploaded.error) throw uploaded.error;
  }

  async function claim(jobId: string, ownerId = userId) {
    return admin.rpc("claim_transcription_job", {
      p_user_id: ownerId,
      p_job_id: jobId,
      p_lease_owner: randomUUID(),
    }).single();
  }

  async function resetOwnedState(): Promise<void> {
    const rows = await admin
      .from("transcription_jobs")
      .select("audio_path")
      .in("owner_id", [userId, otherUserId]);
    const objectPaths = (rows.data ?? [])
      .map((row) => row.audio_path as string | null)
      .filter((value): value is string => Boolean(value));
    if (objectPaths.length > 0) {
      await admin.storage.from("transcription-audio").remove(objectPaths);
    }
    await admin.from("transcription_jobs").delete().in("owner_id", [userId, otherUserId]);
    await admin.from("transcription_reservation_attempts").delete().in("owner_id", [userId, otherUserId]);
    await admin.from("user_usage_daily").delete().in("user_id", [userId, otherUserId]);
    await admin.from("transcription_storage_capacity").update(originalCapacity).eq("singleton", true);
  }

  beforeAll(async () => {
    admin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    anon = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const stamp = `${Date.now()}-${randomUUID().slice(0, 8)}`;
    const first = await admin.auth.admin.createUser({
      email: `step7-a-${stamp}@captiondeck.local`, password, email_confirm: true,
    });
    const second = await admin.auth.admin.createUser({
      email: `step7-b-${stamp}@captiondeck.local`, password, email_confirm: true,
    });
    if (first.error) throw first.error;
    if (second.error) throw second.error;
    userId = first.data.user.id;
    otherUserId = second.data.user.id;
    userClient = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const signedIn = await userClient.auth.signInWithPassword({
      email: `step7-a-${stamp}@captiondeck.local`, password,
    });
    if (signedIn.error) throw signedIn.error;
    const project = await admin.from("projects")
      .insert({ owner_id: userId, title: "Step 7 live" }).select("id").single();
    if (project.error) throw project.error;
    projectId = project.data.id;
    const capacity = await admin.from("transcription_storage_capacity").select("*").single();
    if (capacity.error) throw capacity.error;
    originalCapacity = capacity.data;
  });

  beforeEach(resetOwnedState);

  afterAll(async () => {
    if (!admin) return;
    await resetOwnedState();
    await admin.from("projects").delete().eq("id", projectId);
    await admin.auth.admin.deleteUser(userId);
    await admin.auth.admin.deleteUser(otherUserId);
  });

  it("denies every executor mutation RPC to anon and authenticated roles", async () => {
    const calls: Array<[string, Record<string, unknown>]> = [
      ["claim_transcription_job", { p_user_id: userId, p_job_id: randomUUID(), p_lease_owner: randomUUID() }],
      ["retry_transcription_job", { p_user_id: userId, p_job_id: randomUUID(), p_lease_owner: randomUUID() }],
      ["complete_transcription_job", { p_job_id: randomUUID(), p_lease_owner: randomUUID(), p_result_document: {}, p_result_metadata: {} }],
      ["fail_transcription_job", { p_job_id: randomUUID(), p_lease_owner: randomUUID(), p_error_code: "PROVIDER_FAILED" }],
    ];
    for (const [name, args] of calls) {
      expect((await anon.rpc(name, args)).error).not.toBeNull();
      expect((await userClient.rpc(name, args)).error).not.toBeNull();
    }
  });

  it("does not disclose or claim another user's job", async () => {
    const job = await reserve();
    await upload(job);
    const result = await claim(job.reserved_job_id, otherUserId);
    expect(result.error).toBeNull();
    expect((result.data as OutcomeRow | null)?.outcome_code).toBe("JOB_NOT_FOUND");
  });

  it("allows exactly one of two concurrent initial claims", async () => {
    const job = await reserve();
    await upload(job);
    const [first, second] = await Promise.all([
      claim(job.reserved_job_id),
      claim(job.reserved_job_id),
    ]);
    if (first.error) throw first.error;
    if (second.error) throw second.error;
    expect([
      (first.data as OutcomeRow).outcome_code,
      (second.data as OutcomeRow).outcome_code,
    ].sort()).toEqual([
      "ALREADY_PROCESSING", "CLAIMED",
    ]);
  });

  it("retries once without reserving quota twice and then completes", async () => {
    const job = await reserve();
    await upload(job);
    const firstLease = randomUUID();
    const first = await admin.rpc("claim_transcription_job", {
      p_user_id: userId,
      p_job_id: job.reserved_job_id,
      p_lease_owner: firstLease,
    }).single();
    if (first.error) throw first.error;
    const failed = await admin.rpc("fail_transcription_job", {
      p_job_id: job.reserved_job_id,
      p_lease_owner: firstLease,
      p_error_code: "PROVIDER_FAILED",
    }).single();
    if (failed.error) throw failed.error;
    const afterFailure = await admin.from("user_usage_daily")
      .select("reserved_count,reserved_audio_bytes,completed_count,completed_audio_bytes")
      .eq("user_id", userId).single();
    expect(afterFailure.data).toMatchObject({
      reserved_count: 0,
      reserved_audio_bytes: 0,
      completed_count: 0,
      completed_audio_bytes: 0,
    });

    const retryLease = randomUUID();
    const retry = await admin.rpc("retry_transcription_job", {
      p_user_id: userId,
      p_job_id: job.reserved_job_id,
      p_lease_owner: retryLease,
    }).single();
    if (retry.error) throw retry.error;
    expect((retry.data as OutcomeRow).outcome_code).toBe("CLAIMED");
    const afterRetryClaim = await admin.from("user_usage_daily")
      .select("reserved_count,reserved_audio_bytes,completed_count,completed_audio_bytes")
      .eq("user_id", userId).single();
    expect(afterRetryClaim.data).toEqual(afterFailure.data);

    const completed = await admin.rpc("complete_transcription_job", {
      p_job_id: job.reserved_job_id,
      p_lease_owner: retryLease,
      p_result_document: { version: 1, captions: [] },
      p_result_metadata: { model: DEFAULT_GEMINI_MODEL },
    }).single();
    if (completed.error) throw completed.error;
    const finalUsage = await admin.from("user_usage_daily")
      .select("reserved_count,reserved_audio_bytes,completed_count,completed_audio_bytes")
      .eq("user_id", userId).single();
    expect(finalUsage.data).toMatchObject({
      reserved_count: 0,
      reserved_audio_bytes: 0,
      completed_count: 1,
      completed_audio_bytes: AUDIO_BYTES,
    });
  });

  it("ends an older retry window when a new reservation is made", async () => {
    const oldJob = await reserve();
    await upload(oldJob);
    const lease = randomUUID();
    const first = await admin.rpc("claim_transcription_job", {
      p_user_id: userId, p_job_id: oldJob.reserved_job_id, p_lease_owner: lease,
    }).single();
    if (first.error) throw first.error;
    const failed = await admin.rpc("fail_transcription_job", {
      p_job_id: oldJob.reserved_job_id, p_lease_owner: lease, p_error_code: "PROVIDER_FAILED",
    }).single();
    if (failed.error) throw failed.error;
    expect((failed.data as FailureOutcomeRow).retry_until).not.toBeNull();

    const replacement = await reserve();
    expect(replacement.outcome_code).toBe("RESERVED");
    const oldState = await admin.from("transcription_jobs")
      .select("retry_available_until,cleanup_pending,cleanup_next_attempt_at")
      .eq("id", oldJob.reserved_job_id).single();
    expect(oldState.data?.retry_available_until).toBeNull();
    expect(oldState.data?.cleanup_pending).toBe(true);
    expect(Date.parse(oldState.data!.cleanup_next_attempt_at)).toBeLessThanOrEqual(Date.now() + 5_000);
    const retry = await admin.rpc("retry_transcription_job", {
      p_user_id: userId, p_job_id: oldJob.reserved_job_id, p_lease_owner: randomUUID(),
    }).single();
    expect(retry.error).toBeNull();
    expect((retry.data as OutcomeRow).outcome_code).toBe("RETRY_NOT_AVAILABLE");
  });

  it("routes an expired processing lease through retry, then immediate cleanup", async () => {
    const job = await reserve();
    await upload(job);
    const firstLease = randomUUID();
    const first = await admin.rpc("claim_transcription_job", {
      p_user_id: userId, p_job_id: job.reserved_job_id, p_lease_owner: firstLease,
    }).single();
    if (first.error) throw first.error;
    await admin.from("transcription_jobs")
      .update({ lease_expiry: new Date(Date.now() - 10 * 60_000).toISOString() })
      .eq("id", job.reserved_job_id);
    const recovered = await admin.rpc("recover_stale_leases");
    expect(recovered.error).toBeNull();
    expect(Number(recovered.data)).toBeGreaterThanOrEqual(1);

    const timedOut = await admin.from("transcription_jobs")
      .select("status,retry_available_until,cleanup_pending,cleanup_next_attempt_at")
      .eq("id", job.reserved_job_id).single();
    expect(timedOut.data?.status).toBe("timed_out");
    expect(timedOut.data?.retry_available_until).not.toBeNull();
    expect(timedOut.data?.cleanup_pending).toBe(true);

    const retryLease = randomUUID();
    const retry = await admin.rpc("retry_transcription_job", {
      p_user_id: userId, p_job_id: job.reserved_job_id, p_lease_owner: retryLease,
    }).single();
    expect(retry.error).toBeNull();
    expect((retry.data as OutcomeRow).outcome_code).toBe("CLAIMED");
    const finalFailure = await admin.rpc("fail_transcription_job", {
      p_job_id: job.reserved_job_id, p_lease_owner: retryLease, p_error_code: "PROVIDER_FAILED",
    }).single();
    expect(finalFailure.error).toBeNull();
    expect((finalFailure.data as FailureOutcomeRow).retry_until).toBeNull();
    expect((finalFailure.data as FailureOutcomeRow).cleanup_audio_path).toBe(job.reserved_audio_path);
  });

  it("rejects retry after its window expires and leaves cleanup due", async () => {
    const job = await reserve();
    await upload(job);
    const lease = randomUUID();
    await admin.rpc("claim_transcription_job", {
      p_user_id: userId, p_job_id: job.reserved_job_id, p_lease_owner: lease,
    });
    const failed = await admin.rpc("fail_transcription_job", {
      p_job_id: job.reserved_job_id, p_lease_owner: lease, p_error_code: "PROVIDER_FAILED",
    }).single();
    if (failed.error) throw failed.error;
    const past = new Date(Date.now() - 10 * 60_000).toISOString();
    const backdated = await admin.from("transcription_jobs")
      .update({ retry_available_until: past, cleanup_next_attempt_at: past })
      .eq("id", job.reserved_job_id).select("id");
    if (backdated.error) throw backdated.error;
    expect(backdated.data).toHaveLength(1);
    const retry = await admin.rpc("retry_transcription_job", {
      p_user_id: userId, p_job_id: job.reserved_job_id, p_lease_owner: randomUUID(),
    }).single();
    expect(retry.error).toBeNull();
    expect((retry.data as OutcomeRow).outcome_code).toBe("RETRY_NOT_AVAILABLE");
    const state = await admin.from("transcription_jobs")
      .select("cleanup_pending,cleanup_next_attempt_at")
      .eq("id", job.reserved_job_id).single();
    expect(state.data?.cleanup_pending).toBe(true);
    expect(Date.parse(state.data!.cleanup_next_attempt_at)).toBeLessThanOrEqual(Date.now());
  });

  it("releases storage capacity exactly once after completed audio deletion", async () => {
    const baseline = Number(originalCapacity.reserved_bytes);
    const job = await reserve();
    await upload(job);
    const lease = randomUUID();
    await admin.rpc("claim_transcription_job", {
      p_user_id: userId, p_job_id: job.reserved_job_id, p_lease_owner: lease,
    });
    const completed = await admin.rpc("complete_transcription_job", {
      p_job_id: job.reserved_job_id,
      p_lease_owner: lease,
      p_result_document: { version: 1, captions: [] },
      p_result_metadata: { model: DEFAULT_GEMINI_MODEL },
    }).single();
    if (completed.error) throw completed.error;
    const afterComplete = await admin.from("transcription_storage_capacity")
      .select("reserved_bytes").single();
    expect(Number(afterComplete.data?.reserved_bytes)).toBeGreaterThan(baseline);
    await admin.storage.from("transcription-audio").remove([job.reserved_audio_path]);
    const first = await admin.rpc("mark_storage_cleanup_succeeded", {
      p_job_id: job.reserved_job_id,
      p_claim_token: (completed.data as CompletionOutcomeRow).cleanup_token,
    });
    const second = await admin.rpc("mark_storage_cleanup_succeeded", {
      p_job_id: job.reserved_job_id,
      p_claim_token: (completed.data as CompletionOutcomeRow).cleanup_token,
    });
    expect(first.data).toBe(true);
    expect(second.data).toBe(false);
    const afterCleanup = await admin.from("transcription_storage_capacity")
      .select("reserved_bytes").single();
    expect(Number(afterCleanup.data?.reserved_bytes)).toBe(baseline);
  });
});
