"use client";
import { useRef } from "react";
import type { SaveState } from "@/lib/projects/projectSaveCoordinator";
const labels = {
  saved: "Saved",
  saving: "Saving…",
  unsaved: "Unsaved changes",
  offline: "Offline - will save when you reconnect",
  failed: "Save failed",
  conflict: "Conflict",
  unavailable: "Project unavailable - changes are not saved",
  "signed-out": "Signed out - sign in again",
  "invalid-title": "Fix the project title to save",
};
export function ProjectSaveStatus({
  state,
  retry,
}: {
  state: SaveState;
  retry: () => void;
}) {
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
      </div>
    </>
  );
}
