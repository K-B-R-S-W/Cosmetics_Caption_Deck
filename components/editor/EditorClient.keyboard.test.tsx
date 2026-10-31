// @vitest-environment jsdom

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("@/components/editor/VideoStage", () => ({ VideoStage: () => null }));
const persistenceFixture = vi.hoisted(() => ({ status: "saved" }));
vi.mock("@/components/editor/useProjectPersistence", () => ({
  useProjectPersistence: () => ({
    state: { status: persistenceFixture.status, unsaved: false },
    coordinator: undefined,
    reloadLatest: vi.fn(),
    unavailableReason: "checking",
    leaveUnavailable: vi.fn(),
    haltForSignOut: vi.fn(),
    resumeAfterFailedSignOut: undefined,
  }),
}));
vi.mock("@/lib/fonts/fontLoader", () => ({
  ensureFontsLoaded: vi.fn(async () => []),
  ensureRenderingFontsLoaded: vi.fn(async () => []),
}));
vi.mock("@/components/editor/Timeline", () => ({
  Timeline: ({
    cues,
    selectedCueId,
    rangeIds,
    onSelectCue,
    onStartRangeBetween,
    onDelete,
  }: {
    cues: Array<{ id: string; text: string }>;
    selectedCueId: string | null;
    rangeIds?: readonly string[];
    onSelectCue: (id: string) => void;
    onStartRangeBetween: () => void;
    onDelete: () => void;
  }) => {
    const [menuOpen, setMenuOpen] = React.useState(false);
    return <div>
      <output data-testid="selected-cue">{selectedCueId ?? "none"}</output>
      <output data-testid="range-cues">{rangeIds?.join(",") || "none"}</output>
      <button onClick={() => cues[0] && onSelectCue(cues[0].id)}>Select first fixture caption</button>
      <button onClick={onStartRangeBetween}>Start fixture range</button>
      <button onClick={onDelete}>Delete through timeline callback</button>
      <select aria-label="Fixture select"><option>Choice</option></select>
      <div aria-label="Fixture content editor" contentEditable suppressContentEditableWarning>Editable</div>
      <button onClick={() => setMenuOpen(true)}>Open fixture menu</button>
      {menuOpen && <div role="menu"><button role="menuitem">Fixture item</button></div>}
    </div>;
  },
}));

import React from "react";
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { EditorClient } from "./EditorClient";
import * as captions from "@/lib/captions";
import type { EditableProject } from "@/lib/projects/projectSaveCoordinator";

beforeAll(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value() { this.open = true; },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value() { this.open = false; },
  });
});

afterEach(() => {
  cleanup();
  persistenceFixture.status = "saved";
});

function loadedProject(): EditableProject {
  return {
    id: "keyboard-test-project",
    title: "Keyboard test",
    revision: 1,
    updatedAt: "2026-10-31T00:00:00Z",
    status: "draft",
    sourceMetadata: {},
    kind: "current",
    document: captions.createProjectDocument({
      cues: captions.fromTranscriptionResult([{ s: 0, e: 2.5, t: "Busy fixture caption" }]),
    }),
  };
}

async function mount() {
  render(<EditorClient />);
  const caption = await screen.findByLabelText("Caption 1 text");
  await waitFor(() => expect(document.querySelector(".cd-editor-root"))
    .toHaveAttribute("data-font-status", "loaded"));
  return caption;
}

async function selectFirstCaption() {
  const caption = await mount();
  fireEvent.focus(caption);
  expect(screen.getByTestId("selected-cue")).not.toHaveTextContent("none");
  return caption;
}

function pressDelete(target: Element, options: KeyboardEventInit = {}) {
  act(() => { fireEvent.keyDown(target, { key: "Delete", ...options }); });
}

