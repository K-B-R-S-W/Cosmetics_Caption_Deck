"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import {
  DEFAULT_PROJECT_TITLE,
  parseTitle,
  type ProjectSummary,
} from "@/lib/projects/projectState";
import { projectMessage } from "@/lib/projects/projectClient";
import { deleteMessages, type DeleteFailure } from "@/lib/projects/projectDeletionClient";
export function ProjectDialogs({
  open,
  project,
  onClose,
  onSubmit,
}: {
  open: boolean;
  project: ProjectSummary | null;
  onClose: () => void;
  onSubmit: (title: string) => Promise<void>;
}) {
  const [title, setTitle] = useState(project?.title ?? DEFAULT_PROJECT_TITLE),
    [pending, setPending] = useState(false),
    [error, setError] = useState<string | null>(null);
  const busy = useRef(false),
    summary = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null),
    id = useId();
  useEffect(() => {
    if (error) summary.current?.focus();
  }, [error]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy.current) return;
    setError(null);
    let normalized: string;
    try {
      normalized = parseTitle(title);
    } catch (e) {
      setError(projectMessage(e));
      return;
    }
    busy.current = true;
    setPending(true);
    try {
      await onSubmit(normalized);
      onClose();
    } catch (e) {
      setError(projectMessage(e));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return (
    <ModalDialog
      isOpen={open}
      onClose={() => {
        if (!busy.current) onClose();
      }}
      title={project ? "Rename project" : "New project"}
      className="cd-project-dialog"
      initialFocusRef={input}
    >
      <form
        className="cd-project-form"
        onSubmit={submit}
        aria-busy={pending}
        noValidate
      >
        {!project && (
          <p>
            Creates an empty project. Your captions save automatically while you
            edit.
          </p>
        )}
        {error && (
          <div
            className="cd-project-error"
            role="alert"
            ref={summary}
            tabIndex={-1}
          >
            <a
              href={`#${id}`}
              onClick={(event) => {
                event.preventDefault();
                document.getElementById(id)?.focus();
              }}
            >
              {error}
            </a>
          </div>
        )}
        <Input
          ref={input}
          onFocus={(event) => event.currentTarget.select()}
          id={id}
          label="Project title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          disabled={pending}
          required
          error={error ?? undefined}
        />
        <div className="cd-project-actions">
          <Button type="submit" variant="primary" disabled={pending}>
            {pending
              ? "Working..."
              : project
                ? "Rename project"
                : "Create project"}
          </Button>
          <Button
            variant="ghost"
            type="button"
            disabled={pending}
            onClick={onClose}
          >
            Cancel
          </Button>
        </div>
      </form>
    </ModalDialog>
  );
}

export function DeleteProjectDialog({ project, onClose, onConfirm }: {
  project: ProjectSummary;
  onClose: () => void;
  onConfirm: () => Promise<DeleteFailure | void>;
}) {
  const busy = useRef(false), cancel = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<DeleteFailure | null>(null);
  async function confirm() {
    if (busy.current) return;
    busy.current = true; setPending(true); setError(null);
    try { const failure = await onConfirm(); if (failure) setError(failure); }
    catch { setError("retryable"); }
    finally { busy.current = false; setPending(false); }
  }
  return <ModalDialog isOpen title="Delete project permanently?" className="cd-project-dialog cd-project-delete-dialog"
    initialFocusRef={cancel} dismissDisabled={pending} onClose={() => { if (!busy.current) onClose(); }}>
    <div aria-busy={pending}>
      <p className="cd-project-delete-title">{project.title}</p>
      <p>The captions, title and saved settings will be permanently deleted and cannot be restored.</p>
      <p>Any running transcription for this project will be cancelled. Any saved online copy of the video is deleted too. The video file on your device is not touched.</p>
      <p>Temporary cloud audio cleanup finishes in the background and may take a few hours.</p>
      <p>Duplicate the project or export your captions first if you need to keep them.</p>
      {error && <p className="cd-project-error" role="alert">{deleteMessages[error]}</p>}
      <div className="cd-dialog-actions">
        <Button ref={cancel} disabled={pending} onClick={onClose}>Cancel</Button>
        <Button variant="danger" disabled={pending} onClick={() => void confirm()}>{pending ? "Deleting..." : "Delete permanently"}</Button>
      </div>
    </div>
  </ModalDialog>;
}

export function DuplicateProjectDialog({
  open,
  pending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  pending: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const busy = useRef(false);
  const [error, setError] = useState<string | null>(null);
  async function confirm() {
    if (busy.current || pending) return;
    busy.current = true;
    setError(null);
    try {
      await onConfirm();
    } catch (error) {
      setError(projectMessage(error));
    } finally {
      busy.current = false;
    }
  }
  return (
    <ModalDialog
      isOpen={open}
      onClose={() => {
        if (!busy.current && !pending) onClose();
      }}
      title="Duplicate project?"
      className="cd-project-dialog"
    >
      <p>
        Creates a copy with the same captions and its own copy of the saved video. Transcription jobs are not copied.
      </p>
      {error && (
        <p className="cd-project-error" role="status">
          {error}
        </p>
      )}
      <div className="cd-dialog-actions">
        <Button
          variant="primary"
          disabled={pending}
          onClick={() => void confirm()}
        >
          Duplicate
        </Button>
        <Button variant="ghost" disabled={pending} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </ModalDialog>
  );
}
