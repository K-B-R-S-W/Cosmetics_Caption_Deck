import { beforeEach, describe, it, expect, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { projectRepository, PROJECT_COLUMNS } from "./projectServer";
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const id = "00000000-0000-4000-8000-000000000001";
const row = {
  id,
  title: "Name",
  updated_at: "2026-10-27T12:00:00.123456Z",
  version: 1,
  status: "draft",
  source_metadata: {},
};
const rpc = vi.fn(),
  limit = vi.fn(),
  eq = vi.fn(),
  order = vi.fn(),
  or = vi.fn(),
  select = vi.fn(),
  from = vi.fn();
beforeEach(() => {
  vi.resetAllMocks();
  const q = { eq, order, or, limit };
  eq.mockReturnValue(q);
  order.mockReturnValue(q);
  or.mockReturnValue(q);
  select.mockReturnValue(q);
  from.mockReturnValue({ select });
  limit.mockResolvedValue({ data: [], error: null });
  rpc.mockResolvedValue({ data: [row], error: null });
  vi.mocked(createClient).mockResolvedValue({ from, rpc } as never);
});
describe("session-backed project DAL", () => {
  it("applies fresh owner and explicit projection, stable keyset and one extra row", async () => {
    limit.mockResolvedValue({
      data: [row, { ...row, id: "00000000-0000-4000-8000-000000000002" }],
      error: null,
    });
    const cursor = { id, updatedAt: row.updated_at };
    const result = await projectRepository.list("owner", cursor, 1);
    expect(select).toHaveBeenCalledWith(PROJECT_COLUMNS);
    expect(PROJECT_COLUMNS).not.toMatch(/caption_document|owner_id|cleanup|\*/);
    expect(eq).toHaveBeenCalledWith("owner_id", "owner");
    expect(or).toHaveBeenCalledWith(
      `updated_at.lt.${row.updated_at},and(updated_at.eq.${row.updated_at},id.gt.${id})`,
    );
    expect(order.mock.calls).toEqual([
      ["updated_at", { ascending: false }],
      ["id", { ascending: true }],
    ]);
    expect(limit).toHaveBeenCalledWith(2);
    expect(result.projects).toHaveLength(1);
    expect(result.hasMore).toBe(true);
    expect(result.nextCursor).toBeTruthy();
  });
  it("does not equate outage with empty list", async () => {
    limit.mockResolvedValue({ data: null, error: { message: "private" } });
    await expect(
      projectRepository.list("owner", null, 20),
    ).rejects.toMatchObject({ code: "BACKEND_FAILURE" });
  });
  it("returns a genuine empty page without cursor", async () =>
    expect(await projectRepository.list("owner", null, 20)).toEqual({
      projects: [],
      hasMore: false,
      nextCursor: null,
    }));
  it("calls only create/rename RPCs with no owner/document argument", async () => {
    await projectRepository.create("Name");
    await projectRepository.rename(id, 1, "Renamed");
    expect(rpc.mock.calls).toEqual([
      ["create_owned_project", { p_title: "Name" }],
      [
        "rename_owned_project",
        { p_project_id: id, p_expected_revision: 1, p_title: "Renamed" },
      ],
    ]);
    expect(from).not.toHaveBeenCalled();
  });
  it.each(["VALIDATION", "NOT_FOUND", "REVISION_CONFLICT", "LIMIT_REACHED"])(
    "maps exact RPC enum %s",
    async (code) => {
      rpc.mockResolvedValue({
        data: null,
        error: { message: `PROJECT_${code}` },
      });
      await expect(
        projectRepository.rename(id, 1, "Name"),
      ).rejects.toMatchObject({ code });
    },
  );
  it.each(["private sql diagnostic", "prefix PROJECT_NOT_FOUND suffix"])(
    "does not expose arbitrary provider text",
    async (message) => {
      rpc.mockResolvedValue({ data: null, error: { message } });
      await expect(projectRepository.create("Name")).rejects.toMatchObject({
        code: "BACKEND_FAILURE",
      });
    },
  );
  it("rejects malformed RPC result", async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    await expect(projectRepository.create("Name")).rejects.toMatchObject({
      code: "BACKEND_FAILURE",
    });
  });
});
