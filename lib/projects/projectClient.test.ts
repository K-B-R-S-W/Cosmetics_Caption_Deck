import { afterEach, describe, it, expect, vi } from "vitest";
import {
  projectClient,
  projectMessage,
  ProjectSignedOut,
} from "./projectClient";
import { PROJECT_COPY } from "./projectState";
const project = {
  id: "11111111-1111-4111-8111-000000000001",
  title: "Project",
  revision: 1,
  status: "draft" as const,
  updatedAt: "2026-10-27T12:00:00Z",
  source: {},
};
afterEach(() => vi.unstubAllGlobals());
describe("project browser adapter", () => {
  it("an HTML 404 from an open project's rename or Duplicate remains non-enumerating",async()=>{
    vi.stubGlobal("fetch",vi.fn(async()=>new Response("Not found",{status:404})));
    await expect(projectClient.rename(project,"New title")).rejects.toMatchObject({code:"NOT_FOUND"});
    await expect(projectClient.duplicate(project.id)).rejects.toMatchObject({code:"NOT_FOUND"});
  });
  it("lists with 20, cursor, no-store, credentials and abort signal", async () => {
    const fetch = vi.fn().mockResolvedValue(
      Response.json({
        projects: [project],
        hasMore: false,
        nextCursor: null,
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const controller = new AbortController();
    await projectClient.list("cursor", controller.signal);
    expect(fetch).toHaveBeenCalledWith(
      "/api/projects?limit=20&cursor=cursor",
      expect.objectContaining({
        cache: "no-store",
        credentials: "same-origin",
        signal: controller.signal,
      }),
    );
  });
  it("sends create and revision-scoped rename JSON only", async () => {
    const fetch = vi
      .fn()
      .mockImplementation(() => Promise.resolve(Response.json({ project })));
    vi.stubGlobal("fetch", fetch);
    await projectClient.create("Project");
    await projectClient.rename(project, "Rename");
    expect(fetch.mock.calls[0][1]).toMatchObject({
      method: "POST",
      body: JSON.stringify({ title: "Project" }),
    });
    expect(fetch.mock.calls[1][1]).toMatchObject({
      method: "PATCH",
      body: JSON.stringify({ title: "Rename", expectedRevision: 1 }),
    });
  });
  it.each(Object.keys(PROJECT_COPY) as (keyof typeof PROJECT_COPY)[])(
    "maps safe %s code and discards provider copy",
    async (code) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          Response.json(
            {
              errorCode: code === "NOT_FOUND" ? "PROJECT_NOT_FOUND" : code,
              error: "private",
            },
            { status: 409 },
          ),
        ),
      );
      try {
        await projectClient.create("Title");
        throw new Error("Expected rejection");
      } catch (e) {
        expect(projectMessage(e)).toBe(PROJECT_COPY[code]);
      }
    },
  );
  it("signals sign-out on 401 without reading provider diagnostics", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("private", { status: 401 })),
    );
    await expect(projectClient.list()).rejects.toBeInstanceOf(ProjectSignedOut);
  });
  it("maps network and malformed response to safe failure", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("private")));
    await expect(projectClient.list()).rejects.toMatchObject({
      code: "BACKEND_FAILURE",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ projects: "private" })),
    );
    await expect(projectClient.list()).rejects.toMatchObject({
      code: "BACKEND_FAILURE",
    });
  });
  it("preserves intentional cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    const error = new DOMException("Aborted", "AbortError");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(error));
    await expect(projectClient.list(null, controller.signal)).rejects.toBe(
      error,
    );
  });
});

describe("Duplicate client", () => {
  it("sends an empty JSON object, signal, no-store and credentials with no retry", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(
        Response.json({
          project: { ...project, title: "Server title (copy)" },
        }),
      );
    vi.stubGlobal("fetch", fetch);
    const signal = new AbortController().signal;
    expect((await projectClient.duplicate(project.id, signal)).title).toBe(
      "Server title (copy)",
    );
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      "/api/projects/" + project.id + "/duplicate",
      expect.objectContaining({
        method: "POST",
        body: "{}",
        cache: "no-store",
        credentials: "same-origin",
        signal,
      }),
    );
  });
  it.each([
    "PROJECT_NOT_FOUND",
    "LIMIT_REACHED",
    "PROJECT_UNSUPPORTED",
    "BACKEND_FAILURE",
  ])("maps Duplicate %s", async (code) => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { errorCode: code, error: "private" },
            { status: code === "PROJECT_UNSUPPORTED" ? 422 : 409 },
          ),
        ),
    );
    await expect(projectClient.duplicate(project.id)).rejects.toMatchObject({
      code: code === "PROJECT_NOT_FOUND" ? "NOT_FOUND" : code,
    });
  });
  it("handles signed-out without provider copy", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("private", { status: 401 })),
    );
    await expect(projectClient.duplicate(project.id)).rejects.toBeInstanceOf(
      ProjectSignedOut,
    );
  });
});
