import type { User } from "@supabase/supabase-js";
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
}) {
  const execute = options?.execute ?? runWithProductionDependencies;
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
