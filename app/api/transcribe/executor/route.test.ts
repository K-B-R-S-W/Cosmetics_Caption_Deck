import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const { createAdminClientMock } = vi.hoisted(() => ({
  createAdminClientMock: vi.fn(),
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: createAdminClientMock,
}));

import { POST } from "./route";

const FAKE_KEY = `AIza${"x".repeat(35)}`;
const FAKE_SIGNED_URL =
  "https://project.supabase.co/storage/v1/object/sign/transcription-audio/user/job/audio.wav?token=fake-jwt";
const FAKE_OBJECT_PATH = "user/job/audio.wav";

function executorRequest(): NextRequest {
  return new NextRequest("http://localhost/api/transcribe/executor", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-spike-secret": "test-spike-secret",
    },
    body: JSON.stringify({ jobId: "00000000-0000-4000-8000-000000000001" }),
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
});
