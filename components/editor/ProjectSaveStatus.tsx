"use client";
import { useRef, useState } from "react";
import type { SaveState } from "@/lib/projects/projectSaveCoordinator";
import { ModalDialog } from "@/components/ui/ModalDialog";
import { Button } from "@/components/ui/Button";
const labels = {
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Unsaved changes",
  offline: "Offline - will save when you reconnect",
  failed: "Save failed",
  conflict: "Conflict",
  "signed-out": "Signed out - sign in again",
  "invalid-title": "Fix the project title to save",
};
export function ProjectSaveStatus({
  state,
  retry,
  reload = () => window.location.reload(),
}: {
  state: SaveState;
  retry: () => void;
  reload?: () => void;
}) {
  const [confirmReload, setConfirmReload] = useState(false);
  const status = useRef<HTMLDivElement>(null);
  return (
    <>
      <div
        className="cd-owned-save"
        role="status"
        aria-live="polite"
        tabIndex={-1}
        ref={status}
      >
        <span>{labels[state.status]}</span>
        {state.status === "failed" && (
          <>
            {" "}
            -{" "}
            <button
              className="cd-btn cd-btn-ghost cd-btn-sm"
              onClick={() => {
                status.current?.focus();
                retry();
              }}
            >
              Retry
            </button>
          </>
        )}
        {state.status === "conflict" && (
          <div className="cd-owned-conflict">
            <p>
              This project was changed elsewhere. Your recent edits are not
              saved.
            </p>
            <button
              className="cd-btn cd-btn-ghost cd-btn-sm"
              onClick={(event) => {
                event.currentTarget.focus();
                setConfirmReload(true);
              }}
            >
              Reload latest
            </button>
          </div>
        )}
      </div>
      <ModalDialog
        isOpen={confirmReload}
        onClose={() => setConfirmReload(false)}
        title="Reload latest project?"
      >
        <p>
          Your unsaved local edits will be discarded. Reload the latest saved
          project?
        </p>
        <Button onClick={reload}>Reload latest</Button>
        <Button variant="ghost" onClick={() => setConfirmReload(false)}>
          Stay
        </Button>
      </ModalDialog>
    </>
  );
}
