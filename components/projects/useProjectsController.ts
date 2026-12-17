"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  projectClient,
  projectMessage,
  ProjectSignedOut,
  type ProjectPage,
} from "@/lib/projects/projectClient";
import type { ProjectSummary } from "@/lib/projects/projectState";
import { PROJECT_DELETE_ENABLED } from "@/lib/projects/projectDeleteFlag";
import { deleteProject } from "@/lib/projects/projectDeletionClient";
import { confirmProjectDeleted } from "@/lib/projects/projectLocalCleanup";

export type ProjectsViewProps = {
  initialPage: ProjectPage;
  userEmail: string;
  accountId?: string;
  deleteEnabled?: boolean;
};

/** All projects-page state and actions, with no markup. Both dashboard UIs render on top of this. */
export function useProjectsController({
  initialPage,
  userEmail,
  accountId,
}: ProjectsViewProps) {
  const [account, setAccount] = useState(userEmail);
  const router = useRouter(),
    [page, setPage] = useState(initialPage),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [dialog, setDialog] = useState<{ project: ProjectSummary | null } | null>(
      null,
    );
  const inflight = useRef<AbortController | null>(null),
    quiet = useRef<AbortController | null>(null),
    mutation = useRef<AbortController | null>(null),
    previousEmail = useRef(userEmail);
  const [duplicate, setDuplicate] = useState<ProjectSummary | null>(null);
  const [duplicatePending, setDuplicatePending] = useState<string | null>(null);
  const [createdMessage, setCreatedMessage] = useState("");
  const [deleting, setDeleting] = useState<ProjectSummary | null>(null);
  const deleteOpener = useRef<HTMLElement | null>(null);
  const createdStatus = useRef<HTMLParagraphElement>(null);
  const duplicateOpener = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (createdMessage) createdStatus.current?.focus();
  }, [createdMessage]);
  useEffect(
    () => () => {
      inflight.current?.abort();
      mutation.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (previousEmail.current !== userEmail) {
      previousEmail.current = userEmail;
      setAccount(userEmail);
      inflight.current?.abort();
      mutation.current?.abort();
      setPage({ projects: [], hasMore: false, nextCursor: null });
      setDialog(null);
      setDuplicate(null);
      setDeleting(null);
      setDuplicatePending(null);
      setCreatedMessage("");
      router.refresh();
    }
  }, [userEmail, router]);
  function signedOut(e: unknown) {
    if (e instanceof ProjectSignedOut) {
      inflight.current?.abort();
      mutation.current?.abort();
      setPage({ projects: [], hasMore: false, nextCursor: null });
      setDialog(null);
      setDuplicate(null);
      setDeleting(null);
      setDuplicatePending(null);
      setCreatedMessage("");
      router.replace("/login?next=%2Fprojects");
      return true;
    }
    return false;
  }
  /** Re-reads the rows already on screen, without a spinner. A failure keeps what is shown. */
  async function refreshQuietly() {
    if (inflight.current || mutation.current) return;
    const controller = new AbortController();
    inflight.current = controller;
    quiet.current = controller;
    try {
      let next = await projectClient.list(null, controller.signal);
      const rows = [...next.projects];
      while (rows.length < page.projects.length && next.hasMore && !controller.signal.aborted) {
        next = await projectClient.list(next.nextCursor, controller.signal);
        rows.push(...next.projects);
      }
      if (!controller.signal.aborted) {
        setError(null);
        setPage({ ...next, projects: [...new Map(rows.map((p) => [p.id, p])).values()] });
      }
    } catch (e) {
      if (!controller.signal.aborted) signedOut(e);
    } finally {
      if (inflight.current === controller) inflight.current = null;
      if (quiet.current === controller) quiet.current = null;
    }
  }
  function cancelQuietRefresh() {
    if (!quiet.current) return;
    quiet.current.abort();
    if (inflight.current === quiet.current) inflight.current = null;
    quiet.current = null;
  }
  async function load(more = false) {
    cancelQuietRefresh();
    if (inflight.current) return;
    const controller = new AbortController();
    inflight.current = controller;
    setBusy(true);
    setError(null);
    try {
      const next = await projectClient.list(
        more ? page.nextCursor : null,
        controller.signal,
      );
      if (!controller.signal.aborted)
        setPage((old) => ({
          ...next,
          projects: more
            ? [
                ...new Map(
                  [...old.projects, ...next.projects].map((p) => [p.id, p]),
                ).values(),
              ]
            : next.projects,
        }));
    } catch (e) {
      if (!controller.signal.aborted && !signedOut(e))
        setError(projectMessage(e));
    } finally {
      if (inflight.current === controller) {
        inflight.current = null;
        setBusy(false);
      }
    }
  }
  async function submit(title: string) {
    const controller = new AbortController();
    mutation.current = controller;
    try {
      const result = dialog?.project
        ? await projectClient.rename(dialog.project, title, controller.signal)
        : await projectClient.create(title, controller.signal);
      if (controller.signal.aborted) return;
      // Mutations reset paging; an outage during refresh does not turn a successful write into a failed write.
      inflight.current?.abort();
      inflight.current = null;
      await load(false);
      if (!controller.signal.aborted && !dialog?.project)
        router.push(`/editor?project=${encodeURIComponent(result.id)}`);
    } catch (e) {
      if (!signedOut(e)) throw e;
    } finally {
      if (mutation.current === controller) mutation.current = null;
    }
  }
  // On account changes hide old props immediately, before the clearing effect runs.
  async function duplicateProject() {
    if (!duplicate || mutation.current) return;
    cancelQuietRefresh();
    const controller = new AbortController();
    mutation.current = controller;
    setDuplicatePending(duplicate.id);
    try {
      const result = await projectClient.duplicate(
        duplicate.id,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      // Fence an older list response; success is inserted locally, never refetched.
      inflight.current?.abort();
      inflight.current = null;
      setBusy(false);
      setPage((old) => ({
        ...old,
        projects: [result, ...old.projects.filter((p) => p.id !== result.id)],
      }));
      setDuplicate(null);
      setCreatedMessage(`Created "${result.title}".`);
    } catch (error) {
      if (!controller.signal.aborted && !signedOut(error)) throw error;
    } finally {
      if (mutation.current === controller) {
        mutation.current = null;
        setDuplicatePending(null);
      }
    }
  }
  function closeDuplicate() {
    const opener = duplicateOpener.current;
    setDuplicate(null);
    // Native dialog removal can finish restoring focus after React cleanup.
    // Restore on the next task, once that dialog is no longer in the top layer.
    setTimeout(() => {
      if (opener?.isConnected) opener.focus();
    }, 0);
  }
  function closeDelete() {
    setDeleting(null);
    const opener = deleteOpener.current;
    setTimeout(() => { if (opener?.isConnected) opener.focus(); }, 0);
  }
  async function removeProject() {
    if (!deleting || !accountId || mutation.current) return "retryable" as const;
    cancelQuietRefresh();
    const controller = new AbortController();
    mutation.current = controller;
    try {
      const result = await deleteProject(deleting.id, deleting.revision, controller.signal);
      if (controller.signal.aborted) return;
      if (result.kind === "signed-out") { signedOut(new ProjectSignedOut()); return; }
      if (result.kind !== "deleted" && result.kind !== "not-found") return result.kind;
      inflight.current?.abort(); inflight.current = null; setBusy(false);
      setPage(old => ({ ...old, projects: old.projects.filter(p => p.id !== deleting.id) }));
      setDeleting(null);
      setCreatedMessage(result.kind === "deleted" ? "Project deleted. Cleanup continues in the background." : "This project is no longer available.");
      if (result.kind === "deleted") await confirmProjectDeleted(accountId, deleting.id).catch(() => {});
    } finally { if (mutation.current === controller) mutation.current = null; }
  }
  const visiblePage =
    account === userEmail
      ? page
      : { projects: [], hasMore: false, nextCursor: null };
  function clearCreatedMessage() {
    setCreatedMessage("");
  }
  function openCreate() {
    setDialog({ project: null });
  }
  function openRename(project: ProjectSummary) {
    setDialog({ project });
  }
  function closeDialog() {
    setDialog(null);
  }
  function openDuplicate(project: ProjectSummary, opener: HTMLElement | null) {
    duplicateOpener.current = opener;
    setCreatedMessage("");
    setDuplicate(project);
  }
  function openDelete(project: ProjectSummary, opener: HTMLElement | null) {
    deleteOpener.current = opener;
    setCreatedMessage("");
    setDeleting(project);
  }
  return {
    account, busy, error, dialog, duplicate, duplicatePending, createdMessage, deleting,
    createdStatusRef: createdStatus, visiblePage,
    load, refreshQuietly, clearCreatedMessage, submit, duplicateProject, closeDuplicate, closeDelete, removeProject,
    openCreate, openRename, closeDialog, openDuplicate, openDelete,
  };
}
