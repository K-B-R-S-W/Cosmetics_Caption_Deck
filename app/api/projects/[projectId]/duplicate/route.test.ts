import { describe, it, expect, vi } from "vitest";
import * as route from "./route";
import { ProjectError } from "@/lib/projects/projectState";
import { AuthenticationRequiredError } from "@/lib/auth/session";
import { PROJECT_HEADERS } from "@/lib/projects/projectHttp";
const id = "11111111-1111-4111-8111-000000000001";
const verify = async () => ({ id: "owner" }) as never;
const context = (projectId: unknown = id) => ({
  params: Promise.resolve({ projectId: projectId as string }),
});
function req(
  body: string | undefined = "{}",
  headers: Record<string, string> = { Origin: "https://app.invalid" },
) {
  return new Request("https://app.invalid/api/projects/" + id + "/duplicate", {
    method: "POST",
    headers: {
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    ...(body === undefined ? {} : { body }),
  });
}
function repository() {
  return {
    duplicate: vi
      .fn()
      .mockResolvedValue({
        id,
        title: "Title (copy)",
        revision: 1,
        status: "draft",
        source: {},
        updatedAt: "2026-10-28T12:00:00Z",
      }),
  };
}
function cached(res: Response) {
  for (const [key, value] of Object.entries(PROJECT_HEADERS))
    expect(res.headers.get(key)).toBe(value);
}
describe("owned Duplicate POST", () => {
  it("exports only POST and its verified factory", () =>
    expect(Object.keys(route).sort()).toEqual([
      "POST",
      "createProjectDuplicate",
    ]));
  it.each([true, false])(
    "accepts absent body or an empty object (%s)",
    async (absent) => {
      const r = repository();
      const request = absent
        ? new Request("https://app.invalid/api/projects/" + id + "/duplicate", {
            method: "POST",
            headers: { Origin: "https://app.invalid" },
          })
        : req();
      const response = await route.createProjectDuplicate(r, verify)(
        request,
        context(),
      );
      expect(response.status).toBe(201);
      cached(response);
      expect(await response.json()).toHaveProperty(
        "project.title",
        "Title (copy)",
      );
      expect(r.duplicate).toHaveBeenCalledExactlyOnceWith(id);
    },
  );
  it("authenticates before params, body or data", async () => {
    const r = repository();
    const response = await route.createProjectDuplicate(r, async () => {
      throw new AuthenticationRequiredError();
    })(req("not JSON"), context("bad"));
    expect(response.status).toBe(401);
    cached(response);
    expect(r.duplicate).not.toHaveBeenCalled();
  });
  it.each(["bad", "", [id, id]])(
    "malformed ID is the same generic 404: %j",
    async (value) => {
      const r = repository();
      const response = await route.createProjectDuplicate(r, verify)(
        req(),
        context(value),
      );
      expect(response.status).toBe(404);
      cached(response);
      expect(await response.json()).toEqual({
        errorCode: "PROJECT_NOT_FOUND",
        error: "Project not found.",
      });
      expect(r.duplicate).not.toHaveBeenCalled();
    },
  );
  it.each([
    '{"title":"x"}',
    '{"owner_id":"foreign"}',
    '{"document":{}}',
    '{"id":"x","id":"y"}',
    "[]",
    "null",
    "false",
    '"text"',
    "not JSON",
    '{"x":1}',
    '{"p_project_id":"x"}',
  ])("rejects any nonempty/invalid body: %s", async (body) => {
    const r = repository();
    const response = await route.createProjectDuplicate(r, verify)(
      req(body),
      context(),
    );
    expect(response.status).toBe(400);
    cached(response);
    expect(r.duplicate).not.toHaveBeenCalled();
  });
  it.each([
    [{ Origin: "https://app.invalid" }, true],
    [{ Origin: "null", "Sec-Fetch-Site": "same-origin" }, true],
    [{ "Sec-Fetch-Site": "same-origin" }, true],
    [{ Origin: "null" }, false],
    [{}, false],
    [
      { Origin: "https://foreign.invalid", "Sec-Fetch-Site": "same-origin" },
      false,
    ],
    [{ Origin: "https://app.invalid", "Sec-Fetch-Site": "cross-site" }, false],
  ] as [Record<string, string>, boolean][])(
    "enforces origin/fetch metadata %j",
    async (headers, ok) => {
      const r = repository();
      const response = await route.createProjectDuplicate(r, verify)(
        req("{}", headers),
        context(),
      );
      expect(response.status).toBe(ok ? 201 : 400);
      cached(response);
      expect(r.duplicate).toHaveBeenCalledTimes(ok ? 1 : 0);
    },
  );
  it.each([
    ["NOT_FOUND", 404, "PROJECT_NOT_FOUND"],
    ["LIMIT_REACHED", 409, "LIMIT_REACHED"],
    ["PROJECT_UNSUPPORTED", 422, "PROJECT_UNSUPPORTED"],
    ["BACKEND_FAILURE", 503, "BACKEND_FAILURE"],
  ] as const)("maps %s safely", async (code, status, errorCode) => {
    const r = repository();
    r.duplicate.mockRejectedValue(new ProjectError(code));
    const response = await route.createProjectDuplicate(r, verify)(
      req(),
      context(),
    );
    expect(response.status).toBe(status);
    cached(response);
    expect(await response.json()).toMatchObject({ errorCode });
  });
  it.each(["foreign", "missing"])("%s uses the generic 404", async () => {
    const r = repository();
    r.duplicate.mockRejectedValue(new ProjectError("NOT_FOUND"));
    const response = await route.createProjectDuplicate(r, verify)(
      req(),
      context(),
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      errorCode: "PROJECT_NOT_FOUND",
      error: "Project not found.",
    });
    cached(response);
  });
  it("unexpected database diagnostics never escape", async () => {
    const r = repository();
    r.duplicate.mockRejectedValue(new Error("private SQL source content"));
    const response = await route.createProjectDuplicate(r, verify)(
      req(),
      context(),
    );
    expect(response.status).toBe(503);
    cached(response);
    expect(await response.text()).not.toMatch(/private|SQL|source content/);
  });
});
