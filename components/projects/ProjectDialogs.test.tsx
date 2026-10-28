// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  waitFor,
  act,
} from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { DuplicateProjectDialog, ProjectDialogs } from "./ProjectDialogs";
import { ProjectError, PROJECT_COPY } from "@/lib/projects/projectState";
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
afterEach(cleanup);
describe("project dialogs", () => {
  it("states empty local behavior and focuses linked validation", async () => {
    const submit = vi.fn();
    render(
      <ProjectDialogs
        open
        project={null}
        onClose={() => {}}
        onSubmit={submit}
      />,
    );
    expect(
      screen.getByText(
        "Creates an empty project. Your captions save automatically while you edit.",
      ),
    ).toBeVisible();
    fireEvent.change(screen.getByLabelText("Project title"), {
      target: { value: " " },
    });
    fireEvent.submit(document.querySelector("form")!);
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    fireEvent.click(
      screen.getByRole("link", { name: PROJECT_COPY.VALIDATION }),
    );
    expect(screen.getByLabelText("Project title")).toHaveFocus();
    expect(submit).not.toHaveBeenCalled();
  });
  it.each(["LIMIT_REACHED", "REVISION_CONFLICT"] as const)(
    "retains title after %s",
    async (code) => {
      render(
        <ProjectDialogs
          open
          project={null}
          onClose={() => {}}
          onSubmit={async () => {
            throw new ProjectError(code);
          }}
        />,
      );
      fireEvent.change(screen.getByLabelText("Project title"), {
        target: { value: "Retained title" },
      });
      fireEvent.submit(document.querySelector("form")!);
      expect(await screen.findByRole("alert")).toHaveTextContent(
        PROJECT_COPY[code],
      );
      expect(screen.getByLabelText("Project title")).toHaveValue(
        "Retained title",
      );
    },
  );
  it("blocks re-entry while pending", async () => {
    let resolve!: () => void;
    const submit = vi.fn(
      () =>
        new Promise<void>((done) => {
          resolve = done;
        }),
    );
    render(
      <ProjectDialogs
        open
        project={null}
        onClose={() => {}}
        onSubmit={submit}
      />,
    );
    fireEvent.submit(document.querySelector("form")!);
    fireEvent.submit(document.querySelector("form")!);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Working..." })).toBeDisabled();
    await act(async () => resolve());
  });
});

it("Duplicate confirm has its exact explanation and action row, disables pending and guards rapid clicks", async () => {
  const confirm = vi.fn(() => new Promise<void>(() => {})),
    close = vi.fn();
  const view = render(
    <DuplicateProjectDialog
      open
      pending={false}
      onClose={close}
      onConfirm={confirm}
    />,
  );
  expect(screen.getByRole("dialog")).toHaveAccessibleName("Duplicate project?");
  expect(
    screen.getByText(
      "Creates a copy with the same captions. Source video and transcription jobs are not copied.",
    ),
  ).toBeVisible();
  const button = screen.getByRole("button", { name: "Duplicate" });
  expect(button.parentElement).toHaveClass("cd-dialog-actions");
  fireEvent.click(button);
  fireEvent.click(button);
  expect(confirm).toHaveBeenCalledOnce();
  view.rerender(
    <DuplicateProjectDialog open pending onClose={close} onConfirm={confirm} />,
  );
  expect(button).toBeDisabled();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
  expect(close).not.toHaveBeenCalled();
});
