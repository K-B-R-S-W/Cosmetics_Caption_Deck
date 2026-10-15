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
    "Step 6 reservation live suite",
  );
}

const suite = liveEnabled ? describe : describe.skip;
const AUDIO_BYTES = 7_680_124;
const CEILING_BYTES = 16_777_216;

type RpcRow = {
  outcome_code: string;
  reserved_job_id: string | null;
  reserved_project_id: string | null;
  reserved_audio_path: string | null;
  reserved_expected_audio_bytes: number | null;
  reserved_status: string | null;
  reserved_upload_deadline_at: string | null;
  reserved_expires_at: string | null;
  replayed: boolean;
};

suite("Step 6 atomic reservation and signed upload", () => {
  let admin: SupabaseClient;
  let anon: SupabaseClient;
  let userA: SupabaseClient;
  let userB: SupabaseClient;
  let userAId = "";
  let userBId = "";
  let projectAId = "";
  let projectBId = "";
  let originalConfig: Record<string, unknown>;
  let originalCapacity: Record<string, unknown>;
  const uploadedPaths = new Set<string>();
  const password = "Step6LiveTest!123";

  async function reserve(
    userId: string,
    projectId: string,
    expectedAudioBytes = AUDIO_BYTES,
    idempotencyKey = randomUUID(),
  ): Promise<RpcRow> {
    const { data, error } = await admin
      .rpc("reserve_transcription_job", {
        p_user_id: userId,
        p_project_id: projectId,
        p_expected_audio_bytes: expectedAudioBytes,
        p_idempotency_key: idempotencyKey,
        p_model: DEFAULT_GEMINI_MODEL,
      })
      .single();
    if (error) throw error;
    return data as RpcRow;
  }

  async function backdateUploadDeadline(jobId: string): Promise<void> {
    const { data, error } = await admin
      .from("transcription_jobs")
      .update({
        upload_deadline_at: new Date(Date.now() - 10 * 60 * 1_000).toISOString(),
      })
      .eq("id", jobId)
      .select("id");
    if (error) throw error;
    const updatedCount = data?.length ?? 0;
    if (updatedCount !== 1) {
      throw new Error(`Expected to backdate exactly one job; updated ${updatedCount}`);
    }
  }

  async function resetOwnedState(): Promise<void> {
    if (uploadedPaths.size > 0) {
      await admin.storage
        .from("transcription-audio")
        .remove([...uploadedPaths]);
      uploadedPaths.clear();
    }
    await admin
      .from("transcription_jobs")
      .delete()
      .in("owner_id", [userAId, userBId]);
    await admin
      .from("transcription_reservation_attempts")
      .delete()
      .in("owner_id", [userAId, userBId]);
    await admin
      .from("user_usage_daily")
      .delete()
      .in("user_id", [userAId, userBId]);
    await admin
      .from("transcription_reservation_config")
      .update(originalConfig)
      .eq("singleton", true);
    await admin
      .from("transcription_storage_capacity")
      .update(originalCapacity)
      .eq("singleton", true);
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
    const createdA = await admin.auth.admin.createUser({
      email: `step6-a-${stamp}@captiondeck.local`,
      password,
      email_confirm: true,
    });
    if (createdA.error) throw createdA.error;
    userAId = createdA.data.user.id;

    const createdB = await admin.auth.admin.createUser({
      email: `step6-b-${stamp}@captiondeck.local`,
      password,
      email_confirm: true,
    });
    if (createdB.error) throw createdB.error;
    userBId = createdB.data.user.id;

    userA = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    userB = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
      { auth: { autoRefreshToken: false, persistSession: false } },
    );
    const signedA = await userA.auth.signInWithPassword({
      email: `step6-a-${stamp}@captiondeck.local`,
      password,
    });
    if (signedA.error) throw signedA.error;
    const signedB = await userB.auth.signInWithPassword({
      email: `step6-b-${stamp}@captiondeck.local`,
      password,
    });
    if (signedB.error) throw signedB.error;

    const projectA = await admin
      .from("projects")
      .insert({ owner_id: userAId, title: "Step 6 live A" })
      .select("id")
      .single();
    if (projectA.error) throw projectA.error;
    projectAId = projectA.data.id;

    const projectB = await admin
      .from("projects")
      .insert({ owner_id: userBId, title: "Step 6 live B" })
      .select("id")
      .single();
    if (projectB.error) throw projectB.error;
    projectBId = projectB.data.id;

    const config = await admin
      .from("transcription_reservation_config")
      .select("storage_allocation_bytes, storage_budget_bytes, audio_byte_ceiling, rate_limit_count, rate_limit_window_seconds, daily_job_limit, daily_audio_byte_limit, active_upload_slot_seconds, orphan_retention_seconds")
      .eq("singleton", true)
      .single();
    if (config.error) throw config.error;
    originalConfig = config.data;

    const capacity = await admin
      .from("transcription_storage_capacity")
      .select("reserved_bytes")
      .eq("singleton", true)
      .single();
    if (capacity.error) throw capacity.error;
    originalCapacity = capacity.data;
  }, 30_000);

  beforeEach(async () => {
    await resetOwnedState();
  });

  afterAll(async () => {
    if (!admin) return;
    await resetOwnedState();
    await admin.from("projects").delete().in("id", [projectAId, projectBId]);
    if (userAId) await admin.auth.admin.deleteUser(userAId);
    if (userBId) await admin.auth.admin.deleteUser(userBId);
  }, 30_000);

  it("returns the same non-enumerating denial for foreign and missing projects", async () => {
    const foreign = await reserve(userAId, projectBId);
    const missing = await reserve(userAId, randomUUID());
    expect(foreign.outcome_code).toBe("PROJECT_NOT_FOUND");
    expect(missing.outcome_code).toBe("PROJECT_NOT_FOUND");
    const jobs = await admin
      .from("transcription_jobs")
      .select("id", { count: "exact" })
      .eq("owner_id", userAId);
    expect(jobs.count).toBe(0);
  });

  it("derives the canonical path and lets only one concurrent new reservation win", async () => {
    const [first, second] = await Promise.all([
      reserve(userAId, projectAId, AUDIO_BYTES, randomUUID()),
      reserve(userAId, projectAId, AUDIO_BYTES, randomUUID()),
    ]);
    expect([first.outcome_code, second.outcome_code].sort()).toEqual([
      "ACTIVE_JOB_EXISTS",
      "RESERVED",
    ]);
    const winner = first.outcome_code === "RESERVED" ? first : second;
    expect(winner.reserved_audio_path).toBe(
      `${userAId}/${projectAId}/${winner.reserved_job_id}/audio`,
    );

    const usage = await admin
      .from("user_usage_daily")
      .select("reserved_count, reserved_audio_bytes")
      .eq("user_id", userAId)
      .single();
    expect(usage.data).toMatchObject({
      reserved_count: 1,
      reserved_audio_bytes: AUDIO_BYTES,
    });
  });

  it("replays a same key without another rate attempt, row, or quota reservation", async () => {
    const key = randomUUID();
    const first = await reserve(userAId, projectAId, AUDIO_BYTES, key);
    const replays = await Promise.all(
      Array.from({ length: 7 }, () => reserve(userAId, projectAId, AUDIO_BYTES, key)),
    );
    expect(first.outcome_code).toBe("RESERVED");
    expect(replays.every((row) => row.replayed)).toBe(true);
    expect(new Set(replays.map((row) => row.reserved_job_id))).toEqual(
      new Set([first.reserved_job_id]),
    );

    const attempts = await admin
      .from("transcription_reservation_attempts")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", userAId);
    expect(attempts.count).toBe(1);
    const jobs = await admin
      .from("transcription_jobs")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", userAId);
    expect(jobs.count).toBe(1);
  });

  it("supersedes only the same user's stale reserved upload while retaining its cleanup capacity", async () => {
    const baseline = Number(originalCapacity.reserved_bytes);
    const stale = await reserve(userAId, projectAId);
    await backdateUploadDeadline(stale.reserved_job_id!);

    const replacement = await reserve(userAId, projectAId);
    expect(replacement.outcome_code).toBe("RESERVED");
    expect(replacement.reserved_job_id).not.toBe(stale.reserved_job_id);

    const oldJob = await admin
      .from("transcription_jobs")
      .select("status, cleanup_pending, audio_path")
      .eq("id", stale.reserved_job_id)
      .single();
    expect(oldJob.data).toMatchObject({
      status: "expired",
      cleanup_pending: true,
      audio_path: stale.reserved_audio_path,
    });

    const usage = await admin
      .from("user_usage_daily")
      .select("reserved_count, reserved_audio_bytes")
      .eq("user_id", userAId)
      .single();
    expect(usage.data).toMatchObject({
      reserved_count: 1,
      reserved_audio_bytes: AUDIO_BYTES,
    });
    const capacity = await admin
      .from("transcription_storage_capacity")
      .select("reserved_bytes")
      .single();
    expect(Number(capacity.data?.reserved_bytes)).toBe(
      baseline + CEILING_BYTES * 2,
    );
  });

  it("expires a missed upload deadline through cleanup and releases capacity exactly once", async () => {
    const baseline = Number(originalCapacity.reserved_bytes);
    const job = await reserve(userAId, projectAId);
    await backdateUploadDeadline(job.reserved_job_id!);

    const recovered = await admin.rpc("recover_stale_leases");
    if (recovered.error) throw recovered.error;
    expect(recovered.data).toBeGreaterThanOrEqual(1);

    const expired = await admin
      .from("transcription_jobs")
      .select("status, cleanup_pending, cleanup_next_attempt_at, cleanup_claim_token, cleanup_operator_alert, audio_path, storage_budget_released_at")
      .eq("id", job.reserved_job_id)
      .single();
    if (expired.error) throw expired.error;
    expect(expired.data).toMatchObject({
      status: "expired",
      cleanup_pending: true,
      cleanup_claim_token: null,
      cleanup_operator_alert: false,
      audio_path: job.reserved_audio_path,
      storage_budget_released_at: null,
    });
    expect(expired.data.cleanup_next_attempt_at).not.toBeNull();

    const usageAfterRecovery = await admin
      .from("user_usage_daily")
      .select("reserved_count, reserved_audio_bytes")
      .eq("user_id", userAId)
      .single();
    expect(usageAfterRecovery.data).toMatchObject({
      reserved_count: 0,
      reserved_audio_bytes: 0,
    });
    const capacityBeforeCleanup = await admin
      .from("transcription_storage_capacity")
      .select("reserved_bytes")
      .single();
    expect(Number(capacityBeforeCleanup.data?.reserved_bytes)).toBe(
      baseline + CEILING_BYTES,
    );

    const recoveredAgain = await admin.rpc("recover_stale_leases");
    if (recoveredAgain.error) throw recoveredAgain.error;
    const usageAfterRetry = await admin
      .from("user_usage_daily")
      .select("reserved_count, reserved_audio_bytes")
      .eq("user_id", userAId)
      .single();
    expect(usageAfterRetry.data).toMatchObject({
      reserved_count: 0,
      reserved_audio_bytes: 0,
    });

    const claim = randomUUID();
    const claimUpdate = await admin
      .from("transcription_jobs")
      .update({
        cleanup_claim_token: claim,
        cleanup_claimed_until: new Date(Date.now() + 60_000).toISOString(),
      })
      .eq("id", job.reserved_job_id);
    if (claimUpdate.error) throw claimUpdate.error;
    const firstSuccess = await admin.rpc("mark_storage_cleanup_succeeded", {
      p_job_id: job.reserved_job_id,
      p_claim_token: claim,
    });
    const secondSuccess = await admin.rpc("mark_storage_cleanup_succeeded", {
      p_job_id: job.reserved_job_id,
      p_claim_token: claim,
    });
    if (firstSuccess.error) throw firstSuccess.error;
    if (secondSuccess.error) throw secondSuccess.error;
    expect(firstSuccess.data).toBe(true);
    expect(secondSuccess.data).toBe(false);

    const cleaned = await admin
      .from("transcription_jobs")
      .select("cleanup_pending, audio_path, storage_budget_released_at")
      .eq("id", job.reserved_job_id)
      .single();
    expect(cleaned.data?.cleanup_pending).toBe(false);
    expect(cleaned.data?.audio_path).toBeNull();
    expect(cleaned.data?.storage_budget_released_at).not.toBeNull();
    const capacityAfterCleanup = await admin
      .from("transcription_storage_capacity")
      .select("reserved_bytes")
      .single();
    expect(Number(capacityAfterCleanup.data?.reserved_bytes)).toBe(baseline);
  });

  it("does not recover a reserved upload that remains within its 2 hour 15 minute slot", async () => {
    const baseline = Number(originalCapacity.reserved_bytes);
    const job = await reserve(userAId, projectAId);
    const windowUpdate = await admin
      .from("transcription_jobs")
      .update({
        created_at: new Date(Date.now() - 2 * 60 * 60 * 1_000).toISOString(),
        upload_deadline_at: new Date(Date.now() + 15 * 60 * 1_000).toISOString(),
      })
      .eq("id", job.reserved_job_id);
    if (windowUpdate.error) throw windowUpdate.error;

    const recovered = await admin.rpc("recover_stale_leases");
    if (recovered.error) throw recovered.error;
    const current = await admin
      .from("transcription_jobs")
      .select("status, cleanup_pending, audio_path")
      .eq("id", job.reserved_job_id)
      .single();
    expect(current.data).toMatchObject({
      status: "reserved",
      cleanup_pending: false,
      audio_path: job.reserved_audio_path,
    });
    const usage = await admin
      .from("user_usage_daily")
      .select("reserved_count, reserved_audio_bytes")
      .eq("user_id", userAId)
      .single();
    expect(usage.data).toMatchObject({
      reserved_count: 1,
      reserved_audio_bytes: AUDIO_BYTES,
    });
    const capacity = await admin
      .from("transcription_storage_capacity")
      .select("reserved_bytes")
      .single();
    expect(Number(capacity.data?.reserved_bytes)).toBe(baseline + CEILING_BYTES);
  });

  it("prunes reservation attempts older than one day", async () => {
    const oldAttempt = await admin
      .from("transcription_reservation_attempts")
      .insert({
        owner_id: userAId,
        attempted_at: new Date(Date.now() - 25 * 60 * 60 * 1_000).toISOString(),
      })
      .select("id")
      .single();
    if (oldAttempt.error) throw oldAttempt.error;
    const recentAttempt = await admin
      .from("transcription_reservation_attempts")
      .insert({ owner_id: userAId })
      .select("id")
      .single();
    if (recentAttempt.error) throw recentAttempt.error;

    const recovered = await admin.rpc("recover_stale_leases");
    if (recovered.error) throw recovered.error;
    const remaining = await admin
      .from("transcription_reservation_attempts")
      .select("id")
      .in("id", [oldAttempt.data.id, recentAttempt.data.id]);
    if (remaining.error) throw remaining.error;
    expect(remaining.data).toEqual([{ id: recentAttempt.data.id }]);
  });

  it("rejects exhausted quota, exhausted storage, and oversize audio without residue", async () => {
    await admin
      .from("transcription_reservation_config")
      .update({ daily_job_limit: 1 })
      .eq("singleton", true);
    await admin.from("user_usage_daily").insert({
      user_id: userAId,
      usage_date: new Date().toISOString().slice(0, 10),
      completed_count: 1,
    });
    expect((await reserve(userAId, projectAId)).outcome_code).toBe(
      "DAILY_QUOTA_EXCEEDED",
    );

    await resetOwnedState();
    await admin
      .from("transcription_storage_capacity")
      .update({ reserved_bytes: 800_000_000 - CEILING_BYTES + 1 })
      .eq("singleton", true);
    expect((await reserve(userAId, projectAId)).outcome_code).toBe(
      "STORAGE_BUDGET_EXCEEDED",
    );

    await resetOwnedState();
    expect(
      (await reserve(userAId, projectAId, CEILING_BYTES + 1)).outcome_code,
    ).toBe("AUDIO_TOO_LARGE");

    const jobs = await admin
      .from("transcription_jobs")
      .select("id", { count: "exact", head: true })
      .eq("owner_id", userAId);
    expect(jobs.count).toBe(0);
    const usage = await admin
      .from("user_usage_daily")
      .select("reserved_count, reserved_audio_bytes")
      .eq("user_id", userAId)
      .maybeSingle();
    expect(usage.data?.reserved_count ?? 0).toBe(0);
    expect(usage.data?.reserved_audio_bytes ?? 0).toBe(0);
  });

  it("enforces five new reservation attempts per minute", async () => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await reserve(userAId, randomUUID())).outcome_code).toBe(
        "PROJECT_NOT_FOUND",
      );
    }
    expect((await reserve(userAId, randomUUID())).outcome_code).toBe(
      "RATE_LIMITED",
    );
  });

  it("denies reservation RPC execution to anon and authenticated roles", async () => {
    const args = {
      p_user_id: userAId,
      p_project_id: projectAId,
      p_expected_audio_bytes: AUDIO_BYTES,
      p_idempotency_key: randomUUID(),
      p_model: DEFAULT_GEMINI_MODEL,
    };
    const anonCall = await anon.rpc("reserve_transcription_job", args);
    const userCall = await userA.rpc("reserve_transcription_job", args);
    expect(anonCall.error).not.toBeNull();
    expect(userCall.error).not.toBeNull();
  });

  it("exposes safe owner columns but denies cleanup claims and object paths", async () => {
    const job = await reserve(userAId, projectAId);
    const safe = await userA
      .from("transcription_jobs")
      .select("id, owner_id, project_id, status, model, expected_audio_bytes")
      .eq("id", job.reserved_job_id)
      .single();
    expect(safe.error).toBeNull();
    const privateColumns = await userA
      .from("transcription_jobs")
      .select("audio_path, cleanup_claim_token")
      .eq("id", job.reserved_job_id);
    expect(privateColumns.error).not.toBeNull();
  });

  it("binds the signed token to one path and rejects non-WAV MIME types", async () => {
    const job = await reserve(userAId, projectAId);
    const pathForJob = job.reserved_audio_path!;
    const otherPath = `${userAId}/${projectAId}/${randomUUID()}/audio`;
    const signed = await admin.storage
      .from("transcription-audio")
      .createSignedUploadUrl(pathForJob, { upsert: false });
    if (signed.error) throw signed.error;

    const wrongPath = await userA.storage
      .from("transcription-audio")
      .uploadToSignedUrl(otherPath, signed.data.token, Buffer.from("RIFF"), {
        contentType: "audio/wav",
      });
    expect(wrongPath.error).not.toBeNull();

    const wrongMime = await userA.storage
      .from("transcription-audio")
      .uploadToSignedUrl(pathForJob, signed.data.token, Buffer.from("not wav"), {
        contentType: "audio/mpeg",
      });
    expect(wrongMime.error).not.toBeNull();

    const fresh = await admin.storage
      .from("transcription-audio")
      .createSignedUploadUrl(pathForJob, { upsert: false });
    if (fresh.error) throw fresh.error;
    const valid = await userA.storage
      .from("transcription-audio")
      .uploadToSignedUrl(pathForJob, fresh.data.token, Buffer.from("RIFFWAVE"), {
        contentType: "audio/wav",
      });
    expect(valid.error).toBeNull();
    uploadedPaths.add(pathForJob);

    const otherObject = await admin.storage
      .from("transcription-audio")
      .download(otherPath);
    expect(otherObject.error).not.toBeNull();
  });

  it("keeps capacity reserved on cleanup failure and releases it exactly once on success", async () => {
    const baseline = Number(originalCapacity.reserved_bytes);
    const job = await reserve(userAId, projectAId);
    const claim = randomUUID();
    await admin
      .from("transcription_jobs")
      .update({
        status: "expired",
        cleanup_pending: true,
        cleanup_claim_token: claim,
        cleanup_claimed_until: new Date(Date.now() + 60_000).toISOString(),
        cleanup_next_attempt_at: new Date().toISOString(),
      })
      .eq("id", job.reserved_job_id);

    await admin.rpc("mark_storage_cleanup_failed", {
      p_job_id: job.reserved_job_id,
      p_claim_token: claim,
      p_error_code: "STORAGE_DELETE_FAILED",
    });
    const afterFailure = await admin
      .from("transcription_storage_capacity")
      .select("reserved_bytes")
      .single();
    expect(Number(afterFailure.data?.reserved_bytes)).toBe(baseline + CEILING_BYTES);

    const successClaim = randomUUID();
    await admin
      .from("transcription_jobs")
      .update({
        cleanup_claim_token: successClaim,
        cleanup_claimed_until: new Date(Date.now() + 60_000).toISOString(),
      })
      .eq("id", job.reserved_job_id);
    const firstSuccess = await admin.rpc("mark_storage_cleanup_succeeded", {
      p_job_id: job.reserved_job_id,
      p_claim_token: successClaim,
    });
    const secondSuccess = await admin.rpc("mark_storage_cleanup_succeeded", {
      p_job_id: job.reserved_job_id,
      p_claim_token: successClaim,
    });
    expect(firstSuccess.data).toBe(true);
    expect(secondSuccess.data).toBe(false);
    const afterSuccess = await admin
      .from("transcription_storage_capacity")
      .select("reserved_bytes")
      .single();
    expect(Number(afterSuccess.data?.reserved_bytes)).toBe(baseline);
  });
});
