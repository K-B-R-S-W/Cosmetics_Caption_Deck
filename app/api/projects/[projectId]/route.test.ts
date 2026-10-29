import { describe, it, expect, vi } from "vitest";
import * as route from "./route";
import { ProjectError } from "@/lib/projects/projectState";
import { AuthenticationRequiredError } from "@/lib/auth/session";
const id = "00000000-0000-4000-8000-000000000001",
  verify = async () => ({ id: "owner" }) as never;
function req(body: unknown = { title: "Rename", expectedRevision: 1 }) {
  return new Request("https://app.invalid/api/projects/" + id, {
    method: "PATCH",
    headers: {
      Origin: "https://app.invalid",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
}
function repository() {
  return {
    rename: vi.fn().mockResolvedValue({ id, title: "Rename", revision: 2 }),
    create: vi.fn(),
    list: vi.fn(),
  };
}
const context = (projectId = id) => ({
  params: Promise.resolve({ projectId }),
});
describe("owned rename route", () => {
  it("passes only validated rename fields and accepts no-op summary", async () => {
    const r = repository();
    const res = await route.createProjectPatch(r, verify)(req(), context());
    expect(res.status).toBe(200);
    expect(r.rename).toHaveBeenCalledWith(id, 1, "Rename");
  });
  it("exports rename and deletion without a duplication mutation", () =>
    expect(Object.keys(route).sort()).toEqual(["DELETE", "PATCH", "createProjectDelete", "createProjectPatch"]));
  it("rejects malformed ID with same generic not-found response", async () => {
    const r = repository();
    const res = await route.createProjectPatch(r, verify)(
      req(),
      context("invalid"),
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ errorCode: "PROJECT_NOT_FOUND" });
    expect(r.rename).not.toHaveBeenCalled();
  });
  it.each(["foreign", "missing"])(
    "does not expose revision for %s",
    async () => {
      const r = repository();
      r.rename.mockRejectedValue(new ProjectError("NOT_FOUND"));
      const res = await route.createProjectPatch(r, verify)(req(), context());
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({
        errorCode: "PROJECT_NOT_FOUND",
        error: "Project not found.",
      });
    },
  );
  it.each([
    { title: "Rename", expectedRevision: 0 },
    { title: "Rename", expectedRevision: 1.5 },
    { title: "Rename", expectedRevision: 2147483648 },
    { title: "Rename", expectedRevision: "1" },
    { title: "Rename", expectedRevision: 1, owner_id: "foreign" },
    { expectedRevision: 1 },
  ])("rejects invalid input %j", async (body) => {
    const r = repository();
    expect(
      (await route.createProjectPatch(r, verify)(req(body), context())).status,
    ).toBe(400);
    expect(r.rename).not.toHaveBeenCalled();
  });
  it("maps conflict and unexpected error without provider text", async () => {
    for (const error of [
      new ProjectError("REVISION_CONFLICT"),
      new Error("private"),
    ]) {
      const r = repository();
      r.rename.mockRejectedValue(error);
      const res = await route.createProjectPatch(r, verify)(req(), context());
      expect(res.status).toBe(error instanceof ProjectError ? 409 : 503);
      expect(await res.text()).not.toContain("private");
    }
  });
  it("rejects anon before DAL", async () => {
    const r = repository();
    const res = await route.createProjectPatch(r, async () => {
      throw new AuthenticationRequiredError();
    })(req(), context());
    expect(res.status).toBe(401);
    expect(r.rename).not.toHaveBeenCalled();
  });
});

describe("owned DELETE route", () => {
  const receipt = {
    state: "deleting" as const,
    revision: 2,
    purgeAfter: "2026-10-29T10:00:00Z",
  };
  const setup = () => ({
    remove: vi.fn().mockResolvedValue(receipt),
    status: vi.fn(),
  });
  const request = (
    body = '{"expectedRevision":1}',
    headers: Record<string, string> = {},
  ) =>
    new Request("https://app.invalid/api/projects/" + id, {
      method: "DELETE",
      headers: {
        Origin: "https://app.invalid",
        "Content-Type": "application/json",
        ...headers,
      },
      body,
    });
  it("accepts validated revision and is idempotent", async () => {
    const r = setup(),
      handler = route.createProjectDelete(r, verify);
    for (let i = 0; i < 2; i++) {
      const res = await handler(request(), context());
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual(receipt);
      expect(res.headers.get("cache-control")).toContain("no-store");
      expect(res.headers.get("cdn-cache-control")).toBe("no-store");
    }
    expect(r.remove).toHaveBeenCalledWith(id, 1);
  });
  it.each([
    "{}",
    '{"expectedRevision":0}',
    '{"expectedRevision":1,"title":"secret"}',
    '{"expectedRevision":1,"expectedRevision":2}',
    '{"expectedRevision":1,"expected\\u0052evision":2}',
    '{"expectedRevision":1,"x":' + '"x"'.repeat(5000) + "}",
  ])("rejects invalid body %#", async (body) => {
    const r = setup();
    expect(
      (await route.createProjectDelete(r, verify)(request(body), context()))
        .status,
    ).toBe(400);
    expect(r.remove).not.toHaveBeenCalled();
  });
  it.each([
    [{ Origin: "null", "Sec-Fetch-Site": "same-origin" }, 202],
    [{ Origin: "null" }, 400],
    [
      { Origin: "https://foreign.invalid", "Sec-Fetch-Site": "same-origin" },
      400,
    ],
    [{ "Sec-Fetch-Site": "cross-site" }, 400],
  ] as const)("enforces origin metadata %#", async (headers, status) => {
    const r = setup();
    expect(
      (
        await route.createProjectDelete(r, verify)(
          request(undefined, headers),
          context(),
        )
      ).status,
    ).toBe(status);
    if (status !== 202) expect(r.remove).not.toHaveBeenCalled();
  });
  it("rejects anonymous before mutation with no-store", async () => {
    const r = setup();
    const res = await route.createProjectDelete(r, async () => {
      throw new AuthenticationRequiredError();
    })(request(), context());
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(r.remove).not.toHaveBeenCalled();
  });
  it("uses generic not-found for malformed IDs", async () => {
    const r = setup();
    expect(
      (await route.createProjectDelete(r, verify)(request(), context("bad")))
        .status,
    ).toBe(404);
    expect(r.remove).not.toHaveBeenCalled();
  });
  it("maps conflict without leaking content", async () => {
    const r = setup();
    r.remove.mockRejectedValue(new ProjectError("REVISION_CONFLICT"));
    const res = await route.createProjectDelete(r, verify)(
      request(),
      context(),
    );
    expect(res.status).toBe(409);
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
});
