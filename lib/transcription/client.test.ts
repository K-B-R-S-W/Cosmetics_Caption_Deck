import { describe, expect, it, vi } from "vitest";

import { EXECUTOR_TIMING } from "./executorTiming";

import {
  GENERIC_TRANSCRIPTION_ERROR_MESSAGE,
  getTranscriptionPollDelay,
  getTranscriptionErrorMessage,
  POLL_TIMEOUT_MS,
  retryTranscription,
  resumeLatestTranscription,
  transcribeVideo,
  TranscriptionClientError,
  type TranscriptionClientDependencies,
} from "./client";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const JOB_ID = "22222222-2222-4222-8222-222222222222";

describe("client poll timeout", () => {
  it("outlives the server's 300 s ceiling", () => {
    expect(POLL_TIMEOUT_MS).toBe(330_000);
    expect(POLL_TIMEOUT_MS).toBeGreaterThan(EXECUTOR_TIMING.overallDeadlineMs);
    expect(POLL_TIMEOUT_MS).toBeGreaterThan(
      EXECUTOR_TIMING.maxDurationSeconds * 1_000,
    );
  });
});

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function reservation(
  uploadToken = "test-upload-token",
  replayed = false,
): Response {
  return json({
    jobId: JOB_ID,
    projectId: PROJECT_ID,
    bucket: "transcription-audio",
    objectPath: `${PROJECT_ID}/${JOB_ID}/audio`,
    uploadToken,
    replayed,
  }, 201);
}

function completedJob() {
  return {
    job: {
      id: JOB_ID,
      status: "completed",
      result_document: {
        version: 1,
        captions: [
          { s: 0, e: 1.5, t: "Hello", timingSource: "estimated", words: [{ text: "Hello", start: 0, end: 1.5 }] },
          { s: 1.6, e: 3, t: "World", timingSource: "estimated", words: [{ text: "World", start: 1.6, end: 3 }] },
        ],
      },
      retryAvailable: false,
    },
  };
}

function video(): File {
  return new File([new Uint8Array([1, 2, 3])], "sample.mp4", {
    type: "video/mp4",
  });
}

function dependencies(fetchMock: ReturnType<typeof vi.fn>): TranscriptionClientDependencies {
  return {
    readDuration: async () => 3,
    fetch: fetchMock as typeof fetch,
    extractAudio: vi.fn().mockResolvedValue(
      new Blob([new Uint8Array(100)], { type: "audio/wav" }),
    ),
    uploadAudio: vi.fn().mockResolvedValue(undefined),
    createIdempotencyKey: () => "33333333-3333-4333-8333-333333333333",
    sleep: vi.fn().mockResolvedValue(undefined),
    logFailure: vi.fn(),
  };
}

function memorySessionStorage() {
  const values = new Map<string, string>();
  return {
    values,
    storage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  };
}

