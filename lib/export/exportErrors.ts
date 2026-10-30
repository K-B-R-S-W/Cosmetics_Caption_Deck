import { CAUSE_CLASSES } from "../monitoring/config";

export const EXPORT_ERROR_MESSAGES = {
  UNSUPPORTED_ENCODER: "This browser cannot export these settings. Try 720p/Medium or another browser or device.",
  UNSUPPORTED_DECODER: "This browser cannot decode the source video. Try another browser or device.",
  MISSING_TRACK: "No primary video track was found. Choose a supported source video.",
  AUDIO_PRESERVATION_FAILED: "Source audio could not be preserved in the MP4 export.",
  EMPTY_OUTPUT: "Export produced no output. Try again with 720p/Medium.",
  VERIFICATION_FAILED: "Export verification failed. Try exporting again or use another browser or device.",
  VERIFICATION_TIMEOUT: "Export verification took too long. Try again or use 720p/Medium.",
  OUT_OF_MEMORY: "Export ran out of resources. Try 720p/Medium or another browser or device.",
  CANCELLED: "Export canceled.",
  EXPORT_FAILED: "Export could not be completed. Your project is unchanged. Check the source video and try again.",
} as const;

export type ExportErrorCode = keyof typeof EXPORT_ERROR_MESSAGES;

export class ExportError extends Error {
  verifyMs?: number;
  constructor(readonly code: ExportErrorCode, readonly cause_class: string = "other") {
    super(EXPORT_ERROR_MESSAGES[code]);
    this.name = "ExportError";
  }
}

// Inspect causes locally to classify them. Never attach/log the original cause.
export function safeExportError(error: unknown, signal?: AbortSignal): ExportError {
  if (signal?.aborted) return new ExportError("CANCELLED");
  if (error instanceof ExportError) return error;
  if (error instanceof Error) {
    const name = (CAUSE_CLASSES as readonly string[]).includes(error.name) ? error.name : "other";
    if (error.name === "AbortError") return new ExportError("CANCELLED");
    if (/out of memory|allocation failed|array buffer allocation|insufficient resources/i.test(error.message)
      || error.name === "QuotaExceededError") return new ExportError("OUT_OF_MEMORY", name);
    return new ExportError("EXPORT_FAILED", name);
  }
  return new ExportError("EXPORT_FAILED");
}

export function checkExportAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ExportError("CANCELLED");
}

export async function exportAwait<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
  checkExportAbort(signal);
  try {
    const value = await operation();
    checkExportAbort(signal);
    return value;
  } catch (error) {
    throw safeExportError(error, signal);
  }
}
