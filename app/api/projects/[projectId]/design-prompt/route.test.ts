import { beforeEach, describe, expect, it, vi } from "vitest";
import { createProjectDocument } from "@/lib/captions/document";
import { DocumentError } from "@/lib/projects/projectDocument";
import { ProviderKeyError } from "@/lib/providerKeys/config";
import { resetSmartStyleLimitForTests } from "@/lib/security/smartStyleLimit";
import { createDesignPromptPost } from "./route";

const id = "00000000-0000-4000-8000-000000000001";
const good = { changes: [{ op: "set", scope: "words", caption: 1, words: "50% off", from: "top" }] };
const snapshot = (cues = [{ id: "a", startMs: 0, endMs: 2000, text: "now 50% off", words: [] }]) =>
  ({ kind: "current", document: { ...createProjectDocument(), cues } });
const make = (choose = vi.fn().mockResolvedValue(good), load = vi.fn().mockResolvedValue(snapshot())) => ({
  choose, route: createDesignPromptPost({ verify: async () => ({ id: "owner" }) as never, load: load as never, choose }),
});
const call = (route: ReturnType<typeof createDesignPromptPost>, body: unknown, origin = "http://localhost") =>
  route(new Request(`http://localhost/api/projects/${id}/design-prompt`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin, Host: "localhost" }, body: JSON.stringify(body),
  }), { params: Promise.resolve({ projectId: id }) });

beforeEach(() => resetSmartStyleLimitForTests());

describe("POST /api/projects/[id]/design-prompt", () => {
  it("returns instructions for words found in the saved captions", async () => {
    const { route, choose } = make();
    const response = await call(route, { prompt: "  bring the offer from the top " });
    expect(response.status).toBe(200);
    expect((await response.json()).plan.set[0]).toMatchObject({ target: { kind: "words", cueId: "a", from: 1, to: 2 }, style: { from: "top" } });
    expect(choose.mock.calls[0][0].prompt).toBe("bring the offer from the top");
  });
  it("stays closed until there are captions", async () => {
    const { route, choose } = make(undefined, vi.fn().mockResolvedValue(snapshot([])));
    const response = await call(route, { prompt: "modern" });
    expect(response.status).toBe(409);
    expect((await response.json()).errorCode).toBe("CAPTIONS_NEEDED");
    expect(choose).not.toHaveBeenCalled();
  });
  it("refuses empty or long requests, other origins and other people's projects", async () => {
    const { route, choose } = make();
    expect((await call(route, { prompt: " " })).status).toBe(400);
    expect((await call(route, { prompt: "x".repeat(601) })).status).toBe(400);
    expect((await call(route, { prompt: "modern" }, "http://evil.example")).status).toBeGreaterThanOrEqual(400);
    const stranger = make(undefined, vi.fn().mockRejectedValue(new DocumentError("PROJECT_NOT_FOUND")));
    expect((await call(stranger.route, { prompt: "modern" })).status).toBe(404);
    expect(choose).not.toHaveBeenCalled();
    expect(stranger.choose).not.toHaveBeenCalled();
  });
  it("hides failures and reports a bad personal key", async () => {
    expect((await call(make(vi.fn().mockResolvedValue({ changes: [] })).route, { prompt: "a" })).status).toBe(502);
    const failed = await call(make(vi.fn().mockRejectedValue(new Error("secret"))).route, { prompt: "a" });
    expect(JSON.stringify(await failed.json())).not.toContain("secret");
    expect((await call(make(vi.fn().mockRejectedValue(new ProviderKeyError("KEY_REJECTED"))).route, { prompt: "a" })).status).toBe(409);
  });
});
