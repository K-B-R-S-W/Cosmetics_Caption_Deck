import { describe, expect, it, vi } from "vitest";
import * as route from "./route";
import { AuthenticationRequiredError } from "@/lib/auth/session";
import { createProjectDocument } from "@/lib/captions/document";
import {
  DocumentError,
  type DocumentCode,
} from "@/lib/projects/projectDocument";
import { PROJECT_HEADERS } from "@/lib/projects/projectHttp";
const id = "00000000-0000-4000-8000-000000000001",
  updatedAt = "2026-10-28T00:00:00Z";
const context = (projectId = id) => ({
  params: Promise.resolve({ projectId }),
});
const body = () => ({
  expectedRevision: 1,
  document: createProjectDocument(),
  documentSchemaVersion: 17,
  title: "Title",
  sourceMetadata: {},
});
const request = (value: unknown = body()) =>
  new Request(`https://app.invalid/api/projects/${id}/document`, {
    method: "PUT",
    headers: {
      Origin: "https://app.invalid",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(value),
  });
const repository = () => ({
  load: vi
    .fn()
    .mockResolvedValue({
      id,
      title: "Title",
      revision: 1,
      sourceMetadata: {},
      updatedAt,
      status: "draft",
      kind: "current",
      document: createProjectDocument(),
    }),
  save: vi.fn().mockResolvedValue({ revision: 2, updatedAt, changed: true }),
});
const verify = async () => ({ id: "A" }) as never;
function headers(response: Response) {
  for (const [name, value] of Object.entries(PROJECT_HEADERS))
    expect(response.headers.get(name)).toBe(value);
}
describe("document GET/PUT direct-handler boundaries", () => {
  it("exports no mutation methods other than PUT", () => {
    expect(Object.keys(route).sort()).toEqual(
      ["GET", "PUT", "createDocumentGET", "createDocumentPUT"].sort(),
    );
  });
  it("tells about a save, so the 14 day clock restarts, but not about a refused one", async () => {
    const r = repository(), saved = vi.fn();
    const put = route.createDocumentPUT(r, verify, saved);
    expect((await put(request(), context())).status).toBe(200);
    expect(saved).toHaveBeenCalledExactlyOnceWith("A", id);
    r.save.mockRejectedValue(new DocumentError("REVISION_CONFLICT"));
    expect((await put(request(), context())).status).toBe(409);
    expect(saved).toHaveBeenCalledTimes(1);
  });
  it("auth happens before origin/body/UUID and any repository access", async () => {
    const r = repository(),
      denied = vi.fn(async () => {
        throw new AuthenticationRequiredError();
      });
    for (const handler of [
      route.createDocumentGET(r, denied),
      route.createDocumentPUT(r, denied),
    ]) {
      const res = await handler(
        new Request("https://app.invalid"),
        context("malformed"),
      );
      expect(res.status).toBe(401);
      headers(res);
      expect(await res.json()).toMatchObject({ errorCode: "AUTH_REQUIRED" });
    }
    expect(r.load).not.toHaveBeenCalled();
    expect(r.save).not.toHaveBeenCalled();
  });
  it("GET returns supported owned content and delegates both id and verified owner", async () => {
    const r = repository();
    const res = await route.createDocumentGET(r, verify)(request(), context());
    expect(res.status).toBe(200);
    headers(res);
    expect(await res.json()).toHaveProperty(
      "document",
      createProjectDocument(),
    );
    expect(r.load).toHaveBeenCalledExactlyOnceWith(id, "A");
    expect(r.save).not.toHaveBeenCalled();
  });
  it.each(["unsupported", "invalid"])(
    "GET %s is 200 without a document or write",
    async (kind) => {
      const r = repository();
      r.load.mockResolvedValue({ kind, reason: "FORMAT_UNSUPPORTED" });
      const res = await route.createDocumentGET(r, verify)(
        request(),
        context(),
      );
      expect(res.status).toBe(200);
      headers(res);
      expect(await res.json()).toEqual({ kind, reason: "FORMAT_UNSUPPORTED" });
      expect(r.save).not.toHaveBeenCalled();
    },
  );
  it("missing, foreign and malformed IDs have byte-identical generic 404s", async () => {
    const responses: string[] = [];
    for (const cause of ["missing", "foreign", "malformed"])
      for (const method of ["GET", "PUT"] as const) {
        const r = repository();
        r.load.mockRejectedValue(new DocumentError("PROJECT_NOT_FOUND"));
        r.save.mockRejectedValue(new DocumentError("PROJECT_NOT_FOUND"));
        const handler =
          method === "GET"
            ? route.createDocumentGET(r, verify)
            : route.createDocumentPUT(r, verify);
        const res = await handler(
          request(),
          context(cause === "malformed" ? "bad" : id),
        );
        expect(res.status).toBe(404);
        headers(res);
        responses.push(await res.text());
        if (cause === "malformed") {
          expect(r.load).not.toHaveBeenCalled();
          expect(r.save).not.toHaveBeenCalled();
        }
      }
    expect(new Set(responses)).toEqual(
      new Set(['{"errorCode":"PROJECT_NOT_FOUND"}']),
    );
  });
  it("PUT checks origin/media then UUID before reading an invalid body", async () => {
    const r = repository();
    const req = request();
    req.headers.set("Origin", "https://evil.invalid");
    expect(
      (await route.createDocumentPUT(r, verify)(req, context("bad"))).status,
    ).toBe(400);
    const res = await route.createDocumentPUT(r, verify)(
      request({ bad: true }),
      context("bad"),
    );
    expect(res.status).toBe(404);
    expect(r.save).not.toHaveBeenCalled();
  });
  it("PUT decodes/project-normalizes before exactly one save, returning only receipt", async () => {
    const r = repository(),
      value = body();
    value.document.timelineZoom = 2;
    const res = await route.createDocumentPUT(r, verify)(
      request(value),
      context(),
    );
    expect(res.status).toBe(200);
    headers(res);
    expect(await res.json()).toEqual({ revision: 2, updatedAt, changed: true });
    expect(r.save).toHaveBeenCalledExactlyOnceWith(id, {
      ...value,
      document: { ...value.document, timelineZoom: 1 },
    });
  });
  it.each<[DocumentCode, number]>([
    ["VALIDATION", 400],
    ["PROJECT_NOT_FOUND", 404],
    ["REVISION_CONFLICT", 409],
    ["REVISION_OVERFLOW", 409],
    ["DOCUMENT_TOO_LARGE", 413],
    ["DOCUMENT_INVALID", 422],
    ["DOCUMENT_UNSUPPORTED", 422],
    ["BACKEND_FAILURE", 503],
  ])("preserves %s from DAL with private headers", async (code, status) => {
    const r = repository();
    r.save.mockRejectedValue(new DocumentError(code));
    const res = await route.createDocumentPUT(r, verify)(request(), context());
    expect(res.status).toBe(status);
    headers(res);
    expect(await res.json()).toEqual({ errorCode: code });
  });
  it.each([
    {},
    { ...body(), document: [] },
    { ...body(), document: { ...createProjectDocument(), position: null } },
    { ...body(), documentSchemaVersion: 18 },
  ])("invalid writes %# never reach save", async (value) => {
    const r = repository();
    const res = await route.createDocumentPUT(r, verify)(
      request(value),
      context(),
    );
    expect([400, 422]).toContain(res.status);
    headers(res);
    expect(r.save).not.toHaveBeenCalled();
  });
  it("backend failures are not empty success and never expose SQL/caption diagnostics", async () => {
    const r = repository();
    r.load.mockRejectedValue(new Error("secret caption / SQL internal"));
    const res = await route.createDocumentGET(r, verify)(request(), context());
    expect(res.status).toBe(503);
    headers(res);
    expect(await res.json()).toEqual({ errorCode: "BACKEND_FAILURE" });
  });
});

const sourceIdentityFixture = { version: "v1" as const, size: 100, lastModified: 1, duration: 10, width: 1920, height: 1080, rotation: 0 as const, videoCodec: "avc", audioCodec: "aac", sampleSha256: "a".repeat(64) };

describe("identity route compatibility", () => {
  it.each([null,sourceIdentityFixture])("accepts explicit identity with the existing auth/cache contract %#", async sourceFingerprint => {
    const r=repository();
    const res=await route.createDocumentPUT(r,verify)(request({...body(),sourceFingerprint}),context());
    expect(res.status).toBe(200);headers(res);
    expect(r.save.mock.calls[0][1]).toMatchObject({sourceFingerprint});
  });
  it("keeps legacy body without identity on the compatibility path", async () => {
    const r=repository();const res=await route.createDocumentPUT(r,verify)(request(),context());
    expect(res.status).toBe(200);headers(res);
    expect(r.save.mock.calls[0][1]).not.toHaveProperty("sourceFingerprint");
  });
  it.each([{},[],{...sourceIdentityFixture,extra:"path"},{...sourceIdentityFixture,size:-1},{...sourceIdentityFixture,videoCodec:"x".repeat(4097)}])("rejects malformed/bounded identity before data writes %#",async sourceFingerprint=>{
    const r=repository();const res=await route.createDocumentPUT(r,verify)(request({...body(),sourceFingerprint}),context());
    expect(res.status).toBe(400);headers(res);expect(r.save).not.toHaveBeenCalled();
    expect(await res.text()).not.toContain("sampleSha256");
  });
  it("owned GET includes identity, and stale/no-op responses retain safe contracts", async () => {
    const r=repository();r.load.mockResolvedValue({...await r.load(),sourceFingerprint:sourceIdentityFixture});r.load.mockClear();
    const get=await route.createDocumentGET(r,verify)(request(),context());
    expect((await get.json()).sourceFingerprint).toEqual(sourceIdentityFixture);headers(get);
    r.save.mockRejectedValueOnce(new DocumentError("REVISION_CONFLICT"));
    const stale=await route.createDocumentPUT(r,verify)(request({...body(),sourceFingerprint:sourceIdentityFixture}),context());
    expect(stale.status).toBe(409);headers(stale);expect(await stale.json()).toEqual({errorCode:"REVISION_CONFLICT"});
    r.save.mockResolvedValueOnce({revision:1,updatedAt,changed:false});
    const noop=await route.createDocumentPUT(r,verify)(request({...body(),sourceFingerprint:sourceIdentityFixture}),context());
    expect(await noop.json()).toEqual({revision:1,updatedAt,changed:false});headers(noop);
  });
});
