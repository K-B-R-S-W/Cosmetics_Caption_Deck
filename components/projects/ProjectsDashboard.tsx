"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { Button } from "@/components/ui/Button";
import {
  projectClient,
  projectMessage,
  ProjectSignedOut,
  type ProjectPage,
} from "@/lib/projects/projectClient";
import type { ProjectSummary } from "@/lib/projects/projectState";
import { ProjectCard } from "./ProjectCard";
import { ProjectDialogs } from "./ProjectDialogs";
export function ProjectsDashboard({
  initialPage,
  userEmail,
}: {
  initialPage: ProjectPage;
  userEmail: string;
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
      router.refresh();
    }
  }, [userEmail, router]);
  function signedOut(e: unknown) {
    if (e instanceof ProjectSignedOut) {
      inflight.current?.abort();
      mutation.current?.abort();
      setPage({ projects: [], hasMore: false, nextCursor: null });
      setDialog(null);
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
  const visiblePage =
    account === userEmail
      ? page
      : { projects: [], hasMore: false, nextCursor: null };
  return (
    <div className="cd-projects">
      <header className="cd-project-header">
        <Link
          className="cd-project-brand"
          href="/"
          aria-label="CaptionDeck home"
        >
          CaptionDeck
        </Link>
        <nav aria-label="Main navigation">
          <a href="/projects" aria-current="page">
            Projects
          </a>
        </nav>
        <AccountMenu userEmail={userEmail} />
      </header>
      <main className="cd-project-main">
        <div className="cd-project-heading">
          <h1>Projects</h1>
          <Button
            variant="primary"
            onClick={() => setDialog({ project: null })}
          >
            New project
          </Button>
        </div>
        <p className="cd-project-notice">
          Saving captions to projects is coming soon. Opening a project starts a
          fresh editor.
        </p>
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
      </main>
    </div>
  );
}