describe("safe transcription error messages", () => {
  it.each([
    [
      "ACTIVE_JOB_EXISTS",
      "A transcription is already running for your account. Wait for it to finish, then try again.",
    ],
    [
      "RESERVATION_RATE_LIMITED",
      "Too many transcription requests were made recently. Wait a minute, then try again.",
    ],
    [
      "DAILY_QUOTA_EXCEEDED",
      "Your daily transcription quota has been reached. Try again after the quota resets.",
    ],
    [
      "STORAGE_BUDGET_EXCEEDED",
      "CaptionDeck's temporary audio storage is full. Try again later.",
    ],
    [
      "AUDIO_TOO_LARGE",
      "This video's extracted audio is too large to transcribe. Choose a shorter video.",
    ],
  ] as const)("maps %s to approved copy", (code, message) => {
    expect(getTranscriptionErrorMessage(
      new TranscriptionClientError("RESERVATION_FAILED", code),
    )).toBe(message);
  });

  it("uses the existing generic copy for every other failure", () => {
    expect(getTranscriptionErrorMessage(
      new TranscriptionClientError("RESERVATION_FAILED"),
    )).toBe(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
    expect(getTranscriptionErrorMessage(new Error("private provider text")))
      .toBe(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
  });
});

describe("transcription polling cadence", () => {
  it("polls every two seconds while visible, then backs off to ten seconds", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((count) =>
      getTranscriptionPollDelay(count, "visible")
    )).toEqual([2_000, 2_000, 2_000, 4_000, 6_000, 8_000, 10_000]);
  });

  it("uses the maximum interval while the document is hidden", () => {
    expect(getTranscriptionPollDelay(1, "hidden")).toBe(10_000);
  });

  it("observes visibility changes between polls with fake timers", async () => {
    vi.useFakeTimers();
    let visibility: DocumentVisibilityState = "visible";
    let polls = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "/api/transcription/reservations") return reservation();
      if (url.endsWith("/finalize")) return json({ status: "processing" }, 202);
      if (url === `/api/transcription/jobs/${JOB_ID}`) {
        polls += 1;
        return polls === 3
          ? json(completedJob())
          : json({ job: { id: JOB_ID, status: "processing" } });
      }
      throw new Error("Unexpected request");
    });

    const resultPromise = transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      {
        ...dependencies(fetchMock),
        sleep: (milliseconds) => new Promise((resolve) =>
          setTimeout(resolve, milliseconds)
        ),
        getVisibilityState: () => visibility,
      },
    );

    await vi.advanceTimersByTimeAsync(0);
    expect(polls).toBe(1);
    visibility = "hidden";
    await vi.advanceTimersByTimeAsync(2_000);
    expect(polls).toBe(2);
    visibility = "visible";
    await vi.advanceTimersByTimeAsync(9_999);
    expect(polls).toBe(2);
    await vi.advanceTimersByTimeAsync(1);
    await expect(resultPromise).resolves.toMatchObject({ status: "completed" });
    vi.useRealTimers();
  });
});

