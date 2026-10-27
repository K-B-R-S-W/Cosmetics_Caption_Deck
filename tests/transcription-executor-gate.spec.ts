import {
  expect,
  test,
  type APIRequestContext,
  type APIResponse,
} from "@playwright/test";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { readProviderFailureDiagnostics } from "@/lib/transcription/providerFailureDiagnostics";
import { sourceLimitCode, type SourceDeclaration } from "@/lib/transcription/audioLimits";

import {
  getPreviewEnvironmentProbeFailure,
  getProductionExecutorPreflightFailure,
  getVercelExecutionRegions,
  isProductionExecutorGateEnabled,
} from "@/lib/transcription/productionExecutorGate";

const enabled = isProductionExecutorGateEnabled(process.env);
const FIXTURES = [1, 2, 3, 4, 5].map(
  (number) => `fixture_4min_${number}.wav`,
);
const ACTIVE_STATUSES = ["reserved", "uploading", "queued", "processing"];
const TERMINAL_STATUSES = new Set(["completed", "failed", "timed_out", "expired", "cancelled"]);
const BUCKET = "transcription-audio";
const JOB_POLL_INTERVAL_MS = 5_000;
const JOB_POLL_TIMEOUT_MS = 240_000;
const CLEANUP_SETTLE_TIMEOUT_MS = 30_000;

type FailedStep = "reserve" | "sign" | "upload" | "finalize" | "parse";

type TimingStats = {
  downloadMs: number | null;
  geminiMs: number | null;
  parseMs: number | null;
  dbWriteMs: number | null;
  cleanupMs: number | null;
  totalMs: number | null;
};

type RunReport = {
  fixture: string;
  httpStatus: number | null;
  terminalStatus: string;
  stats: TimingStats;
  model: string | null;
  cleanupPending: boolean | null;
  edgeRegion: string;
  functionRegion: string;
  errorCode: string | null;
  failedStep: FailedStep | null;
  errorName: string | null;
  errorDetail: string | null;
  jobFinalStatus: string | null;
  jobErrorCode: string | null;
  jobCleanupPending: boolean | null;
  jobCleanupSettledMs: number | null;
  completedViaPoll: boolean;
  stage: string | null;
  upstreamStatus: number | null;
  providerStatus: number | null;
  providerAttempts: number | null;
  fallbackTried: boolean | null;
  reason: string | null;
  cueIndex: number | null;
  cueCount: number | null;
  offendingStart: number | null;
  offendingEnd: number | null;
  previousEnd: number | null;
  audioDurationSeconds: number | null;
  maxEnd: number | null;
  endPastDurationCount: number | null;
  endsNonDecreasing: boolean | null;
};

type RunGateOutcome = Pick<
  RunReport,
  | "httpStatus"
  | "terminalStatus"
  | "cleanupPending"
  | "functionRegion"
  | "completedViaPoll"
  | "jobFinalStatus"
  | "jobCleanupPending"
  | "jobCleanupSettledMs"
>;

class GateAbort extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GateAbort";
  }
}

function requireVariable(name: string): string {
  const value = process.env[name];
  if (!value) throw new GateAbort(`${name} is missing.`);
  return value;
}

async function responseText(response: APIResponse): Promise<string> {
  try {
    return await response.text();
  } catch {
    return "";
  }
}

function parseRecord(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text) as unknown;
    return value && typeof value === "object" && !Array.isArray(value)
      ? value as Record<string, unknown>
      : {};
  } catch {
    return {};
  }
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function safeErrorName(error: unknown): string {
  try {
    if (typeof error !== "object" || error === null) return "UnknownError";

    const constructorName = error.constructor?.name;
    const safeConstructorName = typeof constructorName === "string"
      && /^[A-Za-z][A-Za-z0-9_$]{0,63}$/.test(constructorName)
      ? constructorName
      : "UnknownError";
    const code = "code" in error ? error.code : null;
    const safeCode = (
      (typeof code === "string" && /^[A-Z0-9_]{1,64}$/.test(code))
      || (typeof code === "number" && Number.isFinite(code))
    )
      ? String(code)
      : null;

    return safeCode ? `${safeConstructorName} ${safeCode}` : safeConstructorName;
  } catch {
    return "UnknownError";
  }
}

