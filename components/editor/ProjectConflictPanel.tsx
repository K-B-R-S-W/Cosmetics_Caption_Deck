"use client";
import { useState } from "react";
import type { ProjectDocument } from "@/lib/captions/document";
import { serializeCaptionCuesToUnicodeSrt } from "@/lib/captions/srt";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { Button } from "@/components/ui/Button";

export function ProjectConflictPanel({
  document,
  title,
  reload,
}: {
  document: ProjectDocument;
  title: string;
  reload: () => void;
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
        aria-label="Unsaved project conflict"
      >
        <p>
          This project was changed elsewhere. Your recent edits are not saved.
        </p>
        <div className="cd-project-recovery-actions">
          <Button variant="secondary" onClick={() => void copy()}>
            Copy unsaved captions
          </Button>
          <Button variant="secondary" onClick={download}>
            Download unsaved captions
          </Button>
          <Button
            variant="secondary"
            onClick={(event) => {
              event.currentTarget.focus();
              setConfirm(true);
            }}
          >
            Reload latest
          </Button>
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
