"use client";
import React, { useEffect, useRef, useState } from "react";
import { PROJECT_DELETE_ENABLED } from "@/lib/projects/projectDeleteFlag";
import type { ProjectActivity } from "@/lib/projects/projectActivity";
import { ProjectDialogs, DuplicateProjectDialog, DeleteProjectDialog } from "../ProjectDialogs";
import { useProjectsController, type ProjectsViewProps } from "../useProjectsController";
import { Toast } from "@/components/ui/Toast";
import { AppShell } from "./AppShell";
import { ProjectTile } from "./ProjectTile";
import { useProjectActivity } from "./useProjectActivity";
import { useProjectStorage } from "./useProjectStorage";
import { CheckIcon, ClockIcon, FolderIcon, SearchIcon } from "./icons";
import styles from "./projects.module.css";

type Filter = "all" | "progress" | "ready";
const filters = [
  { value: "all", label: "All projects", icon: <FolderIcon /> },
  { value: "progress", label: "In progress", icon: <ClockIcon /> },
  { value: "ready", label: "Ready", icon: <CheckIcon /> },
] satisfies Array<{ value: Filter; label: string; icon: React.ReactNode }>;
function matchesFilter(filter: Filter, activity: ProjectActivity | undefined) {
  if (filter === "all") return true;
  if (filter === "ready") return activity === "ready";
  return activity === "generating" || activity === "empty";
}

export function ProjectsPageV2(props: ProjectsViewProps) {
  const { userEmail, accountId, deleteEnabled = PROJECT_DELETE_ENABLED } = props;
  const {
    account, busy, error, dialog, duplicate, duplicatePending, createdMessage, deleting,
    createdStatusRef, visiblePage,
    load, refreshQuietly, clearCreatedMessage, submit, duplicateProject, closeDuplicate, closeDelete, removeProject,
    openCreate, openRename, closeDialog, openDuplicate, openDelete,
  } = useProjectsController(props);
  const activity = useProjectActivity(visiblePage);
  const storage = useProjectStorage(visiblePage);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const activeFilter = activity ? filter : "all";
  const needle = query.trim().toLocaleLowerCase();
  // Search and filters run in the browser, so they need every page first.
  const narrowing = Boolean(needle) || activeFilter !== "all";
  const { hasMore, nextCursor } = visiblePage;
  const actions = useRef({ load, refreshQuietly });
  useEffect(() => {
    actions.current = { load, refreshQuietly };
  });
  useEffect(() => {
    if (narrowing && hasMore && !busy && !error) void actions.current.load(true);
  }, [narrowing, hasMore, nextCursor, busy, error]);
  // The list refreshes itself when the page is shown again, so there is no refresh button.
  useEffect(() => {
    let last = 0;
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 2000) return;
      last = Date.now();
      void actions.current.refreshQuietly();
    };
    refresh();
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const loaded = visiblePage.projects;
  const shown = loaded.filter((project) =>
    matchesFilter(activeFilter, activity?.[project.id]) &&
    (!needle || project.title.toLocaleLowerCase().includes(needle) ||
      project.source.fileName?.toLocaleLowerCase().includes(needle)));
  return (
    <AppShell userEmail={userEmail} onNewProject={openCreate}
      nav={activity ? filters : []} activeNav={activeFilter} onNavigate={setFilter}>
      <main className={styles.main} id="main-content" tabIndex={-1}>
        <header className={styles.heading}>
          <h1>{filters.find((item) => item.value === activeFilter)?.label}</h1>
          <label className={styles.search}>
            <SearchIcon />
            <span className="cd-visually-hidden">Search projects</span>
            <input type="search" placeholder="Search projects" value={query}
              onChange={(event) => setQuery(event.target.value)} />
          </label>
        </header>
        {createdMessage && account === userEmail && (
          <Toast key={createdMessage} messageRef={createdStatusRef}
            tone={createdMessage.startsWith("This project is no longer") ? "info" : "success"}
            message={createdMessage.startsWith("Project deleted") ? "Project deleted" : createdMessage}
            onDismiss={clearCreatedMessage} />
        )}
        <div aria-busy={busy}>
          {busy && <p role="status" className={styles.muted}>Loading projects...</p>}
          {error && (
            <Toast key={error} tone="error" message={error}
              action={{ label: "Try again", onClick: () => void load() }} />
          )}
          {!loaded.length && !busy && !error && (
            <div className={styles.empty}>
              <h2>No projects yet</h2>
              <p>Create a project, add a video, and we will write the captions.</p>
              <button type="button" className={styles.primaryButton} onClick={openCreate}>Create a project</button>
            </div>
          )}
          {loaded.length > 0 && !shown.length && !(narrowing && (hasMore || busy)) && (
            <div className={styles.empty}>
              <h2>Nothing matches</h2>
              <p>Try another search or filter.</p>
            </div>
          )}
          <ul className={styles.grid}>
            {shown.map((project) => (
              <ProjectTile key={project.id} project={project} accountId={accountId}
                activity={activity?.[project.id]}
                storage={storage[project.id]}
                deleteEnabled={deleteEnabled && Boolean(accountId)}
                duplicatePending={duplicatePending === project.id}
                onRename={openRename} onDuplicate={openDuplicate} onDelete={openDelete} />
            ))}
          </ul>
          {visiblePage.hasMore && !narrowing && (
            <div className={styles.more}>
              <button type="button" className={styles.softButton} disabled={busy}
                onClick={() => void load(true)}>Load more</button>
            </div>
          )}
        </div>
        {dialog && (
          <ProjectDialogs key={dialog.project?.id ?? "new"} open project={dialog.project}
            onClose={closeDialog} onSubmit={submit} />
        )}
        {duplicate && (
          <DuplicateProjectDialog key={duplicate.id} open pending={duplicatePending === duplicate.id}
            onClose={closeDuplicate} onConfirm={duplicateProject} />
        )}
        {deleting && account === userEmail && (
          <DeleteProjectDialog key={deleting.id} project={deleting}
            onClose={closeDelete} onConfirm={removeProject} />
        )}
      </main>
    </AppShell>
  );
}
