import { describe, expect, it, vi } from "vitest";

import {
  retryTranscription,
  transcribeVideo,
  type TranscriptionClientDependencies,
} from "./client";

const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const JOB_ID = "22222222-2222-4222-8222-222222222222";

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function reservation(): Response {
  return json({
    jobId: JOB_ID,
    projectId: PROJECT_ID,
    bucket: "transcription-audio",
    objectPath: `${PROJECT_ID}/${JOB_ID}/audio`,
    uploadToken: "test-upload-token",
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
          { s: 0, e: 1.5, t: "Hello" },
          { s: 1.6, e: 3, t: "World" },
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
    fetch: fetchMock as typeof fetch,
    extractAudio: vi.fn().mockResolvedValue(
      new Blob([new Uint8Array(100)], { type: "audio/wav" }),
    ),
    uploadAudio: vi.fn().mockResolvedValue(undefined),
    createIdempotencyKey: () => "33333333-3333-4333-8333-333333333333",
    sleep: vi.fn().mockResolvedValue(undefined),
  };
}

describe("transcribeVideo", () => {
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
        { s: 0, e: 1.5, t: "Hello" },
        { s: 1.6, e: 3, t: "World" },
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

    const result = await transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      dependencies(fetchMock),
    );

    expect(result.status).toBe("completed");
    expect(polls).toBe(2);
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

    await expect(transcribeVideo(
      { video: video(), projectId: PROJECT_ID },
      dependencies(fetchMock),
    )).resolves.toEqual({
      status: "failed",
      jobId: JOB_ID,
      retryAvailable: true,
    });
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
      },
    );

    expect(result).toEqual({
      status: "poll_timeout",
      jobId: JOB_ID,
      retryAvailable: false,
    });
    expect(fetchMock.mock.calls.filter(([url]) => String(url) === `/api/transcription/jobs/${JOB_ID}`)).toHaveLength(2);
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
});
