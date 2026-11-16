import type { User } from "@supabase/supabase-js";
import { after } from "next/server";

import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { createAdminClient } from "@/lib/supabase/admin";
import { reportServer } from "@/lib/monitoring/server";
import { NO_STORE_HEADERS } from "@/lib/transcription/jobApi";

import { alignerConfig, type AlignerConfig } from "@/lib/aligner/config";
import { startAlignerMachine, flyStartFailureCode } from "@/lib/aligner/flyStart";
import type { AlignmentState } from "@/lib/aligner/status";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type VerifyUser = () => Promise<User>;
type Context = Readonly<{ params: Promise<{ jobId: string }> }>;
type StatusRow = Readonly<{
  state?: unknown;
  words?: unknown;
  restart_due?: unknown;
}>;
type GetStatus = (
  jobId: string,
  userId: string,
) => Promise<{ data: StatusRow[] | StatusRow | null; error: unknown }>;
type StartMachine = typeof startAlignerMachine;
type Schedule = (task: () => void | Promise<void>) => void;

async function productionStatus(jobId: string, userId: string) {
  const admin = createAdminClient();
  return admin.rpc("get_alignment_status", {
    p_job_id: jobId,
    p_user_id: userId,
  });
}

const defaultSchedule: Schedule = (task) => {
  try {
    after(task);
  } catch {
    void task();
  }
};

const STATES = new Set([
  "none",
  "queued",
  "aligning",
  "completed",
  "failed",
  "expired",
  "cancelled",
]);

export function createAlignmentStatusGet(options?: {
  verify?: VerifyUser;
  getStatus?: GetStatus;
  config?: () => AlignerConfig | null;
  startMachine?: StartMachine;
  schedule?: Schedule;
  report?: typeof reportServer;
}) {
  const getStatus = options?.getStatus ?? productionStatus;
  const config = options?.config ?? alignerConfig;
  const startMachine = options?.startMachine ?? startAlignerMachine;
  const schedule = options?.schedule ?? defaultSchedule;
  const report = options?.report ?? reportServer;
  const reportStartFailure = (code: string) =>
    report("aligner_start_failed" as Parameters<typeof reportServer>[0], {
      code,
      stage: "status",
    });

  return withVerifiedUser<Context>(async (_request, user, context) => {
    const jobId = context ? (await context.params).jobId : null;
    if (!jobId || !UUID_PATTERN.test(jobId)) {
      return Response.json(
        { error: "Alignment job not found", errorCode: "JOB_NOT_FOUND" },
        { status: 404, headers: NO_STORE_HEADERS },
      );
    }

    const result = await getStatus(jobId, user.id).catch(() => ({
      data: null,
      error: true,
    }));
    if (result.error) {
      return Response.json(
        { error: "Unable to load alignment status", errorCode: "ALIGNMENT_STATUS_FAILED" },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }
    const row = Array.isArray(result.data) ? result.data[0] : result.data;
    if (!row || typeof row !== "object") {
      return Response.json({ state: "none" }, { status: 200, headers: NO_STORE_HEADERS });
    }
    const state = typeof row.state === "string" && STATES.has(row.state)
      ? row.state as AlignmentState
      : "none";

    if (row.restart_due === true) {
      const current = config();
      if (current) {
        schedule(async () => {
          try {
            const outcome = await startMachine({
              app: current.flyApp,
              machineId: current.flyMachineId,
              token: current.flyApiToken,
              timeoutMs: current.startTimeoutMs,
            });
            if (!outcome.ok) {
              await reportStartFailure(flyStartFailureCode(outcome)).catch(() => undefined);
            }
          } catch {
            await reportStartFailure("START_EXCEPTION").catch(() => undefined);
          }
        });
      }
    }

    return Response.json(
      state === "completed" && Array.isArray(row.words)
        ? { state, words: row.words }
        : { state },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  }, options?.verify);
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const GET = createAlignmentStatusGet();
