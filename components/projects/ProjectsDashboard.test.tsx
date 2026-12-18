// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { ProjectsDashboard } from "./ProjectsDashboard";
import { ProjectError, PROJECT_COPY } from "@/lib/projects/projectState";
import { projectClient, ProjectSignedOut } from "@/lib/projects/projectClient";
import { deleteProject } from "@/lib/projects/projectDeletionClient";
import { confirmProjectDeleted } from "@/lib/projects/projectLocalCleanup";
vi.mock("@/lib/projects/projectDeletionClient",async original=>({...await original<typeof import("@/lib/projects/projectDeletionClient")>(),deleteProject:vi.fn()}));
vi.mock("@/lib/projects/projectLocalCleanup",()=>({confirmProjectDeleted:vi.fn(async()=>{})}));
vi.mock("@/lib/projects/projectClient", async (original) => ({
  ...(await original<typeof import("@/lib/projects/projectClient")>()),
  projectClient: {
    list: vi.fn(),
    create: vi.fn(),
    rename: vi.fn(),
    duplicate: vi.fn(),
  },
}));
vi.mock("@/components/auth/AccountMenu", () => ({ AccountMenu: () => <button aria-label="Account menu">Account</button> }));
const push = vi.fn(),
  replace = vi.fn(),
  refresh = vi.fn();
const router = { push, replace, refresh };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const project = {
  id: "11111111-1111-4111-8111-000000000001",
  title: "Owned title",
  revision: 1,
  status: "draft" as const,
  updatedAt: "2026-10-27T12:00:00Z",
  source: {},
};
Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
  configurable: true,
  value() {
    this.open = true;
  },
});
Object.defineProperty(HTMLDialogElement.prototype, "close", {
  configurable: true,
  value() {
    this.open = false;
  },
});
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(projectClient.list).mockResolvedValue({
    projects: [project],
    hasMore: false,
    nextCursor: null,
  });
});
afterEach(cleanup);
describe("projects dashboard", () => {
  it("explicit flag-off keeps Delete disabled with its existing explanation for an owned account", () => {
    render(<ProjectsDashboard accountId="owner-id" deleteEnabled={false} userEmail="owner" initialPage={{projects:[project],hasMore:false,nextCursor:null}}/>);
    const button = screen.getByRole("button", {name:/^Delete$/});
    expect(button).toBeDisabled();
    expect(screen.getByText("Available after cleanup-safe deletion is added")).toBeVisible();
    fireEvent.click(button);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(deleteProject).not.toHaveBeenCalled();
  });
  it.each(["deleted","not-found","conflict","retryable","failed"] as const)("delete %s removes only on success/gone and cleans only confirmed deletion",async kind=>{
    vi.mocked(deleteProject).mockResolvedValue(kind==="deleted"?{kind,receipt:{state:"deleting",revision:2,purgeAfter:"2026-10-29T12:00:00Z"}}:{kind});
    render(<ProjectsDashboard accountId="owner-id" deleteEnabled userEmail="owner" initialPage={{projects:[project],hasMore:false,nextCursor:null}}/>);
    fireEvent.click(screen.getByRole("button",{name:/^Delete$/}));fireEvent.click(screen.getByRole("button",{name:"Delete permanently"}));
    await waitFor(()=>expect(deleteProject).toHaveBeenCalledExactlyOnceWith(project.id,project.revision,expect.any(AbortSignal)));
    if(kind==="deleted"||kind==="not-found") {
      await waitFor(()=>expect(screen.queryByRole("link",{name:project.title})).toBeNull());
      expect(screen.getByText(kind==="deleted"?"Project deleted. Cleanup continues in the background.":"This project is no longer available.")).toBeVisible();
    }else {await waitFor(()=>expect(screen.getByRole("alert")).toBeVisible());expect(screen.getByRole("link",{name:project.title})).toBeVisible();}
    if(kind==="deleted")expect(confirmProjectDeleted).toHaveBeenCalledExactlyOnceWith("owner-id",project.id);else expect(confirmProjectDeleted).not.toHaveBeenCalled();
  });
  it("shows empty state, honest notice and New project", () => {
    render(
      <ProjectsDashboard
        initialPage={{ projects: [], hasMore: false, nextCursor: null }}
        userEmail="owner"
      />,
    );
    const header = screen.getByRole("banner");
    expect(within(header).queryByRole("link", { name: /^Projects$/ })).not.toBeInTheDocument();
    const brand = within(header).getByRole("link", { name: "CaptionDeck home" });
    expect(brand).toHaveTextContent("CaptionDeck");
    expect(brand).toHaveAttribute("href", "/");
    expect(within(header).getByRole("button", { name: "Account menu" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "Projects" })).toBeVisible();
    expect(screen.getByText("No projects yet")).toBeVisible();
    expect(
      screen.queryByText(
        "Saving captions to projects is coming soon. Opening a project starts a fresh editor.",
      ),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New project" })).toBeVisible();
  });
  it("deduplicates pagination rows and uses cursor", async () => {
    render(
      <ProjectsDashboard
        initialPage={{
          projects: [project],
          hasMore: true,
          nextCursor: "cursor",
        }}
        userEmail="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Load more" }));
    await waitFor(() =>
      expect(projectClient.list).toHaveBeenCalledWith(
        "cursor",
        expect.any(AbortSignal),
      ),
    );
    expect(screen.getAllByRole("link", { name: project.title })).toHaveLength(
      1,
    );
  });
  it("clears list and redirects on 401", async () => {
    vi.mocked(projectClient.list).mockRejectedValue(new ProjectSignedOut());
    render(
      <ProjectsDashboard
        initialPage={{ projects: [project], hasMore: false, nextCursor: null }}
        userEmail="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Refresh projects" }));
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/login?next=%2Fprojects"),
    );
    expect(screen.queryByRole("link", { name: project.title })).toBeNull();
  });
  it("preserves list on failure with Retry", async () => {
    vi.mocked(projectClient.list).mockRejectedValue(new Error("private"));
    render(
      <ProjectsDashboard
        initialPage={{ projects: [project], hasMore: false, nextCursor: null }}
        userEmail="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Refresh projects" }));
    expect(await screen.findByRole("alert")).not.toHaveTextContent("private");
    expect(screen.getByRole("link", { name: project.title })).toBeVisible();
    expect(screen.getByRole("button", { name: "Retry" })).toBeVisible();
  });
  it("hides the previous account list immediately on identity change", () => {
    const { rerender } = render(
      <ProjectsDashboard
        initialPage={{ projects: [project], hasMore: false, nextCursor: null }}
        userEmail="old"
      />,
    );
    rerender(
      <ProjectsDashboard
        initialPage={{ projects: [], hasMore: false, nextCursor: null }}
        userEmail="new"
      />,
    );
    expect(screen.queryByRole("link", { name: project.title })).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });
  it("creates, refreshes first page and navigates only after success", async () => {
    vi.mocked(projectClient.create).mockResolvedValue(project);
    render(
      <ProjectsDashboard
        initialPage={{ projects: [], hasMore: false, nextCursor: null }}
        userEmail="owner"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "New project" }));
    fireEvent.submit(document.querySelector("form")!);
    await waitFor(() =>
      expect(push).toHaveBeenCalledWith(`/editor?project=${project.id}`),
    );
    expect(projectClient.list).toHaveBeenCalledWith(
      null,
      expect.any(AbortSignal),
    );
  });
});

