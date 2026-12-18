import { describe, expect, it, vi } from "vitest";
import { authorized, createCleanupGet } from "./route";

const SECRET = "a-long-enough-cron-secret";
const report = { mode: "dry-run", at: "x", warning: 0, expired: [], skippedActiveJob: 0, orphanProjects: 0, strayObjects: 0, removedObjects: 0 };
const call = (h: ReturnType<typeof createCleanupGet>, auth?: string) => h(new Request("https://x.test/api/internal/cleanup/projects", { headers: auth ? { authorization: auth } : {} }));

describe("cleanup route", () => {
  it("rejects missing, wrong and short secrets without running", async () => {
    const run = vi.fn(async () => report as never);
    const handler = createCleanupGet(run, () => SECRET);
    expect((await call(handler)).status).toBe(401);
    expect((await call(handler, "Bearer nope")).status).toBe(401);
    expect((await call(handler, `Basic ${SECRET}`)).status).toBe(401);
    expect((await call(createCleanupGet(run, () => "short"), "Bearer short")).status).toBe(401);
    expect((await call(createCleanupGet(run, () => undefined), "Bearer anything")).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });
  it("runs with the right secret and returns the report", async () => {
    const run = vi.fn(async () => report as never);
    const response = await call(createCleanupGet(run, () => SECRET), `Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ mode: "dry-run" });
    expect(run).toHaveBeenCalledTimes(1);
  });
  it("hides the reason when the job fails", async () => {
    const handler = createCleanupGet(async () => { throw new Error("secret detail"); }, () => SECRET);
    const response = await call(handler, `Bearer ${SECRET}`);
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain("secret detail");
  });
  it("compares secrets safely", () => {
    expect(authorized(`Bearer ${SECRET}`, SECRET)).toBe(true);
    expect(authorized(`Bearer ${SECRET}x`, SECRET)).toBe(false);
  });
});
