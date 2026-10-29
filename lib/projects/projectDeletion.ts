import { ProjectError, parseRevision } from "./projectState";

export type DeletionReceipt = {
  state: "deleting" | "deleted" | "purged";
  revision: number;
  purgeAfter: string;
};
export function deletionReceipt(data: unknown): DeletionReceipt {
  if (!Array.isArray(data) || data.length !== 1 || !data[0])
    throw new ProjectError("BACKEND_FAILURE");
  const row = data[0];
  if (
    !["deleting", "deleted", "purged"].includes(row.state) ||
    typeof row.purge_after !== "string" ||
    !Number.isFinite(Date.parse(row.purge_after))
  )
    throw new ProjectError("BACKEND_FAILURE");
  try {
    parseRevision(row.revision);
  } catch {
    throw new ProjectError("BACKEND_FAILURE");
  }
  return {
    state: row.state,
    revision: row.revision,
    purgeAfter: row.purge_after,
  };
}
export function deletionRpcError(
  error: { message?: string; code?: string } | null,
): void {
  if (!error) return;
  const codes = {
    PROJECT_NOT_FOUND: "NOT_FOUND",
    PROJECT_REVISION_CONFLICT: "REVISION_CONFLICT",
    PROJECT_VALIDATION: "VALIDATION",
    PROJECT_REVISION_OVERFLOW: "PROJECT_REVISION_OVERFLOW",
    PROJECT_DELETE_JOB_LIMIT: "PROJECT_DELETE_JOB_LIMIT",
    PROJECT_DELETE_OWNER_DRIFT: "PROJECT_DELETE_OWNER_DRIFT",
    PROJECT_DELETE_USAGE_DRIFT: "PROJECT_DELETE_USAGE_DRIFT",
    PROJECT_DELETE_COMPLETION_DRIFT: "PROJECT_DELETE_COMPLETION_DRIFT",
  } as const;
  throw new ProjectError(
    error.message && Object.hasOwn(codes, error.message)
      ? codes[error.message as keyof typeof codes]
      : "BACKEND_FAILURE",
  );
}
