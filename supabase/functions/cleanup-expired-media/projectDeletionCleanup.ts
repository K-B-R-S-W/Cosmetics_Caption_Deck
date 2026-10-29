import type { CleanupBatchResult } from "./cleanup.ts";

export type PurgeOutcome = "purged" | "BARRIER_PENDING" | "INVARIANT_BLOCKED";
export type PurgeCounters = {
  sampled: number;
  purged: number;
  barrierPending: number;
  invariantBlocked: number;
  skipped: number;
  errorCodes: string[];
};
export interface DeletionCleanupDependencies {
  now: () => number;
  sample: () => Promise<unknown>;
  due: (ids: string[], at: string) => Promise<string[]>;
  purge: (ids: string[], at: string, batch: number) => Promise<unknown>;
}
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export async function purgeAfterStoragePass(
  completedAt: number,
  deps: DeletionCleanupDependencies,
): Promise<PurgeCounters> {
  const result: PurgeCounters = {
    sampled: 0,
    purged: 0,
    barrierPending: 0,
    invariantBlocked: 0,
    skipped: 0,
    errorCodes: [],
  };
  try {
    if (!Number.isFinite(completedAt) || completedAt > deps.now())
      throw new Error("CLOCK");
    const at = new Date(completedAt).toISOString();
    const ops = await deps.sample();
    if (
      !ops ||
      typeof ops !== "object" ||
      !("sample_ids" in ops) ||
      !Array.isArray(ops.sample_ids) ||
      ops.sample_ids.length > 100 ||
      !ops.sample_ids.every(uuid)
    )
      throw new Error("OPS");
    const ids = [...new Set(ops.sample_ids as string[])];
    result.sampled = ids.length;
    if (!ids.length) return result;
    const due = await deps.due(ids, at);
    if (
      due.length > 100 ||
      new Set(due).size !== due.length ||
      due.some((id) => !ids.includes(id))
    )
      throw new Error("DUE");
    result.skipped = ids.length - due.length;
    // At most four RPCs per invocation; remaining work is left for the next run.
    for (let offset = 0; offset < due.length; offset += 25) {
      if (completedAt > deps.now()) throw new Error("CLOCK");
      const batch = due.slice(offset, offset + 25);
      const rows = await deps.purge(batch, at, 25);
      if (!Array.isArray(rows) || rows.length > batch.length)
        throw new Error("PURGE");
      const seen = new Set<string>();
      // Validate the entire response before counting acknowledgements.
      for (const row of rows) {
        if (
          !row ||
          !batch.includes(row.project_id) ||
          seen.has(row.project_id) ||
          !["purged", "BARRIER_PENDING", "INVARIANT_BLOCKED"].includes(
            row.outcome,
          )
        )
          throw new Error("PURGE");
        seen.add(row.project_id);
      }
      result.skipped += batch.length - rows.length; // SKIP LOCKED, not success.
      for (const row of rows) {
        if (row.outcome === "purged") result.purged++;
        else if (row.outcome === "BARRIER_PENDING") result.barrierPending++;
        else result.invariantBlocked++;
      }
    }
  } catch {
    result.errorCodes.push("PROJECT_PURGE_RUN_FAILED");
  }
  if (result.invariantBlocked)
    result.errorCodes.push("PROJECT_PURGE_INVARIANT_BLOCKED");
  return result;
}

export async function finishCleanupRun(
  storagePass: () => Promise<CleanupBatchResult>,
  deps: DeletionCleanupDependencies & {
    history: (record: Record<string, unknown>) => Promise<boolean>;
  },
) {
  // Capture only AFTER every Storage removal and state acknowledgement settles.
  const storage = await storagePass();
  const completedAt = deps.now();
  const purge = await purgeAfterStoragePass(completedAt, deps);
  const partial =
    storage.pending > 0 ||
    storage.stateUpdateFailures > 0 ||
    purge.invariantBlocked > 0 ||
    purge.errorCodes.length > 0;
  const record = {
    job_type: "edge_storage_cleanup",
    status: partial ? "failed" : "completed",
    items_processed: storage.deleted,
    error_details: {
      error: partial ? "STORAGE_CLEANUP_PARTIAL_FAILURE" : null,
      pending: storage.pending,
      state_update_failures: storage.stateUpdateFailures,
      error_codes: storage.errorCodes,
      project_purge: purge,
    },
  };
  let historyRecorded = false;
  try {
    historyRecorded = await deps.history(record);
  } catch {
    /* Never leak provider diagnostics. */
  }
  return {
    storage,
    purge,
    success: !partial && historyRecorded,
    historyRecorded,
    errorCode: historyRecorded ? null : "CLEANUP_HISTORY_WRITE_FAILED",
  };
}
