// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect, vi, beforeEach } from "vitest";
import ProjectsPage, { dynamic, metadata } from "@/app/projects/page";
import ProjectsError from "@/app/projects/error";
import ProjectsLoading from "@/app/projects/loading";
import { requirePageUser } from "@/lib/auth/protectedPage";
import { projectRepository } from "@/lib/projects/projectServer";
vi.mock("@/lib/auth/protectedPage", () => ({ requirePageUser: vi.fn() }));
vi.mock("@/lib/projects/projectServer", () => ({
  projectRepository: { list: vi.fn() },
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