describe("dashboard Duplicate", () => {
  const mount = () =>
    render(
      <ProjectsDashboard
        initialPage={{ projects: [project], hasMore: false, nextCursor: null }}
        userEmail="owner"
      />,
    );
  it("inserts the returned copy first without refetch/navigation, suppresses re-entry and focuses status", async () => {
    let finish!: (value: typeof project) => void;
    vi.mocked(projectClient.duplicate).mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    mount();
    const opener = screen.getByRole("button", {
      name: "Duplicate Owned title",
    });
    fireEvent.click(opener);
    const confirm = within(screen.getByRole("dialog")).getByRole("button", {
      name: "Duplicate",
    });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(projectClient.duplicate).toHaveBeenCalledTimes(1);
    expect(confirm).toBeDisabled();
    expect(opener).toBeDisabled();
    const copy = {
      ...project,
      id: "11111111-1111-4111-8111-000000000002",
      title: "Owned title (copy)",
    };
    finish(copy);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      within(screen.getAllByRole("listitem")[0]).getByRole("link"),
    ).toHaveTextContent(copy.title);
    expect(projectClient.list).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("status")).toHaveTextContent(
      'Created "Owned title (copy)".',
    );
    expect(screen.getByRole("status")).toHaveFocus();
    expect(
      screen
        .getAllByRole("button", { name: "Delete" })
        .every((b) => b.hasAttribute("disabled")),
    ).toBe(true);
  });
  it.each([
    "NOT_FOUND",
    "LIMIT_REACHED",
    "PROJECT_UNSUPPORTED",
    "BACKEND_FAILURE",
  ] as const)(
    "keeps %s error visible, re-enables actions and retains the original row",
    async (code) => {
      vi.mocked(projectClient.duplicate).mockRejectedValue(
        new ProjectError(code),
      );
      mount();
      fireEvent.click(
        screen.getByRole("button", { name: "Duplicate Owned title" }),
      );
      fireEvent.click(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: "Duplicate",
        }),
      );
      await waitFor(() =>
        expect(screen.getByRole("status")).toHaveTextContent(
          PROJECT_COPY[code],
        ),
      );
      expect(screen.getByRole("dialog")).toBeVisible();
      expect(
        screen.getByRole("button", { name: "Duplicate Owned title" }),
      ).toBeEnabled();
      expect(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: "Duplicate",
        }),
      ).toBeEnabled();
      expect(screen.getByRole("link", { name: "Owned title" })).toBeVisible();
    },
  );
  it("Cancel sends nothing and returns focus to the originating button", () => {
    mount();
    const opener = screen.getByRole("button", {
      name: "Duplicate Owned title",
    });
    fireEvent.click(opener);
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Creates a copy with the same captions and its own copy of the saved video. Transcription jobs are not copied.",
    );
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel.parentElement).toHaveClass("cd-dialog-actions");
    fireEvent.click(cancel);
    expect(projectClient.duplicate).not.toHaveBeenCalled();
    expect(opener).toHaveFocus();
  });
  it("401 follows the existing signed-out path and clears rows", async () => {
    vi.mocked(projectClient.duplicate).mockRejectedValue(
      new ProjectSignedOut(),
    );
    mount();
    fireEvent.click(
      screen.getByRole("button", { name: "Duplicate Owned title" }),
    );
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Duplicate",
      }),
    );
    await waitFor(() =>
      expect(replace).toHaveBeenCalledWith("/login?next=%2Fprojects"),
    );
    expect(screen.queryByRole("link", { name: "Owned title" })).toBeNull();
  });
});
