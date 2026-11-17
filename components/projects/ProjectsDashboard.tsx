"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { Button } from "@/components/ui/Button";
import { SkipLink } from "@/components/ui/SkipLink";
import {
  projectClient,
  projectMessage,
  ProjectSignedOut,
  type ProjectPage,
} from "@/lib/projects/projectClient";
import type { ProjectSummary } from "@/lib/projects/projectState";
import { ProjectCard } from "./ProjectCard";
import { ProjectDialogs, DuplicateProjectDialog, DeleteProjectDialog } from "./ProjectDialogs";
import { PROJECT_DELETE_ENABLED } from "@/lib/projects/projectDeleteFlag";
import { deleteProject } from "@/lib/projects/projectDeletionClient";
import { confirmProjectDeleted } from "@/lib/projects/projectLocalCleanup";
export function ProjectsDashboard({
  initialPage,
  userEmail,
  accountId,
  deleteEnabled = PROJECT_DELETE_ENABLED,
}: {
  initialPage: ProjectPage;
  userEmail: string;
  accountId?: string;
  deleteEnabled?: boolean;
}) {
  const [account, setAccount] = useState(userEmail);
  const router = useRouter(),
    [page, setPage] = useState(initialPage),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null),
    [dialog, setDialog] = useState<{ project: ProjectSummary | null } | null>(
      null,
    );
  const inflight = useRef<AbortController | null>(null),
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
  async function load(more = false) {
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
  return (
    <div className="cd-projects">
      <SkipLink />
      <header className="cd-project-header">
        <Link
          className="cd-project-brand"
          href="/"
          aria-label="CaptionDeck home"
        >
          CaptionDeck
        </Link>
        <AccountMenu userEmail={userEmail} />
      </header>
      <main className="cd-project-main" id="main-content" tabIndex={-1}>
        <div className="cd-project-heading">
          <h1>Projects</h1>
          <Button
            variant="primary"
            onClick={() => setDialog({ project: null })}
          >
            New project
          </Button>
        </div>
        {createdMessage && account === userEmail && (
          <p
            className="cd-project-created"
            role="status"
            tabIndex={-1}
            ref={createdStatus}
          >
            {createdMessage}
          </p>
        )}
        <div aria-busy={busy}>
          {busy && <p role="status">Loading projects...</p>}
          {error && (
            <div role="alert" className="cd-project-error">
              <p>{error}</p>
              <Button onClick={() => void load()}>Retry</Button>
            </div>
          )}
          {!visiblePage.projects.length && !busy && !error && (
            <div className="cd-project-empty">
              <h2>No projects yet</h2>
              <p>Start with an empty local project.</p>
            </div>
          )}
          <ul className="cd-project-list">
            {visiblePage.projects.map((project) => (
              <ProjectCard
                key={project.id}
                project={project}
                onRename={(p) => setDialog({ project: p })}
                onDuplicate={(p) => {
                  duplicateOpener.current =
                    document.activeElement instanceof HTMLElement
                      ? document.activeElement
                      : null;
                  setCreatedMessage("");
                  setDuplicate(p);
                }}
                duplicatePending={duplicatePending === project.id}
                deleteEnabled={deleteEnabled && Boolean(accountId)}
                onDelete={p => {
                  deleteOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                  setCreatedMessage(""); setDeleting(p);
                }}
              />
            ))}
          </ul>
          {visiblePage.hasMore && (
            <Button disabled={busy} onClick={() => void load(true)}>
              Load more
            </Button>
          )}
          <Button variant="ghost" disabled={busy} onClick={() => void load()}>
            Refresh projects
          </Button>
        </div>
        {dialog && (
          <ProjectDialogs
            key={dialog.project?.id ?? "new"}
            open
            project={dialog.project}
            onClose={() => setDialog(null)}
            onSubmit={submit}
          />
        )}
        {duplicate && (
          <DuplicateProjectDialog
            key={duplicate.id}
            open
            pending={duplicatePending === duplicate.id}
            onClose={closeDuplicate}
            onConfirm={duplicateProject}
          />
        )}
        {deleting && account === userEmail && <DeleteProjectDialog key={deleting.id} project={deleting} onClose={closeDelete} onConfirm={removeProject} />}
      </main>
    </div>
  );
}
