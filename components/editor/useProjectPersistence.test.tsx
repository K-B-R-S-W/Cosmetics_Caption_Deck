// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createProjectDocument } from "@/lib/captions/document";
import type {
  EditableProject,
  SaveDraft,
} from "@/lib/projects/projectSaveCoordinator";
import {
  saveProjectDocument,
  getProjectSnapshot,
} from "@/lib/projects/projectPersistenceClient";
import { useProjectPersistence } from "./useProjectPersistence";
import { notifyProjectUnavailable, confirmProjectDeleted } from "@/lib/projects/projectLocalCleanup";
vi.mock("@/lib/projects/projectPersistenceClient", () => ({
  saveProjectDocument: vi.fn(),
  getProjectSnapshot: vi.fn(),
}));
const project: EditableProject = {
  id: "11111111-1111-4111-8111-000000000001",
  title: "Title",
  revision: 1,
  updatedAt: "2026-10-28T00:00:00Z",
  status: "draft",
  sourceMetadata: {},
  kind: "empty",
  document: createProjectDocument(),
};
const initial: SaveDraft = {
  document: project.document,
  title: project.title,
  sourceMetadata: project.sourceMetadata,
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.mocked(saveProjectDocument).mockImplementation(async (_id, value) => ({
    kind: "saved",
    revision: value.expectedRevision + 1,
    changed: true,
    updatedAt: project.updatedAt,
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const advance = async (time = 800) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(time);
  });
it("a load/rename/Duplicate not-found notification halts the matching open project only",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json({}, {status:404})));
  const {result}=renderHook(()=>useProjectPersistence(project,"owner",initial));
  act(()=>notifyProjectUnavailable("unrelated-project"));expect(result.current.state.status).toBe("saved");
  act(()=>notifyProjectUnavailable(project.id));await advance();expect(result.current.state.status).toBe("unavailable");expect(result.current.unavailableReason).toBe("not-found");
  act(()=>result.current.coordinator?.retry());await advance(20000);expect(saveProjectDocument).not.toHaveBeenCalled();vi.unstubAllGlobals();
});
it("deletion notices are scoped to account and project, preserve the draft and classify confirmed deletion",async()=>{
  const {result}=renderHook(()=>useProjectPersistence(project,"owner",initial));const store={load:vi.fn(),save:vi.fn(),clear:vi.fn(async()=>{})};
  await act(async()=>confirmProjectDeleted("different-account",project.id,store));expect(result.current.state.status).toBe("saved");
  await act(async()=>confirmProjectDeleted("owner",project.id,store));expect(result.current.state.status).toBe("unavailable");expect(result.current.unavailableReason).toBe("deleted");expect(saveProjectDocument).not.toHaveBeenCalled();
});
it("loads clean, observes committed updates and survives Strict Mode effect replay", async () => {
  const { result, rerender } = renderHook(
    ({ draft }) => useProjectPersistence(project, "owner", draft),
    { initialProps: { draft: initial }, wrapper: StrictMode },
  );
  await advance(5000);
  expect(saveProjectDocument).not.toHaveBeenCalled();
  rerender({ draft: { ...initial, title: "Renamed" } });
  expect(result.current.state.unsaved).toBe(true);
  await advance();
  expect(saveProjectDocument).toHaveBeenCalledTimes(1);
  expect(result.current.state.status).toBe("saved");
});
it("attaches beforeunload only while unsaved and detaches it when clean/unmounted", async () => {
  const add = vi.spyOn(window, "addEventListener"),
    remove = vi.spyOn(window, "removeEventListener");
  const { rerender, unmount } = renderHook(
    ({ draft }) => useProjectPersistence(project, "owner", draft),
    { initialProps: { draft: initial } },
  );
  expect(
    add.mock.calls.filter(([type]) => String(type) === "beforeunload"),
  ).toHaveLength(0);
  rerender({ draft: { ...initial, title: "Renamed" } });
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  await advance();
  expect(
    remove.mock.calls.filter(([type]) => String(type) === "beforeunload"),
  ).toHaveLength(1);
  const clean = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(clean);
  expect(clean.defaultPrevented).toBe(false);
  rerender({ draft: { ...initial, title: "Another" } });
  unmount();
  await act(async () => {});
  const gone = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(gone);
  expect(gone.defaultPrevented).toBe(false);
});
it("keeps invalid titles typed, blocks saves and guards unload until correction", async () => {
  const { result, rerender } = renderHook(
    ({ draft }) => useProjectPersistence(project, "owner", draft),
    { initialProps: { draft: initial } },
  );
  rerender({ draft: { ...initial, title: "" } });
  await advance();
  expect(result.current.state.status).toBe("invalid-title");
  expect(saveProjectDocument).not.toHaveBeenCalled();
  rerender({ draft: { ...initial, title: "Fixed" } });
  await advance();
  expect(result.current.state.status).toBe("saved");
});
it("local editors do not persist or attach an unload guard", async () => {
  const add = vi.spyOn(window, "addEventListener");
  const { result, rerender } = renderHook(
    ({ draft }) => useProjectPersistence(undefined, "owner", draft),
    { initialProps: { draft: initial } },
  );
  rerender({ draft: { ...initial, title: "local" } });
  await advance(5000);
  expect(result.current.coordinator).toBeUndefined();
  expect(saveProjectDocument).not.toHaveBeenCalled();
  expect(
    add.mock.calls.filter(([type]) => String(type) === "beforeunload"),
  ).toHaveLength(0);
});
it.each(["account", "project"])(
  "disposes the previous identity queue and rejects late callbacks after %s changes",
  async (kind) => {
    let finish!: (value: { kind: "conflict" }) => void;
    vi.mocked(saveProjectDocument).mockReturnValue(
      new Promise((done) => {
        finish = done;
      }),
    );
    const { result, rerender } = renderHook(
      ({ owner, value, draft }) => useProjectPersistence(value, owner, draft),
      { initialProps: { owner: "A", value: project, draft: initial } },
    );
    rerender({
      owner: "A",
      value: project,
      draft: { ...initial, title: "old draft" },
    });
    await advance();
    const old = result.current.coordinator;
    const next =
      kind === "project"
        ? { ...project, id: "22222222-2222-4222-8222-000000000001" }
        : project;
    rerender({
      owner: kind === "account" ? "B" : "A",
      value: next,
      draft: initial,
    });
    await act(async () => {
      finish({ kind: "conflict" });
    });
    expect(old?.canResume()).toBe(false);
    expect(getProjectSnapshot).not.toHaveBeenCalled();
    expect(result.current.state.status).toBe("saved");
  },
);
it("starts a best-effort flush on pagehide and pauses/restarts on connectivity events", async () => {
  const { rerender } = renderHook(
    ({ draft }) => useProjectPersistence(project, "owner", draft),
    { initialProps: { draft: initial } },
  );
  act(() => window.dispatchEvent(new Event("offline")));
  rerender({ draft: { ...initial, title: "Offline" } });
  await advance(5000);
  expect(saveProjectDocument).not.toHaveBeenCalled();
  act(() => window.dispatchEvent(new Event("online")));
  await advance();
  expect(saveProjectDocument).toHaveBeenCalledTimes(1);
  rerender({ draft: { ...initial, title: "Flushed" } });
  await act(async () => window.dispatchEvent(new Event("pagehide")));
  expect(saveProjectDocument).toHaveBeenCalledTimes(2);
});