describe("EditorClient Delete shortcut", () => {
  it("deletes exactly one selected caption and Ctrl+Z restores it", async () => {
    await selectFirstCaption();
    expect(screen.getAllByLabelText(/Caption \d+ text/)).toHaveLength(2);
    pressDelete(document.body);
    expect(screen.queryByDisplayValue("Welcome to Cosmetics.lk")).not.toBeInTheDocument();
    expect(screen.getAllByLabelText(/Caption \d+ text/)).toHaveLength(1);
    expect(screen.getByTestId("selected-cue")).toHaveTextContent("none");
    act(() => { fireEvent.keyDown(document.body, { key: "z", ctrlKey: true }); });
    expect(screen.getByDisplayValue("Welcome to Cosmetics.lk")).toBeInTheDocument();
    expect(screen.getAllByLabelText(/Caption \d+ text/)).toHaveLength(2);
  });

  it("does nothing without a selected caption", async () => {
    await mount();
    expect(screen.getByTestId("selected-cue")).toHaveTextContent("none");
    pressDelete(document.body);
    expect(screen.getByDisplayValue("Welcome to Cosmetics.lk")).toBeInTheDocument();
  });

  it("ignores the page-level Delete key while a caption range is active", async () => {
    await selectFirstCaption();
    fireEvent.click(screen.getByRole("button", { name: "Start fixture range" }));
    expect(screen.getByTestId("range-cues")).not.toHaveTextContent("none");
    pressDelete(document.body);
    expect(screen.getByDisplayValue("Welcome to Cosmetics.lk")).toBeInTheDocument();
    expect(screen.getByTestId("range-cues")).not.toHaveTextContent("none");
  });

  it("ignores the page-level Delete key while deletion is blocked", async () => {
    persistenceFixture.status = "conflict";
    render(<EditorClient
      loadedProject={loadedProject()}
      projectId="keyboard-test-project"
      accountId="keyboard-test-owner"
    />);
    const caption = await screen.findByLabelText("Caption 1 text");
    fireEvent.focus(caption);
    expect(screen.getByTestId("selected-cue")).not.toHaveTextContent("none");
    pressDelete(document.body);
    expect(screen.getByDisplayValue("Busy fixture caption")).toBeInTheDocument();
  });

  it.each([
    ["input", () => screen.getByLabelText("Project title")],
    ["textarea", () => screen.getByLabelText("Caption 1 text")],
    ["select", () => screen.getByLabelText("Fixture select")],
    ["contentEditable", () => screen.getByLabelText("Fixture content editor")],
  ])("ignores Delete in a %s target", async (_name, target) => {
    await selectFirstCaption();
    pressDelete(target());
    expect(screen.getByDisplayValue("Welcome to Cosmetics.lk")).toBeInTheDocument();
  });

  it("ignores Delete while a dialog or menu is open", async () => {
    await selectFirstCaption();
    fireEvent.click(screen.getByRole("button", { name: "Remove All Captions" }));
    expect(screen.getByRole("dialog", { name: "Remove all captions?" })).toBeVisible();
    pressDelete(document.body);
    expect(screen.getByDisplayValue("Welcome to Cosmetics.lk")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Open fixture menu" }));
    pressDelete(document.body);
    expect(screen.getByDisplayValue("Welcome to Cosmetics.lk")).toBeInTheDocument();
  });

  it.each([
    { ctrlKey: true },
    { metaKey: true },
    { altKey: true },
    { shiftKey: true },
    { repeat: true },
  ])("ignores modifier/repeat state %j", async (keys) => {
    await selectFirstCaption();
    pressDelete(document.body, keys);
    expect(screen.getByDisplayValue("Welcome to Cosmetics.lk")).toBeInTheDocument();
  });

  it("lets the per-caption control delete with a range active", async () => {
    await selectFirstCaption();
    fireEvent.click(screen.getByRole("button", { name: "Start fixture range" }));
    expect(screen.getByTestId("range-cues")).not.toHaveTextContent("none");
    fireEvent.click(screen.getByRole("button", { name: "Delete caption 1" }));
    expect(screen.queryByDisplayValue("Welcome to Cosmetics.lk")).not.toBeInTheDocument();
    expect(screen.getByTestId("range-cues")).toHaveTextContent("none");
  });

  it("lets the Timeline Delete button delete with a range active", async () => {
    await selectFirstCaption();
    fireEvent.click(screen.getByRole("button", { name: "Start fixture range" }));
    expect(screen.getByTestId("range-cues")).not.toHaveTextContent("none");
    fireEvent.click(screen.getByRole("button", { name: "Delete through timeline callback" }));
    expect(screen.queryByDisplayValue("Welcome to Cosmetics.lk")).not.toBeInTheDocument();
    expect(screen.getByTestId("range-cues")).toHaveTextContent("none");
  });

  it("dispatches the selected cue id instead of the Timeline click event", async () => {
    const reducer = vi.spyOn(captions, "captionEditorReducer");
    await selectFirstCaption();
    const selectedCueId = screen.getByTestId("selected-cue").textContent;
    expect(selectedCueId).not.toBe("none");
    reducer.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Delete through timeline callback" }));
    expect(reducer.mock.calls.map(([, command]) => command)).toContainEqual({
      type: "deleteCue",
      cueId: selectedCueId,
    });
  });
});
