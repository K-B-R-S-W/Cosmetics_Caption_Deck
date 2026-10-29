import { randomUUID } from "node:crypto";

import type { AllowedGeminiModel } from "./geminiModel";
import { sourceLimitCode, MEDIA_LIMIT_MESSAGES, MAX_TRANSCRIPTION_AUDIO_BYTES, type SourceDeclaration } from "./audioLimits";

export const TRANSCRIPTION_AUDIO_BUCKET = "transcription-audio" as const;
export const SIGNED_UPLOAD_TOKEN_TTL_SECONDS = 7200 as const;

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type ReservationRequest = {
  projectId: string;
  expectedAudioBytes: number;
  idempotencyKey: string;
  source?: SourceDeclaration;
};

export type ReservationRpcRow = {
  outcome_code: string;
  reserved_job_id: string | null;
  reserved_project_id: string | null;
  reserved_audio_path: string | null;
  reserved_expected_audio_bytes: number | null;
  reserved_status: string | null;
  reserved_upload_deadline_at: string | null;
  reserved_expires_at: string | null;
  replayed: boolean | null;
};

export type ReservationDependencies = {
  // Mandatory: fail closed after external mint, never infer liveness from reserve.
  uploadStillAllowed: (jobId: string, projectId: string, userId: string) => Promise<boolean>;
  reserveJob: (input: {
    userId: string;
    projectId: string;
    expectedAudioBytes: number;
    idempotencyKey: string;
    model: AllowedGeminiModel;
    source?: SourceDeclaration;
  }) => Promise<{ data: ReservationRpcRow | null; error: unknown }>;
  createSignedUploadToken: (
    path: string,
  ) => Promise<{ data: { token?: string } | null; error: unknown }>;
};

export type ReservationResult = {
  status: number;
  body: Record<string, unknown>;
};

export function parseReservationRequest(
  value: unknown,
): ReservationRequest | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const projectId = record.projectId;
  const expectedAudioBytes = record.expectedAudioBytes;
  const idempotencyKey = record.idempotencyKey;

  if (
    typeof projectId !== "string" ||
    !UUID_PATTERN.test(projectId) ||
    typeof idempotencyKey !== "string" ||
    !UUID_PATTERN.test(idempotencyKey) ||
    typeof expectedAudioBytes !== "number" ||
    !Number.isSafeInteger(expectedAudioBytes) ||
    expectedAudioBytes <= 0
  ) {
    return null;
  }

  return { projectId, expectedAudioBytes, idempotencyKey, source: record.source as SourceDeclaration | undefined };
}

export function reservationOutcomeResponse(outcomeCode: string): ReservationResult {
  if (Object.hasOwn(MEDIA_LIMIT_MESSAGES, outcomeCode)) return { status: 422, body: { errorCode: outcomeCode, error: MEDIA_LIMIT_MESSAGES[outcomeCode as keyof typeof MEDIA_LIMIT_MESSAGES] } };
  switch (outcomeCode) {
    case "PROJECT_NOT_FOUND":
      return {
        status: 404,
        body: { error: "Project not found", errorCode: "PROJECT_NOT_FOUND" },
      };
    case "ACTIVE_JOB_EXISTS":
      return {
        status: 409,
        body: {
          error: "A transcription job is already active",
          errorCode: "ACTIVE_JOB_EXISTS",
        },
      };
    case "IDEMPOTENCY_CONFLICT":
      return {
        status: 409,
        body: {
          error: "The request key cannot be reused",
          errorCode: "IDEMPOTENCY_CONFLICT",
        },
      };
    case "RATE_LIMITED":
      return {
        status: 429,
        body: {
          error: "Too many reservation requests",
          errorCode: "RESERVATION_RATE_LIMITED",
        },
      };
    case "DAILY_QUOTA_EXCEEDED":
      return {
        status: 429,
        body: {
          error: "Transcription quota is unavailable",
          errorCode: "DAILY_QUOTA_EXCEEDED",
        },
      };
    case "STORAGE_BUDGET_EXCEEDED":
      return {
        status: 429,
        body: {
          error: "Audio storage capacity is unavailable",
          errorCode: "STORAGE_BUDGET_EXCEEDED",
        },
      };
    case "AUDIO_TOO_LARGE":
      return {
        status: 413,
        body: {
          error: "The extracted audio is too large",
          errorCode: "AUDIO_TOO_LARGE",
        },
      };
    case "INVALID_REQUEST":
      return {
        status: 422,
        body: {
          error: "The reservation request is invalid",
          errorCode: "INVALID_RESERVATION_REQUEST",
        },
      };
    default:
      return internalReservationError("RESERVATION_FAILED");
  }
}

