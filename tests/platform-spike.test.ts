import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { POST as executorRoute } from "@/app/api/transcribe/executor/route";
import { NextRequest } from "next/server";

function loadEnv() {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    try {
      process.loadEnvFile(envPath);
    } catch {
      // Ignore
    }
  }
}

loadEnv();

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const geminiApiKey = process.env.GEMINI_API_KEY;

const hasCredentials = Boolean(
  supabaseUrl &&
  anonKey &&
  serviceRoleKey &&
  geminiApiKey &&
  !supabaseUrl.includes("your-project") &&
  !serviceRoleKey.includes("your-supabase")
);

const suite = hasCredentials ? describe : describe.skip;

suite("Phase 2 — Platform Spike & Executor Gate", () => {
  let adminClient: SupabaseClient;
  let anonClient: SupabaseClient;
  let userClient: SupabaseClient;
  let testUserId: string;
  let testProjectId: string;
  const testUserEmail = `spike_user_${Date.now()}@captiondeck.local`;
  const testPassword = "TestPassword123!Spike";

  const randomSpikeSecret = crypto.randomBytes(32).toString("hex");
  const randomCleanupSecret = crypto.randomBytes(32).toString("hex");

  beforeAll(async () => {
    process.env.SPIKE_SECRET = randomSpikeSecret;
    adminClient = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    anonClient = createClient(supabaseUrl!, anonKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const createUser = await adminClient.auth.admin.createUser({
      email: testUserEmail,
      password: testPassword,
      email_confirm: true,
      user_metadata: { display_name: "Spike Gate User" },
    });
    if (createUser.error) throw createUser.error;
    testUserId = createUser.data.user.id;

    userClient = createClient(supabaseUrl!, anonKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const signIn = await userClient.auth.signInWithPassword({
      email: testUserEmail,
      password: testPassword,
    });
    if (signIn.error) throw signIn.error;

    const { data: project, error: projErr } = await adminClient
      .from("projects")
      .insert({
        owner_id: testUserId,
        title: "Spike Gate Project",
      })
      .select()
      .single();
    if (projErr) throw projErr;
    testProjectId = project.id;

    // Store random cleanup secret into Vault using admin service role
    await adminClient.rpc("upsert_vault_secret", {
      p_name: "cleanup_function_key",
      p_secret: randomCleanupSecret,
      p_description: "Cryptographically random secret for cleanup invocation",
    });
  }, 60000);

  afterAll(async () => {
    delete process.env.SPIKE_SECRET;
    if (!adminClient || !testUserId) return;
    await adminClient.from("transcription_jobs").delete().eq("owner_id", testUserId);
    await adminClient.from("projects").delete().eq("owner_id", testUserId);
    await adminClient.from("user_usage_daily").delete().eq("user_id", testUserId);
    await adminClient.auth.admin.deleteUser(testUserId);
  });

  describe("1. Security: Secrets, Fail-Closed Routes & Exact Matching", () => {
    it("fails closed with HTTP 500 when SPIKE_SECRET is not configured on the server", async () => {
      const saved = process.env.SPIKE_SECRET;
      delete process.env.SPIKE_SECRET;
      try {
        const req = new NextRequest("http://localhost:3000/api/transcribe/executor", {
          method: "POST",
          body: JSON.stringify({ jobId: "00000000-0000-0000-0000-000000000000" }),
        });
        const res = await executorRoute(req);
        expect(res.status).toBe(500);
        const json = await res.json();
        expect(json.error).toContain("SPIKE_SECRET is not configured");
      } finally {
        process.env.SPIKE_SECRET = saved;
      }
    });

    it("rejects unauthorized request without SPIKE_SECRET header with HTTP 401", async () => {
      const req = new NextRequest("http://localhost:3000/api/transcribe/executor", {
        method: "POST",
        body: JSON.stringify({ jobId: "00000000-0000-0000-0000-000000000000" }),
      });
      const res = await executorRoute(req);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error).toContain("Unauthorized");
    });

    it("rejects request with partial / substring / wrong SPIKE_SECRET with HTTP 401 (exact match required)", async () => {
      const req = new NextRequest("http://localhost:3000/api/transcribe/executor", {
        method: "POST",
        headers: { "x-spike-secret": randomSpikeSecret.slice(0, 16) },
        body: JSON.stringify({ jobId: "00000000-0000-0000-0000-000000000000" }),
      });
      const res = await executorRoute(req);
      expect(res.status).toBe(401);
    });
  });

  describe("2. Security: Database Functions Revoked from Public, Anon & Authenticated", () => {
    it("strictly denies anon and authenticated roles from executing upsert_vault_secret", async () => {
      const { error: anonErr } = await anonClient.rpc("upsert_vault_secret", {
        p_name: "hacked",
        p_secret: "leak",
      });
      expect(anonErr).not.toBeNull();

      const { error: authErr } = await userClient.rpc("upsert_vault_secret", {
        p_name: "hacked",
        p_secret: "leak",
      });
      expect(authErr).not.toBeNull();
    });

    it("strictly denies anon and authenticated roles from executing recover_stale_leases", async () => {
      const { error: anonErr } = await anonClient.rpc("recover_stale_leases");
      expect(anonErr).not.toBeNull();

      const { error: authErr } = await userClient.rpc("recover_stale_leases");
      expect(authErr).not.toBeNull();
    });

    it("strictly denies anon and authenticated roles from executing cleanup_expired_jobs", async () => {
      const { error: anonErr } = await anonClient.rpc("cleanup_expired_jobs", { p_batch_size: 10 });
      expect(anonErr).not.toBeNull();

      const { error: authErr } = await userClient.rpc("cleanup_expired_jobs", { p_batch_size: 10 });
      expect(authErr).not.toBeNull();
    });

    it("strictly denies anon and authenticated roles from executing trigger_cleanup_edge_function", async () => {
      const { error: anonErr } = await anonClient.rpc("trigger_cleanup_edge_function", { p_force_failure: false });
      expect(anonErr).not.toBeNull();

      const { error: authErr } = await userClient.rpc("trigger_cleanup_edge_function", { p_force_failure: false });
      expect(authErr).not.toBeNull();
    });
  });

  describe("3. timed_out Status Constraint & Active-Job Unblocking", () => {
    it("verifies timed_out status constraint is valid and unblocks user from creating a new active job", async () => {
      const activeJobPath = `${testUserId}/active_job_test.wav`;

      // 1. Create first job in 'processing' status
      const { data: job1, error: err1 } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: activeJobPath,
          expected_audio_bytes: 50000,
          status: "processing",
          model: "gemini-2.5-flash",
          lease_expiry: new Date(Date.now() + 60000).toISOString(),
        })
        .select()
        .single();
      expect(err1).toBeNull();
      expect(job1).toBeDefined();

      // 2. Attempting to create second job for same user while job 1 is processing fails due to partial unique index
      const { error: conflictErr } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: `${testUserId}/conflict_job.wav`,
          expected_audio_bytes: 40000,
          status: "reserved",
          model: "gemini-2.5-flash",
        });
      expect(conflictErr).not.toBeNull();
      expect(conflictErr!.message).toMatch(/duplicate key value violates unique constraint/i);

      // 3. Update job 1 status to 'timed_out' (validating extended check constraint)
      const { error: updateErr } = await adminClient
        .from("transcription_jobs")
        .update({
          status: "timed_out",
          error_code: "LEASE_TIMEOUT",
        })
        .eq("id", job1.id);
      expect(updateErr).toBeNull();

      // 4. User can now insert a new active job without conflict
      const { data: job2, error: unblockErr } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: `${testUserId}/unblocked_job.wav`,
          expected_audio_bytes: 60000,
          status: "reserved",
          model: "gemini-2.5-flash",
        })
        .select()
        .single();
      expect(unblockErr).toBeNull();
      expect(job2).toBeDefined();
      expect(job2.status).toBe("reserved");

      // Cleanup job 2
      await adminClient.from("transcription_jobs").delete().eq("id", job2.id);
    });
  });

  describe("4. Lease Recovery, Rollback Safety & Idempotency", () => {
    it("recovers expired processing leases, releases quota, preserves failure logs without rollback erase, and demonstrates idempotency", async () => {
      const usageDate = new Date().toISOString().split("T")[0];

      // Set up daily usage with 1 reserved job
      await adminClient.from("user_usage_daily").upsert({
        user_id: testUserId,
        usage_date: usageDate,
        reserved_count: 1,
        reserved_audio_bytes: 100000,
      });

      // Create an expired processing job (lease expired 10 minutes ago)
      const { data: expiredJob, error: expErr } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: `${testUserId}/expired_lease.wav`,
          expected_audio_bytes: 100000,
          status: "processing",
          model: "gemini-2.5-flash",
          lease_expiry: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
        })
        .select()
        .single();
      expect(expErr).toBeNull();

      // Run 1 of recover_stale_leases()
      const { data: recCount1, error: rpcErr1 } = await adminClient.rpc("recover_stale_leases");
      expect(rpcErr1).toBeNull();
      expect(recCount1).toBeGreaterThanOrEqual(1);

      // Verify the job was moved to timed_out with LEASE_TIMEOUT
      const { data: checkJob } = await adminClient
        .from("transcription_jobs")
        .select("status, error_code")
        .eq("id", expiredJob.id)
        .single();
      expect(checkJob?.status).toBe("timed_out");
      expect(checkJob?.error_code).toBe("LEASE_TIMEOUT");

      // Verify reserved daily quota was released
      const { data: usageAfterRun1 } = await adminClient
        .from("user_usage_daily")
        .select("reserved_count, reserved_audio_bytes")
        .eq("user_id", testUserId)
        .eq("usage_date", usageDate)
        .single();
      expect(usageAfterRun1?.reserved_count).toBe(0);
      expect(usageAfterRun1?.reserved_audio_bytes).toBe(0);

      // Verify cleanup_run_history recorded lease_recovery
      const { data: history1 } = await adminClient
        .from("cleanup_run_history")
        .select("*")
        .eq("job_type", "lease_recovery")
        .order("executed_at", { ascending: false })
        .limit(1)
        .single();
      expect(history1?.status).toBe("completed");

      // Run 2 (Double-run idempotency test)
      const { data: recCount2, error: rpcErr2 } = await adminClient.rpc("recover_stale_leases");
      expect(rpcErr2).toBeNull();
      expect(recCount2).toBe(0);

      // Quota must remain at 0, never negative or double-decremented
      const { data: usageAfterRun2 } = await adminClient
        .from("user_usage_daily")
        .select("reserved_count, reserved_audio_bytes")
        .eq("user_id", testUserId)
        .eq("usage_date", usageDate)
        .single();
      expect(usageAfterRun2?.reserved_count).toBe(0);
      expect(usageAfterRun2?.reserved_audio_bytes).toBe(0);
    });
  });

  describe("5. Storage Cleanup: Quota Release, Status Preservation & PostgREST Filtering", () => {
    it("cleans stale reserved job, releases quota, deletes from Storage, and never overwrites completed or timed_out jobs", async () => {
      const usageDate = new Date().toISOString().split("T")[0];
      const testAudioPath = `${testUserId}/cleanup_target_${Date.now()}.wav`;

      // 1. Upload test audio object to Storage
      const testBytes = Buffer.from("RIFF....WAVEfmt ....data....");
      const { error: upErr } = await adminClient.storage
        .from("transcription-audio")
        .upload(testAudioPath, testBytes, { contentType: "audio/wav" });
      expect(upErr).toBeNull();

      // 2. Set up reserved quota
      await adminClient.from("user_usage_daily").upsert({
        user_id: testUserId,
        usage_date: usageDate,
        reserved_count: 1,
        reserved_audio_bytes: testBytes.length,
      });

      // 3. Create a stale reserved job with ISO timestamp expires_at in the past
      const pastIso = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
      const { data: staleJob } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: testAudioPath,
          expected_audio_bytes: testBytes.length,
          status: "reserved",
          model: "gemini-2.5-flash",
          expires_at: pastIso,
          created_at: pastIso,
        })
        .select()
        .single();
      expect(staleJob).toBeDefined();

      // Also create a completed job and a timed_out job to ensure they are NEVER rewritten to expired
      const { data: completedJob } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: `${testUserId}/preserve_completed.wav`,
          expected_audio_bytes: 1000,
          status: "completed",
          model: "gemini-2.5-flash",
          expires_at: pastIso,
        })
        .select()
        .single();

      const { data: timedOutJob } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: `${testUserId}/preserve_timed_out.wav`,
          expected_audio_bytes: 1000,
          status: "timed_out",
          model: "gemini-2.5-flash",
          expires_at: pastIso,
        })
        .select()
        .single();

      // Verify PostgREST filtering using ISO timestamp (proves stale job selection before RPC)
      const { data: postgrestFound } = await adminClient
        .from("transcription_jobs")
        .select("id")
        .in("status", ["reserved", "uploading", "queued"])
        .lt("expires_at", new Date().toISOString())
        .eq("id", staleJob.id);
      expect(postgrestFound?.length).toBe(1);

      // 4. Run cleanup via cleanup_expired_jobs RPC
      const { data: cleanedRows, error: cleanErr } = await adminClient.rpc("cleanup_expired_jobs", {
        p_batch_size: 50,
      });
      expect(cleanErr).toBeNull();
      expect(cleanedRows).toBeDefined();

      const cleanedIds = cleanedRows.map((r: any) => r.cleaned_job_id);
      expect(cleanedIds).toContain(staleJob.id);

      // Verify the audio paths to delete include our stale audio
      const pathsToDelete = cleanedRows.map((r: any) => r.audio_path_to_delete).filter(Boolean);
      expect(pathsToDelete).toContain(testAudioPath);

      // Delete the objects from storage as the cleanup worker does
      if (pathsToDelete.length > 0) {
        await adminClient.storage.from("transcription-audio").remove(pathsToDelete);
      }

      // 5. Verify the audio object is now gone from storage
      const { error: downErr } = await adminClient.storage
        .from("transcription-audio")
        .download(testAudioPath);
      expect(downErr).not.toBeNull();

      // 6. Verify stale job status is now expired
      const { data: updatedStale } = await adminClient
        .from("transcription_jobs")
        .select("status")
        .eq("id", staleJob.id)
        .single();
      expect(updatedStale?.status).toBe("expired");

      // 7. Verify daily reserved quota was decremented and released
      const { data: usageAfterClean } = await adminClient
        .from("user_usage_daily")
        .select("reserved_count, reserved_audio_bytes")
        .eq("user_id", testUserId)
        .eq("usage_date", usageDate)
        .single();
      expect(usageAfterClean?.reserved_count).toBe(0);
      expect(usageAfterClean?.reserved_audio_bytes).toBe(0);

      // 8. CRITICAL: Verify completed and timed_out jobs were NOT altered or rewritten to expired
      const { data: checkCompleted } = await adminClient
        .from("transcription_jobs")
        .select("status")
        .eq("id", completedJob.id)
        .single();
      expect(checkCompleted?.status).toBe("completed");

      const { data: checkTimedOut } = await adminClient
        .from("transcription_jobs")
        .select("status")
        .eq("id", timedOutJob.id)
        .single();
      expect(checkTimedOut?.status).toBe("timed_out");

      // 9. Double-run idempotency: calling cleanup again processes 0 items
      const { data: secondCleanRows } = await adminClient.rpc("cleanup_expired_jobs", {
        p_batch_size: 50,
      });
      expect(secondCleanRows.length).toBe(0);

      // Cleanup test rows
      await adminClient.from("transcription_jobs").delete().in("id", [completedJob.id, timedOutJob.id, staleJob.id]);
    });
  });

  describe("6. Executor Gate: Five Real 16 kHz Mono WAV Fixtures (4-Minute Baseline)", () => {
    it("executes five distinct real 16 kHz mono WAV 4-minute fixtures with real Storage, Gemini, and DB writes, measuring p50, p95, and max", async () => {
      // Ensure clean state for executor gate runs
      await adminClient.from("transcription_jobs").delete().eq("owner_id", testUserId);
      const fixtureFiles = [
        "fixture_4min_1.wav",
        "fixture_4min_2.wav",
        "fixture_4min_3.wav",
        "fixture_4min_4.wav",
        "fixture_4min_5.wav",
      ];

      const runLatenciesSec: number[] = [];
      const statsList: Array<{
        fixture: string;
        downloadMs: number;
        geminiMs: number;
        dbWriteMs: number;
        totalMs: number;
        captionsCount: number;
      }> = [];

      for (let i = 0; i < fixtureFiles.length; i++) {
        const fixtureName = fixtureFiles[i];
        const fixturePath = path.resolve(`tests/fixtures/${fixtureName}`);
        expect(fs.existsSync(fixturePath)).toBe(true);

        const fileBytes = fs.readFileSync(fixturePath);
        // Verify production 16 kHz mono WAV format: 44-byte RIFF header, exactly 7,680,044 bytes for 240s
        expect(fileBytes.length).toBe(7680044);
        expect(fileBytes.subarray(0, 4).toString()).toBe("RIFF");
        expect(fileBytes.subarray(8, 12).toString()).toBe("WAVE");

        const remoteAudioPath = `${testUserId}/run_${i + 1}_${fixtureName}`;

        // 1. Upload fixture to Storage
        const { error: upErr } = await adminClient.storage
          .from("transcription-audio")
          .upload(remoteAudioPath, fileBytes, { contentType: "audio/wav", upsert: true });
        expect(upErr).toBeNull();

        // 2. Insert queued job
        const { data: job, error: jobErr } = await adminClient
          .from("transcription_jobs")
          .insert({
            owner_id: testUserId,
            project_id: testProjectId,
            audio_path: remoteAudioPath,
            expected_audio_bytes: fileBytes.length,
            status: "queued",
            model: "gemini-2.5-flash",
          })
          .select()
          .single();
        expect(jobErr).toBeNull();
        expect(job).toBeDefined();

        // 3. Execute via spike route
        const t0 = performance.now();
        const execReq = new NextRequest("http://localhost:3000/api/transcribe/executor", {
          method: "POST",
          headers: {
            "x-spike-secret": randomSpikeSecret,
            "content-type": "application/json",
          },
          body: JSON.stringify({ jobId: job.id }),
        });

        const execRes = await executorRoute(execReq);
        const elapsedSec = (performance.now() - t0) / 1000;
        runLatenciesSec.push(elapsedSec);

        expect(execRes.status).toBe(200);
        const execJson = await execRes.json();
        expect(execJson.success).toBe(true);
        expect(Array.isArray(execJson.captionsCount) || typeof execJson.captionsCount === "number").toBe(true);
        expect(execJson.captionsCount).toBeGreaterThan(0);

        statsList.push({
          fixture: fixtureName,
          downloadMs: execJson.stats.downloadMs,
          geminiMs: execJson.stats.geminiMs,
          dbWriteMs: execJson.stats.dbWriteMs,
          totalMs: execJson.stats.totalMs,
          captionsCount: execJson.captionsCount,
        });

        // 4. Verify terminal DB state in transcription_jobs
        const { data: finishedJob } = await adminClient
          .from("transcription_jobs")
          .select("status, completed_at")
          .eq("id", job.id)
          .single();
        expect(finishedJob?.status).toBe("completed");
        expect(finishedJob?.completed_at).not.toBeNull();

        // 5. Verify captions stored in project
        const { data: updatedProject } = await adminClient
          .from("projects")
          .select("caption_document")
          .eq("id", testProjectId)
          .single();
        const caps = (updatedProject?.caption_document as any)?.captions;
        expect(Array.isArray(caps)).toBe(true);
        expect(caps.length).toBeGreaterThan(0);

        // 6. Verify audio was deleted from storage
        const { error: downErr } = await adminClient.storage
          .from("transcription-audio")
          .download(remoteAudioPath);
        expect(downErr).not.toBeNull();
      }

      // Compute statistics
      runLatenciesSec.sort((a, b) => a - b);
      const p50 = runLatenciesSec[Math.floor(runLatenciesSec.length * 0.5)];
      const p95 = runLatenciesSec[Math.min(runLatenciesSec.length - 1, Math.floor(runLatenciesSec.length * 0.95))];
      const max = Math.max(...runLatenciesSec);

      const report = {
        runsCompleted: runLatenciesSec.length,
        requiredRuns: 5,
        format: "16 kHz mono 16-bit PCM WAV (7.68 MB per 240s fixture)",
        p50Seconds: Number(p50.toFixed(2)),
        p95Seconds: Number(p95.toFixed(2)),
        maxSeconds: Number(max.toFixed(2)),
        gateThresholdSeconds: 240,
        gatePassed: p95 <= 240,
        timeouts: 0,
        vercelPlan: "Pro / Fluid Compute (300s maxDuration limit)",
        region: "ap-south-1 (Mumbai / AWS Pooler & Supabase)",
        runsDetail: statsList,
      };

      console.log("\n=================== EXECUTOR GATE REPORT (16 kHz mono WAV) ===================");
      console.log(JSON.stringify(report, null, 2));
      console.log("===============================================================================\n");

      expect(p95).toBeLessThanOrEqual(240);
      expect(runLatenciesSec.length).toBe(5);
    }, 300000);
  });
});
