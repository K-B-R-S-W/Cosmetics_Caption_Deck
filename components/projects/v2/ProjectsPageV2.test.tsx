// @vitest-environment jsdom
import React from "react";
import { renderToString } from "react-dom/server";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectSummary } from "@/lib/projects/projectState";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/components/auth/AccountMenu", () => ({ AccountMenu: () => <div>account</div> }));
import { ProjectsPageV2 } from "./ProjectsPageV2";
import { formatDuration } from "./ProjectTile";

const project = (id: string, title: string): ProjectSummary => ({
  id, title, updatedAt: "2026-12-17T10:00:00Z", revision: 1, status: "draft", source: {},
});
const initialPage = {
  projects: [project("a", "Collagen reel"), project("b", "Serum launch"), project("c", "Blank one")],
  hasMore: false, nextCursor: null,
};
const show = () => render(<ProjectsPageV2 initialPage={initialPage} userEmail="x@test" accountId="u1" deleteEnabled />);
const titles = () => screen.queryAllByRole("link")
  .filter((node) => node.getAttribute("href")?.startsWith("/editor"))
  .map((node) => node.textContent);

beforeEach(() => {
  HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ activity: { a: "ready", b: "generating", c: "empty" } })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("projects page v2", () => {
  it("filters by what each project is doing", async () => {
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Ready" }));
    expect(titles()).toEqual(["Collagen reel"]);
    fireEvent.click(screen.getByRole("button", { name: "In progress" }));
    expect(titles()).toEqual(["Serum launch", "Blank one"]);
    fireEvent.click(screen.getByRole("button", { name: "All projects" }));
    expect(titles()).toHaveLength(3);
  });

  it("searches by title", () => {
    show();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "serum" } });
    expect(titles()).toEqual(["Serum launch"]);
  });

  it("shows every project without tabs when activity cannot load", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 503 })));
    show();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Ready" })).toBeNull();
    expect(titles()).toHaveLength(3);
  });

  it.each([
    ["Rename", "Rename project"],
    ["Duplicate", "Duplicate project?"],
    ["Delete", "Delete project permanently?"],
  ])("opens %s from the card menu", async (action, heading) => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Actions for Collagen reel" }));
    const menu = screen.getByRole("menu", { name: "Actions for Collagen reel", hidden: true });
    fireEvent.click(within(menu).getByRole("menuitem", { name: action, hidden: true }));
    expect(await screen.findByRole("heading", { name: heading, hidden: true })).toBeTruthy();
  });

  it("opens the create dialog from the sidebar", async () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "New project" }));
    expect(await screen.findByLabelText(/Project title/)).toBeTruthy();
  });

  it.each([[undefined, null], [42, "0:42"], [76.8, "1:17"]])("formats %s as %s", (input, output) => {
    expect(formatDuration(input)).toBe(output);
  });
});

describe("the time a project was changed", () => {
  it("is drawn in UTC by the server and in the reader's own time zone in the browser", () => {
    const zone = process.env.TZ;
    process.env.TZ = "Asia/Colombo";
    try {
      const page = <ProjectsPageV2 initialPage={initialPage} userEmail="x@test" accountId="u1" deleteEnabled />;
      expect(renderToString(page)).toMatch(/10:00/);
      const { container } = render(page);
      expect(container.textContent).toMatch(/15:30/);
      expect(container.textContent).not.toMatch(/10:00/);
    } finally {
      if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone;
    }
  });
});
