import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProjectDocument } from "@/lib/captions/document";
import { decodeSaveInput } from "./projectDocument";
import {
  getProjectSnapshot,
  saveProjectDocument,
} from "./projectPersistenceClient";
const id = "00000000-0000-4000-8000-000000000001",
  updatedAt = "2026-10-28T00:00:00Z";
const input = decodeSaveInput({
  expectedRevision: 1,
  document: createProjectDocument(),
  documentSchemaVersion: 17,
  title: "Title",
  sourceMetadata: {},
});
const generation = { number: 10 },
  fetcher = vi.fn();
beforeEach(() => {
  vi.stubGlobal("fetch", fetcher);
  fetcher.mockReset();
  vi.stubGlobal("navigator", { onLine: true });
});
afterEach(() => vi.unstubAllGlobals());
describe("browser-only document transport without automatic retry", () => {
  it("any HTTP 404, including an HTML body, fences an unavailable project without an uncertain retry",async()=>{
    fetcher.mockResolvedValueOnce(new Response("<h1>Not found</h1>",{status:404}));expect(await getProjectSnapshot(id)).toEqual({kind:"not-found"});
    fetcher.mockResolvedValueOnce(new Response("<h1>Not found</h1>",{status:404}));expect(await saveProjectDocument(id,input,generation)).toEqual({kind:"not-found"});
  });
  it.each([true, false])(
    "returns acknowledged changed=%s with exact transport options",
    async (changed) => {
      fetcher.mockResolvedValue(
        Response.json({ revision: changed ? 2 : 1, updatedAt, changed }),
      );
      const signal = new AbortController().signal;
      expect(await saveProjectDocument(id, input, generation, signal)).toEqual({
        kind: changed ? "saved" : "unchanged",
        revision: changed ? 2 : 1,
        updatedAt,
        changed,
      });
      expect(fetcher).toHaveBeenCalledExactlyOnceWith(
        `/api/projects/${id}/document`,
        {
          method: "PUT",
          body: JSON.stringify(input),
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
          credentials: "same-origin",
          signal,
        },
      );
    },
  );
  it.each([
    [400, "VALIDATION", "invalid"],
    [404, "PROJECT_NOT_FOUND", "not-found"],
    [409, "REVISION_CONFLICT", "conflict"],
    [409, "REVISION_OVERFLOW", "overflow"],
    [413, "DOCUMENT_TOO_LARGE", "too-large"],
    [422, "DOCUMENT_INVALID", "invalid"],
    [422, "DOCUMENT_UNSUPPORTED", "unsupported"],
    [503, "BACKEND_FAILURE", "failed"],
    [500, "private diagnostic", "failed"],
  ] as const)(
    "maps exact status/code %s/%s without exposing response diagnostics",
    async (status, errorCode, kind) => {
      fetcher.mockImplementation(async () =>
        Response.json({ errorCode, error: "private caption" }, { status }),
      );
      expect(await saveProjectDocument(id, input, generation)).toEqual({
        kind,
      });
      expect(await getProjectSnapshot(id)).toEqual({ kind });
      expect(fetcher).toHaveBeenCalledTimes(2);
    },
  );
  it("maps 401 even when its body cannot be read", async () => {
    fetcher.mockImplementation(
      async () => new Response("not JSON", { status: 401 }),
    );
    expect(await getProjectSnapshot(id)).toEqual({ kind: "signed-out" });
    expect(await saveProjectDocument(id, input, generation)).toEqual({
      kind: "signed-out",
    });
  });
  it.each(["empty", "current", "unsupported", "invalid"])(
    "GET fetches typed %s snapshot with no-store and AbortSignal",
    async (kind) => {
      const snapshot = {
        kind,
        id,
        title: "Title",
        revision: 1,
        updatedAt,
        sourceMetadata: {},
        status: "draft",
        ...(kind === "empty" || kind === "current"
          ? { document: createProjectDocument() }
          : { reason: "DOCUMENT_INVALID" }),
      };
      fetcher.mockResolvedValue(Response.json(snapshot));
      const signal = new AbortController().signal;
      expect(await getProjectSnapshot(id, signal)).toEqual({
        kind: "loaded",
        snapshot,
      });
      expect(fetcher).toHaveBeenCalledExactlyOnceWith(
        `/api/projects/${id}/document`,
        { cache: "no-store", credentials: "same-origin", signal },
      );
    },
  );
  it("GET failure is network, but sent PUT rejection is uncertain and retains generation identity", async () => {
    fetcher.mockRejectedValue(new TypeError("network lost"));
    expect(await getProjectSnapshot(id)).toEqual({ kind: "network" });
    const result = await saveProjectDocument(id, input, generation);
    expect(result).toEqual({
      kind: "uncertain",
      expectedRevision: 1,
      generation,
    });
    if (result.kind === "uncertain") expect(result.generation).toBe(generation);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("abort after dispatch and unreadable/malformed success all remain uncertain", async () => {
    for (const response of [
      new Response("truncated"),
      Response.json({ revision: 99, updatedAt, changed: true }),
      Response.json({}),
    ]) {
      fetcher.mockResolvedValueOnce(response);
      expect(await saveProjectDocument(id, input, generation)).toEqual({
        kind: "uncertain",
        expectedRevision: 1,
        generation,
      });
    }
    const controller = new AbortController();
    fetcher.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) =>
          controller.signal.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          ),
        ),
    );
    const pending = saveProjectDocument(
      id,
      input,
      generation,
      controller.signal,
    );
    controller.abort();
    expect(await pending).toEqual({
      kind: "uncertain",
      expectedRevision: 1,
      generation,
    });
  });
  it("offline/pre-abort/malformed ID do not dispatch or claim a sent request", async () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(await getProjectSnapshot(id)).toEqual({ kind: "offline" });
    expect(await saveProjectDocument(id, input, generation)).toEqual({
      kind: "offline",
    });
    vi.stubGlobal("navigator", { onLine: true });
    const controller = new AbortController();
    controller.abort();
    expect(
      await saveProjectDocument(id, input, generation, controller.signal),
    ).toEqual({ kind: "network" });
    expect(await saveProjectDocument("bad", input, generation)).toEqual({
      kind: "not-found",
    });
    expect(await getProjectSnapshot("bad")).toEqual({ kind: "not-found" });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects malformed load response", async () => {
    fetcher.mockResolvedValue(Response.json({ document: "private" }));
    expect(await getProjectSnapshot(id)).toEqual({ kind: "failed" });
  });
});

