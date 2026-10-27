import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient } from "@/lib/supabase/server";
import { requireSessionOwnedProject } from "./projectAccessServer";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const projectId = "00000000-0000-4000-8000-000000000001";
const ownerId = "00000000-0000-4000-8000-000000000002";
const maybeSingle = vi.fn();
const eq = vi.fn();
const select = vi.fn();
const from = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  eq.mockReturnValue({ eq, maybeSingle });
  select.mockReturnValue({ eq });
  from.mockReturnValue({ select });
  vi.mocked(createClient).mockResolvedValue({ from } as unknown as Awaited<
    ReturnType<typeof createClient>
  >);
});
describe("session-owned project adapter", () => {
  it("reads only explicit ownership fields with both filters", async () => {
    const data = { id: projectId, owner_id: ownerId };
    maybeSingle.mockResolvedValue({ data, error: null });
    expect(await requireSessionOwnedProject(projectId, ownerId)).toEqual(data);
    expect(createClient).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("projects");
    expect(select).toHaveBeenCalledWith("id,owner_id");
    expect(eq.mock.calls).toEqual([
      ["id", projectId],
      ["owner_id", ownerId],
    ]);
  });
  it.each([null, { id: projectId, owner_id: "foreign" }])(
    "denies missing/foreign identically: %j",
    async (data) => {
      maybeSingle.mockResolvedValue({ data, error: null });
      await expect(
        requireSessionOwnedProject(projectId, ownerId),
      ).rejects.toMatchObject({ code: "PROJECT_NOT_FOUND", status: 404 });
    },
  );
  it.each([
    "",
    "garbage",
    "' OR true",
    "00000000-0000-4000-8000-000000000001/other",
  ])("denies malformed identifiers without querying: %s", async (id) => {
    await expect(requireSessionOwnedProject(id, ownerId)).rejects.toMatchObject(
      { code: "PROJECT_NOT_FOUND" },
    );
    expect(createClient).not.toHaveBeenCalled();
  });
  it("does not turn backend errors into ownership denials or expose details", async () => {
    maybeSingle.mockResolvedValue({
      data: null,
      error: { message: "private database diagnostic" },
    });
    await expect(
      requireSessionOwnedProject(projectId, ownerId),
    ).rejects.toThrow(/^PROJECT_LOOKUP_FAILED$/);
  });
});
