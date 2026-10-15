import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const { createAdminClientMock, generateContentMock } = vi.hoisted(() => ({
  createAdminClientMock: vi.fn(),
  generateContentMock: vi.fn(),
}));

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent: generateContentMock };
  },
  ThinkingLevel: { LOW: "LOW" },
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: createAdminClientMock,
}));

import { POST } from "./route";
import { DEFAULT_GEMINI_MODEL } from "@/lib/transcription/geminiModel";

const FAKE_KEY = `AIza${"x".repeat(35)}`;
const FAKE_SIGNED_URL =
  "https://project.supabase.co/storage/v1/object/sign/transcription-audio/user/job/audio.wav?token=fake-jwt";
const FAKE_OBJECT_PATH = "user/job/audio.wav";

function executorRequest(
  body: Record<string, unknown> = {
    jobId: "00000000-0000-4000-8000-000000000001",
  },
): NextRequest {
  return new NextRequest("http://localhost/api/transcribe/executor", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-spike-secret": "test-spike-secret",
    },
    body: JSON.stringify(body),
  });
}

function assertSensitiveDetailsAbsent(value: unknown): void {
  const serialized = JSON.stringify(value);

  for (const forbidden of [FAKE_KEY, FAKE_SIGNED_URL, FAKE_OBJECT_PATH, "fake-jwt"]) {
    expect(serialized).not.toContain(forbidden);
  }
}

