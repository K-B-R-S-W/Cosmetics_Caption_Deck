"use client";
import Link from "next/link";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { Button } from "@/components/ui/Button";
import { SkipLink } from "@/components/ui/SkipLink";
import { ProjectCard } from "./ProjectCard";
import { ProjectDialogs, DuplicateProjectDialog, DeleteProjectDialog } from "./ProjectDialogs";
import { PROJECT_DELETE_ENABLED } from "@/lib/projects/projectDeleteFlag";
import { useProjectsController, type ProjectsViewProps } from "./useProjectsController";
export function ProjectsDashboard(props: ProjectsViewProps) {
  const { userEmail, accountId, deleteEnabled = PROJECT_DELETE_ENABLED } = props;
  const {
    account, busy, error, dialog, duplicate, duplicatePending, createdMessage, deleting,
    createdStatusRef, visiblePage,
    load, submit, duplicateProject, closeDuplicate, closeDelete, removeProject,
    openCreate, openRename, closeDialog, openDuplicate, openDelete,
  } = useProjectsController(props);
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
            onClick={openCreate}
          >
            New project
          </Button>
        </div>
        {createdMessage && account === userEmail && (
          <p
            className="cd-project-created"
            role="status"
            tabIndex={-1}
            ref={createdStatusRef}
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
                onRename={openRename}
                onDuplicate={(p) => openDuplicate(p, document.activeElement instanceof HTMLElement ? document.activeElement : null)}
                duplicatePending={duplicatePending === project.id}
                deleteEnabled={deleteEnabled && Boolean(accountId)}
                onDelete={p => openDelete(p, document.activeElement instanceof HTMLElement ? document.activeElement : null)}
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
            onClose={closeDialog}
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
