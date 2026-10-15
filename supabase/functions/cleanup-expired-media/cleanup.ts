export const CLEANUP_ERROR_CODES = {
  deleteFailed: "STORAGE_DELETE_FAILED",
  deleteException: "STORAGE_DELETE_EXCEPTION",
  stateUpdateFailed: "STORAGE_STATE_UPDATE_FAILED",
} as const;

export type CleanupErrorCode =
  (typeof CLEANUP_ERROR_CODES)[keyof typeof CLEANUP_ERROR_CODES];

export interface CleanupWorkItem {
  jobId: string;
  objectPath: string;
  claimToken?: string;
}

export interface DeleteResult {
  success: boolean;
  errorCode?: CleanupErrorCode;
}

export interface CleanupDependencies {
  deleteObject: (objectPath: string) => Promise<DeleteResult>;
  markSucceeded: (item: CleanupWorkItem) => Promise<boolean>;
  markFailed: (
    item: CleanupWorkItem,
    errorCode: CleanupErrorCode,
  ) => Promise<boolean>;
}

export interface CleanupBatchResult {
  claimed: number;
  deleted: number;
  pending: number;
  stateUpdateFailures: number;
  errorCodes: CleanupErrorCode[];
}

export async function processCleanupBatch(
  items: readonly CleanupWorkItem[],
  dependencies: CleanupDependencies,
): Promise<CleanupBatchResult> {
  const result: CleanupBatchResult = {
    claimed: items.length,
    deleted: 0,
    pending: 0,
    stateUpdateFailures: 0,
    errorCodes: [],
  };

  for (const item of items) {
    let deletion: DeleteResult;
    try {
      deletion = await dependencies.deleteObject(item.objectPath);
    } catch {
      deletion = {
        success: false,
        errorCode: CLEANUP_ERROR_CODES.deleteException,
      };
    }

    if (deletion.success) {
      if (!item.claimToken) {
        result.deleted += 1;
        continue;
      }

      try {
        if (await dependencies.markSucceeded(item)) {
          result.deleted += 1;
        } else {
          result.stateUpdateFailures += 1;
          result.errorCodes.push(CLEANUP_ERROR_CODES.stateUpdateFailed);
        }
      } catch {
        result.stateUpdateFailures += 1;
        result.errorCodes.push(CLEANUP_ERROR_CODES.stateUpdateFailed);
      }
      continue;
    }

    const errorCode = deletion.errorCode ?? CLEANUP_ERROR_CODES.deleteFailed;
    result.pending += 1;
    result.errorCodes.push(errorCode);

    if (!item.claimToken) continue;

    try {
      if (!(await dependencies.markFailed(item, errorCode))) {
        result.stateUpdateFailures += 1;
        result.errorCodes.push(CLEANUP_ERROR_CODES.stateUpdateFailed);
      }
    } catch {
      result.stateUpdateFailures += 1;
      result.errorCodes.push(CLEANUP_ERROR_CODES.stateUpdateFailed);
    }
  }

  result.errorCodes = [...new Set(result.errorCodes)];
  return result;
}