const sourceIdentityFixture = { version: "v1" as const, size: 100, lastModified: 1, duration: 10, width: 1920, height: 1080, rotation: 0 as const, videoCodec: "avc", audioCodec: "aac", sampleSha256: "a".repeat(64) };

describe("identity browser transport", () => {
  it("serializes identity in the body only with no URL leakage", async () => {
    fetcher.mockResolvedValue(Response.json({revision:2,updatedAt,changed:true}));
    await saveProjectDocument(id,{...input,sourceFingerprint:sourceIdentityFixture},generation);
    expect(fetcher.mock.calls[0][0]).toBe(`/api/projects/${id}/document`);
    expect(JSON.parse(fetcher.mock.calls[0][1].body).sourceFingerprint).toEqual(sourceIdentityFixture);
  });
  it("maps a platform HTML 413 to too-large without parsing its body", async () => {
    fetcher.mockResolvedValue(new Response("platform limit",{status:413}));
    expect(await saveProjectDocument(id,input,generation)).toEqual({kind:"too-large"});
  });
  it("validates owned GET identity and rejects malformed v1 data", async () => {
    const snapshot={kind:"current",sourceFingerprint:sourceIdentityFixture};
    fetcher.mockResolvedValue(Response.json(snapshot));
    expect(await getProjectSnapshot(id)).toMatchObject({kind:"loaded",snapshot});
    fetcher.mockResolvedValue(Response.json({...snapshot,sourceFingerprint:{version:"v1"}}));
    expect(await getProjectSnapshot(id)).toEqual({kind:"failed"});
    fetcher.mockResolvedValue(Response.json({...snapshot,sourceFingerprint:{version:"future"}}));
    expect(await getProjectSnapshot(id)).toMatchObject({kind:"loaded",snapshot:{sourceFingerprint:null}});
  });
});

it.each(["missing", "foreign", "deleting", "purged"])(
  "maps %s to the same unavailable outcome without enumeration",
  async () => {
    fetcher.mockImplementation(async () =>
      Response.json({ errorCode: "PROJECT_NOT_FOUND" }, { status: 404 }),
    );
    expect(await getProjectSnapshot(id)).toEqual({ kind: "not-found" });
    expect(await saveProjectDocument(id, input, generation)).toEqual({
      kind: "not-found",
    });
  },
);