export function internalReservationError(errorCode: string): ReservationResult {
  return {
    status: errorCode === "UPLOAD_TOKEN_UNAVAILABLE" ? 503 : 500,
    body: {
      error: "The reservation could not be completed",
      errorCode,
      correlationId: randomUUID(),
    },
  };
}

export async function reserveTranscriptionUpload(
  request: ReservationRequest,
  userId: string,
  model: AllowedGeminiModel,
  dependencies: ReservationDependencies,
): Promise<ReservationResult> {
  const limit = sourceLimitCode(request.source ?? {});
  if (limit) return { status: 422, body: { errorCode: limit, error: MEDIA_LIMIT_MESSAGES[limit] } };
  if (request.expectedAudioBytes > MAX_TRANSCRIPTION_AUDIO_BYTES) return reservationOutcomeResponse("AUDIO_TOO_LARGE");
  let reservation: Awaited<ReturnType<ReservationDependencies["reserveJob"]>>;
  try {
    reservation = await dependencies.reserveJob({
      userId,
      projectId: request.projectId,
      expectedAudioBytes: request.expectedAudioBytes,
      idempotencyKey: request.idempotencyKey,
      model,
      source: request.source,
    });
  } catch {
    return internalReservationError("RESERVATION_FAILED");
  }

  if (reservation.error || !reservation.data) {
    return internalReservationError("RESERVATION_FAILED");
  }

  if (reservation.data.outcome_code !== "RESERVED") {
    return reservationOutcomeResponse(reservation.data.outcome_code);
  }

  const row = reservation.data;
  if (
    !row.reserved_job_id ||
    !row.reserved_project_id ||
    !row.reserved_audio_path ||
    !row.reserved_upload_deadline_at ||
    !row.reserved_expires_at
  ) {
    return internalReservationError("RESERVATION_FAILED");
  }

  let signedUpload: Awaited<
    ReturnType<ReservationDependencies["createSignedUploadToken"]>
  >;
  try {
    signedUpload = await dependencies.createSignedUploadToken(
      row.reserved_audio_path,
    );
  } catch {
    return internalReservationError("UPLOAD_TOKEN_UNAVAILABLE");
  }

  if (signedUpload.error || !signedUpload.data?.token) {
    return internalReservationError("UPLOAD_TOKEN_UNAVAILABLE");
  }

  // External mint cannot share the reservation/deletion transaction. Recheck
  // immediately before disclosure; a later deletion remains a capability race.
  try {
    if (!(await dependencies.uploadStillAllowed(row.reserved_job_id, request.projectId, userId)))
      return reservationOutcomeResponse("PROJECT_NOT_FOUND");
  } catch {
    return internalReservationError("UPLOAD_TOKEN_UNAVAILABLE");
  }

  return {
    status: 201,
    body: {
      jobId: row.reserved_job_id,
      projectId: row.reserved_project_id,
      bucket: TRANSCRIPTION_AUDIO_BUCKET,
      objectPath: row.reserved_audio_path,
      uploadToken: signedUpload.data.token,
      expiresInSeconds: SIGNED_UPLOAD_TOKEN_TTL_SECONDS,
      uploadDeadlineAt: row.reserved_upload_deadline_at,
      mediaExpiresAt: row.reserved_expires_at,
      replayed: Boolean(row.replayed),
    },
  };
}