describe("resumeLatestTranscription", () => {
  it("resumes an active project job and loads its persisted result", async () => {
    let statusPolls = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === `/api/transcription/projects/${PROJECT_ID}/latest-job`) {
        return json({ job: { id: JOB_ID, status: "processing" } });
      }
      if (url === `/api/transcription/jobs/${JOB_ID}`) {
        statusPolls += 1;
        return statusPolls === 1
          ? json({ job: { id: JOB_ID, status: "processing" } })
          : json(completedJob());
      }
      throw new Error("Unexpected request");
    });

    await expect(resumeLatestTranscription(
      PROJECT_ID,
      dependencies(fetchMock),
    )).resolves.toMatchObject({ status: "completed", jobId: JOB_ID });
    expect(statusPolls).toBe(2);
  });

  it("returns a persisted completed result without another status poll", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json(completedJob()));
    await expect(resumeLatestTranscription(
      PROJECT_ID,
      dependencies(fetchMock),
    )).resolves.toMatchObject({ status: "completed", jobId: JOB_ID });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("transcribeVideo", () => {
  it.each([
    ["video/mp4", 150_000_001, 1, "VIDEO_TOO_LARGE"],
    ["video/mp4", 100, 241, "VIDEO_TOO_LONG"],
    ["video/avi", 100, 1, "VIDEO_TYPE_INVALID"],
  ])("rejects invalid source media before extraction/upload %#", async (type, size, duration, code) => {
    const file = new File([new Uint8Array(1)], "video", { type });
    Object.defineProperty(file,"size",{ value: size });
    const deps = { ...dependencies(vi.fn()), readDuration: async () => duration };
    await expect(transcribeVideo({ video: file, projectId: PROJECT_ID },deps)).rejects.toMatchObject({ code });
    expect(deps.extractAudio).not.toHaveBeenCalled();
    expect(deps.fetch).not.toHaveBeenCalled();
    expect(deps.uploadAudio).not.toHaveBeenCalled();
  });
  it("loads captions from polling after a normal finalize response", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "/api/transcription/reservations") return reservation();
      if (url.endsWith("/finalize")) {
        return json({ status: "completed", result: { ignored: true } });
      }
      if (url === `/api/transcription/jobs/${JOB_ID}`) return json(completedJob());
      throw new Error("Unexpected request");
    });
    const progress = vi.fn();

    const result = await transcribeVideo(
      { video: video(), projectId: PROJECT_ID, onProgress: progress },
      dependencies(fetchMock),
    );

    expect(result).toEqual({
      status: "completed",
      jobId: JOB_ID,
      captions: [
        { s: 0, e: 1.5, t: "Hello", timingSource: "estimated", words: [{ text: "Hello", start: 0, end: 1.5 }] },
        { s: 1.6, e: 3, t: "World", timingSource: "estimated", words: [{ text: "World", start: 1.6, end: 3 }] },
      ],
    });
    expect(progress.mock.calls).toEqual([["uploading"], ["transcribing"]]);
  });

  it("keeps polling when the finalize request drops", async () => {
    let polls = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "/api/transcription/reservations") return reservation();
      if (url.endsWith("/finalize")) throw new TypeError("network connection dropped");
      if (url === `/api/transcription/jobs/${JOB_ID}`) {
        polls += 1;
        return polls === 1
          ? json({ job: { id: JOB_ID, status: "processing", retryAvailable: false } })
          : json(completedJob());
      }
      throw new Error("Unexpected request");
    });

    const logFailure = vi.fn();
    const result = await transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      { ...dependencies(fetchMock), logFailure },
    );

    expect(result.status).toBe("completed");
    expect(polls).toBe(2);
    expect(logFailure).toHaveBeenCalledWith("finalize", "REQUEST_FAILED");
  });

  it("returns the safe failed state and server-computed retry flag", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "/api/transcription/reservations") return reservation();
      if (url.endsWith("/finalize")) return json({ status: "failed" }, 422);
      if (url === `/api/transcription/jobs/${JOB_ID}`) {
        return json({
          job: {
            id: JOB_ID,
            status: "failed",
            error_code: "PROVIDER_FAILED",
            retryAvailable: true,
          },
        });
      }
      throw new Error("Unexpected request");
    });

    const logFailure = vi.fn();
    await expect(transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      { ...dependencies(fetchMock), logFailure },
    )).resolves.toEqual({
      status: "failed",
      errorCode: "PROVIDER_FAILED",
      jobId: JOB_ID,
      retryAvailable: true,
    });
    expect(logFailure).toHaveBeenCalledWith("poll", "JOB_FAILED");
  });

  it("stops polling after the client timeout", async () => {
    let clock = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url === "/api/transcription/reservations") return reservation();
      if (url.endsWith("/finalize")) return json({ status: "processing" }, 202);
      if (url === `/api/transcription/jobs/${JOB_ID}`) {
        return json({ job: { id: JOB_ID, status: "processing" } });
      }
      throw new Error("Unexpected request");
    });
    const deps = dependencies(fetchMock);
    const logFailure = vi.fn();

    const result = await transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      {
        ...deps,
        pollIntervalMs: 3_000,
        pollTimeoutMs: 6_000,
        now: () => clock,
        sleep: async (milliseconds) => {
          clock += milliseconds;
        },
        logFailure,
      },
    );

    expect(result).toEqual({
      status: "poll_timeout",
      jobId: JOB_ID,
      retryAvailable: false,
    });
    expect(fetchMock.mock.calls.filter(([url]) => String(url) === `/api/transcription/jobs/${JOB_ID}`)).toHaveLength(2);
    expect(logFailure).toHaveBeenCalledWith("poll", "TIMEOUT");
  });

  it("logs a fixed extraction failure code without provider details", async () => {
    const logFailure = vi.fn();
    await expect(transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      {
        ...dependencies(vi.fn()),
        extractAudio: vi.fn().mockRejectedValue(new Error("private decoder text")),
        logFailure,
      },
    )).rejects.toMatchObject({ code: "AUDIO_EXTRACTION_FAILED" });

    expect(logFailure).toHaveBeenCalledWith(
      "extract",
      "AUDIO_EXTRACTION_FAILED",
    );
    expect(JSON.stringify(logFailure.mock.calls)).not.toContain("private decoder text");
  });

  it("rejects an oversized extracted WAV before reserving", async () => {
    const fetchMock = vi.fn();
    const logFailure = vi.fn();
    const oversized = new Blob([], { type: "audio/wav" });
    Object.defineProperty(oversized, "size", { value: 16_777_217 });

    const error = await transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      {
        ...dependencies(fetchMock),
        extractAudio: vi.fn().mockResolvedValue(oversized),
        logFailure,
      },
    ).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: "AUDIO_TOO_LARGE" });
    expect(getTranscriptionErrorMessage(error)).toBe(
      "This video's extracted audio is too large to transcribe. Choose a shorter video.",
    );
    expect(logFailure).toHaveBeenCalledWith("extract", "AUDIO_TOO_LARGE");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("logs a sanitized Supabase upload error code", async () => {
    const logFailure = vi.fn();
    const uploadError = {
      name: "StorageApiError",
      statusCode: 403,
      message: "failed at https://storage.example.invalid/private/path?token=secret-token",
    };
    const createUploadClient = () => ({
      storage: {
        from: () => ({
          uploadToSignedUrl: async () => ({ error: uploadError }),
        }),
      },
    });
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (String(input) === "/api/transcription/reservations") return reservation();
      throw new Error("Unexpected request");
    });

    await expect(transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      {
        ...dependencies(fetchMock),
        uploadAudio: undefined,
        createUploadClient,
        logFailure,
      },
    )).rejects.toMatchObject({ code: "UPLOAD_FAILED" });

    expect(logFailure).toHaveBeenCalledWith("upload", "StorageApiError:403");
    const logged = JSON.stringify(logFailure.mock.calls);
    expect(logged).not.toContain("https://");
    expect(logged).not.toContain("secret-token");
    expect(logged).not.toContain(`${PROJECT_ID}/${JOB_ID}/audio`);
  });

  it("logs a sanitized thrown upload error code", async () => {
    const logFailure = vi.fn();
    const thrown = Object.assign(
      new TypeError("fetch failed for https://storage.example.invalid?token=secret-token"),
      { statusCode: 503 },
    );
    const createUploadClient = () => ({
      storage: {
        from: () => ({
          uploadToSignedUrl: async () => {
            throw thrown;
          },
        }),
      },
    });
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (String(input) === "/api/transcription/reservations") return reservation();
      throw new Error("Unexpected request");
    });

    await expect(transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      {
        ...dependencies(fetchMock),
        uploadAudio: undefined,
        createUploadClient,
        logFailure,
      },
    )).rejects.toMatchObject({ code: "UPLOAD_FAILED" });

    expect(logFailure).toHaveBeenCalledWith("upload", "TypeError:503");
    const logged = JSON.stringify(logFailure.mock.calls);
    expect(logged).not.toContain("https://");
    expect(logged).not.toContain("secret-token");
  });

  it("logs SUPABASE_CLIENT_UNAVAILABLE without thrown client detail", async () => {
    const logFailure = vi.fn();
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      if (String(input) === "/api/transcription/reservations") return reservation();
      throw new Error("Unexpected request");
    });

    await expect(transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      {
        ...dependencies(fetchMock),
        uploadAudio: undefined,
        createUploadClient: () => {
          throw new Error("https://private.invalid?token=secret-token");
        },
        logFailure,
      },
    )).rejects.toMatchObject({ code: "UPLOAD_FAILED" });

    expect(logFailure.mock.calls).toEqual([
      ["upload", "SUPABASE_CLIENT_UNAVAILABLE"],
    ]);
    const logged = JSON.stringify(logFailure.mock.calls);
    expect(logged).not.toContain("https://");
    expect(logged).not.toContain("secret-token");
  });

  it("does not mistake the pre-claim failed row for a finished retry", async () => {
    let polls = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith("/retry")) return json({ status: "processing" }, 202);
      if (url === `/api/transcription/jobs/${JOB_ID}`) {
        polls += 1;
        if (polls === 1) {
          return json({
            job: { id: JOB_ID, status: "failed", retryAvailable: true },
          });
        }
        return json(completedJob());
      }
      throw new Error("Unexpected request");
    });

    const result = await retryTranscription(JOB_ID, dependencies(fetchMock));

    expect(result.status).toBe("completed");
    expect(polls).toBe(2);
  });

  it("reuses the file-scoped idempotency key after an upload failure", async () => {
    const requests: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/transcription/reservations") {
        requests.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return requests.length === 1
          ? reservation()
          : json({ errorCode: "ACTIVE_JOB_EXISTS" }, 409);
      }
      throw new Error("Unexpected request");
    });
    const session = memorySessionStorage();
    const logFailure = vi.fn();
    const createIdempotencyKey = vi.fn(() => "33333333-3333-4333-8333-333333333333");
    const deps: TranscriptionClientDependencies = {
      ...dependencies(fetchMock),
      sessionStorage: session.storage,
      createIdempotencyKey,
      uploadAudio: vi.fn().mockRejectedValue(new Error("private upload error")),
      logFailure,
    };
    const selectedVideo = video();

    await expect(transcribeVideo(
      { video: selectedVideo, projectId: PROJECT_ID },
      deps,
    )).rejects.toMatchObject({ code: "UPLOAD_FAILED" });
    await expect(transcribeVideo(
      { video: selectedVideo, projectId: PROJECT_ID },
      deps,
    )).rejects.toMatchObject({
      code: "RESERVATION_FAILED",
      reservationErrorCode: "ACTIVE_JOB_EXISTS",
    });

    expect(requests[0].idempotencyKey).toBe(requests[1].idempotencyKey);
    expect(createIdempotencyKey).toHaveBeenCalledTimes(1);
    expect(session.values.size).toBe(1);
    expect(logFailure).toHaveBeenCalledWith("upload", "UPLOAD_FAILED");
    expect(logFailure).toHaveBeenCalledWith("reserve", "ACTIVE_JOB_EXISTS");
    expect(JSON.stringify(logFailure.mock.calls)).not.toContain("private upload error");
  });

  it("replaces a conflicting key and retries the reservation once", async () => {
    const requestKeys: unknown[] = [];
    let reservationCalls = 0;
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/transcription/reservations") {
        requestKeys.push(
          (JSON.parse(String(init?.body)) as Record<string, unknown>).idempotencyKey,
        );
        reservationCalls += 1;
        return reservationCalls === 1
          ? json({ errorCode: "IDEMPOTENCY_CONFLICT" }, 409)
          : reservation("replacement-token");
      }
      if (url.endsWith("/finalize")) return json({ status: "processing" }, 202);
      if (url === `/api/transcription/jobs/${JOB_ID}`) return json(completedJob());
      throw new Error("Unexpected request");
    });
    const createIdempotencyKey = vi.fn()
      .mockReturnValueOnce("33333333-3333-4333-8333-333333333333")
      .mockReturnValueOnce("44444444-4444-4444-8444-444444444444");
    const logFailure = vi.fn();

    await expect(transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      {
        ...dependencies(fetchMock),
        sessionStorage: memorySessionStorage().storage,
        createIdempotencyKey,
        logFailure,
      },
    )).resolves.toMatchObject({ status: "completed" });

    expect(requestKeys).toEqual([
      "33333333-3333-4333-8333-333333333333",
      "44444444-4444-4444-8444-444444444444",
    ]);
    expect(logFailure).toHaveBeenCalledWith(
      "reserve",
      "IDEMPOTENCY_CONFLICT",
    );
  });

  it("returns the generic failure after two idempotency conflicts", async () => {
    const requestKeys: unknown[] = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      requestKeys.push(
        (JSON.parse(String(init?.body)) as Record<string, unknown>).idempotencyKey,
      );
      return json({ errorCode: "IDEMPOTENCY_CONFLICT" }, 409);
    });
    const createIdempotencyKey = vi.fn()
      .mockReturnValueOnce("33333333-3333-4333-8333-333333333333")
      .mockReturnValueOnce("44444444-4444-4444-8444-444444444444");
    let failure: unknown;
    try {
      await transcribeVideo(
        { video: video(), projectId: PROJECT_ID },
        {
          ...dependencies(fetchMock),
          sessionStorage: memorySessionStorage().storage,
          createIdempotencyKey,
        },
      );
    } catch (error) {
      failure = error;
    }

    expect(requestKeys).toHaveLength(2);
    expect(failure).toMatchObject({
      code: "RESERVATION_FAILED",
      reservationErrorCode: undefined,
    });
    expect(getTranscriptionErrorMessage(failure))
      .toBe(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
  });

  it("does not reset the key for ACTIVE_JOB_EXISTS", async () => {
    const requestKeys: unknown[] = [];
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      requestKeys.push(
        (JSON.parse(String(init?.body)) as Record<string, unknown>).idempotencyKey,
      );
      return json({ errorCode: "ACTIVE_JOB_EXISTS" }, 409);
    });
    const createIdempotencyKey = vi.fn(() =>
      "33333333-3333-4333-8333-333333333333"
    );

    await expect(transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      {
        ...dependencies(fetchMock),
        sessionStorage: memorySessionStorage().storage,
        createIdempotencyKey,
      },
    )).rejects.toMatchObject({
      reservationErrorCode: "ACTIVE_JOB_EXISTS",
    });

    expect(requestKeys).toEqual(["33333333-3333-4333-8333-333333333333"]);
    expect(createIdempotencyKey).toHaveBeenCalledTimes(1);
  });

  it("uploads with a replay's fresh token and clears the key at terminal status", async () => {
    let reservations = 0;
    const requestKeys: unknown[] = [];
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/transcription/reservations") {
        requestKeys.push(
          (JSON.parse(String(init?.body)) as Record<string, unknown>).idempotencyKey,
        );
        reservations += 1;
        return reservations === 1
          ? reservation("first-token")
          : reservation("fresh-replay-token", true);
      }
      if (url.endsWith("/finalize")) return json({ status: "processing" }, 202);
      if (url === `/api/transcription/jobs/${JOB_ID}`) return json(completedJob());
      throw new Error("Unexpected request");
    });
    const session = memorySessionStorage();
    const uploadedTokens: string[] = [];
    const uploadAudio = vi.fn(async (details: { uploadToken: string }) => {
      uploadedTokens.push(details.uploadToken);
      if (uploadedTokens.length === 1) throw new Error("first upload failed");
    });
    const deps: TranscriptionClientDependencies = {
      ...dependencies(fetchMock),
      sessionStorage: session.storage,
      uploadAudio,
    };
    const selectedVideo = video();

    await expect(transcribeVideo(
      { video: selectedVideo, projectId: PROJECT_ID },
      deps,
    )).rejects.toMatchObject({ code: "UPLOAD_FAILED" });
    await expect(transcribeVideo(
      { video: selectedVideo, projectId: PROJECT_ID },
      deps,
    )).resolves.toMatchObject({ status: "completed" });

    expect(requestKeys[0]).toBe(requestKeys[1]);
    expect(uploadedTokens).toEqual(["first-token", "fresh-replay-token"]);
    expect(session.values.size).toBe(0);
  });
});
