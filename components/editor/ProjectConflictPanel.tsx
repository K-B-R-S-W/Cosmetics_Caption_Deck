"use client";
import { useState } from "react";
import type { ProjectDocument } from "@/lib/captions/document";
import { serializeCaptionCuesToUnicodeSrt } from "@/lib/captions/srt";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { Button } from "@/components/ui/Button";
import type { UnavailableReason } from "@/lib/projects/projectDeletionClient";

export function ProjectConflictPanel({
  document,
  title,
  reload,
  unavailable,
  backToProjects,
}: {
  document: ProjectDocument;
  title: string;
  reload: () => void;
  unavailable?: UnavailableReason;
  backToProjects?: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(
        document.cues.map((cue) => cue.text).join("\n"),
      );
      setMessage("Unsaved captions copied.");
    } catch {
      setMessage("Copy failed. Download your unsaved captions instead.");
    }
  }
  function download() {
    const blob = new Blob([serializeCaptionCuesToUnicodeSrt(document.cues)], {
      type: "text/plain;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement("a");
    link.href = url;
    const name =
      title
        .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
        .trim()
        .slice(0, 120) || "project";
    link.download = `${name}-unsaved.srt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  return (
    <>
      <section
        className="cd-project-conflict"
        aria-label={unavailable ? "Unavailable project" : "Unsaved project conflict"}
      >
        <p>
          {unavailable
            ? `${unavailable === "deleted" ? "This project was deleted" : unavailable === "checking" ? "Checking project availability" : "This project is no longer available"}. Your local draft is kept here. Changes are not saved.`
            : "This project was changed elsewhere. Your recent edits are not saved."}
        </p>
        <div className="cd-project-recovery-actions">
          <Button variant="secondary" onClick={() => void copy()}>
            {unavailable ? "Copy draft" : "Copy unsaved captions"}
          </Button>
          <Button variant="secondary" onClick={download}>
            {unavailable ? "Download draft" : "Download unsaved captions"}
          </Button>
          {unavailable ? <Button variant="secondary" onClick={backToProjects}>Back to projects</Button> : <Button
            variant="secondary"
            onClick={(event) => {
              event.currentTarget.focus();
              setConfirm(true);
            }}
          >
            Reload latest
          </Button>}
        </div>
        {message && <p role="status">{message}</p>}
      </section>
      <ModalDialog
        isOpen={confirm}
        onClose={() => setConfirm(false)}
        title="Reload latest project?"
      >
        <p>
          Your unsaved local edits will be discarded. Reload the latest saved
          project?
        </p>
        <div className="cd-dialog-actions">
          <Button onClick={reload}>Reload latest</Button>
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            Stay
          </Button>
        </div>
      </ModalDialog>
    </>
  );
}
