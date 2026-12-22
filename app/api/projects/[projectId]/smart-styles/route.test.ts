import { beforeEach, describe, expect, it, vi } from "vitest";
import { createProjectDocument } from "@/lib/captions/document";
import { AuthenticationRequiredError } from "@/lib/auth/session";
import { DocumentError } from "@/lib/projects/projectDocument";
import { ProviderKeyError } from "@/lib/providerKeys/config";
import { createSmartStylesPost } from "./route";
import { resetSmartStyleLimitForTests } from "@/lib/security/smartStyleLimit";

const id = "00000000-0000-4000-8000-000000000001";
const user = { id: "owner" } as never;
const doc = createProjectDocument({
  cues: [{ id: "a", startMs: 0, endMs: 2000, text: "Big sale today", words: [] }],
});
const snapshot = { id, kind: "current", document: doc } as never;
const call = (route: ReturnType<typeof createSmartStylesPost>, body: unknown = { layerId: "base" }) =>
  route(new Request(`http://localhost/api/projects/${id}/smart-styles`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "http://localhost", Host: "localhost" },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ projectId: id }) });
const make = (suggest = vi.fn().mockResolvedValue({ cues: [{ id: "a", words: [{ i: 0, score: 0.9 }, { i: 9, score: 1 }], line: 0.4 }, { id: "zzz", words: [{ i: 0, score: 1 }], line: 1 }] }),
  load = vi.fn().mockResolvedValue(snapshot)) =>
  ({ suggest, load, route: createSmartStylesPost({ verify: async () => user, load, suggest }) });

beforeEach(() => resetSmartStyleLimitForTests());

describe("POST /api/projects/[id]/smart-styles", () => {
  it("sends only caption ids and text, and keeps only valid marks", async () => {
    const { route, suggest } = make();
    const response = await call(route);
    expect(response.status).toBe(200);
    expect(suggest.mock.calls[0][0]).toEqual([{ id: "a", text: "Big sale today" }]);
    expect((await response.json()).marks).toEqual([{ cueId: "a", line: 0.4, words: [{ i: 0, w: "Big", score: 0.9 }] }]);
  });
  it("needs a signed-in person", async () => {
    const route = createSmartStylesPost({ verify: async () => { throw new AuthenticationRequiredError(); }, suggest: vi.fn() });
    expect((await call(route)).status).toBe(401);
  });
  it("treats someone else's project as not found and never calls Gemini", async () => {
    const { route, suggest } = make(undefined, vi.fn().mockRejectedValue(new DocumentError("PROJECT_NOT_FOUND")));
    expect((await call(route)).status).toBe(404);
    expect(suggest).not.toHaveBeenCalled();
  });
  it("rejects another origin and an unknown layer", async () => {
    const { route } = make();
    const other = await route(new Request(`http://localhost/api/projects/${id}/smart-styles`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: "http://evil.example", Host: "localhost" }, body: "{}",
    }), { params: Promise.resolve({ projectId: id }) });
    expect(other.status).toBeGreaterThanOrEqual(400);
    expect((await call(route, { layerId: "nope" })).status).toBe(404);
  });
  it("tells the person when their own key is refused", async () => {
    const { route, suggest } = make(vi.fn().mockRejectedValue(new ProviderKeyError("KEY_REJECTED")));
    const response = await call(route);
    expect(response.status).toBe(409);
    expect((await response.json()).errorCode).toBe("KEY_REJECTED");
    expect(suggest.mock.calls[0][2]).toBe("owner");
  });
  it("sends Sinhala words through and keeps them on their positions", async () => {
    const text = "අද විතරක් 50% discount එකක්";
    const sinhala = { id, kind: "current", document: createProjectDocument({ cues: [{ id: "a", startMs: 0, endMs: 2000, text, words: [] }] }) } as never;
    const { route } = make(vi.fn().mockResolvedValue({ cues: [{ id: "a", words: [{ i: 1, score: 0.8 }], line: 0 }] }), vi.fn().mockResolvedValue(sinhala));
    expect((await (await call(route)).json()).marks[0].words).toEqual([{ i: 1, w: "විතරක්", score: 0.8 }]);
  });
  it("fails quietly when Gemini fails, and limits repeats", async () => {
    const failing = make(vi.fn().mockRejectedValue(new Error("secret upstream detail")));
    const bad = await call(failing.route);
    expect(bad.status).toBe(502);
    expect(JSON.stringify(await bad.json())).not.toContain("secret");
    resetSmartStyleLimitForTests();
    const { route } = make();
    for (let n = 0; n < 12; n += 1) expect((await call(route)).status).toBe(200);
    expect((await call(route)).status).toBe(429);
  });
});
