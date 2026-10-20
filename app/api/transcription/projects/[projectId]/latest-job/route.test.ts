import { describe, expect, it, vi } from "vitest";

import { AuthenticationRequiredError } from "@/lib/auth/session";
import { createLatestProjectJobGet } from "./route";

const USER_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_USER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const PROJECT_ID = "11111111-1111-4111-8111-111111111111";

const context = (projectId = PROJECT_ID) => ({ params: Promise.resolve({ projectId }) });
const request = () => new Request(`http://localhost/api/transcription/projects/${PROJECT_ID}/latest-job`);
const user = (id = USER_ID) => ({ id }) as never;

describe("latest project transcription job route", () => {
  it("rejects a signed-out request before database access", async () => {
    const loadOwnedProject = vi.fn();
    const response = await createLatestProjectJobGet({
      verify: async () => { throw new AuthenticationRequiredError(); },
      loadOwnedProject,
    })(request(), context());

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ errorCode: "AUTH_REQUIRED" });
    expect(loadOwnedProject).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", USER_ID],
    ["foreign", OTHER_USER_ID],
  ])("returns the same denial for a %s project", async (_name, ownerId) => {
    const response = await createLatestProjectJobGet({
      verify: async () => user(USER_ID),
      loadOwnedProject: async (userId) => ({
        data: ownerId === userId ? null : null,
        error: null,
      }),
      loadLatestJob: vi.fn(),
    })(request(), context());

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: "Project not found",
      errorCode: "PROJECT_NOT_FOUND",
    });
  });

  it("returns null when the owned project has no jobs", async () => {
    const response = await createLatestProjectJobGet({
      verify: async () => user(),
      loadOwnedProject: async () => ({ data: { id: PROJECT_ID }, error: null }),
      loadLatestJob: async () => ({ data: null, error: null }),
    })(request(), context());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ job: null });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("returns only the safe latest-job DTO with server-computed retry state", async () => {
    const response = await createLatestProjectJobGet({
      verify: async () => user(),
      loadOwnedProject: async () => ({ data: { id: PROJECT_ID }, error: null }),
      loadLatestJob: async () => ({
        data: {
          id: "22222222-2222-4222-8222-222222222222",
          project_id: PROJECT_ID,
          status: "failed",
          attempt_count: 1,
          cleanup_pending: true,
          retry_available_until: "2026-10-20T02:00:00.000Z",
        },
        error: null,
      }),
      now: () => Date.parse("2026-10-20T01:00:00.000Z"),
    })(request(), context());

    expect(await response.json()).toMatchObject({
      job: { status: "failed", retryAvailable: true },
    });
  });
});
