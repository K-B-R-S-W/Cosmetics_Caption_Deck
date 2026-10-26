import { expect, it, vi } from "vitest";
import type { User } from "@supabase/supabase-js";
import { createCancelPost } from "./route";
const jobId = "22222222-2222-4222-8222-222222222222";
it.each(["reserved","uploading","queued","waiting","processing","retrying","cancelled","completed","failed","timed_out"])("returns the server's final state for %s", async (state) => {
  const final = ["completed","failed","timed_out"].includes(state) ? state : "cancelled";
  const cancel = vi.fn().mockResolvedValue(final);
  const post = createCancelPost({ verify: async () => ({ id: "owner" }) as User, cancel });
  const response = await post(new Request("http://localhost/cancel", { method: "POST" }), { params: Promise.resolve({ jobId }) });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ job: { id: jobId, status: final } });
  expect(cancel).toHaveBeenCalledWith("owner",jobId);
});
it("does not expose database errors", async () => {
  const post = createCancelPost({ verify: async () => ({ id: "owner" }) as User, cancel: async () => { throw new Error("private value"); } });
  const response = await post(new Request("http://localhost/cancel", { method: "POST" }), { params: Promise.resolve({ jobId }) });
  expect(response.status).toBe(500);
  expect(JSON.stringify(await response.json())).not.toContain("private value");
});
