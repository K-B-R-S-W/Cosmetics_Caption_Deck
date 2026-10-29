"use client";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import {
  ProjectSaveCoordinator,
  type EditableProject,
  type SaveDraft,
  type SaveState,
} from "@/lib/projects/projectSaveCoordinator";
import {
  getProjectSnapshot,
  saveProjectDocument,
} from "@/lib/projects/projectPersistenceClient";
import { classifyUnavailableProject, type UnavailableReason } from "@/lib/projects/projectDeletionClient";
import { confirmProjectDeleted, onProjectDeleted, onProjectUnavailable } from "@/lib/projects/projectLocalCleanup";
const localState: SaveState = { status: "saved", unsaved: false };
const localSnapshot = () => localState;
const noSubscribe = () => () => {};
// Weak keys hold lifecycle counters only, never a shared draft/account cache.
const leases = new WeakMap<ProjectSaveCoordinator, number>();
export function useProjectPersistence(
  project: EditableProject | undefined,
  accountId: string | undefined,
  draft: SaveDraft,
) {
  const id = project?.id;
  const coordinator = useMemo(
    () =>
      project
        ? new ProjectSaveCoordinator(project, {
            save: saveProjectDocument,
            load: getProjectSnapshot,
          })
        : undefined,
    // Same-project server refreshes must not reset an in-memory unsaved draft.
    // Identity changes remount the editor and dispose the old coordinator.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [id, accountId],
  );
  const state = useSyncExternalStore(
    coordinator?.subscribe ?? noSubscribe,
    coordinator?.getSnapshot ?? localSnapshot,
    coordinator?.getSnapshot ?? localSnapshot,
  );
  const [unavailableReason, setUnavailableReason] = useState<UnavailableReason>("checking");
  useEffect(() => {
    if (!coordinator) return;
    return onProjectUnavailable(projectId => { if (projectId === id) coordinator.markUnavailable(); });
  }, [coordinator, id]);
  useEffect(() => {
    if (!coordinator || !accountId || !id) return;
    return onProjectDeleted(notice => {
      if (notice.accountId !== accountId || notice.projectId !== id) return;
      setUnavailableReason("deleted");
      coordinator.markUnavailable();
    });
  }, [coordinator, accountId, id]);
  useEffect(() => {
    if (state.status !== "unavailable" || !id || !accountId || unavailableReason !== "checking") return;
    const controller = new AbortController();
    void classifyUnavailableProject(id, controller.signal).then(async reason => {
      if (controller.signal.aborted) return;
      setUnavailableReason(reason);
      if (reason === "deleted") await confirmProjectDeleted(accountId, id).catch(() => {});
    });
    return () => controller.abort();
  }, [state.status, id, accountId, unavailableReason]);
  const unloadGuard = useMemo(
    () => (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    },
    [],
  );
  useLayoutEffect(() => {
    coordinator?.observe(draft);
  }, [coordinator, draft]);
  useEffect(() => {
    if (!coordinator) return;
    const lease = (leases.get(coordinator) ?? 0) + 1;
    leases.set(coordinator, lease);
    coordinator.setOnline(navigator.onLine);
    const online = () => coordinator.setOnline(true),
      offline = () => coordinator.setOnline(false);
    const releasePointer = (event: PointerEvent) =>
      coordinator.endPointer(event.pointerId);
    const flush = () => {
      if (document.visibilityState === "hidden") coordinator.flush();
    };
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    window.addEventListener("pointerup", releasePointer);
    window.addEventListener("pointercancel", releasePointer);
    window.addEventListener("blur", coordinator.releasePointers);
    window.addEventListener("pagehide", coordinator.flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("online", online);
      window.removeEventListener("offline", offline);
      window.removeEventListener("pointerup", releasePointer);
      window.removeEventListener("pointercancel", releasePointer);
      window.removeEventListener("blur", coordinator.releasePointers);
      window.removeEventListener("pagehide", coordinator.flush);
      document.removeEventListener("visibilitychange", flush);
      // Strict Mode replays effect setup before this microtask; real identity
      // changes own a different coordinator, so the old queue is disposed.
      queueMicrotask(() => {
        if (leases.get(coordinator) === lease) coordinator.dispose();
      });
    };
  }, [coordinator]);
  useEffect(() => {
    if (!coordinator || !state.unsaved) return;
    window.addEventListener("beforeunload", unloadGuard);
    return () => window.removeEventListener("beforeunload", unloadGuard);
  }, [coordinator, state.unsaved, unloadGuard]);
  const reloadLatest = () => {
    // The explicit discard confirmation has already been accepted. Do not ask
    // a second native beforeunload question or flush the conflicting draft.
    window.removeEventListener("beforeunload", unloadGuard);
    window.location.reload();
  };
  const leaveUnavailable = (navigate: () => void) => {
    window.removeEventListener("beforeunload", unloadGuard);
    navigate();
  };
  const haltForSignOut = () => {
    window.removeEventListener("beforeunload", unloadGuard);
    coordinator?.haltForSignOut();
  };
  return {
    state,
    coordinator,
    reloadLatest,
    unavailableReason,
    leaveUnavailable,
    haltForSignOut,
    resumeAfterFailedSignOut: coordinator?.resumeAfterFailedSignOut,
  };
}
