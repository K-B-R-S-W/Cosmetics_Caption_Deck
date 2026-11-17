"use client";
import { useId } from "react";
import type { ProjectSummary } from "@/lib/projects/projectState";
import { sourceSummary } from "@/lib/projects/projectState";
import { Button } from "@/components/ui/Button";
export function ProjectCard({
  project,
  onRename,
  onDuplicate,
  duplicatePending = false,
  onDelete,
  deleteEnabled = false,
}: {
  project: ProjectSummary;
  onRename: (project: ProjectSummary) => void;
  onDuplicate?: (project: ProjectSummary) => void;
  duplicatePending?: boolean;
  onDelete?: (project: ProjectSummary) => void;
  deleteEnabled?: boolean;
}) {
  const source = sourceSummary(project.source);
  const deleteDescriptionId = useId();
  return (
    <li className="cd-project-card">
      <div className="cd-project-placeholder" aria-hidden="true">
        <span>CC</span>
      </div>
      <div className="cd-project-details">
        <h2>
          <a href={`/editor?project=${encodeURIComponent(project.id)}`}>
            {project.title}
          </a>
        </h2>
        <p className="cd-project-muted">
          Updated{" "}
          <time dateTime={project.updatedAt} suppressHydrationWarning>
            {new Date(project.updatedAt).toLocaleString("en-GB", {
              dateStyle: "medium",
              timeStyle: "short",
            })}
          </time>
        </p>
        <p className="cd-project-muted">
          {Object.keys(source).length
            ? [
                source.fileName,
                source.container,
                source.duration ? `${source.duration.toFixed(1)}s` : null,
                source.width && source.height
                  ? `${source.width} x ${source.height}`
                  : null,
              ]
                .filter(Boolean)
                .join(" / ")
            : "Local source not attached"}
        </p>
      </div>
      <div className="cd-project-actions">
        <Button
          onClick={() => onRename(project)}
          aria-label={`Rename ${project.title}`}
        >
          Rename
        </Button>
        <Button
          disabled={duplicatePending}
          onClick={(event) => {
            event.currentTarget.focus();
            onDuplicate?.(project);
          }}
          aria-label={`Duplicate ${project.title}`}
        >
          Duplicate
        </Button>
        <Button variant="danger" disabled={!deleteEnabled} aria-describedby={deleteEnabled ? undefined : deleteDescriptionId} onClick={event => { event.currentTarget.focus(); onDelete?.(project); }}>
          Delete
        </Button>
        {!deleteEnabled && <p className="cd-project-muted" id={deleteDescriptionId}>
          Available after cleanup-safe deletion is added
        </p>}
      </div>
    </li>
  );
}
