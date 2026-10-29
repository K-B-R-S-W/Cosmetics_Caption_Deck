import type { User } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import { AuthenticationRequiredError } from "@/lib/auth/session";
import { createReservationPost } from "./route";
import { createAdminClient } from "@/lib/supabase/admin";
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));

const USER_ID = "11111111-1111-4111-8111-111111111111";
const PROJECT_ID = "22222222-2222-4222-8222-222222222222";
const REQUEST_KEY = "33333333-3333-4333-8333-333333333333";

const verifiedUser = { id: USER_ID } as User;

function request(body: unknown): Request {
  return new Request("http://localhost/api/transcription/reservations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/transcription/reservations", () => {
  it("returns 401 before database or Storage work for a signed-out request", async () => {
    const reserve = vi.fn();
    const handler = createReservationPost({
      verify: async () => {
        throw new AuthenticationRequiredError();
      },
      reserve,
    });

    const response = await handler(
      request({
        projectId: PROJECT_ID,
        expectedAudioBytes: 7_680_124,
        idempotencyKey: REQUEST_KEY,
      }),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({
      error: "Authentication required",
      errorCode: "AUTH_REQUIRED",
    });
    expect(reserve).not.toHaveBeenCalled();
  });

  it("ignores client owner, path, and model fields", async () => {
    const reserve = vi.fn().mockResolvedValue({
      status: 201,
      body: { jobId: "job", replayed: false },
    });
    const handler = createReservationPost({
      verify: async () => verifiedUser,
      reserve,
    });

    const response = await handler(
      request({
        projectId: PROJECT_ID,
        expectedAudioBytes: 7_680_124,
        idempotencyKey: REQUEST_KEY,
        ownerId: "foreign-owner",
        audioPath: "foreign/project/job/audio",
        model: "request-controlled-model",
      }),
    );

    expect(response.status).toBe(201);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(reserve).toHaveBeenCalledWith(
      {
        projectId: PROJECT_ID,
        expectedAudioBytes: 7_680_124,
        idempotencyKey: REQUEST_KEY,
      },
      USER_ID,
    );
  });

  it("rejects malformed JSON and invalid bodies without downstream work", async () => {
    const reserve = vi.fn();
    const handler = createReservationPost({
      verify: async () => verifiedUser,
      reserve,
    });
    const malformed = new Request(
      "http://localhost/api/transcription/reservations",
      { method: "POST", body: "{" },
    );

    const malformedResponse = await handler(malformed);
    const invalidResponse = await handler(request({ projectId: PROJECT_ID }));

    expect(malformedResponse.status).toBe(400);
    expect(invalidResponse.status).toBe(422);
    expect(reserve).not.toHaveBeenCalled();
  });

  it("preserves structured downstream status without exposing internal text", async () => {
    const reserve = vi.fn().mockResolvedValue({
      status: 503,
      body: {
        error: "The reservation could not be completed",
        errorCode: "UPLOAD_TOKEN_UNAVAILABLE",
        correlationId: "safe-id",
      },
    });
    const handler = createReservationPost({
      verify: async () => verifiedUser,
      reserve,
    });

    const response = await handler(
      request({
        projectId: PROJECT_ID,
        expectedAudioBytes: 7_680_124,
        idempotencyKey: REQUEST_KEY,
      }),
    );
    const text = await response.text();

    expect(response.status).toBe(503);
    expect(text).toContain("UPLOAD_TOKEN_UNAVAILABLE");
    expect(text).not.toContain("postgres://");
    expect(text).not.toContain("signedUrl");
  });
});

describe("default reservation adapter post-mint fence", () => {
  it.each([
    "live",
    "deleting",
    "cancelled",
    "expired",
    "project-error",
    "job-error",
  ])("withholds capabilities for %s as required", async (state) => {
    const events: string[] = [];
    const jobId = "44444444-4444-4444-8444-444444444444";
    const query = {
      select: vi.fn(),
      eq: vi.fn(),
      is: vi.fn(),
      in: vi.fn(),
      maybeSingle: vi.fn(),
    };
    for (const method of [query.select, query.eq, query.is, query.in])
      method.mockReturnValue(query);
    query.maybeSingle
      .mockImplementationOnce(async () => {
        events.push("project");
        return {
          data: state === "deleting" ? null : { id: PROJECT_ID },
          error: state === "project-error" ? { message: "private" } : null,
        };
      })
      .mockImplementationOnce(async () => {
        events.push("job");
        return {
          data:
            state === "cancelled"
              ? null
              : {
                  id: jobId,
                  upload_deadline_at: new Date(
                    Date.now() + (state === "expired" ? -60000 : 60000),
                  ).toISOString(),
                },
          error: state === "job-error" ? { message: "private" } : null,
        };
      });
    const mint = vi.fn(async () => {
      events.push("mint");
      return { data: { token: "hidden-test-capability" }, error: null };
    });
    const admin = {
      rpc: vi
        .fn()
        .mockReturnValue({
          single: async () => ({
            data: {
              outcome_code: "RESERVED",
              reserved_job_id: jobId,
              reserved_project_id: PROJECT_ID,
              reserved_audio_path: "path",
              reserved_upload_deadline_at: "deadline",
              reserved_expires_at: "expiry",
            },
            error: null,
          }),
        }),
      from: vi.fn().mockReturnValue(query),
      storage: {
        from: vi.fn().mockReturnValue({ createSignedUploadUrl: mint }),
      },
    };
    vi.mocked(createAdminClient).mockReturnValue(admin as never);
    const response = await createReservationPost({
      verify: async () => verifiedUser,
    })(
      request({
        projectId: PROJECT_ID,
        expectedAudioBytes: 100,
        idempotencyKey: REQUEST_KEY,
        source: {
          sourceBytes: 100,
          sourceType: "video/mp4",
          durationSeconds: 2,
        },
      }),
    );
    expect(events[0]).toBe("mint");
    expect(events[1]).toBe("project");
    expect(query.is).toHaveBeenCalledWith("deletion_requested_at", null);
    expect(query.eq).toHaveBeenCalledWith("owner_id", USER_ID);
    expect(response.status).toBe(
      state === "live" ? 201 : state.endsWith("error") ? 503 : 404,
    );
    const text = await response.text();
    expect(text).not.toContain("private");
    if (state !== "live") expect(text).not.toContain("hidden-test-capability");
    if (events.includes("job")) {
      expect(query.in).toHaveBeenCalledWith("status", [
        "reserved",
        "uploading",
      ]);
      expect(query.eq).toHaveBeenCalledWith("project_id", PROJECT_ID);
    }
  });
});
