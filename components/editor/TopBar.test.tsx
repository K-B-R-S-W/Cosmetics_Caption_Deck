// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TopBar } from "./TopBar";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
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
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("TopBar history controls", () => {
  it("enables and disables undo and redo from history state", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();
    const { rerender } = render(
      <TopBar
        hasCaptions={false}
        projectTitle="History test"
        canUndo={false}
        canRedo={false}
        onUndo={onUndo}
        onRedo={onRedo}
      />,
    );

    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Redo" })).toBeDisabled();

    rerender(
      <TopBar
        hasCaptions={false}
        projectTitle="History test"
        canUndo
        canRedo
        onUndo={onUndo}
        onRedo={onRedo}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));

    expect(onUndo).toHaveBeenCalledOnce();
    expect(onRedo).toHaveBeenCalledOnce();
  });

  it("keeps account actions reachable and restores focus after Escape", () => {
    render(
      <TopBar
        hasCaptions={false}
        projectTitle="Menu test"
        userEmail="ravindu@example.com"
        canExport
      />,
    );
    const account = screen.getByRole("button", { name: "Account menu" });
    fireEvent.click(account);

    expect(screen.getByRole("menu", { name: "Account options" })).toBeVisible();
    expect(screen.getByText("ravindu@example.com")).toBeVisible();
    expect(
      screen.getByRole("radiogroup", { name: "Interface theme selection" }),
    ).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Export MP4" })).toBeVisible();

    fireEvent.keyDown(screen.getByRole("menu", { name: "Account options" }), {
      key: "Escape",
    });
    expect(
      screen.queryByRole("menu", { name: "Account options" }),
    ).not.toBeInTheDocument();
    expect(account).toHaveFocus();
  });
});

describe("Projects leave confirmation", () => {
  it.each(["Projects", "Go to projects"])(
    "uses a direct native %s link when no captions exist",
    (name) => {
      render(<TopBar hasCaptions={false} projectTitle="Empty" />);
      expect(screen.getByRole("link", { name })).toHaveAttribute(
        "href",
        "/projects",
      );
      fireEvent.click(screen.getByRole("link", { name }));
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );
  it.each(["Projects", "Go to projects"])(
    "%s: Stay and Escape restore link focus; Leave navigates",
    async (name) => {
      render(<TopBar hasCaptions projectTitle="Captions" />);
      const link = screen.getByRole("link", { name });
      fireEvent.click(link);
      expect(screen.getByRole("dialog")).toHaveTextContent(
        "Captions in this editor are not saved. Leave anyway?",
      );
      fireEvent.click(screen.getByRole("button", { name: "Stay" }));
      expect(link).toHaveFocus();
      fireEvent.click(link);
      fireEvent(
        screen.getByRole("dialog"),
        new Event("cancel", { bubbles: true, cancelable: true }),
      );
      expect(link).toHaveFocus();
      expect(push).not.toHaveBeenCalled();
      fireEvent.click(link);
      fireEvent.click(screen.getByRole("button", { name: "Leave" }));
      expect(push).toHaveBeenCalledWith("/projects");
    },
  );
});

describe("owned-project leave and title contract", () => {
  it.each(["Projects", "Go to projects"])(
    "clean owned %s link does not warn even with captions",
    (name) => {
      render(
        <TopBar
          hasCaptions
          projectTitle="Saved"
          unsavedProjectChanges={false}
          saveStatus={<span>Saved</span>}
        />,
      );
      fireEvent.click(screen.getByRole("link", { name }));
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );
  it.each(["Projects", "Go to projects"])(
    "dirty owned %s link warns even with no cues, preserving Stay/Escape focus",
    (name) => {
      render(
        <TopBar
          hasCaptions={false}
          projectTitle="Dirty"
          unsavedProjectChanges
          saveStatus={<span>Unsaved changes</span>}
        />,
      );
      const link = screen.getByRole("link", { name });
      fireEvent.click(link);
      expect(screen.getByRole("dialog")).toHaveTextContent(
        "Some changes are not saved yet. Leave anyway?",
      );
      fireEvent.click(screen.getByRole("button", { name: "Stay" }));
      expect(link).toHaveFocus();
      fireEvent.click(link);
      fireEvent(
        screen.getByRole("dialog"),
        new Event("cancel", { cancelable: true }),
      );
      expect(link).toHaveFocus();
      fireEvent.click(link);
      fireEvent.click(screen.getByRole("button", { name: "Leave" }));
      expect(push).toHaveBeenCalledWith("/projects");
    },
  );
  it("links the typed invalid title to its associated error", () => {
    render(
      <TopBar
        hasCaptions={false}
        projectTitle=""
        titleError="Enter a title of 1 to 120 characters"
      />,
    );
    expect(screen.getByLabelText("Project title")).toHaveAccessibleDescription(
      "Enter a title of 1 to 120 characters",
    );
    expect(screen.getByLabelText("Project title")).toHaveAttribute(
      "aria-invalid",
      "true",
    );
  });
});
