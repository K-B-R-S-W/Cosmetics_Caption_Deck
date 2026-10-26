import type { User } from "@supabase/supabase-js";
import { withVerifiedUser } from "@/lib/auth/routeHandler";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasUnexpectedBody, NO_STORE_HEADERS, readJobId, type JobRouteContext } from "@/lib/transcription/jobApi";

async function cancelInDatabase(userId: string, jobId: string): Promise<string> {
  const { data, error } = await createAdminClient().rpc("cancel_transcription_job", { p_user_id: userId, p_job_id: jobId });
  if (error || typeof data !== "string") throw new Error("CANCEL_FAILED");
  return data;
}
export function createCancelPost(options?: { verify?: () => Promise<User>; cancel?: typeof cancelInDatabase }) {
  return withVerifiedUser<JobRouteContext>(async (request, user, context) => {
    const jobId = await readJobId(context);
    if (!jobId || await hasUnexpectedBody(request)) return Response.json({ errorCode: "INVALID_REQUEST" }, { status: 422, headers: NO_STORE_HEADERS });
    try {
      const status = await (options?.cancel ?? cancelInDatabase)(user.id, jobId);
      return Response.json(status === "JOB_NOT_FOUND" ? { errorCode: status } : { job: { id: jobId, status } }, { status: status === "JOB_NOT_FOUND" ? 404 : 200, headers: NO_STORE_HEADERS });
    } catch {
      return Response.json({ errorCode: "CANCEL_FAILED", error: "Unable to cancel transcription. Please try again." }, { status: 500, headers: NO_STORE_HEADERS });
    }
  }, options?.verify);
}
export const POST = createCancelPost();
