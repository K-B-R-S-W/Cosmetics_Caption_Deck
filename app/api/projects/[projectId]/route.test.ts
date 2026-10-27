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
  it("has no deletion or duplication mutation export", () =>
    expect(Object.keys(route).sort()).toEqual(["PATCH", "createProjectPatch"]));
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
