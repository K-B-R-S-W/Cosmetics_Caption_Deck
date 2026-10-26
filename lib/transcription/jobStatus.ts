export type SafeJobStatusRow = Record<string, unknown>;

export const SAFE_JOB_STATUS_COLUMNS = [
  "id", "project_id", "status", "model", "attempt_count", "error_code", "execution_phase", "provider_attempt",
  "requested_at", "uploaded_at", "started_at", "completed_at", "expires_at",
  "retry_available_until", "result_document", "result_metadata", "cleanup_pending",
].join(",");

export function retryIsAvailable(
  job: SafeJobStatusRow,
  serverNow: number,
): boolean {
  const retryAt = typeof job.retry_available_until === "string"
    ? Date.parse(job.retry_available_until)
    : Number.NaN;
  return (job.status === "failed" || job.status === "timed_out")
    && job.attempt_count === 1
    && job.cleanup_pending === true
    && Number.isFinite(retryAt)
    && retryAt > serverNow;
}

export function toSafeJobStatus(
  job: SafeJobStatusRow,
  serverNow: number,
): SafeJobStatusRow {
  return { ...job, status: job.status === "processing" && ["waiting", "retrying"].includes(String(job.execution_phase)) ? job.execution_phase : job.status, retryAvailable: retryIsAvailable(job, serverNow) };
}