describe("spike executor error responses", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    createAdminClientMock.mockReset();
    generateContentMock.mockReset();
  });

  it("does not expose a database claim error", async () => {
    vi.stubEnv("SPIKE_SECRET", "test-spike-secret");
    vi.stubEnv("VERCEL_ENV", "preview");
    const internalError = new Error(
      `database claim failed with ${FAKE_KEY} at ${FAKE_SIGNED_URL}; object ${FAKE_OBJECT_PATH}`
    );
    Object.assign(internalError, {
      status: `503 ${FAKE_SIGNED_URL}`,
    });
    const query = {
      update: vi.fn(),
      eq: vi.fn(),
      in: vi.fn(),
      select: vi.fn(),
      single: vi.fn().mockResolvedValue({ data: null, error: internalError }),
    };
    query.update.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    query.in.mockReturnValue(query);
    query.select.mockReturnValue(query);
    createAdminClientMock.mockReturnValue({ from: vi.fn().mockReturnValue(query) });
    const logSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await POST(executorRequest());
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body).toMatchObject({
      error: "Executor request failed",
      errorCode: "EXECUTOR_JOB_CLAIM_FAILED",
      correlationId: expect.any(String),
      stage: "claim",
    });
    expect(body).not.toHaveProperty("upstreamStatus");
    assertSensitiveDetailsAbsent(body);
    assertSensitiveDetailsAbsent(logSpy.mock.calls);
  });

  it("does not expose a thrown Storage or SDK-style error", async () => {
    vi.stubEnv("SPIKE_SECRET", "test-spike-secret");
    vi.stubEnv("VERCEL_ENV", "preview");
    const internalError = new Error(
      `SDK download failed with ${FAKE_KEY} at ${FAKE_SIGNED_URL}; object ${FAKE_OBJECT_PATH}`
    );
    Object.assign(internalError, { status: 503 });
    const query = {
      update: vi.fn(),
      eq: vi.fn(),
      in: vi.fn(),
      select: vi.fn(),
      single: vi.fn().mockResolvedValue({
        data: { audio_path: FAKE_OBJECT_PATH },
        error: null,
      }),
    };
    query.update.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    query.in.mockReturnValue(query);
    query.select.mockReturnValue(query);
    const download = vi.fn().mockResolvedValue({ data: null, error: internalError });
    createAdminClientMock.mockReturnValue({
      from: vi.fn().mockReturnValue(query),
      storage: { from: vi.fn().mockReturnValue({ download }) },
    });
    const logSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await POST(executorRequest());
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body).toMatchObject({
      error: "Executor request failed",
      errorCode: "EXECUTOR_EXECUTION_FAILED",
      correlationId: expect.any(String),
      stage: "download",
      upstreamStatus: 503,
    });
    assertSensitiveDetailsAbsent(body);
    assertSensitiveDetailsAbsent(logSpy.mock.calls);
  });

  it("drops a URL-bearing status string from a thrown error", async () => {
    vi.stubEnv("SPIKE_SECRET", "test-spike-secret");
    vi.stubEnv("VERCEL_ENV", "preview");
    const internalError = new Error(
      `SDK download failed with ${FAKE_KEY} at ${FAKE_SIGNED_URL}; object ${FAKE_OBJECT_PATH}`
    );
    Object.assign(internalError, { status: `503 ${FAKE_SIGNED_URL}` });
    const query = {
      update: vi.fn(),
      eq: vi.fn(),
      in: vi.fn(),
      select: vi.fn(),
      single: vi.fn().mockResolvedValue({
        data: { audio_path: FAKE_OBJECT_PATH },
        error: null,
      }),
    };
    query.update.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    query.in.mockReturnValue(query);
    query.select.mockReturnValue(query);
    const download = vi.fn().mockResolvedValue({ data: null, error: internalError });
    createAdminClientMock.mockReturnValue({
      from: vi.fn().mockReturnValue(query),
      storage: { from: vi.fn().mockReturnValue({ download }) },
    });
    const logSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await POST(executorRequest());
    const body = await response.json();

    expect(response.status).toBe(500);
    expect(body).toMatchObject({
      error: "Executor request failed",
      errorCode: "EXECUTOR_EXECUTION_FAILED",
      correlationId: expect.any(String),
      stage: "download",
    });
    expect(body).not.toHaveProperty("upstreamStatus");
    assertSensitiveDetailsAbsent(body);
    assertSensitiveDetailsAbsent(logSpy.mock.calls);
  });

  it("ignores a request-body model and reports the environment-selected model", async () => {
    vi.stubEnv("SPIKE_SECRET", "test-spike-secret");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("GEMINI_API_KEY", "test-api-key");
    vi.stubEnv("GEMINI_MODEL", DEFAULT_GEMINI_MODEL);

    const claimedJob = {
      audio_path: "test/audio.wav",
      project_id: "00000000-0000-4000-8000-000000000002",
      owner_id: "00000000-0000-4000-8000-000000000003",
      created_at: "2026-10-15T00:00:00.000Z",
      expected_audio_bytes: 44,
    };
    const chain = (singleResult?: unknown) => {
      const query = {
        update: vi.fn(),
        eq: vi.fn(),
        in: vi.fn(),
        select: vi.fn(),
        single: vi.fn().mockResolvedValue(singleResult),
      };
      query.update.mockReturnValue(query);
      query.eq.mockReturnValue(query);
      query.in.mockReturnValue(query);
      query.select.mockReturnValue(query);
      return query;
    };

    let transcriptionJobsCalls = 0;
    const from = vi.fn((table: string) => {
      if (table === "transcription_jobs" && transcriptionJobsCalls++ === 0) {
        return chain({ data: claimedJob, error: null });
      }
      if (table === "user_usage_daily") {
        return chain({ data: null, error: null });
      }
      return chain();
    });
    const download = vi.fn().mockResolvedValue({
      data: new Blob(["test audio"]),
      error: null,
    });
    const remove = vi.fn().mockResolvedValue({ data: [], error: null });
    createAdminClientMock.mockReturnValue({
      from,
      storage: { from: vi.fn().mockReturnValue({ download, remove }) },
    });
    generateContentMock.mockResolvedValue({
      text: '[{"start":0,"end":1,"text":"test"}]',
    });

    const response = await POST(
      executorRequest({
        jobId: "00000000-0000-4000-8000-000000000001",
        model: "gemini-unapproved-body-model",
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(generateContentMock).toHaveBeenCalledWith(
      expect.objectContaining({
        model: DEFAULT_GEMINI_MODEL,
        config: {
          thinkingConfig: { thinkingLevel: "LOW" },
        },
      }),
    );
    expect(body.stats.model).toBe(DEFAULT_GEMINI_MODEL);
  });
});
