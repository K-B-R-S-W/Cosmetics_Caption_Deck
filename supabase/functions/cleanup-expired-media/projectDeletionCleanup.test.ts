import { expect, it, vi } from "vitest";
import {
  finishCleanupRun,
  purgeAfterStoragePass,
} from "./projectDeletionCleanup";
const time = Date.parse("2026-10-29T10:00:00Z");
const ids = Array.from(
  { length: 100 },
  (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`,
);
function deps() {
  return {
    now: () => time,
    sample: vi.fn().mockResolvedValue({ sample_ids: ids }),
    due: vi.fn().mockResolvedValue(ids),
    purge: vi.fn(async (batch: string[]) =>
      batch.map((project_id) => ({ project_id, outcome: "purged" })),
    ),
    history: vi.fn().mockResolvedValue(true),
  };
}
const storage = {
  claimed: 1,
  deleted: 1,
  pending: 0,
  stateUpdateFailures: 0,
  errorCodes: [],
};
it("awaits final storage pass before sample, attests completion, bounds to four batches", async () => {
  let finished = false;
  const d = deps();
  d.sample.mockImplementation(async () => {
    expect(finished).toBe(true);
    return { sample_ids: ids };
  });
  const result = await finishCleanupRun(async () => {
    await Promise.resolve();
    finished = true;
    return storage;
  }, d);
  expect(result.success).toBe(true);
  expect(result.purge.purged).toBe(100);
  expect(d.purge).toHaveBeenCalledTimes(4);
  for (const call of d.purge.mock.calls as unknown as [
    string[],
    string,
    number,
  ][]) {
    expect(call[0]).toHaveLength(25);
    expect(call[1]).toBe(new Date(time).toISOString());
    expect(call[2]).toBe(25);
  }
  expect(d.history).toHaveBeenCalledOnce();
});
it("does not sample or purge before a rejected storage pass", async () => {
  const d = deps();
  await expect(
    finishCleanupRun(async () => {
      throw new Error("private");
    }, d),
  ).rejects.toThrow();
  expect(d.sample).not.toHaveBeenCalled();
  expect(d.purge).not.toHaveBeenCalled();
});
it("counts barrier, invariant and skipped explicitly, never as purged", async () => {
  const d = deps();
  d.due.mockResolvedValue(ids.slice(0, 3));
  d.purge.mockResolvedValue([
    { project_id: ids[0], outcome: "BARRIER_PENDING" },
    { project_id: ids[1], outcome: "INVARIANT_BLOCKED" },
  ]);
  const result = await finishCleanupRun(async () => storage, d);
  expect(result.success).toBe(false);
  expect(result.purge).toMatchObject({
    purged: 0,
    barrierPending: 1,
    invariantBlocked: 1,
    skipped: 98,
  });
});
it.each([false, "throw"])(
  "reports history failure truthfully %s",
  async (failure) => {
    const d = deps();
    if (failure === false) d.history.mockResolvedValue(false);
    else d.history.mockRejectedValue(new Error("private path token"));
    const result = await finishCleanupRun(async () => storage, d);
    expect(result.success).toBe(false);
    expect(result.historyRecorded).toBe(false);
    expect(result.errorCode).toBe("CLEANUP_HISTORY_WRITE_FAILED");
    expect(result.purge.purged).toBe(100);
    expect(JSON.stringify(result)).not.toContain("private");
  },
);
it("preserves storage partial failure even if purge and history succeed", async () => {
  const d = deps();
  const result = await finishCleanupRun(
    async () => ({ ...storage, deleted: 0, pending: 1 }),
    d,
  );
  expect(result.success).toBe(false);
  expect(d.history.mock.calls[0][0].status).toBe("failed");
});
it("never attests future timestamps or clocks moving backwards", async () => {
  const d = deps();
  expect((await purgeAfterStoragePass(time + 1, d)).errorCodes).toContain(
    "PROJECT_PURGE_RUN_FAILED",
  );
  expect(d.purge).not.toHaveBeenCalled();
  let calls = 0;
  d.now = () => (calls++ === 0 ? time : time - 1);
  await purgeAfterStoragePass(time, d);
  expect(d.purge).not.toHaveBeenCalled();
});
it("retains earlier success counts when a later batch fails without leaking errors", async () => {
  const d = deps();
  d.purge
    .mockImplementationOnce(async (batch) =>
      batch.map((project_id) => ({ project_id, outcome: "purged" })),
    )
    .mockRejectedValue(new Error("private object path"));
  const r = await purgeAfterStoragePass(time, d);
  expect(r.purged).toBe(25);
  expect(d.purge).toHaveBeenCalledTimes(2);
  expect(r.errorCodes).toEqual(["PROJECT_PURGE_RUN_FAILED"]);
  expect(JSON.stringify(r)).not.toContain("private");
});
it.each([null, { sample_ids: ["private"] }, { sample_ids: [...ids, ids[0]] }])(
  "rejects malformed ops %#",
  async (ops) => {
    const d = deps();
    d.sample.mockResolvedValue(ops);
    expect((await purgeAfterStoragePass(time, d)).errorCodes).toContain(
      "PROJECT_PURGE_RUN_FAILED",
    );
    expect(d.purge).not.toHaveBeenCalled();
  },
);
it("does not attempt future-barrier projects", async () => {
  const d = deps();
  d.due.mockResolvedValue([]);
  expect((await purgeAfterStoragePass(time, d)).skipped).toBe(100);
  expect(d.purge).not.toHaveBeenCalled();
});
it.each(["alien", "duplicate", "unknown"])(
  "rejects invalid purge acknowledgement %s",
  async (kind) => {
    const d = deps();
    d.purge.mockResolvedValue(
      kind === "alien"
        ? [{ project_id: "alien", outcome: "purged" }]
        : kind === "unknown"
          ? [{ project_id: ids[0], outcome: "secret" }]
          : [
              { project_id: ids[0], outcome: "purged" },
              { project_id: ids[0], outcome: "purged" },
            ],
    );
    const r = await purgeAfterStoragePass(time, d);
    expect(r.purged).toBe(0);
    expect(r.errorCodes).toContain("PROJECT_PURGE_RUN_FAILED");
  },
);
