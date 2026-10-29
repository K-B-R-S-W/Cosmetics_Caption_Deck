// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ProjectConflictPanel } from "./ProjectConflictPanel";
import { createProjectDocument } from "@/lib/captions/document";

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
it.each(["deleted","not-found","checking"] as const)("unavailable %s preserves recovery actions and offers no reload/recreate",kind=>{
 const back=vi.fn();render(<ProjectConflictPanel document={createProjectDocument()} title="Draft" reload={vi.fn()} unavailable={kind} backToProjects={back}/>);
 const panel=screen.getByRole("region",{name:"Unavailable project"});expect(panel).toHaveTextContent("Changes are not saved");
 expect(screen.getByRole("button",{name:"Copy draft"})).toBeVisible();expect(screen.getByRole("button",{name:"Download draft"})).toBeVisible();
 expect(screen.queryByRole("button",{name:"Reload latest"})).toBeNull();fireEvent.click(screen.getByRole("button",{name:"Back to projects"}));expect(back).toHaveBeenCalledOnce();
});
it("conflict reload requires confirmation, preserves Stay/Escape focus and reloads only after approval", () => {
  const reload = vi.fn();
  render(
    <ProjectConflictPanel
      document={createProjectDocument()}
      title="Example"
      reload={reload}
    />,
  );
  expect(
    screen.getByText(
      "This project was changed elsewhere. Your recent edits are not saved.",
    ),
  ).toBeVisible();
  const button = screen.getByRole("button", { name: "Reload latest" });
  fireEvent.click(button);
  expect(
    screen.getByRole("button", { name: "Stay" }).parentElement,
  ).toHaveClass("cd-dialog-actions");
  expect(screen.getByRole("dialog")).toHaveTextContent(
    "Your unsaved local edits will be discarded.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Stay" }));
  expect(button).toHaveFocus();
  expect(reload).not.toHaveBeenCalled();
  fireEvent.click(button);
  fireEvent(
    screen.getByRole("dialog"),
    new Event("cancel", { cancelable: true }),
  );
  expect(button).toHaveFocus();
  fireEvent.click(button);
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Reload latest",
    }),
  );
  expect(reload).toHaveBeenCalledTimes(1);
});

it("copies cue texts in order, without a request or document mutation", async () => {
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  const { fromTranscriptionResult } = await import("@/lib/captions/document");
  const document = createProjectDocument({
    cues: fromTranscriptionResult([
      { s: 0, e: 1, t: "First" },
      { s: 1, e: 2, t: "\u0daf\u0dd9\u0dc0\u0db1" },
    ]),
  });
  const before = JSON.stringify(document);
  render(
    <ProjectConflictPanel
      document={document}
      title="Example"
      reload={() => {}}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Copy unsaved captions" }),
  );
  await vi.waitFor(() =>
    expect(writeText).toHaveBeenCalledWith("First\n\u0daf\u0dd9\u0dc0\u0db1"),
  );
  expect(JSON.stringify(document)).toBe(before);
});
it("downloads the existing Unicode SRT serializer output with a safe unsaved filename", async () => {
  const { fromTranscriptionResult } = await import("@/lib/captions/document");
  const document = createProjectDocument({
    cues: fromTranscriptionResult([{ s: 0, e: 2, t: "Unicode" }]),
  });
  const create = vi.fn((_blob: Blob) => "blob:unsaved"),
    revoke = vi.fn();
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: create,
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: revoke,
  });
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, "click")
    .mockImplementation(() => {});
  render(
    <ProjectConflictPanel
      document={document}
      title="My/title"
      reload={() => {}}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Download unsaved captions" }),
  );
  expect(click.mock.instances[0]).toHaveAttribute(
    "download",
    "My_title-unsaved.srt",
  );
  expect(create.mock.calls[0][0]).toBeInstanceOf(Blob);
  await new Promise((resolve) => setTimeout(resolve, 1));
  expect(revoke).toHaveBeenCalledWith("blob:unsaved");
  click.mockRestore();
});
