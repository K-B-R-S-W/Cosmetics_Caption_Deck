import { describe, expect, it, vi } from "vitest";

import { requireOwnedProject } from "./projectAccess";

describe("requireOwnedProject", () => {
  it.each([
    ["missing", null],
    [
      "foreign",
      {
        id: "00000000-0000-4000-8000-000000000002",
        owner_id: "00000000-0000-4000-8000-000000000003",
      },
    ],
  ])("returns the same denial for a %s project", async (_kind, project) => {
    const reader = { findOwnedProject: vi.fn().mockResolvedValue(project) };
    await expect(
      requireOwnedProject(
        reader,
        "00000000-0000-4000-8000-000000000002",
        "00000000-0000-4000-8000-000000000001",
      ),
    ).rejects.toEqual(
      expect.objectContaining({
        code: "PROJECT_NOT_FOUND",
        status: 404,
        message: "Project not found",
      }),
    );
    expect(reader.findOwnedProject).toHaveBeenCalledExactlyOnceWith(
      "00000000-0000-4000-8000-000000000002",
      "00000000-0000-4000-8000-000000000001",
    );
  });

  it("returns an owned project", async () => {
    const project = {
      id: "00000000-0000-4000-8000-000000000002",
      owner_id: "00000000-0000-4000-8000-000000000001",
    };
    const reader = { findOwnedProject: vi.fn().mockResolvedValue(project) };
    await expect(
      requireOwnedProject(reader, project.id, project.owner_id),
    ).resolves.toEqual(project);
    expect(reader.findOwnedProject).toHaveBeenCalledExactlyOnceWith(
      project.id,
      project.owner_id,
    );
  });
});
