import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import { Pool } from "pg";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { POST as executorRoute } from "@/app/api/transcribe/executor/route";
import { NextRequest } from "next/server";
import {
  assertLiveTestEnvironment,
  isLiveDatabaseTestEnabled,
  isPlatformSpikeTestEnabled,
} from "@/lib/security/liveTestGate";
import { DEFAULT_GEMINI_MODEL } from "@/lib/transcription/geminiModel";
import {
  getExecutorPreflightFailure,
  getVercelRegions,
  sanitizeExecutorResponseBody,
} from "@/lib/transcription/executorGatePreflight";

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

const liveDatabaseTestsEnabled = isLiveDatabaseTestEnabled(process.env);
const platformSpikeTestsEnabled = isPlatformSpikeTestEnabled(process.env);

if (liveDatabaseTestsEnabled) {
  loadEnv();
  assertLiveTestEnvironment(
    process.env,
    [
      "NEXT_PUBLIC_SUPABASE_URL",
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      "SUPABASE_SERVICE_ROLE_KEY",
      "GEMINI_API_KEY",
      "DATABASE_URL",
    ],
    "Phase 2 platform-spike suite",
  );
}

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

function getDatabasePool(): Pool {
  const rawUrl = process.env.DATABASE_URL!;
  const parsed = new URL(rawUrl);
  const hostParts = parsed.hostname.split(".");
  let poolerUrl = rawUrl;
  if (
    hostParts.length === 4 &&
    hostParts[0] === "db" &&
    hostParts[2] === "supabase" &&
    hostParts[3] === "co"
  ) {
    const projectRef = hostParts[1];
    const urlObj = new URL(rawUrl);
    urlObj.hostname = "aws-0-ap-south-1.pooler.supabase.com";
    urlObj.port = "6543";
    if (urlObj.username === "postgres") {
      urlObj.username = `postgres.${projectRef}`;
    }
    poolerUrl = urlObj.toString();
  }
  return new Pool({
    connectionString: poolerUrl,
    ssl: { rejectUnauthorized: false },
  });
}

const suite = liveDatabaseTestsEnabled ? describe : describe.skip;
const platformSuite = platformSpikeTestsEnabled ? describe : describe.skip;

