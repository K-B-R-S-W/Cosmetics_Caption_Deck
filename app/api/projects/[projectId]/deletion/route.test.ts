import { expect, it, vi } from "vitest";
import { createDeletionGet } from "./route";
import { ProjectError } from "@/lib/projects/projectState";
import { AuthenticationRequiredError } from "@/lib/auth/session";
const id = "00000000-0000-4000-8000-000000000001";
const request = () =>
  new Request("https://app.invalid/api/projects/" + id + "/deletion");
const context = (projectId = id) => ({
  params: Promise.resolve({ projectId }),
});
const verify = async () => ({ id: "owner" }) as never;
it("returns owned receipt with no-store and no mutation", async () => {
  const receipt = {
    state: "purged",
    revision: 2,
    purgeAfter: "2026-10-29T10:00:00Z",
  };
  const repository = {
    remove: vi.fn(),
    status: vi.fn().mockResolvedValue(receipt),
  };
  const res = await createDeletionGet(repository, verify)(request(), context());
  expect(await res.json()).toEqual(receipt);
  expect(res.headers.get("cache-control")).toContain("no-store");
  expect(repository.remove).not.toHaveBeenCalled();
});
it.each(["foreign", "missing", "no-receipt"])("hides %s", async () => {
  const repository = {
    remove: vi.fn(),
    status: vi.fn().mockRejectedValue(new ProjectError("NOT_FOUND")),
  };
  const res = await createDeletionGet(repository, verify)(request(), context());
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({
    errorCode: "PROJECT_NOT_FOUND",
    error: "Project not found.",
  });
});
it("rejects invalid ID before lookup", async () => {
  const repository = { remove: vi.fn(), status: vi.fn() };
  expect(
    (await createDeletionGet(repository, verify)(request(), context("bad")))
      .status,
  ).toBe(404);
  expect(repository.status).not.toHaveBeenCalled();
});
it("rejects unauthenticated and contains unexpected errors", async () => {
  const repository = {
    remove: vi.fn(),
    status: vi.fn().mockRejectedValue(new Error("private")),
  };
  expect(
    (
      await createDeletionGet(repository, async () => {
        throw new AuthenticationRequiredError();
      })(request(), context())
    ).status,
  ).toBe(401);
  const res = await createDeletionGet(repository, verify)(request(), context());
  expect(res.status).toBe(503);
  expect(await res.text()).not.toContain("private");
});
