// @vitest-environment jsdom

import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TopBar } from "./TopBar";

const push = vi.fn();
const realSignOut = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/app/auth/actions", () => ({ signOut: realSignOut }));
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
  it.each(["Go to projects"])(
    "uses a direct native %s link when no captions exist",
    (name) => {
      render(<TopBar hasCaptions={false} projectTitle="Empty" />);
      expect(screen.queryByRole("link", { name: /^Projects$/ })).toBeNull();
      expect(screen.getByRole("link", { name })).toHaveAttribute(
        "href",
        "/projects",
      );
      fireEvent.click(screen.getByRole("link", { name }));
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );
  it.each(["Go to projects"])(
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
  it.each(["Go to projects"])(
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
  it.each(["Go to projects"])(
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
      fireEvent.click(screen.getByRole("button", { name: "Leave anyway" }));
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

describe("controlled owned exits", () => {
  it.each(["saved", "failed", "conflict", "signed-out", "timeout"] as const)(
    "Save and leave navigates only for %s",
    async (result) => {
      const flush = vi.fn(async () => result);
      render(
        <TopBar
          hasCaptions
          projectTitle="Title"
          unsavedProjectChanges
          flushAndWait={flush}
        />,
      );
      fireEvent.click(screen.getByRole("link", { name: "Go to projects" }));
      const dialog = screen.getByRole("dialog");
      expect(
        within(dialog)
          .getAllByRole("button")
          .map((button) => button.textContent?.trim())
          .slice(-3),
      ).toEqual(["Save and leave", "Leave anyway", "Stay"]);
      fireEvent.click(screen.getByRole("button", { name: "Save and leave" }));
      await waitFor(() => expect(flush).toHaveBeenCalledOnce());
      if (result === "saved")
        await waitFor(() => expect(push).toHaveBeenCalledWith("/projects"));
      else {
        await waitFor(() =>
          expect(within(dialog).getByRole("status")).toBeVisible(),
        );
        expect(push).not.toHaveBeenCalled();
        expect(
          screen.getByRole("button", { name: "Leave anyway" }),
        ).toBeEnabled();
      }
    },
  );
  it.each(["Stay", "Sign out anyway", "Save and sign out"])(
    "owned sign-out: %s",
    async (action) => {
      const halt = vi.fn(),
        flush = vi.fn(async () => "saved" as const);
      render(
        <TopBar
          hasCaptions
          projectTitle="Title"
          unsavedProjectChanges
          haltForSignOut={halt}
          flushAndWait={flush}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
      expect(realSignOut).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: action }));
      if (action === "Stay") {
        await waitFor(() =>
          expect(
            screen.getByRole("menuitem", { name: "Sign out" }),
          ).toBeEnabled(),
        );
        expect(halt).not.toHaveBeenCalled();
        expect(realSignOut).not.toHaveBeenCalled();
      } else {
        await waitFor(() => expect(realSignOut).toHaveBeenCalledOnce());
        expect(halt).toHaveBeenCalledOnce();
        expect(halt.mock.invocationCallOrder[0]).toBeLessThan(
          realSignOut.mock.invocationCallOrder[0],
        );
        expect(flush).toHaveBeenCalledTimes(
          action === "Save and sign out" ? 1 : 0,
        );
      }
    },
  );
  it("failed save-and-sign-out cancels pending, stays and permits sign out anyway", async () => {
    const halt = vi.fn();
    render(
      <TopBar
        hasCaptions
        projectTitle="Title"
        unsavedProjectChanges
        haltForSignOut={halt}
        flushAndWait={async () => "failed"}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    fireEvent.click(screen.getByRole("button", { name: "Save and sign out" }));
    await waitFor(() =>
      expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeEnabled(),
    );
    expect(realSignOut).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeVisible();
    expect(
      screen.queryByText("Sign-out could not be completed. Try again."),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sign out anyway" }));
    await waitFor(() => expect(realSignOut).toHaveBeenCalledOnce());
    expect(halt).toHaveBeenCalledOnce();
  });
  it.each([undefined, false])(
    "local or clean owned sign-out is direct (%s)",
    async (unsaved) => {
      render(
        <TopBar
          hasCaptions
          projectTitle="Title"
          unsavedProjectChanges={unsaved}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
      await waitFor(() => expect(realSignOut).toHaveBeenCalledOnce());
      expect(screen.queryByRole("dialog")).toBeNull();
    },
  );
  it("Stay while a flush is pending fences later successful navigation", async () => {
    let finish!: (value: "saved") => void;
    render(
      <TopBar
        hasCaptions
        projectTitle="Title"
        unsavedProjectChanges
        flushAndWait={() =>
          new Promise((resolve) => {
            finish = resolve;
          })
        }
      />,
    );
    fireEvent.click(screen.getByRole("link", { name: "Go to projects" }));
    fireEvent.click(screen.getByRole("button", { name: "Save and leave" }));
    fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    finish("saved");
    await Promise.resolve();
    expect(push).not.toHaveBeenCalled();
  });
});

describe("failed sign-out recovery", () => {
  it.each(["Sign out anyway", "Save and sign out"])(
    "%s resumes persistence and keeps the existing button error",
    async (action) => {
      realSignOut.mockRejectedValueOnce(new Error("private"));
      const resume = vi.fn(),
        halt = vi.fn();
      render(
        <TopBar
          hasCaptions
          projectTitle="Title"
          unsavedProjectChanges
          resumeAfterFailedSignOut={resume}
          haltForSignOut={halt}
          flushAndWait={async () => "saved"}
        />,
      );
      fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
      fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
      fireEvent.click(screen.getByRole("button", { name: action }));
      await waitFor(() => expect(resume).toHaveBeenCalledOnce());
      expect(halt).toHaveBeenCalledOnce();
      await waitFor(() =>
        expect(
          screen.getByText("Sign-out could not be completed. Try again."),
        ).toBeVisible(),
      );
      expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeEnabled();
      expect(document.body).not.toHaveTextContent("private");
    },
  );
  it("direct clean-owned sign-out resumes on a throw and preserves the button error", async () => {
    realSignOut.mockRejectedValueOnce(new Error("private"));
    const resume = vi.fn();
    render(
      <TopBar
        hasCaptions
        projectTitle="Title"
        unsavedProjectChanges={false}
        resumeAfterFailedSignOut={resume}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    await waitFor(() => expect(resume).toHaveBeenCalledOnce());
    expect(
      screen.getByText("Sign-out could not be completed. Try again."),
    ).toBeVisible();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("a sign-out throw after a cancelled save resumes and shows the inline error", async () => {
    const resume = vi.fn();
    render(
      <TopBar
        hasCaptions
        projectTitle="Title"
        unsavedProjectChanges
        resumeAfterFailedSignOut={resume}
        flushAndWait={async () => "failed"}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
    fireEvent.click(screen.getByRole("button", { name: "Save and sign out" }));
    await waitFor(() =>
      expect(screen.getByRole("menuitem", { name: "Sign out" })).toBeEnabled(),
    );
    realSignOut.mockRejectedValueOnce(new Error("private"));
    fireEvent.click(screen.getByRole("button", { name: "Sign out anyway" }));
    await waitFor(() => expect(resume).toHaveBeenCalledOnce());
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "Sign-out could not be completed. Try again.",
    );
  });
  it("composition asks the user to finish typing and stays in the editor", async () => {
    render(
      <TopBar
        hasCaptions
        projectTitle="Title"
        unsavedProjectChanges
        flushAndWait={async () => "composing"}
      />,
    );
    fireEvent.click(screen.getByRole("link", { name: "Go to projects" }));
    fireEvent.click(screen.getByRole("button", { name: "Save and leave" }));
    await waitFor(() =>
      expect(screen.getByText("Finish typing, then try again.")).toBeVisible(),
    );
    expect(push).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect(screen.getByRole("link", { name: "Go to projects" })).toHaveFocus();
  });
});

describe("editor confirm action row and copy", () => {
  it.each([false, true])(
    "keeps the action order and uses contextual sign-out copy (%s)",
    async (signingOut) => {
      render(
        <TopBar
          hasCaptions
          projectTitle="Title"
          unsavedProjectChanges
          flushAndWait={async () => "composing"}
        />,
      );
      if (signingOut) {
        fireEvent.click(screen.getByRole("button", { name: "Account menu" }));
        fireEvent.click(screen.getByRole("menuitem", { name: "Sign out" }));
      } else fireEvent.click(screen.getByRole("link", { name: "Go to projects" }));
      const dialog = screen.getByRole("dialog"),
        save = within(dialog).getByRole("button", {
          name: signingOut ? "Save and sign out" : "Save and leave",
        }),
        row = save.parentElement!;
      expect(dialog).toHaveTextContent(
        signingOut
          ? "Some changes are not saved yet. Sign out anyway?"
          : "Some changes are not saved yet. Leave anyway?",
      );
      expect(row).toHaveClass("cd-dialog-actions");
      expect(
        within(row)
          .getAllByRole("button")
          .map((button) => button.textContent?.trim()),
      ).toEqual([
        signingOut ? "Save and sign out" : "Save and leave",
        signingOut ? "Sign out anyway" : "Leave anyway",
        "Stay",
      ]);
      fireEvent.click(save);
      await waitFor(() =>
        expect(within(dialog).getByRole("status")).toHaveTextContent(
          "Finish typing, then try again.",
        ),
      );
      const message = within(dialog).getByRole("status");
      expect(row).not.toContainElement(message);
      expect(
        message.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    },
  );
});

describe("source sign-out lifecycle callbacks",()=>{
 it("Stay does not fence or erase accepted media",()=>{
  const start=vi.fn(),success=vi.fn();render(<TopBar projectTitle="Owned" hasCaptions unsavedProjectChanges haltForSignOut={start} onSignOutSuccess={success}/>);
  fireEvent.click(screen.getByRole("button",{name:"Account menu"}));fireEvent.click(screen.getByRole("menuitem",{name:"Sign out"}));fireEvent.click(screen.getByRole("button",{name:"Stay"}));
  expect(start).not.toHaveBeenCalled();expect(success).not.toHaveBeenCalled();
 });
 it.each([false,true])("only successful Auth completion invokes source cleanup; fails=%s",async fails=>{
  const start=vi.fn(),success=vi.fn(async()=>{}),failure=vi.fn(async()=>{});
  if(fails)realSignOut.mockRejectedValueOnce(new Error("SIGN_OUT_FAILED"));else realSignOut.mockResolvedValueOnce(undefined);
  render(<TopBar projectTitle="Owned" hasCaptions unsavedProjectChanges={false} haltForSignOut={start} onSignOutSuccess={success} resumeAfterFailedSignOut={failure}/>);
  fireEvent.click(screen.getByRole("button",{name:"Account menu"}));fireEvent.click(screen.getByRole("menuitem",{name:"Sign out"}));
  await waitFor(()=>expect(fails?failure:success).toHaveBeenCalledOnce());expect(start).toHaveBeenCalledOnce();expect(fails?success:failure).not.toHaveBeenCalled();
 });
});
