import { describe, expect, it, vi } from "vitest";
import { createProjectMediaRoutes } from "./route";

const USER = { id: "11111111-1111-4111-8111-111111111111" };
const PID = "22222222-2222-4222-8222-222222222222";
vi.mock("@/lib/projects/projectAccessServer", () => ({
  requireSessionOwnedProject: vi.fn(async (id: string) => {
    if (id === "33333333-3333-4333-8333-333333333333") throw new Error("not mine");
  }),
}));

function setup() {
  const media = {
    get: vi.fn(async () => ({ enabled: true, media: null, thumbnailUrl: null })),
    startUpload: vi.fn(async () => ({ key: "k", uploadUrl: "u" })),
    completeUpload: vi.fn(async () => undefined),
    removeMedia: vi.fn(async () => undefined),
  };
  const routes = createProjectMediaRoutes(media as never, (async () => USER) as never);
  return { media, routes };
}
const ctx = (id: string) => ({ params: Promise.resolve({ projectId: id }) });
const json = (method: string, body: unknown) =>
  new Request("https://x.test/api/projects/p/media", {
    method, headers: { "Content-Type": "application/json", Origin: "https://x.test", "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify(body),
  });
const meta = { kind: "video", size: 10, type: "video/mp4", name: "a.mp4", lastModified: 1 };

describe("project media route", () => {
  it("returns 404 for a project the caller does not own, before touching storage", async () => {
    const { media, routes } = setup();
    const other = "33333333-3333-4333-8333-333333333333";
    expect((await routes.GET(new Request("https://x.test"), ctx(other))).status).toBe(404);
    expect((await routes.POST(json("POST", meta), ctx(other))).status).toBe(404);
    expect((await routes.DELETE(json("DELETE", {}), ctx(other))).status).toBe(404);
    expect(media.get).not.toHaveBeenCalled();
    expect(media.startUpload).not.toHaveBeenCalled();
    expect(media.removeMedia).not.toHaveBeenCalled();
  });
  it("404s a malformed project id", async () => {
    const { routes } = setup();
    expect((await routes.GET(new Request("https://x.test"), ctx("not-a-uuid"))).status).toBe(404);
  });
  it("uses the signed-in user, never one from the request body", async () => {
    const { media, routes } = setup();
    expect((await routes.POST(json("POST", meta), ctx(PID))).status).toBe(200);
    expect(media.startUpload).toHaveBeenCalledWith(USER.id, PID, meta);
    expect((await routes.POST(json("POST", { ...meta, ownerId: "x" }), ctx(PID))).status).toBe(400);
  });
  it("completes an upload with the key it was given", async () => {
    const { media, routes } = setup();
    expect((await routes.PATCH(json("PATCH", { ...meta, key: "k" }), ctx(PID))).status).toBe(200);
    expect(media.completeUpload).toHaveBeenCalledWith(USER.id, PID, { ...meta, key: "k" });
  });
  it("refuses cross-site writes", async () => {
    const { media, routes } = setup();
    const bad = new Request("https://x.test/api/projects/p/media", {
      method: "POST", headers: { "Content-Type": "application/json", Origin: "https://evil.test", "Sec-Fetch-Site": "cross-site" }, body: JSON.stringify(meta),
    });
    expect((await routes.POST(bad, ctx(PID))).status).toBe(400);
    const del = new Request("https://x.test/api/projects/p/media", { method: "DELETE", headers: { Origin: "https://evil.test", "Sec-Fetch-Site": "cross-site" } });
    expect((await routes.DELETE(del, ctx(PID))).status).toBe(400);
    expect(media.startUpload).not.toHaveBeenCalled();
    expect(media.removeMedia).not.toHaveBeenCalled();
  });
  it("never caches", async () => {
    const { routes } = setup();
    expect((await routes.GET(new Request("https://x.test"), ctx(PID))).headers.get("Cache-Control")).toContain("no-store");
  });
});
