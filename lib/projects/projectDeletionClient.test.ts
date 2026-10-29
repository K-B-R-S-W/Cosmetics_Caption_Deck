import { afterEach, expect, it, vi } from "vitest";
import { classifyUnavailableProject, deleteProject } from "./projectDeletionClient";
import { PROJECT_DELETE_ENABLED } from "./projectDeleteFlag";
const id = "11111111-1111-4111-8111-000000000001";
const receipt = { state: "deleting", revision: 2, purgeAfter: "2026-10-29T12:00:00Z" };
afterEach(() => vi.unstubAllGlobals());
it("keeps the owner-approved production gate true", () => expect(PROJECT_DELETE_ENABLED).toBe(true));
it.each([200, 202])("accepts %s with a validated receipt and sends the exact CAS body without caching", async status => {
  const fetcher = vi.fn(async () => Response.json(receipt, { status })); vi.stubGlobal("fetch", fetcher);
  expect(await deleteProject(id, 1)).toEqual({ kind: "deleted", receipt });
  expect(fetcher).toHaveBeenCalledWith(`/api/projects/${id}`, expect.objectContaining({ method: "DELETE", cache: "no-store", credentials: "same-origin", body: '{"expectedRevision":1}' }));
});
it.each([[401,"signed-out"],[404,"not-found"],[409,"conflict"],[503,"retryable"],[500,"failed"],[400,"invalid"]] as const)("maps %s", async (status, kind) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status })));
  expect(await deleteProject(id, 1)).toEqual({ kind });
});
it("network/offline and malformed success are retryable, never confirmed deletion", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce(Response.json({ state:"purged" })));
  expect(await deleteProject(id, 1)).toEqual({ kind:"retryable" });
  expect(await deleteProject(id, 1)).toEqual({ kind:"retryable" });
});
it("rejects invalid arguments without fetching", async () => {
  const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);
  expect(await deleteProject("foreign-shape",1)).toEqual({kind:"not-found"});
  expect(await deleteProject(id,0)).toEqual({kind:"invalid"});expect(fetcher).not.toHaveBeenCalled();
});
it.each(["deleting","deleted","purged"])("only a valid owned %s receipt confirms deletion", async state => {
  const fetcher=vi.fn(async()=>Response.json({...receipt,state}));vi.stubGlobal("fetch",fetcher);
  expect(await classifyUnavailableProject(id)).toBe("deleted");
  expect(fetcher).toHaveBeenCalledWith(`/api/projects/${id}/deletion`,expect.objectContaining({cache:"no-store",credentials:"same-origin"}));
});
it.each([401,404,500,503])("status %s stays generic and does not establish deletion",async status=>{
 vi.stubGlobal("fetch",vi.fn(async()=>Response.json(receipt,{status})));expect(await classifyUnavailableProject(id)).toBe("not-found");
});
it("network failure and invalid receipt stay generic",async()=>{
 vi.stubGlobal("fetch",vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(Response.json({...receipt,revision:0})));
 expect(await classifyUnavailableProject(id)).toBe("not-found");expect(await classifyUnavailableProject(id)).toBe("not-found");
});
