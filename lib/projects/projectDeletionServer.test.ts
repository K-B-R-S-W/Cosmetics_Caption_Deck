import { expect, it, vi, beforeEach } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { projectDeletionRepository } from "./projectDeletionServer";
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const rpc = vi.fn();
beforeEach(() => {
  vi.mocked(createClient).mockResolvedValue({ rpc } as never);
  rpc.mockResolvedValue({
    data: [
      { state: "deleting", revision: 2, purge_after: "2026-10-29T10:00:00Z" },
    ],
    error: null,
  });
});
it("uses only session RPCs and returns identical receipts on retry", async () => {
  const first = await projectDeletionRepository.remove("id", 1);
  expect(await projectDeletionRepository.remove("id", 1)).toEqual(first);
  expect(await projectDeletionRepository.status("id")).toEqual(first);
  expect(rpc.mock.calls).toEqual([
    ["delete_owned_project", { p_project_id: "id", p_expected_revision: 1 }],
    ["delete_owned_project", { p_project_id: "id", p_expected_revision: 1 }],
    ["project_deletion_status", { p_project_id: "id" }],
  ]);
});
it("maps RPC errors without raw diagnostics", async () => {
  rpc.mockResolvedValue({ data: null, error: { message: "private" } });
  await expect(projectDeletionRepository.status("id")).rejects.toMatchObject({
    code: "BACKEND_FAILURE",
  });
});
