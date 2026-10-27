import { describe, it, expect, vi } from "vitest";
import { createProjectsGet, createProjectsPost } from "./route";
import { AuthenticationRequiredError } from "@/lib/auth/session";
import { ProjectError } from "@/lib/projects/projectState";
const verify = async () => ({ id: "owner" }) as never;
function repo() {
  return {
    list: vi
      .fn()
      .mockResolvedValue({ projects: [], hasMore: false, nextCursor: null }),
    create: vi.fn().mockResolvedValue({ id: "new" }),
    rename: vi.fn(),
  };
}
function request(body = "{}") {
  return new Request("https://app.invalid/api/projects", {
    method: "POST",
    headers: {
      Origin: "https://app.invalid",
      "Content-Type": "application/json",
    },
    body,
  });
}
describe("project collection HTTP", () => {
  it("lists only verified owner with defaults", async () => {
    const r = repo();
    const res = await createProjectsGet(
      r,
      verify,
    )(new Request("https://app.invalid/api/projects"));
    expect(res.status).toBe(200);
    expect(r.list).toHaveBeenCalledWith("owner", null, 20);
    expect(await res.json()).not.toHaveProperty("total");
  });
  it("creates only the omitted default title and responds 201", async () => {
    const r = repo();
    const res = await createProjectsPost(r, verify)(request());
    expect(res.status).toBe(201);
    expect(r.create).toHaveBeenCalledWith("Untitled Caption Project");
  });
  it.each([
    '{"title":"   "}',
    '{"owner_id":"foreign"}',
    '{"title":"a","title":"b"}',
    "[]",
  ])("rejects invalid create without a write", async (body) => {
    const r = repo();
    expect((await createProjectsPost(r, verify)(request(body))).status).toBe(
      400,
    );
    expect(r.create).not.toHaveBeenCalled();
  });
  it.each([
    "?limit=51",
    "?limit=1&limit=2",
    "?cursor=bad",
    "?owner_id=foreign",
  ])("rejects bad query %s", async (query) => {
    const r = repo();
    expect(
      (
        await createProjectsGet(
          r,
          verify,
        )(new Request("https://app.invalid/api/projects" + query))
      ).status,
    ).toBe(400);
    expect(r.list).not.toHaveBeenCalled();
  });
  it("returns 409 limit and sanitized 503", async () => {
    for (const error of [
      new ProjectError("LIMIT_REACHED"),
      new Error("private"),
    ]) {
      const r = repo();
      r.create.mockRejectedValue(error);
      const res = await createProjectsPost(r, verify)(request());
      expect(res.status).toBe(error instanceof ProjectError ? 409 : 503);
      expect(await res.text()).not.toContain("private");
    }
  });
  it("never calls DAL for unauthenticated GET or POST", async () => {
    const r = repo();
    const denied = async () => {
      throw new AuthenticationRequiredError();
    };
    for (const handler of [
      createProjectsGet(r, denied),
      createProjectsPost(r, denied),
    ])
      expect((await handler(request())).status).toBe(401);
    expect(r.list).not.toHaveBeenCalled();
    expect(r.create).not.toHaveBeenCalled();
  });
});
