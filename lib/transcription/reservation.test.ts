import { describe, expect, it, vi } from "vitest";

import { DEFAULT_GEMINI_MODEL } from "./geminiModel";
import {
  parseReservationRequest,
  reservationOutcomeResponse,
  reserveTranscriptionUpload,
  type ReservationDependencies,
  type ReservationRpcRow,
} from "./reservation";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const REQUEST_KEY = "33333333-3333-4333-8333-333333333333";
const JOB_ID = "44444444-4444-4444-8444-444444444444";
const PATH = `${USER_ID}/${PROJECT_ID}/${JOB_ID}/audio`;

function reservedRow(overrides: Partial<ReservationRpcRow> = {}): ReservationRpcRow {
  return {
    outcome_code: "RESERVED",
    reserved_job_id: JOB_ID,
    reserved_project_id: PROJECT_ID,
    reserved_audio_path: PATH,
    reserved_expected_audio_bytes: 7_680_124,
    reserved_status: "reserved",
    reserved_upload_deadline_at: "2026-10-15T10:15:00.000Z",
    reserved_expires_at: "2026-10-16T07:00:00.000Z",
    replayed: false,
    ...overrides,
  };
}

function dependencies(row = reservedRow()): ReservationDependencies {
  return {
    uploadStillAllowed: vi.fn().mockResolvedValue(true),
    reserveJob: vi.fn().mockResolvedValue({ data: row, error: null }),
    createSignedUploadToken: vi.fn().mockResolvedValue({
      data: { token: "signed-upload-token" },
      error: null,
    }),
  };
}

describe("parseReservationRequest", () => {
  it("accepts only the three reservation fields and ignores hostile extras", () => {
    expect(
      parseReservationRequest({
        projectId: PROJECT_ID,
        expectedAudioBytes: 7_680_124,
        idempotencyKey: REQUEST_KEY,
      source: { sourceBytes: 100, sourceType: "video/mp4", durationSeconds: 2 },
        audioPath: "another-user/another-project/stolen/audio",
        ownerId: "attacker",
        model: "request-controlled-model",
      }),
    ).toEqual({
      projectId: PROJECT_ID,
      expectedAudioBytes: 7_680_124,
      idempotencyKey: REQUEST_KEY,
      source: { sourceBytes: 100, sourceType: "video/mp4", durationSeconds: 2 },
    });
  });

  for (const value of [
    null,
    {},
    { projectId: "not-a-uuid", expectedAudioBytes: 1, idempotencyKey: REQUEST_KEY },
    { projectId: PROJECT_ID, expectedAudioBytes: 0, idempotencyKey: REQUEST_KEY },
    { projectId: PROJECT_ID, expectedAudioBytes: 1.5, idempotencyKey: REQUEST_KEY },
    { projectId: PROJECT_ID, expectedAudioBytes: 1, idempotencyKey: "bad" },
  ]) {
    it(`rejects malformed input ${JSON.stringify(value)}`, () => {
      expect(parseReservationRequest(value)).toBeNull();
    });
  }
});

describe("reservation outcome mapping", () => {
  it.each([
    ["PROJECT_NOT_FOUND", 404],
    ["ACTIVE_JOB_EXISTS", 409],
    ["IDEMPOTENCY_CONFLICT", 409],
    ["RATE_LIMITED", 429],
    ["DAILY_QUOTA_EXCEEDED", 429],
    ["STORAGE_BUDGET_EXCEEDED", 429],
    ["AUDIO_TOO_LARGE", 413],
    ["INVALID_REQUEST", 422],
    ["UNEXPECTED_INTERNAL_VALUE", 500],
  ])("maps %s to HTTP %i", (code, status) => {
    expect(reservationOutcomeResponse(code).status).toBe(status);
  });
});

