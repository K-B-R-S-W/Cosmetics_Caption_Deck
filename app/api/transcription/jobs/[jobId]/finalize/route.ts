import type { User } from "@supabase/supabase-js";
import { after } from "next/server";
import { alignerConfig } from "@/lib/aligner/config";
import type { AlignerConfig } from "@/lib/aligner/config";
import { startAlignerMachine, flyStartFailureCode } from "@/lib/aligner/flyStart";
import { ownKeyEnabled } from "@/lib/providerKeys/config";
import { reportTerminalJob, reportServer } from "@/lib/monitoring/server";

import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { executeTranscriptionJob } from "@/lib/transcription/executor";
import {
  hasUnexpectedBody,
  NO_STORE_HEADERS,
  readJobId,
  type JobRouteContext,
} from "@/lib/transcription/jobApi";
import { createSupabaseExecutorDependencies } from "@/lib/transcription/supabaseExecutor";

type VerifyUser = () => Promise<User>;
type RunExecutor = (userId: string, jobId: string) => ReturnType<typeof executeTranscriptionJob>;

async function runWithProductionDependencies(userId: string, jobId: string) {
  const dependencies = createSupabaseExecutorDependencies({ userId, jobId });
  const result = await executeTranscriptionJob(
    { mode: "initial", userId, jobId },
    dependencies,
  );
  return ownKeyEnabled() ? { ...result, body: { ...result.body, key_mode: dependencies.keyMode?.() ?? "shared" } } : result;
}

export function createFinalizePost(options?: {
  verify?: VerifyUser;
  execute?: RunExecutor;
  schedule?: (task: () => void | Promise<void>) => void;
  config?: () => AlignerConfig | null;
  startMachine?: typeof startAlignerMachine;
  report?: typeof reportServer;
}) {
  const execute = options?.execute ?? runWithProductionDependencies;
  const config = options?.config ?? alignerConfig;
  const startMachine = options?.startMachine ?? startAlignerMachine;
  const report = options?.report ?? reportServer;
  const reportStartFailure = (code: string) =>
    report("aligner_start_failed" as Parameters<typeof reportServer>[0], {
      code,
      stage: "finalize",
    });
  const schedule = options?.schedule ?? ((task) => {
    try {
      after(task);
    } catch {
      void task();
    }
  });
  return withVerifiedUser<JobRouteContext>(async (request, user, context) => {
    const jobId = await readJobId(context);
    if (!jobId || await hasUnexpectedBody(request)) {
      return Response.json(
        { error: "Invalid transcription request", errorCode: "INVALID_REQUEST" },
        { status: 422, headers: NO_STORE_HEADERS },
      );
    }
    try {
      const result = await execute(user.id, jobId);
      if (
        result.body.alignmentEnqueued === true &&
        result.body.alignmentStart === true
      ) {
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
      if (result.status >= 400) await reportTerminalJob(jobId, result.body, result.body.key_mode === "own" ? "own" : "shared");
      return Response.json(result.body, {
        status: result.status,
        headers: NO_STORE_HEADERS,
      });
    } catch {
      await reportServer("executor_setup", { code: "EXECUTOR_UNAVAILABLE", stage: "finalize" });
      console.error("[transcription-executor] dependency setup failed", {
        errorCode: "EXECUTOR_UNAVAILABLE",
      });
      return Response.json(
        { error: "Transcription service unavailable", errorCode: "EXECUTOR_UNAVAILABLE" },
        { status: 500, headers: NO_STORE_HEADERS },
      );
    }
  }, options?.verify);
}

export const runtime = "nodejs";
export { EXECUTOR_MAX_DURATION_SECONDS as maxDuration } from "@/lib/transcription/executorTiming";
export const POST = createFinalizePost();