it.each(["pointerup", "pointercancel", "blur"])(
  "window %s clears a pointer hold outside the wrapper",
  async (event) => {
    const { result, rerender, unmount } = renderHook(
      ({ draft }) => useProjectPersistence(project, "owner", draft),
      { initialProps: { draft: initial } },
    );
    act(() => result.current.coordinator!.beginPointer(1));
    rerender({ draft: { ...initial, title: "Edited" } });
    await advance(2000);
    expect(saveProjectDocument).not.toHaveBeenCalled();
    act(() => {
      const release = new Event(event);
      Object.defineProperty(release, "pointerId", { value: 1 });
      window.dispatchEvent(release);
    });
    await advance();
    expect(saveProjectDocument).toHaveBeenCalledTimes(1);
    unmount();
  },
);

it("failed sign-out restores the unload guard until the retained flight is acknowledged", async () => {
  let finish!: (value: Awaited<ReturnType<typeof saveProjectDocument>>) => void;
  vi.mocked(saveProjectDocument)
    .mockReturnValueOnce(new Promise(() => {}))
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
  const { result, rerender } = renderHook(
    ({ draft }) => useProjectPersistence(project, "owner", draft),
    { initialProps: { draft: initial } },
  );
  rerender({ draft: { ...initial, title: "Edited" } });
  await advance();
  act(() => result.current.haltForSignOut());
  const halted = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(halted);
  expect(halted.defaultPrevented).toBe(false);
  act(() => result.current.resumeAfterFailedSignOut!());
  expect(result.current.state).toEqual({ status: "saving", unsaved: true });
  const dirty = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(dirty);
  expect(dirty.defaultPrevented).toBe(true);
  await act(async () =>
    finish({
      kind: "saved",
      revision: 2,
      changed: true,
      updatedAt: project.updatedAt,
    }),
  );
  const clean = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(clean);
  expect(clean.defaultPrevented).toBe(false);
  expect(result.current.state.status).toBe("saved");
});
