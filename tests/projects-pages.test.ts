// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ProjectsPage, { dynamic, metadata } from "@/app/projects/page";
import ProjectsError from "@/app/projects/error";
import ProjectsLoading from "@/app/projects/loading";
import { requirePageUser } from "@/lib/auth/protectedPage";
import { projectRepository } from "@/lib/projects/projectServer";
import EditorPage from "@/app/editor/page";
import { projectPersistenceRepository } from "@/lib/projects/projectPersistenceServer";
vi.mock("@/lib/auth/protectedPage", () => ({ requirePageUser: vi.fn() }));
vi.mock("@/lib/projects/projectServer", () => ({
  projectRepository: { list: vi.fn() },
}));
vi.mock("@/lib/projects/projectPersistenceServer", () => ({
  projectPersistenceRepository: { load: vi.fn() },
}));
vi.mock("@/components/editor/EditorClient", () => ({
  EditorClient: () =>
    createElement("div", { className: "editor-must-not-mount" }),
}));
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(requirePageUser).mockResolvedValue({
    id: "owner",
    email: "staff@example.test",
  } as never);
  vi.mocked(projectRepository.list).mockResolvedValue({
    projects: [],
    hasMore: false,
    nextCursor: null,
  });
});
describe("projects page boundary", () => {
  it.each(["unsupported", "invalid"] as const)(
    "owned %s documents render only the read-only panel",
    async (kind) => {
      vi.mocked(projectPersistenceRepository.load).mockResolvedValue({
        id: "11111111-1111-4111-8111-000000000001",
        title: "Owned",
        revision: 1,
        updatedAt: "2026-10-28T00:00:00Z",
        sourceMetadata: {},
        status: "draft",
        kind,
        reason: "DOCUMENT_INVALID",
      });
      const element = await EditorPage({
        searchParams: Promise.resolve({
          project: "11111111-1111-4111-8111-000000000001",
        }),
      });
      const html = renderToStaticMarkup(element);
      expect(html).toContain("Project cannot be opened for editing");
      expect(html).toContain('href="/projects"');
      expect(html).not.toContain("editor-must-not-mount");
      expect(projectPersistenceRepository.load).toHaveBeenCalledWith(
        "11111111-1111-4111-8111-000000000001",
        "owner",
      );
    },
  );
  it("guards before data and preserves projects login target", async () => {
    vi.mocked(requirePageUser).mockRejectedValue(
      new Error("REDIRECT:/login?next=%2Fprojects"),
    );
    await expect(ProjectsPage()).rejects.toThrow(
      "REDIRECT:/login?next=%2Fprojects",
    );
    expect(requirePageUser).toHaveBeenCalledWith("/projects");
    expect(projectRepository.list).not.toHaveBeenCalled();
  });
  it("passes only the owned list and verified account", async () => {
    const element = await ProjectsPage();
    expect(projectRepository.list).toHaveBeenCalledWith("owner", null, 20);
    expect(element.props.initialPage.projects).toEqual([]);
    expect(element.props.userEmail).toBe("staff@example.test");
    expect(dynamic).toBe("force-dynamic");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
  it("propagates data failure to a safe error boundary rather than empty state", async () => {
    vi.mocked(projectRepository.list).mockRejectedValue(new Error("private"));
    await expect(ProjectsPage()).rejects.toThrow("private");
    const html = renderToStaticMarkup(
      createElement(ProjectsError, {
        error: new Error("private"),
        reset: () => {},
      }),
    );
    expect(html).not.toContain("private");
    expect(html).toContain("Retry");
    expect(html).not.toContain("No projects yet");
  });
  it("initial skeleton is busy with polite status", () => {
    const html = renderToStaticMarkup(createElement(ProjectsLoading));
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('role="status"');
  });
});
