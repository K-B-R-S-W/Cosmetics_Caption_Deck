import { describe, expect, it, vi } from "vitest";
import {
  CLEANUP_ERROR_CODES,
  processCleanupBatch,
  type CleanupWorkItem,
} from "./cleanup";

const claimedItem: CleanupWorkItem = {
  jobId: "job-1",
  objectPath: "owner/job/audio.wav",
  claimToken: "claim-1",
};

describe("Storage cleanup result handling", () => {
  it("marks only a successfully deleted claimed object complete", async () => {
    const markSucceeded = vi.fn().mockResolvedValue(true);
    const markFailed = vi.fn().mockResolvedValue(true);

    const result = await processCleanupBatch([claimedItem], {
      deleteObject: vi.fn().mockResolvedValue({ success: true }),
      markSucceeded,
      markFailed,
    });

    expect(markSucceeded).toHaveBeenCalledWith(claimedItem);
    expect(markFailed).not.toHaveBeenCalled();
    expect(result).toEqual({
      claimed: 1,
      deleted: 1,
      pending: 0,
      stateUpdateFailures: 0,
      errorCodes: [],
    });
  });

  it("keeps a failed deletion pending with only a stable error code", async () => {
    const markSucceeded = vi.fn().mockResolvedValue(true);
    const markFailed = vi.fn().mockResolvedValue(true);

    const result = await processCleanupBatch([claimedItem], {
      deleteObject: vi.fn().mockResolvedValue({
        success: false,
        errorCode: CLEANUP_ERROR_CODES.deleteFailed,
      }),
      markSucceeded,
      markFailed,
    });

    expect(markSucceeded).not.toHaveBeenCalled();
    expect(markFailed).toHaveBeenCalledWith(
      claimedItem,
      CLEANUP_ERROR_CODES.deleteFailed,
    );
    expect(result.pending).toBe(1);
    expect(result.errorCodes).toEqual([CLEANUP_ERROR_CODES.deleteFailed]);
  });

  it("maps thrown deletion details to a stable exception code", async () => {
    const markFailed = vi.fn().mockResolvedValue(true);

    const result = await processCleanupBatch([claimedItem], {
      deleteObject: vi.fn().mockRejectedValue(new Error("private raw provider detail")),
      markSucceeded: vi.fn().mockResolvedValue(true),
      markFailed,
    });

    expect(markFailed).toHaveBeenCalledWith(
      claimedItem,
      CLEANUP_ERROR_CODES.deleteException,
    );
    expect(JSON.stringify(result)).not.toContain("private raw provider detail");
  });

  it("processes legacy work without calling unavailable state RPCs", async () => {
    const legacyItem: CleanupWorkItem = {
      jobId: "legacy-job",
      objectPath: "owner/legacy/audio.wav",
    };
    const markSucceeded = vi.fn().mockResolvedValue(true);
    const markFailed = vi.fn().mockResolvedValue(true);

    const result = await processCleanupBatch([legacyItem], {
      deleteObject: vi.fn().mockResolvedValue({ success: true }),
      markSucceeded,
      markFailed,
    });

    expect(markSucceeded).not.toHaveBeenCalled();
    expect(markFailed).not.toHaveBeenCalled();
    expect(result.deleted).toBe(1);
  });

  it("does not report deletion complete when the success marker is rejected", async () => {
    const result = await processCleanupBatch([claimedItem], {
      deleteObject: vi.fn().mockResolvedValue({ success: true }),
      markSucceeded: vi.fn().mockResolvedValue(false),
      markFailed: vi.fn().mockResolvedValue(true),
    });

    expect(result.deleted).toBe(0);
    expect(result.stateUpdateFailures).toBe(1);
    expect(result.errorCodes).toEqual([CLEANUP_ERROR_CODES.stateUpdateFailed]);
  });
});
