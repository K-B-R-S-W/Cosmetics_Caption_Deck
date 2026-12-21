import { beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentError } from "@/lib/projects/projectDocument";
import { ProviderKeyError } from "@/lib/providerKeys/config";
import { resetSmartStyleLimitForTests } from "@/lib/security/smartStyleLimit";
import { createDesignPromptPost } from "./route";

const id = "00000000-0000-4000-8000-000000000001";
const good = { layout: "two-level", look: "neon", motion: "pop", zoom: true, progress: false, background: "off", sound: false };
const make = (choose = vi.fn().mockResolvedValue(good), load = vi.fn().mockResolvedValue({})) => ({
  choose, route: createDesignPromptPost({ verify: async () => ({ id: "owner" }) as never, load: load as never, choose }),
});
const call = (route: ReturnType<typeof createDesignPromptPost>, body: unknown, origin = "http://localhost") =>
  route(new Request(`http://localhost/api/projects/${id}/design-prompt`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: origin, Host: "localhost" }, body: JSON.stringify(body),
  }), { params: Promise.resolve({ projectId: id }) });

beforeEach(() => resetSmartStyleLimitForTests());

describe("POST /api/projects/[id]/design-prompt", () => {
  it("returns a design built from our parts", async () => {
    const { route, choose } = make();
    const response = await call(route, { prompt: "  make it modern " });
    expect(response.status).toBe(200);
    expect((await response.json()).choice).toEqual(good);
    expect(choose.mock.calls[0][0]).toBe("make it modern");
  });
  it("refuses empty or long requests, other origins and other people's projects", async () => {
    const { route, choose } = make();
    expect((await call(route, { prompt: " " })).status).toBe(400);
    expect((await call(route, { prompt: "x".repeat(301) })).status).toBe(400);
    expect((await call(route, { prompt: "modern" }, "http://evil.example")).status).toBeGreaterThanOrEqual(400);
    const stranger = make(undefined, vi.fn().mockRejectedValue(new DocumentError("PROJECT_NOT_FOUND")));
    expect((await call(stranger.route, { prompt: "modern" })).status).toBe(404);
    expect(choose).not.toHaveBeenCalled();
    expect(stranger.choose).not.toHaveBeenCalled();
  });
  it("hides failures and reports a bad personal key", async () => {
    expect((await call(make(vi.fn().mockResolvedValue({ layout: "nope" })).route, { prompt: "a" })).status).toBe(502);
    const failed = await call(make(vi.fn().mockRejectedValue(new Error("secret"))).route, { prompt: "a" });
    expect(JSON.stringify(await failed.json())).not.toContain("secret");
    expect((await call(make(vi.fn().mockRejectedValue(new ProviderKeyError("KEY_REJECTED"))).route, { prompt: "a" })).status).toBe(409);
  });
});
