import { describe, expect, it, vi } from "vitest";

import { AuthenticationRequiredError } from "@/lib/auth/session";
import type { SavedDesignRepository } from "@/lib/captions/savedDesignServer";
import { allowSmartStyleCall, resetSmartStyleLimitForTests } from "@/lib/security/smartStyleLimit";
import { createSavedDesignsGet, createSavedDesignsPost } from "./route";
import { createSavedDesignDelete } from "./[designId]/route";

const user = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" } as never;
const verify = async () => user;
const repo = (overrides: Partial<SavedDesignRepository>) => ({ list: vi.fn(), save: vi.fn(), remove: vi.fn(), ...overrides }) as SavedDesignRepository;
const post = (body: unknown) => new Request("http://localhost/api/saved-designs", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

describe("saved designs routes", () => {
  it("needs a signed-in person before touching storage", async () => {
    const list = vi.fn();
    const response = await createSavedDesignsGet({ verify: async () => { throw new AuthenticationRequiredError(); }, repository: repo({ list }) })(new Request("http://localhost/api/saved-designs"));
    expect(response.status).toBe(401);
    expect(list).not.toHaveBeenCalled();
  });
  it("says when the account store is not switched on, so the browser is used", async () => {
    const response = await createSavedDesignsGet({ verify, repository: repo({ list: async () => ({ error: "unavailable" }) }) })(new Request("http://localhost/api/saved-designs"));
    expect(response.status).toBe(503);
    expect((await response.json()).errorCode).toBe("SAVED_DESIGNS_UNAVAILABLE");
  });
  it("saves a checked design under a clean name, for the signed-in person only", async () => {
    const save = vi.fn(async (_owner: string, name: string, design: unknown) => ({ data: { id: "x", name, design, updatedAt: "t" } }));
    const response = await createSavedDesignsPost({ verify, repository: repo({ save: save as never }) })(post({ name: "  Offer   day ", design: { look: "neon", layout: "nope", all: { color: "#FF0000", junk: 1 } } }));
    expect(response.status).toBe(201);
    expect(save).toHaveBeenCalledWith("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", "Offer day", expect.objectContaining({ look: "neon", layout: "standard", all: { color: "#ff0000" } }));
  });
  it("refuses a design without a name, and reports the limit", async () => {
    const save = vi.fn(async () => ({ error: "limit" as const }));
    const handler = createSavedDesignsPost({ verify, repository: repo({ save }) });
    expect((await handler(post({ name: " ", design: {} }))).status).toBe(400);
    expect((await handler(post({ name: "A", design: {} }))).status).toBe(409);
  });
  it("deletes only a well-formed id", async () => {
    const remove = vi.fn(async () => ({ data: true as const }));
    const handler = createSavedDesignDelete({ verify, repository: repo({ remove }) });
    const request = new Request("http://localhost/api/saved-designs/x", { method: "DELETE" });
    expect((await handler(request, { params: Promise.resolve({ designId: "nope" }) })).status).toBe(404);
    const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    expect((await handler(request, { params: Promise.resolve({ designId: id }) })).status).toBe(204);
    expect(remove).toHaveBeenCalledWith("aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", id);
  });
});

describe("shared Smart Styles limit", () => {
  it("uses the database answer when there is one, and memory when not", async () => {
    resetSmartStyleLimitForTests();
    expect(await allowSmartStyleCall("u", async () => false)).toBe(false);
    for (let i = 0; i < 12; i += 1) expect(await allowSmartStyleCall("u", async () => null)).toBe(true);
    expect(await allowSmartStyleCall("u", async () => { throw new Error("down"); })).toBe(false);
    expect(await allowSmartStyleCall("u", async () => true)).toBe(true);
  });
});