function safeErrorDetail(error: unknown): string | null {
  try {
    if (!(error instanceof Error) || !error.message) return null;

    const firstLine = error.message.split(/\r?\n/, 1)[0] ?? "";
    const sanitized = firstLine
      .replace(/\b(?:https?|wss?):\/\/\S+/gi, "[URL_REMOVED]")
      .replace(/\b(?:token|secret|authorization|api[_-]?key)\b(?:\s*(?:[:=]|is)\s*|\s+)\S+/gi, "[TOKEN_REMOVED]")
      .replace(/\beyJ[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+){1,2}\b/g, "[TOKEN_REMOVED]")
      .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[TOKEN_REMOVED]")
      .replace(/(?:[A-Za-z]:[\\/]|\\\\)[^\s"'<>]+/g, "[PATH_REMOVED]")
      .replace(/(?:^|\s)\/(?:[^\s"'<>/]+\/)*[^\s"'<>]*/g, " [PATH_REMOVED]")
      .replace(/\s+/g, " ")
      .trim();

    return sanitized ? sanitized.slice(0, 80) : null;
  } catch {
    return null;
  }
}

function currentGitCommitSha(): string {
  try {
    const sha = execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim();
    return /^[0-9a-f]{40}$/i.test(sha) ? sha : "PENDING";
  } catch {
    return "PENDING";
  }
}

async function pollJobUntilTerminal(
  request: APIRequestContext,
  jobId: string,
): Promise<{
  jobFinalStatus: string | null;
  jobErrorCode: string | null;
  jobCleanupPending: boolean | null;
  jobCleanupSettledMs: number | null;
}> {
  const terminalDeadline = Date.now() + JOB_POLL_TIMEOUT_MS;
  let cleanupDeadline: number | null = null;
  let terminalObservedAt: number | null = null;
  let jobFinalStatus: string | null = null;
  let jobErrorCode: string | null = null;
  let jobCleanupPending: boolean | null = null;
  let jobCleanupSettledMs: number | null = null;

  while (true) {
    const deadline = cleanupDeadline ?? terminalDeadline;
    const requestBudgetMs = deadline - Date.now();
    if (requestBudgetMs <= 0) break;
    try {
      const response = await request.get(`/api/transcription/jobs/${jobId}`, {
        timeout: Math.min(30_000, requestBudgetMs),
      });
      if (response.status() === 200) {
        const body = parseRecord(await responseText(response));
        const job = body.job && typeof body.job === "object"
          ? body.job as Record<string, unknown>
          : {};
        jobFinalStatus = stringOrNull(job.status);
        jobErrorCode = stringOrNull(job.error_code);
        jobCleanupPending = typeof job.cleanup_pending === "boolean"
          ? job.cleanup_pending
          : null;
        if (jobFinalStatus && TERMINAL_STATUSES.has(jobFinalStatus)) {
          terminalObservedAt ??= Date.now();
          cleanupDeadline ??= terminalObservedAt + CLEANUP_SETTLE_TIMEOUT_MS;
          if (jobCleanupPending === false) {
            jobCleanupSettledMs = Date.now() - terminalObservedAt;
            break;
          }
        }
      }
    } catch {
      // A transient status-request failure must not make cleanup race the worker.
    }

    const remainingMs = (cleanupDeadline ?? terminalDeadline) - Date.now();
    if (remainingMs <= 0) break;
    await new Promise((resolve) => {
      setTimeout(resolve, Math.min(JOB_POLL_INTERVAL_MS, remainingMs));
    });
  }

  return {
    jobFinalStatus,
    jobErrorCode,
    jobCleanupPending,
    jobCleanupSettledMs,
  };
}

function percentile(values: number[], fraction: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  return sorted[Math.max(0, Math.ceil(fraction * sorted.length) - 1)];
}

function completedByResponse(run: RunGateOutcome): boolean {
  return run.httpStatus === 200
    && run.terminalStatus === "completed"
    && run.cleanupPending === false;
}

function completedBySettledPoll(run: RunGateOutcome): boolean {
  return run.completedViaPoll
    && run.jobFinalStatus === "completed"
    && run.jobCleanupPending === false
    && run.jobCleanupSettledMs !== null;
}

function runPassesServerGate(run: RunGateOutcome): boolean {
  return completedByResponse(run) || completedBySettledPoll(run);
}

function runPassesRegionGate(run: RunGateOutcome): boolean {
  return run.completedViaPoll || run.functionRegion === "bom1";
}

function gateOutcome(overrides: Partial<RunGateOutcome> = {}): RunGateOutcome {
  return {
    httpStatus: null,
    terminalStatus: "request_failed",
    cleanupPending: null,
    functionRegion: "unknown",
    completedViaPoll: false,
    jobFinalStatus: null,
    jobCleanupPending: null,
    jobCleanupSettledMs: null,
    ...overrides,
  };
}

test.describe("executor gate pass rule", () => {
  test("accepts a completed response with settled cleanup", () => {
    const run = gateOutcome({
      httpStatus: 200,
      terminalStatus: "completed",
      cleanupPending: false,
      functionRegion: "bom1",
    });

    expect(runPassesServerGate(run)).toBe(true);
    expect(runPassesRegionGate(run)).toBe(true);
  });

  test("accepts a dropped finalize completed by a settled poll", () => {
    const run = gateOutcome({
      completedViaPoll: true,
      jobFinalStatus: "completed",
      jobCleanupPending: false,
      jobCleanupSettledMs: 5_000,
    });

    expect(runPassesServerGate(run)).toBe(true);
    expect(runPassesRegionGate(run)).toBe(true);
  });

  test("rejects failed, non-terminal, and cleanup-pending poll results", () => {
    const failed = gateOutcome({
      completedViaPoll: true,
      jobFinalStatus: "failed",
      jobCleanupPending: false,
      jobCleanupSettledMs: 0,
    });
    const nonTerminal = gateOutcome({
      jobFinalStatus: "processing",
      jobCleanupPending: true,
    });
    const cleanupPending = gateOutcome({
      completedViaPoll: true,
      jobFinalStatus: "completed",
      jobCleanupPending: true,
    });

    expect(runPassesServerGate(failed)).toBe(false);
    expect(runPassesServerGate(nonTerminal)).toBe(false);
    expect(runPassesServerGate(cleanupPending)).toBe(false);
  });

  test("requires bom1 for response runs but not completed poll runs", () => {
    const responseRun = gateOutcome({
      httpStatus: 200,
      terminalStatus: "completed",
      cleanupPending: false,
      functionRegion: "unknown",
    });
    const polledRun = gateOutcome({
      completedViaPoll: true,
      jobFinalStatus: "completed",
      jobCleanupPending: false,
      jobCleanupSettledMs: 0,
    });

    expect(runPassesRegionGate(responseRun)).toBe(false);
    expect(runPassesRegionGate(polledRun)).toBe(true);
  });
});

async function markActiveJobsFailed(
  admin: SupabaseClient,
  userId: string,
): Promise<void> {
  const active = await admin.from("transcription_jobs")
    .select("id,status,lease_owner,audio_path")
    .eq("owner_id", userId)
    .in("status", ACTIVE_STATUSES);
  if (active.error) throw new GateAbort("Could not inspect active gate jobs during cleanup.");

  for (const job of active.data ?? []) {
    if (job.status === "processing" && job.lease_owner) {
      const failed = await admin.rpc("fail_transcription_job", {
        p_job_id: job.id,
        p_lease_owner: job.lease_owner,
        p_error_code: "PERSISTENCE_FAILED",
      });
      if (!failed.error) continue;
    }
    const failed = await admin.from("transcription_jobs").update({
      status: "failed",
      error_code: "PERSISTENCE_FAILED",
      lease_owner: null,
      lease_expiry: null,
      retry_available_until: null,
      cleanup_pending: Boolean(job.audio_path),
      cleanup_next_attempt_at: job.audio_path ? new Date().toISOString() : null,
    }).eq("id", job.id).in("status", ACTIVE_STATUSES).select("id");
    if (failed.error) throw new GateAbort("Could not mark an active gate job failed.");
  }
}

async function releaseOwnedStorageCapacity(
  admin: SupabaseClient,
  userId: string,
): Promise<void> {
  const jobs = await admin.from("transcription_jobs")
    .select("id,audio_path,storage_budget_released_at")
    .eq("owner_id", userId);
  if (jobs.error) throw new GateAbort("Could not inspect gate jobs for capacity cleanup.");

  const paths = (jobs.data ?? [])
    .map((job) => job.audio_path as string | null)
    .filter((value): value is string => Boolean(value));
  if (paths.length > 0) {
    const removed = await admin.storage.from(BUCKET).remove(paths);
    if (removed.error) throw new GateAbort("Could not delete all gate-owned audio objects.");
  }

  for (const job of jobs.data ?? []) {
    if (!job.audio_path || job.storage_budget_released_at) continue;
    const claimToken = crypto.randomUUID();
    const claimed = await admin.from("transcription_jobs").update({
      cleanup_pending: true,
      cleanup_next_attempt_at: new Date().toISOString(),
      cleanup_claim_token: claimToken,
      cleanup_claimed_until: new Date(Date.now() + 5 * 60_000).toISOString(),
    }).eq("id", job.id).select("id");
    if (claimed.error || claimed.data?.length !== 1) {
      throw new GateAbort("Could not claim a gate-owned job for capacity cleanup.");
    }
    const released = await admin.rpc("mark_storage_cleanup_succeeded", {
      p_job_id: job.id,
      p_claim_token: claimToken,
    });
    if (released.error || released.data !== true) {
      throw new GateAbort("Could not release gate-owned Storage capacity.");
    }
  }
}

async function listOwnedObjects(
  admin: SupabaseClient,
  prefix: string,
  depth = 0,
): Promise<string[]> {
  if (depth > 4) return [];
  const listed = await admin.storage.from(BUCKET).list(prefix, { limit: 1000 });
  if (listed.error) throw new GateAbort("Could not verify gate-owned Storage cleanup.");
  const objects: string[] = [];
  for (const entry of listed.data ?? []) {
    if (entry.name === ".emptyFolderPlaceholder") continue;
    const child = `${prefix}/${entry.name}`;
    if (entry.id || entry.metadata) objects.push(child);
    else objects.push(...await listOwnedObjects(admin, child, depth + 1));
  }
  return objects;
}

test("five authenticated production executor runs meet the deployed gate", async ({
  page,
  request,
}) => {
  test.skip(!enabled, "Requires exact RUN_LIVE_DB_TESTS=1 and RUN_EXECUTOR_GATE=1 opt-ins");

  const runs: RunReport[] = [];
  const cleanupErrors: string[] = [];
  let gateFailure: string | null = null;
  let admin: SupabaseClient | null = null;
  let userId: string | null = null;
  let projectId: string | null = null;
  let startingCapacity: number | null = null;
  let endingCapacity: number | null = null;
  let cleanupPendingJobs: number | null = null;
  let remainingOwnedObjects: number | null = null;
  const deployedCommitSha = currentGitCommitSha();

  try {
    const previewUrl = requireVariable("PREVIEW_URL");
    const parsedPreviewUrl = new URL(previewUrl);
    if (parsedPreviewUrl.protocol !== "https:") {
      throw new GateAbort("PREVIEW_URL must use HTTPS.");
    }
    requireVariable("VERCEL_AUTOMATION_BYPASS_SECRET");
    const supabaseUrl = requireVariable("NEXT_PUBLIC_SUPABASE_URL");
    const publishableKey = requireVariable("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
    const serviceRoleKey = requireVariable("SUPABASE_SERVICE_ROLE_KEY");

    const preflightJobId = crypto.randomUUID();
    const preflight = await request.post(
      `/api/transcription/jobs/${preflightJobId}/finalize`,
      { timeout: 30_000 },
    );
    const preflightBody = await responseText(preflight);
    const preflightFailure = getProductionExecutorPreflightFailure({
      status: preflight.status(),
      body: preflightBody,
      contentType: preflight.headers()["content-type"],
    });
    if (preflightFailure) throw new GateAbort(preflightFailure);

    // The production executor is intentionally enabled in Production, so the
    // existing spike route provides the fail-closed VERCEL_ENV discriminator.
    const environmentProbe = await request.post("/api/transcribe/executor", {
      timeout: 30_000,
    });
    const environmentBody = await responseText(environmentProbe);
    const environmentFailure = getPreviewEnvironmentProbeFailure({
      status: environmentProbe.status(),
      body: environmentBody,
      contentType: environmentProbe.headers()["content-type"],
    });
    if (environmentFailure) throw new GateAbort(environmentFailure);

    admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const uploadClient = createClient(supabaseUrl, publishableKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const initialCapacity = await admin.from("transcription_storage_capacity")
      .select("reserved_bytes").eq("singleton", true).single();
    if (initialCapacity.error) throw new GateAbort("Could not read starting Storage capacity.");
    startingCapacity = Number(initialCapacity.data.reserved_bytes);

    const suffix = crypto.randomUUID();
    const email = `captiondeck-executor-gate-${suffix}@example.invalid`;
    const password = `CaptionDeck-${crypto.randomBytes(18).toString("base64url")}!`;
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (created.error || !created.data.user) {
      throw new GateAbort("Could not create the executor-gate user.");
    }
    userId = created.data.user.id;

    const project = await admin.from("projects")
      .insert({ owner_id: userId, title: "Step 7 executor gate" })
      .select("id").single();
    if (project.error) throw new GateAbort("Could not create the executor-gate project.");
    projectId = project.data.id;

    await page.goto("/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign In" }).click();
    await page.waitForURL(/\/editor$/, { timeout: 30_000 });

    for (const fixture of FIXTURES) {
      const report: RunReport = {
        fixture,
        httpStatus: null,
        terminalStatus: "not_started",
        stats: {
          downloadMs: null,
          geminiMs: null,
          parseMs: null,
          dbWriteMs: null,
          cleanupMs: null,
          totalMs: null,
        },
        model: null,
        cleanupPending: null,
        edgeRegion: "unknown",
        functionRegion: "unknown",
        errorCode: null,
        failedStep: null,
        errorName: null,
        errorDetail: null,
        jobFinalStatus: null,
        jobErrorCode: null,
        jobCleanupPending: null,
        jobCleanupSettledMs: null,
        completedViaPoll: false,
        stage: null,
        upstreamStatus: null,
        providerStatus: null,
        providerAttempts: null,
        fallbackTried: null,
        reason: null,
        cueIndex: null,
        cueCount: null,
        offendingStart: null,
        offendingEnd: null,
        previousEnd: null,
        audioDurationSeconds: null,
        maxEnd: null,
        endPastDurationCount: null,
        endsNonDecreasing: null,
      };
      runs.push(report);

      let failedStep: FailedStep = "reserve";
      let jobId: string | null = null;
      try {
        const fixturePath = path.resolve("tests/fixtures", fixture);
        const audio = await fs.readFile(fixturePath);
        // The gate uploads extracted WAV, not its original video. Require real
        // source metadata from the owner rather than inventing source facts.
        let source: SourceDeclaration;
        try {
          source = JSON.parse(await fs.readFile(`${fixturePath}.source.json`, "utf8")) as SourceDeclaration;
          if (!source || sourceLimitCode(source)) throw new Error("INVALID_SOURCE_DECLARATION");
        } catch {
          throw new GateAbort("Executor fixtures require valid source metadata sidecars (.wav.source.json).");
        }
        const reservation = await page.request.post("/api/transcription/reservations", {
          data: {
            projectId,
            expectedAudioBytes: audio.byteLength,
            source,
            idempotencyKey: crypto.randomUUID(),
          },
          timeout: 30_000,
        });
        if (reservation.status() !== 201) {
          report.httpStatus = reservation.status();
          report.terminalStatus = "reservation_failed";
          report.errorCode = stringOrNull(parseRecord(
            await responseText(reservation),
          ).errorCode);
          continue;
        }
        failedStep = "sign";
        const reservationBody = parseRecord(await responseText(reservation));
        jobId = stringOrNull(reservationBody.jobId);
        const objectPath = stringOrNull(reservationBody.objectPath);
        const uploadToken = stringOrNull(reservationBody.uploadToken);
        if (!jobId || !objectPath || !uploadToken) {
          report.terminalStatus = "reservation_contract_failed";
          continue;
        }

        failedStep = "upload";
        const uploaded = await uploadClient.storage.from(BUCKET)
          .uploadToSignedUrl(objectPath, uploadToken, audio, {
            contentType: "audio/wav",
          });
        if (uploaded.error) {
          report.terminalStatus = "upload_failed";
          try {
            await markActiveJobsFailed(admin, userId);
          } catch {
            cleanupErrors.push("INTER_RUN_ACTIVE_JOB_CLEANUP_FAILED");
          }
          continue;
        }

        failedStep = "finalize";
        const finalized = await page.request.post(
          `/api/transcription/jobs/${jobId}/finalize`,
          { timeout: 300_000 },
        );
        report.httpStatus = finalized.status();
        failedStep = "parse";
        const responseBody = parseRecord(await responseText(finalized));
        const stats = responseBody.stats && typeof responseBody.stats === "object"
          ? responseBody.stats as Record<string, unknown>
          : {};
        report.terminalStatus = stringOrNull(responseBody.status) ?? "unknown";
        report.stats = {
          downloadMs: numberOrNull(stats.downloadMs),
          geminiMs: numberOrNull(stats.geminiMs),
          parseMs: numberOrNull(stats.parseMs),
          dbWriteMs: numberOrNull(stats.dbWriteMs),
          cleanupMs: numberOrNull(stats.cleanupMs),
          totalMs: numberOrNull(stats.totalMs),
        };
        report.model = stringOrNull(stats.model);
        report.cleanupPending = typeof responseBody.cleanupPending === "boolean"
          ? responseBody.cleanupPending
          : null;
        report.errorCode = stringOrNull(responseBody.errorCode);
        report.stage = stringOrNull(responseBody.stage);
        report.upstreamStatus = numberOrNull(responseBody.upstreamStatus);
        const providerFailure = readProviderFailureDiagnostics(responseBody);
        if (providerFailure) Object.assign(report, { ...providerFailure, providerStatus: providerFailure.providerStatus ?? null });
        report.reason = stringOrNull(responseBody.reason);
        report.cueIndex = numberOrNull(responseBody.cueIndex);
        report.cueCount = numberOrNull(responseBody.cueCount);
        report.offendingStart = numberOrNull(responseBody.offendingStart);
        report.offendingEnd = numberOrNull(responseBody.offendingEnd);
        report.previousEnd = numberOrNull(responseBody.previousEnd);
        const metadata = responseBody.metadata && typeof responseBody.metadata === "object"
          ? responseBody.metadata as Record<string, unknown>
          : {};
        const metadataAudio = metadata.audio && typeof metadata.audio === "object"
          ? metadata.audio as Record<string, unknown>
          : {};
        report.audioDurationSeconds = numberOrNull(responseBody.audioDurationSeconds)
          ?? numberOrNull(metadataAudio.durationSeconds);
        report.maxEnd = numberOrNull(responseBody.maxEnd);
        report.endPastDurationCount = numberOrNull(responseBody.endPastDurationCount);
        report.endsNonDecreasing = typeof responseBody.endsNonDecreasing === "boolean"
          ? responseBody.endsNonDecreasing
          : null;
        const regions = getVercelExecutionRegions(
          finalized.headers()["x-vercel-id"] ?? null,
        );
        report.edgeRegion = regions.edgeRegion;
        report.functionRegion = regions.functionRegion;

        if (finalized.status() !== 200 || report.terminalStatus !== "completed") {
          const polled = await pollJobUntilTerminal(page.request, jobId);
          report.jobFinalStatus = polled.jobFinalStatus;
          report.jobErrorCode = polled.jobErrorCode;
          report.jobCleanupPending = polled.jobCleanupPending;
          report.jobCleanupSettledMs = polled.jobCleanupSettledMs;
          try {
            await markActiveJobsFailed(admin, userId);
          } catch {
            cleanupErrors.push("INTER_RUN_ACTIVE_JOB_CLEANUP_FAILED");
          }
        }
      } catch (error) {
        report.terminalStatus = "request_failed";
        report.failedStep = failedStep;
        report.errorName = safeErrorName(error);
        report.errorDetail = safeErrorDetail(error);
        if (admin && userId) {
          if (jobId) {
            const polled = await pollJobUntilTerminal(page.request, jobId);
            report.jobFinalStatus = polled.jobFinalStatus;
            report.jobErrorCode = polled.jobErrorCode;
            report.jobCleanupPending = polled.jobCleanupPending;
            report.jobCleanupSettledMs = polled.jobCleanupSettledMs;
            report.completedViaPoll = failedStep === "finalize"
              && polled.jobFinalStatus === "completed";
          }
          try {
            await markActiveJobsFailed(admin, userId);
          } catch {
            cleanupErrors.push("INTER_RUN_ACTIVE_JOB_CLEANUP_FAILED");
          }
        }
      }
    }
  } catch (error) {
    gateFailure = error instanceof GateAbort
      ? error.message
      : "Executor gate aborted because of an unexpected local or network failure.";
  } finally {
    if (admin && userId) {
      try {
        await markActiveJobsFailed(admin, userId);
      } catch {
        cleanupErrors.push("ACTIVE_JOB_CLEANUP_FAILED");
      }
      try {
        await releaseOwnedStorageCapacity(admin, userId);
      } catch {
        cleanupErrors.push("STORAGE_CAPACITY_CLEANUP_FAILED");
      }
      try {
        const pending = await admin.from("transcription_jobs")
          .select("id", { count: "exact", head: true })
          .eq("owner_id", userId)
          .eq("cleanup_pending", true);
        cleanupPendingJobs = pending.error ? null : pending.count;
      } catch {
        cleanupErrors.push("CLEANUP_PENDING_CHECK_FAILED");
      }
      try {
        remainingOwnedObjects = (await listOwnedObjects(admin, userId)).length;
      } catch {
        cleanupErrors.push("OWNED_OBJECT_CHECK_FAILED");
      }
      try {
        const capacity = await admin.from("transcription_storage_capacity")
          .select("reserved_bytes").eq("singleton", true).single();
        endingCapacity = capacity.error
          ? null
          : Number(capacity.data.reserved_bytes);
      } catch {
        cleanupErrors.push("ENDING_CAPACITY_CHECK_FAILED");
      }
      if (projectId) {
        try {
          const deletedProject = await admin.from("projects").delete().eq("id", projectId);
          if (deletedProject.error) cleanupErrors.push("PROJECT_DELETE_FAILED");
        } catch {
          cleanupErrors.push("PROJECT_DELETE_FAILED");
        }
      }
      try {
        const deletedUser = await admin.auth.admin.deleteUser(userId);
        if (deletedUser.error) cleanupErrors.push("USER_DELETE_FAILED");
      } catch {
        cleanupErrors.push("USER_DELETE_FAILED");
      }
    }

    const totals = runs
      .map((run) => run.stats.totalMs)
      .filter((value): value is number => value !== null);
    const p95TotalMs = percentile(totals, 0.95);
    const completedByResponseCount = runs.filter(
      (run) => run.httpStatus === 200 && run.terminalStatus === "completed",
    ).length;
    const completedViaPollCount = runs.filter(
      (run) => run.completedViaPoll,
    ).length;
    const clientDropped = runs.filter(
      (run) => run.terminalStatus === "request_failed",
    ).length;
    const passed = gateFailure === null
      && cleanupErrors.length === 0
      && runs.length === 5
      && runs.every(runPassesServerGate)
      && runs.every(runPassesRegionGate)
      && totals.length === completedByResponseCount
      && p95TotalMs !== null
      && p95TotalMs <= 240_000
      && cleanupPendingJobs === 0
      && remainingOwnedObjects === 0
      && endingCapacity === startingCapacity;
    const report = {
      result: passed ? "PASS" : "FAIL",
      failure: gateFailure,
      deployedCommitSha,
      runs,
      summary: {
        completedByResponse: completedByResponseCount,
        completedViaPoll: completedViaPollCount,
        client_dropped: clientDropped,
        p50TotalMs: percentile(totals, 0.5),
        p95TotalMs,
        maxTotalMs: totals.length > 0 ? Math.max(...totals) : null,
      },
      cleanup: {
        cleanupPendingJobs,
        remainingOwnedObjects,
        startingCapacity,
        endingCapacity,
        errors: cleanupErrors,
      },
    };
    console.info("Authenticated production executor gate report\n" + JSON.stringify(report, null, 2));
  }

  expect(gateFailure).toBeNull();
  expect(cleanupErrors).toEqual([]);
  expect(runs).toHaveLength(5);
  expect(runs.every(runPassesServerGate)).toBe(true);
  expect(runs.every(runPassesRegionGate)).toBe(true);
  const totals = runs
    .map((run) => run.stats.totalMs)
    .filter((value): value is number => value !== null);
  expect(totals).toHaveLength(runs.filter(completedByResponse).length);
  expect(percentile(totals, 0.95)).not.toBeNull();
  expect(percentile(totals, 0.95)!).toBeLessThanOrEqual(240_000);
  expect(cleanupPendingJobs).toBe(0);
  expect(remainingOwnedObjects).toBe(0);
  expect(endingCapacity).toBe(startingCapacity);
});
