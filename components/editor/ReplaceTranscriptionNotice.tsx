"use client";
import { useState } from "react";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { Button } from "@/components/ui/Button";

export function ReplaceTranscriptionNotice({
  replace,
  dismiss,
}: {
  replace: () => void;
  dismiss: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <section
        className="cd-project-transcription-notice"
        aria-label="Available transcription"
      >
        <p role="status">A transcription is available.</p>
        <Button
          variant="secondary"
          onClick={(event) => {
            event.currentTarget.focus();
            setConfirm(true);
          }}
        >
          Replace captions with transcription
        </Button>
        <Button variant="ghost" onClick={dismiss}>
          Dismiss transcription notice
        </Button>
      </section>
      <ModalDialog
        isOpen={confirm}
        onClose={() => setConfirm(false)}
        title="Replace captions?"
      >
        <p>This replaces the current captions. You can undo this.</p>
        <div className="cd-dialog-actions">
          <Button
            onClick={() => {
              replace();
              dismiss();
            }}
          >
            Replace captions
          </Button>
          <Button variant="ghost" onClick={() => setConfirm(false)}>
            Cancel
          </Button>
        </div>
      </ModalDialog>
    </>
  );
}