suite("Phase 2 — Platform Spike & Executor Gate", () => {
  let adminClient: SupabaseClient;
  let anonClient: SupabaseClient;
  let userClient: SupabaseClient;
  let testUserId: string;
  let testProjectId: string;
  const testUserEmail = `spike_user_${Date.now()}@captiondeck.local`;
  const testPassword = "TestPassword123!Spike";

  const randomSpikeSecret = crypto.randomBytes(32).toString("hex");

  beforeAll(async () => {
    process.env.SPIKE_SECRET = process.env.SPIKE_SECRET || randomSpikeSecret;
    adminClient = createClient(supabaseUrl!, serviceRoleKey!, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    anonClient = createClient(supabaseUrl!, publishableKey!, {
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

    userClient = createClient(supabaseUrl!, publishableKey!, {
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
  }, 60000);

  afterAll(async () => {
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
      const currentSecret = process.env.SPIKE_SECRET || randomSpikeSecret;
      const req = new NextRequest("http://localhost:3000/api/transcribe/executor", {
        method: "POST",
        headers: { "x-spike-secret": currentSecret.slice(0, 16) },
        body: JSON.stringify({ jobId: "00000000-0000-0000-0000-000000000000" }),
      });
      const res = await executorRoute(req);
      expect(res.status).toBe(401);
    });

    it("returns HTTP 403 when VERCEL_ENV is 'production'", async () => {
      const savedEnv = process.env.VERCEL_ENV;
      process.env.VERCEL_ENV = "production";
      try {
        const currentSecret = process.env.SPIKE_SECRET || randomSpikeSecret;
        const req = new NextRequest("http://localhost:3000/api/transcribe/executor", {
          method: "POST",
          headers: { "x-spike-secret": currentSecret },
          body: JSON.stringify({ jobId: "00000000-0000-0000-0000-000000000000" }),
        });
        const res = await executorRoute(req);
        expect(res.status).toBe(403);
        const json = await res.json();
        expect(json.error).toContain("disabled in Production");
      } finally {
        if (savedEnv !== undefined) {
          process.env.VERCEL_ENV = savedEnv;
        } else {
          delete process.env.VERCEL_ENV;
        }
      }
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
      const { error: anonErr } = await anonClient.rpc("trigger_cleanup_edge_function");
      expect(anonErr).not.toBeNull();

      const { error: authErr } = await userClient.rpc("trigger_cleanup_edge_function");
      expect(authErr).not.toBeNull();
    });

    it("calls trigger_cleanup_edge_function() against real database, receives positive request id, and net._http_response returns status 200", async () => {
      const { data: reqId, error: trigErr } = await adminClient.rpc("trigger_cleanup_edge_function");
      expect(trigErr).toBeNull();
      expect(reqId).not.toBeNull();
      expect(Number(reqId)).toBeGreaterThan(0);

      const pool = getDatabasePool();
      try {
        let httpRow: any = null;
        for (let i = 0; i < 20; i++) {
          await new Promise((r) => setTimeout(r, 1000));
          const res = await pool.query(
            "select id, status_code, error_msg, timed_out, created, left(content, 200) as content from net._http_response where id = $1",
            [reqId]
          );
          if (res.rows.length > 0) {
            httpRow = res.rows[0];
            break;
          }
        }
        expect(httpRow).not.toBeNull();
        expect(httpRow.status_code).toBe(200);
        expect(httpRow.error_msg).toBeNull();
      } finally {
        await pool.end();
      }
    });

    it("handles missing vault secrets by returning -1 and persisting MISSING_VAULT_SECRET in cleanup_run_history", async () => {
      const pool = getDatabasePool();
      try {
        await pool.query(`
          do $$
          declare
            r record;
          begin
            for r in select id, name from vault.secrets where name in ('cleanup_function_url', 'cleanup_function_key') loop
              perform vault.update_secret(r.id, null, r.name || '__temp_backup__', null, null);
            end loop;
          end $$;
        `);

        const { data: reqId, error: trigErr } = await adminClient.rpc("trigger_cleanup_edge_function");
        expect(trigErr).toBeNull();
        expect(Number(reqId)).toBe(-1);

        const { data: hist, error: histErr } = await adminClient
          .from("cleanup_run_history")
          .select("status, error_details")
          .eq("job_type", "edge_storage_cleanup")
          .order("executed_at", { ascending: false })
          .limit(1)
          .single();

        expect(histErr).toBeNull();
        expect(hist?.status).toBe("failed");
        expect(hist?.error_details?.error).toBe("MISSING_VAULT_SECRET");
        expect(hist?.error_details?.missing).toContain("cleanup_function_url");
        expect(hist?.error_details?.missing).toContain("cleanup_function_key");
      } finally {
        await pool.query(`
          do $$
          declare
            r record;
          begin
            for r in select id, name from vault.secrets where name in ('cleanup_function_url__temp_backup__', 'cleanup_function_key__temp_backup__') loop
              perform vault.update_secret(r.id, null, replace(r.name, '__temp_backup__', ''), null, null);
            end loop;
          end $$;
        `);
        await pool.end();
      }
    });
  });

  describe("3. timed_out Status Constraint & Active-Job Unblocking", () => {
    it("verifies timed_out status constraint is valid and unblocks user from creating a new active job", async () => {
      const activeJobPath = `${testUserId}/active_job_test.wav`;

      const { data: job1, error: err1 } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: activeJobPath,
          expected_audio_bytes: 50000,
          status: "processing",
          model: DEFAULT_GEMINI_MODEL,
          lease_expiry: new Date(Date.now() + 60000).toISOString(),
        })
        .select()
        .single();
      expect(err1).toBeNull();
      expect(job1).toBeDefined();

      const { error: conflictErr } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: `${testUserId}/conflict_job.wav`,
          expected_audio_bytes: 40000,
          status: "reserved",
          model: DEFAULT_GEMINI_MODEL,
        });
      expect(conflictErr).not.toBeNull();
      expect(conflictErr!.message).toMatch(/duplicate key value violates unique constraint/i);

      const { error: updateErr } = await adminClient
        .from("transcription_jobs")
        .update({
          status: "timed_out",
          error_code: "LEASE_TIMEOUT",
        })
        .eq("id", job1.id);
      expect(updateErr).toBeNull();

      const { data: job2, error: unblockErr } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: `${testUserId}/unblocked_job.wav`,
          expected_audio_bytes: 60000,
          status: "reserved",
          model: DEFAULT_GEMINI_MODEL,
        })
        .select()
        .single();
      expect(unblockErr).toBeNull();
      expect(job2).toBeDefined();
      expect(job2.status).toBe("reserved");

      await adminClient.from("transcription_jobs").delete().eq("id", job2.id);
    });
  });

  describe("4. Lease Recovery, Rollback Safety & Idempotency", () => {
    it("persists failure history in cleanup_run_history without rollback erase on exception", async () => {
      const pool = getDatabasePool();
      const lockClient = await pool.connect();
      let testJobId: string | null = null;
      try {
        const { data: job, error: jobErr } = await adminClient
          .from("transcription_jobs")
          .insert({
            owner_id: testUserId,
            project_id: testProjectId,
            audio_path: `${testUserId}/lock_fail_test.wav`,
            expected_audio_bytes: 1000,
            status: "processing",
            model: DEFAULT_GEMINI_MODEL,
            lease_expiry: new Date(Date.now() - 60000).toISOString(),
          })
          .select("id")
          .single();
        expect(jobErr).toBeNull();
        testJobId = job!.id;

        await lockClient.query("BEGIN");
        await lockClient.query("SELECT id FROM public.transcription_jobs WHERE id = $1 FOR UPDATE", [testJobId]);

        const execClient = await pool.connect();
        try {
          await execClient.query("SET lock_timeout = '200ms'");
          const res = await execClient.query("SELECT public.recover_stale_leases() as count");
          expect(Number(res.rows[0].count)).toBe(-1);
        } finally {
          execClient.release();
        }

        const { data: hist, error: histErr } = await adminClient
          .from("cleanup_run_history")
          .select("status, error_details")
          .eq("job_type", "lease_recovery")
          .order("executed_at", { ascending: false })
          .limit(1)
          .single();

        expect(histErr).toBeNull();
        expect(hist?.status).toBe("failed");
        expect(hist?.error_details?.error).toMatch(/canceling statement due to lock timeout/i);
      } finally {
        await lockClient.query("ROLLBACK").catch(() => {});
        lockClient.release();
        if (testJobId) {
          await adminClient.from("transcription_jobs").delete().eq("id", testJobId);
        }
        await pool.end();
      }
    });

    it("recovers expired processing leases, releases quota, and demonstrates double-run idempotency with no double quota release", async () => {
      const usageDate = new Date().toISOString().split("T")[0];

      await adminClient.from("user_usage_daily").upsert({
        user_id: testUserId,
        usage_date: usageDate,
        reserved_count: 1,
        reserved_audio_bytes: 100000,
      });

      const { data: expiredJob, error: expErr } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: `${testUserId}/expired_lease.wav`,
          expected_audio_bytes: 100000,
          status: "processing",
          model: DEFAULT_GEMINI_MODEL,
          lease_expiry: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
        })
        .select()
        .single();
      expect(expErr).toBeNull();

      const { data: recCount1, error: rpcErr1 } = await adminClient.rpc("recover_stale_leases");
      expect(rpcErr1).toBeNull();
      expect(recCount1).toBeGreaterThanOrEqual(1);

      const { data: checkJob } = await adminClient
        .from("transcription_jobs")
        .select("status, error_code")
        .eq("id", expiredJob.id)
        .single();
      expect(checkJob?.status).toBe("timed_out");
      expect(checkJob?.error_code).toBe("LEASE_TIMEOUT");

      const { data: usageAfterRun1 } = await adminClient
        .from("user_usage_daily")
        .select("reserved_count, reserved_audio_bytes")
        .eq("user_id", testUserId)
        .eq("usage_date", usageDate)
        .single();
      expect(usageAfterRun1?.reserved_count).toBe(0);
      expect(usageAfterRun1?.reserved_audio_bytes).toBe(0);

      const { data: history1 } = await adminClient
        .from("cleanup_run_history")
        .select("*")
        .eq("job_type", "lease_recovery")
        .order("executed_at", { ascending: false })
        .limit(1)
        .single();
      expect(history1?.status).toBe("completed");

      // Double-run idempotency test
      const { data: recCount2, error: rpcErr2 } = await adminClient.rpc("recover_stale_leases");
      expect(rpcErr2).toBeNull();
      expect(recCount2).toBe(0);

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

      const testBytes = Buffer.from("RIFF....WAVEfmt ....data....");
      const { error: upErr } = await adminClient.storage
        .from("transcription-audio")
        .upload(testAudioPath, testBytes, { contentType: "audio/wav" });
      expect(upErr).toBeNull();

      await adminClient.from("user_usage_daily").upsert({
        user_id: testUserId,
        usage_date: usageDate,
        reserved_count: 1,
        reserved_audio_bytes: testBytes.length,
      });

      const pastIso = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
      const { data: staleJob } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: testAudioPath,
          expected_audio_bytes: testBytes.length,
          status: "reserved",
          model: DEFAULT_GEMINI_MODEL,
          expires_at: pastIso,
          created_at: pastIso,
        })
        .select()
        .single();
      expect(staleJob).toBeDefined();

      const { data: completedJob } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: `${testUserId}/preserve_completed.wav`,
          expected_audio_bytes: 1000,
          status: "completed",
          model: DEFAULT_GEMINI_MODEL,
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
          model: DEFAULT_GEMINI_MODEL,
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

      // Run cleanup via cleanup_expired_jobs RPC
      const { data: cleanedRows, error: cleanErr } = await adminClient.rpc("cleanup_expired_jobs", {
        p_batch_size: 50,
      });
      expect(cleanErr).toBeNull();
      expect(cleanedRows).toBeDefined();

      const cleanedIds = cleanedRows.map((r: any) => r.cleaned_job_id);
      expect(cleanedIds).toContain(staleJob.id);

      const pathsToDelete = cleanedRows.map((r: any) => r.audio_path_to_delete).filter(Boolean);
      expect(pathsToDelete).toContain(testAudioPath);

      if (pathsToDelete.length > 0) {
        await adminClient.storage.from("transcription-audio").remove(pathsToDelete);
      }

      const { error: downErr } = await adminClient.storage
        .from("transcription-audio")
        .download(testAudioPath);
      expect(downErr).not.toBeNull();

      const { data: updatedStale } = await adminClient
        .from("transcription_jobs")
        .select("status")
        .eq("id", staleJob.id)
        .single();
      expect(updatedStale?.status).toBe("expired");

      const { data: usageAfterClean } = await adminClient
        .from("user_usage_daily")
        .select("reserved_count, reserved_audio_bytes")
        .eq("user_id", testUserId)
        .eq("usage_date", usageDate)
        .single();
      expect(usageAfterClean?.reserved_count).toBe(0);
      expect(usageAfterClean?.reserved_audio_bytes).toBe(0);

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

      // Double-run idempotency
      const { data: secondCleanRows } = await adminClient.rpc("cleanup_expired_jobs", {
        p_batch_size: 50,
      });
      expect(secondCleanRows.length).toBe(0);

      await adminClient.from("transcription_jobs").delete().in("id", [completedJob.id, timedOutJob.id, staleJob.id]);
    }, 30000);

    it("keeps failed deletes pending, releases quota once, alerts after five attempts, and later succeeds", async () => {
      const usageDate = new Date().toISOString().split("T")[0];
      const audioPath = `${testUserId}/retry_cleanup_${Date.now()}.wav`;
      const expectedBytes = 12345;
      const pastIso = new Date(Date.now() - 2 * 3600 * 1000).toISOString();

      await adminClient.from("user_usage_daily").upsert({
        user_id: testUserId,
        usage_date: usageDate,
        reserved_count: 1,
        reserved_audio_bytes: expectedBytes,
      });

      const { data: job, error: insertError } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: audioPath,
          expected_audio_bytes: expectedBytes,
          status: "reserved",
          model: DEFAULT_GEMINI_MODEL,
          expires_at: pastIso,
          created_at: pastIso,
        })
        .select("id")
        .single();
      expect(insertError).toBeNull();
      if (!job) throw new Error("Expected retry cleanup job to be created");

      const { error: expireError } = await adminClient.rpc("cleanup_expired_jobs", {
        p_batch_size: 50,
      });
      expect(expireError).toBeNull();

      for (let attempt = 1; attempt <= 5; attempt++) {
        await adminClient
          .from("transcription_jobs")
          .update({ cleanup_next_attempt_at: new Date(Date.now() - 1000).toISOString() })
          .eq("id", job.id);

        const { data: claims, error: claimError } = await adminClient.rpc(
          "claim_pending_storage_cleanup",
          { p_batch_size: 100, p_claim_seconds: 300 },
        );
        expect(claimError).toBeNull();
        const claim = claims.find((row: any) => row.cleanup_job_id === job.id);
        expect(claim).toBeDefined();

        const { data: marked, error: markError } = await adminClient.rpc(
          "mark_storage_cleanup_failed",
          {
            p_job_id: job.id,
            p_claim_token: claim.claim_token,
            p_error_code: "STORAGE_DELETE_FAILED",
          },
        );
        expect(markError).toBeNull();
        expect(marked).toBe(true);

        const { data: retryState } = await adminClient
          .from("transcription_jobs")
          .select(
            "status, audio_path, cleanup_pending, cleanup_attempt_count, cleanup_last_error_code, cleanup_next_attempt_at, cleanup_operator_alert",
          )
          .eq("id", job.id)
          .single();
        expect(retryState?.status).toBe("expired");
        expect(retryState?.audio_path).toBe(audioPath);
        expect(retryState?.cleanup_pending).toBe(true);
        expect(retryState?.cleanup_attempt_count).toBe(attempt);
        expect(retryState?.cleanup_last_error_code).toBe("STORAGE_DELETE_FAILED");
        expect(retryState?.cleanup_next_attempt_at).not.toBeNull();
        expect(retryState?.cleanup_operator_alert).toBe(attempt >= 5);
      }

      const { data: usageAfterRetries } = await adminClient
        .from("user_usage_daily")
        .select("reserved_count, reserved_audio_bytes")
        .eq("user_id", testUserId)
        .eq("usage_date", usageDate)
        .single();
      expect(usageAfterRetries?.reserved_count).toBe(0);
      expect(usageAfterRetries?.reserved_audio_bytes).toBe(0);

      const { data: secondExpiryPass } = await adminClient.rpc("cleanup_expired_jobs", {
        p_batch_size: 50,
      });
      expect(secondExpiryPass).toHaveLength(0);

      const { data: usageAfterSecondExpiryPass } = await adminClient
        .from("user_usage_daily")
        .select("reserved_count, reserved_audio_bytes")
        .eq("user_id", testUserId)
        .eq("usage_date", usageDate)
        .single();
      expect(usageAfterSecondExpiryPass).toEqual(usageAfterRetries);

      await adminClient
        .from("transcription_jobs")
        .update({ cleanup_next_attempt_at: new Date(Date.now() - 1000).toISOString() })
        .eq("id", job.id);
      const { data: successClaims } = await adminClient.rpc(
        "claim_pending_storage_cleanup",
        { p_batch_size: 100, p_claim_seconds: 300 },
      );
      const successClaim = successClaims.find((row: any) => row.cleanup_job_id === job.id);
      const { data: markedSuccess, error: successError } = await adminClient.rpc(
        "mark_storage_cleanup_succeeded",
        { p_job_id: job.id, p_claim_token: successClaim.claim_token },
      );
      expect(successError).toBeNull();
      expect(markedSuccess).toBe(true);

      const { data: completedCleanup } = await adminClient
        .from("transcription_jobs")
        .select("status, audio_path, cleanup_pending, cleanup_operator_alert")
        .eq("id", job.id)
        .single();
      expect(completedCleanup).toMatchObject({
        status: "expired",
        audio_path: null,
        cleanup_pending: false,
        cleanup_operator_alert: false,
      });
    }, 30000);

    it("claims a pending object only once across concurrent workers", async () => {
      const dueIso = new Date(Date.now() - 60_000).toISOString();
      const { data: job, error: insertError } = await adminClient
        .from("transcription_jobs")
        .insert({
          owner_id: testUserId,
          project_id: testProjectId,
          audio_path: `${testUserId}/concurrent_cleanup_${Date.now()}.wav`,
          expected_audio_bytes: 1000,
          status: "expired",
          model: DEFAULT_GEMINI_MODEL,
          cleanup_pending: true,
          cleanup_next_attempt_at: dueIso,
          created_at: dueIso,
        })
        .select("id")
        .single();
      expect(insertError).toBeNull();
      if (!job) throw new Error("Expected concurrent cleanup job to be created");

      const [workerA, workerB] = await Promise.all([
        adminClient.rpc("claim_pending_storage_cleanup", {
          p_batch_size: 100,
          p_claim_seconds: 300,
        }),
        adminClient.rpc("claim_pending_storage_cleanup", {
          p_batch_size: 100,
          p_claim_seconds: 300,
        }),
      ]);
      expect(workerA.error).toBeNull();
      expect(workerB.error).toBeNull();

      const matchingClaims = [...(workerA.data || []), ...(workerB.data || [])].filter(
        (row: any) => row.cleanup_job_id === job.id,
      );
      expect(matchingClaims).toHaveLength(1);
    });

    it.each(["completed", "failed", "timed_out"])(
      "does not overwrite a %s job status during cleanup retry",
      async (terminalStatus) => {
        const dueIso = new Date(Date.now() - 60_000).toISOString();
        const { data: job, error: insertError } = await adminClient
          .from("transcription_jobs")
          .insert({
            owner_id: testUserId,
            project_id: testProjectId,
            audio_path: `${testUserId}/${terminalStatus}_cleanup_${Date.now()}.wav`,
            expected_audio_bytes: 1000,
            status: terminalStatus,
            model: DEFAULT_GEMINI_MODEL,
            cleanup_pending: true,
            cleanup_next_attempt_at: dueIso,
            created_at: dueIso,
          })
          .select("id")
          .single();
        expect(insertError).toBeNull();
        if (!job) throw new Error(`Expected ${terminalStatus} cleanup job to be created`);

        const { data: claims, error: claimError } = await adminClient.rpc(
          "claim_pending_storage_cleanup",
          { p_batch_size: 100, p_claim_seconds: 300 },
        );
        expect(claimError).toBeNull();
        const claim = claims.find((row: any) => row.cleanup_job_id === job.id);
        expect(claim).toBeDefined();

        const { error: failureError } = await adminClient.rpc(
          "mark_storage_cleanup_failed",
          {
            p_job_id: job.id,
            p_claim_token: claim.claim_token,
            p_error_code: "STORAGE_DELETE_FAILED",
          },
        );
        expect(failureError).toBeNull();

        const { data: unchanged } = await adminClient
          .from("transcription_jobs")
          .select("status, cleanup_pending")
          .eq("id", job.id)
          .single();
        expect(unchanged?.status).toBe(terminalStatus);
        expect(unchanged?.cleanup_pending).toBe(true);
      },
    );

    it("denies cleanup mutation RPCs to anon and authenticated clients", async () => {
      const calls: Array<[string, Record<string, unknown>]> = [
        ["claim_pending_storage_cleanup", { p_batch_size: 1, p_claim_seconds: 30 }],
        [
          "mark_storage_cleanup_succeeded",
          { p_job_id: crypto.randomUUID(), p_claim_token: crypto.randomUUID() },
        ],
        [
          "mark_storage_cleanup_failed",
          {
            p_job_id: crypto.randomUUID(),
            p_claim_token: crypto.randomUUID(),
            p_error_code: "STORAGE_DELETE_FAILED",
          },
        ],
      ];

      for (const [functionName, parameters] of calls) {
        const { error: anonError } = await anonClient.rpc(functionName, parameters);
        const { error: authenticatedError } = await userClient.rpc(functionName, parameters);
        expect(anonError).not.toBeNull();
        expect(authenticatedError).not.toBeNull();
      }
    });
  });

  platformSuite("6. Executor Gate: Five Real 16 kHz Mono WAV Fixtures (Deployed Preview Endpoint)", () => {
    it("executes five distinct real 16 kHz mono WAV 4-minute fixtures against deployed preview URL, measuring wall-clock, server timings, p50, and p95", async () => {
      const previewUrl = process.env.PREVIEW_URL;
      const spikeSecret = process.env.SPIKE_SECRET;
      const bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

      if (!previewUrl) {
        throw new Error(
          "Missing required environment variable PREVIEW_URL for deployed executor gate test. Set PREVIEW_URL in .env.local to the deployed Vercel Preview URL."
        );
      }
      if (!spikeSecret) {
        throw new Error(
          "Missing required environment variable SPIKE_SECRET for deployed executor gate test. Set SPIKE_SECRET in .env.local matching Vercel Preview environment."
        );
      }
      if (!bypassSecret) {
        throw new Error(
          "Missing required environment variable VERCEL_AUTOMATION_BYPASS_SECRET for deployed executor gate test. Set VERCEL_AUTOMATION_BYPASS_SECRET in .env.local."
        );
      }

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
        httpStatus: number | null;
        clientWallClockMs: number;
        edgeRegion: string;
        functionRegion: string;
        stage?: string;
        upstreamStatus?: number;
        serverDownloadMs?: number;
        serverGeminiMs?: number;
        serverParseMs?: number;
        serverDbWriteMs?: number;
        serverTotalMs?: number;
        serverModel?: string;
        captionsCount?: number;
        errorDetails?: {
          elapsedMs: number;
          status: number | null;
          body: string;
        };
        cleanupIssues?: string[];
      }> = [];

      const edgeRegions = new Set<string>();
      const functionRegions = new Set<string>();
      const observedModels = new Set<string>();
      let failedRuns = 0;
      let preflightStatus: number | null = null;
      let preflightResult = "NOT_RUN";
      let fatalError: unknown;
      let p50 = 0;
      let p95 = 0;
      let max = 0;
      let gatePassed = false;

      const normalizedBase =
        previewUrl.startsWith("http://") || previewUrl.startsWith("https://")
          ? previewUrl
          : `https://${previewUrl}`;
      const targetUrl = new URL("/api/transcribe/executor", normalizedBase).toString();
      const requestHeaders = {
        "content-type": "application/json",
        "x-spike-secret": spikeSecret,
        "x-vercel-protection-bypass": bypassSecret,
      };

      const markFailedAndRemove = async (jobId: string, audioPath: string) => {
        const issues: string[] = [];
        const { error: updateError } = await adminClient
          .from("transcription_jobs")
          .update({
            status: "failed",
            error_code: "SPIKE_EXECUTOR_REQUEST_FAILED",
            completed_at: new Date().toISOString(),
          })
          .eq("id", jobId);
        if (updateError) issues.push("JOB_FAILURE_UPDATE_FAILED");

        const { error: removeError } = await adminClient.storage
          .from("transcription-audio")
          .remove([audioPath]);
        if (removeError) issues.push("AUDIO_REMOVE_FAILED");
        return issues;
      };

      try {
        let preflightResponse: Response;
        try {
          preflightResponse = await fetch(targetUrl, {
            method: "POST",
            headers: requestHeaders,
            body: JSON.stringify({ jobId: crypto.randomUUID() }),
          });
        } catch {
          preflightResult = "FAIL";
          throw new Error(
            "Executor preflight failed: the Preview endpoint could not be reached. Check PREVIEW_URL and deployment availability.",
          );
        }
        preflightStatus = preflightResponse.status;
        const preflightBody = await preflightResponse.text();
        const preflightFailure = getExecutorPreflightFailure({
          status: preflightResponse.status,
          body: preflightBody,
          contentType: preflightResponse.headers.get("content-type"),
        });
        if (preflightFailure) {
          preflightResult = "FAIL";
          throw new Error(preflightFailure);
        }
        preflightResult = "PASS";

        await adminClient.from("transcription_jobs").delete().eq("owner_id", testUserId);

        for (let i = 0; i < fixtureFiles.length; i++) {
          const fixtureName = fixtureFiles[i];
          const fixturePath = path.resolve(`tests/fixtures/${fixtureName}`);
          if (!fs.existsSync(fixturePath)) {
            throw new Error(`Required fixture is missing: ${fixtureName}`);
          }

          const fileBytes = fs.readFileSync(fixturePath);
          if (
            fileBytes.length !== 7680124 ||
            fileBytes.subarray(0, 4).toString() !== "RIFF" ||
            fileBytes.subarray(8, 12).toString() !== "WAVE"
          ) {
            throw new Error(`Required fixture has an unexpected WAV format: ${fixtureName}`);
          }

          const remoteAudioPath = `${testUserId}/run_${i + 1}_${fixtureName}`;
          const { error: upErr } = await adminClient.storage
            .from("transcription-audio")
            .upload(remoteAudioPath, fileBytes, { contentType: "audio/wav", upsert: true });
          if (upErr) throw new Error(`Fixture upload failed: ${fixtureName}`);

          const { data: job, error: jobErr } = await adminClient
            .from("transcription_jobs")
            .insert({
              owner_id: testUserId,
              project_id: testProjectId,
              audio_path: remoteAudioPath,
              expected_audio_bytes: fileBytes.length,
              status: "queued",
              model: DEFAULT_GEMINI_MODEL,
            })
            .select()
            .single();
          if (jobErr || !job) {
            await adminClient.storage.from("transcription-audio").remove([remoteAudioPath]);
            throw new Error(`Fixture job insert failed: ${fixtureName}`);
          }

          const clientT0 = performance.now();
          let execRes: Response;
          try {
            execRes = await fetch(targetUrl, {
              method: "POST",
              headers: requestHeaders,
              body: JSON.stringify({ jobId: job.id }),
            });
          } catch {
            const clientWallClockMs = Math.round(performance.now() - clientT0);
            failedRuns++;
            statsList.push({
              fixture: fixtureName,
              httpStatus: null,
              clientWallClockMs,
              edgeRegion: "unknown",
              functionRegion: "unknown",
              errorDetails: {
                elapsedMs: clientWallClockMs,
                status: null,
                body: "FETCH_EXCEPTION",
              },
              cleanupIssues: await markFailedAndRemove(job.id, remoteAudioPath),
            });
            continue;
          }

          const clientWallClockMs = Math.round(performance.now() - clientT0);
          const elapsedSec = clientWallClockMs / 1000;
          const responseBody = await execRes.text();
          const { edgeRegion, functionRegion } = getVercelRegions(
            execRes.headers.get("x-vercel-id"),
          );
          if (edgeRegion !== "unknown") edgeRegions.add(edgeRegion);
          if (functionRegion !== "unknown") functionRegions.add(functionRegion);

          let execJson: Record<string, any> = {};
          try {
            execJson = JSON.parse(responseBody) as Record<string, any>;
          } catch {
            // The sanitized response body in the report is sufficient diagnosis.
          }

          if (execRes.status !== 200) {
            failedRuns++;
            statsList.push({
              fixture: fixtureName,
              httpStatus: execRes.status,
              clientWallClockMs,
              edgeRegion,
              functionRegion,
              stage: typeof execJson.stage === "string" ? execJson.stage : undefined,
              upstreamStatus:
                typeof execJson.upstreamStatus === "number"
                  ? execJson.upstreamStatus
                  : undefined,
              errorDetails: {
                elapsedMs: clientWallClockMs,
                status: execRes.status,
                body: sanitizeExecutorResponseBody(responseBody),
              },
              cleanupIssues: await markFailedAndRemove(job.id, remoteAudioPath),
            });
            continue;
          }

          if (execJson.success !== true || typeof execJson.stats?.model !== "string") {
            failedRuns++;
            statsList.push({
              fixture: fixtureName,
              httpStatus: execRes.status,
              clientWallClockMs,
              edgeRegion,
              functionRegion,
              errorDetails: {
                elapsedMs: clientWallClockMs,
                status: execRes.status,
                body: sanitizeExecutorResponseBody(responseBody),
              },
            });
            continue;
          }

          runLatenciesSec.push(elapsedSec);
          observedModels.add(execJson.stats.model);
          statsList.push({
            fixture: fixtureName,
            httpStatus: execRes.status,
            clientWallClockMs,
            edgeRegion,
            functionRegion,
            serverDownloadMs: execJson.stats?.downloadMs,
            serverGeminiMs: execJson.stats?.geminiMs,
            serverParseMs: execJson.stats?.parseMs,
            serverDbWriteMs: execJson.stats?.dbWriteMs,
            serverTotalMs: execJson.stats?.totalMs,
            serverModel: execJson.stats?.model,
            captionsCount: execJson.captionsCount,
          });

          const { data: finishedJob } = await adminClient
            .from("transcription_jobs")
            .select("status, completed_at")
            .eq("id", job.id)
            .single();
          if (finishedJob?.status !== "completed" || !finishedJob.completed_at) {
            throw new Error(`Executor did not persist completion: ${fixtureName}`);
          }

          const { data: updatedProject } = await adminClient
            .from("projects")
            .select("caption_document")
            .eq("id", testProjectId)
            .single();
          const caps = (updatedProject?.caption_document as any)?.captions;
          if (!Array.isArray(caps) || caps.length === 0) {
            throw new Error(`Executor did not persist captions: ${fixtureName}`);
          }

          const { error: downErr } = await adminClient.storage
            .from("transcription-audio")
            .download(remoteAudioPath);
          if (!downErr) throw new Error(`Executor did not remove audio: ${fixtureName}`);
        }
      } catch (error) {
        fatalError = error;
      } finally {
        runLatenciesSec.sort((a, b) => a - b);
        const allRunsSucceeded =
          runLatenciesSec.length === fixtureFiles.length && failedRuns === 0;
        p50 =
          runLatenciesSec.length > 0
            ? runLatenciesSec[Math.floor(runLatenciesSec.length * 0.5)]
            : 0;
        p95 =
          runLatenciesSec.length > 0
            ? runLatenciesSec[
                Math.min(
                  runLatenciesSec.length - 1,
                  Math.floor(runLatenciesSec.length * 0.95),
                )
              ]
            : 0;
        max = runLatenciesSec.length > 0 ? Math.max(...runLatenciesSec) : 0;
        gatePassed = allRunsSucceeded && p95 <= 240 && !fatalError;

        const report = {
          preflight: { status: preflightStatus, result: preflightResult },
          runsCompleted: runLatenciesSec.length,
          requiredRuns: 5,
          failedRuns,
          model: [...observedModels][0] ?? "unknown",
          format: "16 kHz mono 16-bit PCM WAV (recombined from two source recordings ABA, BAB, AAB, BBA, ABB; 7.68 MB per 240s fixture)",
          edgeRegions: [...edgeRegions],
          functionRegions: [...functionRegions],
          p50Seconds: Number(p50.toFixed(2)),
          p95Seconds: Number(p95.toFixed(2)),
          maxSeconds: Number(max.toFixed(2)),
          gateThresholdSeconds: 240,
          gateResult: gatePassed ? "PASS" : "FAIL",
          runsDetail: statsList,
        };

        console.log("\n=================== EXECUTOR GATE REPORT (DEPLOYED PREVIEW URL) ===================");
        console.log(JSON.stringify(report, null, 2));
        console.log("===================================================================================\n");
      }

      if (fatalError) throw fatalError;
      expect(failedRuns).toBe(0);
      expect(runLatenciesSec.length).toBe(5);
      expect(observedModels.size).toBe(1);
      expect(p95).toBeLessThanOrEqual(240);
    }, 600000);
  });
});
