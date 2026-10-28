import { describe, it, expect, vi } from "vitest";
import {
  sameProjectOrigin,
  projectBody,
  projectHandler,
  PROJECT_HEADERS,
} from "./projectHttp";
import { AuthenticationRequiredError } from "@/lib/auth/session";
import { ProjectError } from "./projectState";
const url = "http://localhost:3100/api/projects";
function request(
  body = "{}",
  headers: Record<string, string> = { Origin: "http://localhost:3100" },
) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body,
  });
}
describe("project HTTP safety", () => {
  it.each([
    [{ Origin: "http://localhost:3100" }, true],
    [{ Origin: "http://127.0.0.1:3100", Host: "127.0.0.1:3100" }, true],
    [{ Origin: "null", "Sec-Fetch-Site": "same-origin" }, true],
    [{ "Sec-Fetch-Site": "same-origin" }, true],
    [{ Origin: "null" }, false],
    [{}, false],
    [
      { Origin: "http://foreign.invalid", "Sec-Fetch-Site": "same-origin" },
      false,
    ],
    [
      { Origin: "http://localhost:3100", "Sec-Fetch-Site": "cross-site" },
      false,
    ],
    [
      {
        Origin: "http://127.0.0.1:3100",
        Host: "127.0.0.1:3100",
        "Sec-Fetch-Site": "cross-site",
      },
      false,
    ],
    [{ Origin: "http://localhost:3100", Host: "bad/host" }, true],
    [
      {
        Origin: "http://foreign.invalid",
        "X-Forwarded-Host": "foreign.invalid",
      },
      false,
    ],
  ] as const)("checks Origin/Host/fetch metadata %j", (headers, allowed) =>
    expect(sameProjectOrigin(request("{}", headers))).toBe(allowed),
  );
  it.each([
    '{"title":"a","title":"b"}',
    '{"title":"a","ti\\u0074le":"b"}',
    "[]",
    "null",
    '{"extra":1}',
    '{"title":{}}',
    '{"title":[]}',
    '{"title":',
    "x",
    '{"title":"' + "a".repeat(4100) + '"}',
  ])("rejects duplicate/invalid/bounded body %s", async (body) => {
    await expect(projectBody(request(body), ["title"])).rejects.toMatchObject({
      code: "VALIDATION",
    });
  });
  it("accepts escaped punctuation inside title without false duplicates", async () => {
    expect(
      await projectBody(
        request(JSON.stringify({ title: 'a "title": b, {}' })),
        ["title"],
      ),
    ).toEqual({ title: 'a "title": b, {}' });
  });
  it("rejects non-JSON and cross-site before processing", async () => {
    await expect(
      projectBody(
        request("{}", {
          "Content-Type": "text/plain",
          Origin: "http://localhost:3100",
        }),
        [],
      ),
    ).rejects.toThrow();
    await expect(
      projectBody(request("{}", { Origin: "https://foreign.invalid" }), []),
    ).rejects.toThrow();
  });
  it("cancels an oversized streamed body", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array(4097));
      },
      cancel,
    });
    const r = new Request(url, {
      method: "POST",
      headers: {
        Origin: "http://localhost:3100",
        "Content-Type": "application/json",
      },
      body: stream,
      duplex: "half",
    } as RequestInit);
    await expect(projectBody(r, [])).rejects.toThrow();
    expect(cancel).toHaveBeenCalledOnce();
  });
  it.each([
    "VALIDATION",
    "NOT_FOUND",
    "REVISION_CONFLICT",
    "LIMIT_REACHED",
    "BACKEND_FAILURE",
  ] as const)("caches no %s response", async (code) => {
    const response = await projectHandler(
      async () => {
        throw new ProjectError(code);
      },
      async () => ({ id: "owned" }) as never,
    )(request());
    for (const [k, v] of Object.entries(PROJECT_HEADERS))
      expect(response.headers.get(k)).toBe(v);
    expect(await response.text()).not.toContain("private diagnostic");
  });
  it("applies the full cache contract after the auth wrapper on success", async () => {
    const response = await projectHandler(
      async () => Response.json({ ok: true }),
      async () => ({ id: "owner" }) as never,
    )(request());
    expect(response.status).toBe(200);
    for (const [name, value] of Object.entries(PROJECT_HEADERS))
      expect(response.headers.get(name)).toBe(value);
  });
  it("wraps 401 and unexpected failures with all cache headers", async () => {
    for (const error of [
      new AuthenticationRequiredError(),
      new Error("private diagnostic"),
    ]) {
      const work = vi.fn();
      const r = await projectHandler(work, async () => {
        throw error;
      })(request());
      expect(r.status).toBe(
        error instanceof AuthenticationRequiredError ? 401 : 503,
      );
      expect(work).not.toHaveBeenCalled();
      for (const [k, v] of Object.entries(PROJECT_HEADERS))
        expect(r.headers.get(k)).toBe(v);
      expect(await r.text()).not.toContain("private diagnostic");
    }
  });
});

it("maps Duplicate unsupported to 422 with shared cache headers", async () => {
  const response = await projectHandler(
    async () => {
      throw new ProjectError("PROJECT_UNSUPPORTED");
    },
    async () => ({ id: "owner" }) as never,
  )(request());
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({
    errorCode: "PROJECT_UNSUPPORTED",
    error: "This project's content can't be duplicated.",
  });
  for (const [name, value] of Object.entries(PROJECT_HEADERS))
    expect(response.headers.get(name)).toBe(value);
});