describe("reserveTranscriptionUpload", () => {
  const request = {
    projectId: PROJECT_ID,
    expectedAudioBytes: 7_680_124,
    idempotencyKey: REQUEST_KEY,
      source: { sourceBytes: 100, sourceType: "video/mp4", durationSeconds: 2 },
  };

  it.each([
    [{ sourceBytes: 150_000_001, sourceType: "video/mp4", durationSeconds: 1 }, "VIDEO_TOO_LARGE"],
    [{ sourceBytes: 100, sourceType: "video/mp4", durationSeconds: 241 }, "VIDEO_TOO_LONG"],
    [{ sourceBytes: 100, sourceType: "video/avi", durationSeconds: 1 }, "VIDEO_TYPE_INVALID"],
    [undefined, "VIDEO_TYPE_INVALID"],
  ])("rejects source declarations before reserving %#", async (source, code) => {
    const deps = dependencies();
    const result = await reserveTranscriptionUpload({ ...request, source }, USER_ID, DEFAULT_GEMINI_MODEL, deps);
    expect(result.body.errorCode).toBe(code);
    expect(deps.reserveJob).not.toHaveBeenCalled();
    expect(deps.createSignedUploadToken).not.toHaveBeenCalled();
  });

  it("mints a token only after a committed reservation and returns its exact path", async () => {
    const deps = dependencies();
    const result = await reserveTranscriptionUpload(
      request,
      USER_ID,
      DEFAULT_GEMINI_MODEL,
      deps,
    );

    expect(deps.reserveJob).toHaveBeenCalledWith({
      userId: USER_ID,
      projectId: PROJECT_ID,
      expectedAudioBytes: 7_680_124,
      idempotencyKey: REQUEST_KEY,
      source: { sourceBytes: 100, sourceType: "video/mp4", durationSeconds: 2 },
      model: DEFAULT_GEMINI_MODEL,
    });
    expect(deps.createSignedUploadToken).toHaveBeenCalledWith(PATH);
    expect(result.status).toBe(201);
    expect(result.body).toMatchObject({
      jobId: JOB_ID,
      objectPath: PATH,
      uploadToken: "signed-upload-token",
      expiresInSeconds: 7200,
      replayed: false,
    });
  });

  it("mints a fresh token for a same-key replay without creating another reservation", async () => {
    const deps = dependencies(reservedRow({ replayed: true }));
    const result = await reserveTranscriptionUpload(
      request,
      USER_ID,
      DEFAULT_GEMINI_MODEL,
      deps,
    );
    expect(result.body.replayed).toBe(true);
    expect(deps.reserveJob).toHaveBeenCalledTimes(1);
    expect(deps.createSignedUploadToken).toHaveBeenCalledTimes(1);
  });

  it("does not reach Storage after a database denial", async () => {
    const deps = dependencies(reservedRow({ outcome_code: "PROJECT_NOT_FOUND" }));
    const result = await reserveTranscriptionUpload(
      request,
      USER_ID,
      DEFAULT_GEMINI_MODEL,
      deps,
    );
    expect(result.status).toBe(404);
    expect(deps.createSignedUploadToken).not.toHaveBeenCalled();
  });

  it("keeps raw database and Storage errors out of responses", async () => {
    const databaseFailure = dependencies();
    databaseFailure.reserveJob = vi.fn().mockResolvedValue({
      data: null,
      error: new Error("postgres://secret-host/private?token=fake"),
    });
    const databaseResult = await reserveTranscriptionUpload(
      request,
      USER_ID,
      DEFAULT_GEMINI_MODEL,
      databaseFailure,
    );

    const storageFailure = dependencies();
    storageFailure.createSignedUploadToken = vi.fn().mockResolvedValue({
      data: null,
      error: new Error("https://signed.example/audio?token=fake"),
    });
    const storageResult = await reserveTranscriptionUpload(
      request,
      USER_ID,
      DEFAULT_GEMINI_MODEL,
      storageFailure,
    );

    expect(JSON.stringify(databaseResult)).not.toContain("secret-host");
    expect(databaseResult.status).toBe(500);
    expect(JSON.stringify(storageResult)).not.toContain("signed.example");
    expect(storageResult.status).toBe(503);
  });
});

describe("post-mint capability fence", () => {
  const request = {
    projectId: PROJECT_ID,
    expectedAudioBytes: 100,
    idempotencyKey: REQUEST_KEY,
    source: { sourceBytes: 100, sourceType: "video/mp4", durationSeconds: 2 },
  };
  it("rechecks after mint and with the verified identity", async () => {
    const deps = dependencies();
    const result = await reserveTranscriptionUpload(
      request,
      USER_ID,
      DEFAULT_GEMINI_MODEL,
      deps,
    );
    expect(result.status).toBe(201);
    expect(deps.uploadStillAllowed).toHaveBeenCalledWith(
      JOB_ID,
      PROJECT_ID,
      USER_ID,
    );
    expect(
      vi.mocked(deps.createSignedUploadToken).mock.invocationCallOrder[0],
    ).toBeLessThan(
      vi.mocked(deps.uploadStillAllowed).mock.invocationCallOrder[0],
    );
  });
  it.each([false, new Error("private")])(
    "does not disclose a token when the post-mint check fails %#",
    async (value) => {
      const deps = dependencies();
      if (value instanceof Error)
        vi.mocked(deps.uploadStillAllowed).mockRejectedValue(value);
      else vi.mocked(deps.uploadStillAllowed).mockResolvedValue(value);
      const result = await reserveTranscriptionUpload(
        request,
        USER_ID,
        DEFAULT_GEMINI_MODEL,
        deps,
      );
      expect(result.status).toBe(value === false ? 404 : 503);
      expect(JSON.stringify(result)).not.toMatch(
        /signed-upload-token|private|objectPath/,
      );
    },
  );
});
