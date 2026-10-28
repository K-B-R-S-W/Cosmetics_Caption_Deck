import { describe, expect, it, vi } from "vitest";
import { AuthenticationRequiredError } from "@/lib/auth/session";
import { createProjectDocument } from "@/lib/captions/document";
import {
  DOCUMENT_BODY_BYTES,
  DocumentError,
  type DocumentCode,
} from "./projectDocument";
import {
  checkDocumentRequest,
  documentBody,
  guardedDocument,
} from "./projectDocumentHttp";
import { PROJECT_HEADERS } from "./projectHttp";
const fields = {
  expectedRevision: 1,
  document: createProjectDocument(),
  documentSchemaVersion: 17,
  title: "Title",
  sourceMetadata: {},
};
const request = (
  body = JSON.stringify(fields),
  headers: Record<string, string> = {},
) =>
  new Request("https://app.invalid/document", {
    method: "PUT",
    body,
    headers: {
      Origin: "https://app.invalid",
      "Content-Type": "application/json",
      ...headers,
    },
  });
describe("bounded nested document HTTP and existing auth composition", () => {
  it("accepts a body beyond the unchanged small 4 KiB limit", async () => {
    const body = JSON.stringify({ ...fields, title: "x".repeat(5000) });
    expect(await documentBody(request(body))).toHaveProperty(
      "title",
      "x".repeat(5000),
    );
  });
  it.each([
    "{}",
    "[]",
    '{"document":{},"document":{}}',
    '{"document":{"a":1,"\\u0061":2}}',
    '{"document":[{"a":1,"a":2}]}',
    JSON.stringify({ ...fields, extra: true }),
    "{",
    '{"document":"\\ud800"}',
    '{"document":{"n":1e999}}',
    JSON.stringify({
      ...fields,
      sourceMetadata: { x: Array.from({ length: 1 }, () => []) },
    }).replace('"x":[[]]', '"x":' + "[".repeat(20) + "0" + "]".repeat(20)),
  ])("rejects unsafe/nested duplicate or invalid envelope %#", async (text) => {
    await expect(documentBody(request(text))).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });
  it.each<Record<string, string>>([
    { Origin: "https://evil.invalid" },
    { Origin: "null" },
    { "Content-Type": "text/plain" },
    { "Sec-Fetch-Site": "cross-site" },
    { Origin: "https://evil.invalid", "Sec-Fetch-Site": "same-origin" },
  ])("rejects origin/media %#", (headers) =>
    expect(() => checkDocumentRequest(request(undefined, headers))).toThrow(
      "VALIDATION",
    ),
  );
  it.each<Record<string, string>>([
    { Origin: "https://app.invalid" },
    { Origin: "null", "Sec-Fetch-Site": "same-origin" },
  ])("reuses reviewed allowed origin %#", (headers) =>
    expect(() =>
      checkDocumentRequest(request(undefined, headers)),
    ).not.toThrow(),
  );
  it("allows absent Origin only with same-origin metadata", () => {
    const req = request();
    req.headers.delete("origin");
    expect(() => checkDocumentRequest(req)).toThrow();
    req.headers.set("Sec-Fetch-Site", "same-origin");
    expect(() => checkDocumentRequest(req)).not.toThrow();
  });
  it("cancels streaming input immediately above the total bound", async () => {
    const cancel = vi.fn();
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls++;
        controller.enqueue(new Uint8Array(65536));
      },
      cancel,
    });
    const req = new Request("https://app.invalid/document", {
      method: "PUT",
      body: stream,
      duplex: "half",
    } as RequestInit);
    await expect(documentBody(req)).rejects.toMatchObject({
      code: "DOCUMENT_TOO_LARGE",
    });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(pulls).toBeLessThan(36);
  });
  it("accepts exactly the HTTP cap, including whitespace, rejects one byte more", async () => {
    const text = JSON.stringify(fields);
    const atLimit = text + " ".repeat(DOCUMENT_BODY_BYTES - text.length);
    expect(await documentBody(request(atLimit))).toEqual(fields);
    await expect(documentBody(request(atLimit + " "))).rejects.toMatchObject({
      code: "DOCUMENT_TOO_LARGE",
    });
  });
  it("fatal-decodes invalid UTF-8", async () => {
    const req = new Request("https://app.invalid/document", {
      method: "PUT",
      body: new Uint8Array([0xff]),
    });
    await expect(documentBody(req)).rejects.toMatchObject({
      code: "VALIDATION",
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
  ])(
    "keeps exact document error %s and all three headers",
    async (code, status) => {
      const res = await guardedDocument(
        async () => {
          throw new DocumentError(code);
        },
        async () => ({ id: "A" }) as never,
      )(request());
      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ errorCode: code });
      for (const [name, value] of Object.entries(PROJECT_HEADERS))
        expect(res.headers.get(name)).toBe(value);
    },
  );
  it("headers cover 200, thrown diagnostics, verify failures and 401 after auth wrapper", async () => {
    const work = vi.fn(async () => Response.json({ ok: true }));
    const cases = [
      guardedDocument(work, async () => ({ id: "A" }) as never),
      guardedDocument(
        async () => {
          throw new Error("caption text/private SQL");
        },
        async () => ({ id: "A" }) as never,
      ),
      guardedDocument(work, async () => {
        throw new Error("private verify failure");
      }),
      guardedDocument(work, async () => {
        throw new AuthenticationRequiredError();
      }),
    ];
    for (const [index, handler] of cases.entries()) {
      const res = await handler(request());
      expect(res.status).toBe([200, 503, 503, 401][index]);
      for (const [name, value] of Object.entries(PROJECT_HEADERS))
        expect(res.headers.get(name)).toBe(value);
      expect(await res.text()).not.toMatch(/caption text|private/);
    }
    expect(work).toHaveBeenCalledTimes(1);
  });
});

describe("identity envelope compatibility", () => {
  it("accepts the one optional identity field and keeps legacy omission",async()=>{
    expect(await documentBody(request(JSON.stringify({...fields,sourceFingerprint:null})))).toEqual({...fields,sourceFingerprint:null});
    expect(await documentBody(request())).not.toHaveProperty("sourceFingerprint");
  });
  it("rejects duplicate and escaped-alias identity fields before JSON erases them",async()=>{
    const prefix=JSON.stringify(fields).slice(0,-1);
    for(const text of [prefix+',"sourceFingerprint":null,"sourceFingerprint":null}',prefix+',"sourceFingerprint":null,"source\\u0046ingerprint":null}']) {
      await expect(documentBody(request(text))).rejects.toMatchObject({code:"VALIDATION"});
    }
  });
});
