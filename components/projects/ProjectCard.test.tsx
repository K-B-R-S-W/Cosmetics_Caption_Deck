// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { ProjectCard } from "./ProjectCard";
const project = {
  id: "11111111-1111-4111-8111-000000000001",
  title: "Long title",
  revision: 1,
  status: "draft" as const,
  updatedAt: "2026-10-27T12:00:00Z",
  source: {},
};
afterEach(cleanup);
describe("project card", () => {
  it("keeps native Open link separate from actions and truthful metadata", () => {
    const rename = vi.fn();
    render(<ProjectCard project={project} onRename={rename} />);
    const link = screen.getByRole("link", { name: project.title });
    expect(link).toHaveAttribute("href", `/editor?project=${project.id}`);
    expect(link.querySelector("button")).toBeNull();
    expect(screen.getByText("Local source not attached")).toBeVisible();
    expect(document.querySelector("time")).toHaveAttribute(
      "dateTime",
      project.updatedAt,
    );
    fireEvent.click(
      screen.getByRole("button", { name: `Rename ${project.title}` }),
    );
    expect(rename).toHaveBeenCalledWith(project);
  });
  it("shows disabled Delete with adjacent readable explanation and no image", () => {
    render(<ProjectCard project={project} onRename={() => {}} />);
    expect(screen.getByRole("button", { name: "Delete" })).toBeDisabled();
    expect(
      screen.getByText("Available after cleanup-safe deletion is added"),
    ).toBeVisible();
    expect(document.querySelector("img")).toBeNull();
  });
  it("bounds source display and never renders arbitrary paths", () => {
    render(
      <ProjectCard
        project={{
          ...project,
          source: {
            fileName: "https://secret.invalid",
            duration: 2,
            width: 1920,
            height: 1080,
          },
        }}
        onRename={() => {}}
      />,
    );
    expect(screen.queryByText(/secret.invalid/)).toBeNull();
    expect(screen.getByText(/1920 x 1080/)).toBeVisible();
  });
});
