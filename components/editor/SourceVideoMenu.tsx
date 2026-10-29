"use client";
import { useState } from "react";
import { EditorMenu } from "./EditorMenu";
import { Button } from "../ui/Button";
import { ModalDialog } from "../ui/ModalDialog";
export function SourceVideoMenu({
  change,
  remove,
  forgetLegacy,
}: {
  change: () => void;
  remove: () => void;
  forgetLegacy?: () => void;
}) {
  const [confirmRemove, setConfirmRemove] = useState(false);
  return (
    <>
      <EditorMenu
        ariaLabel="Video attached"
        description="Stays on this device"
        label={
          <span className="cd-source-status" role="status">
            <span
              className="cd-source-status-dot is-attached"
              aria-hidden="true"
            />
            <span>Video attached</span>
          </span>
        }
      >
        <Button role="menuitem" variant="ghost" onClick={change}>
          Change video
        </Button>
        <Button
          role="menuitem"
          variant="ghost"
          onClick={() => setConfirmRemove(true)}
        >
          Remove video
        </Button>
        {forgetLegacy && (
          <Button role="menuitem" variant="ghost" onClick={forgetLegacy}>
            Remove old saved access
          </Button>
        )}
      </EditorMenu>
      <ModalDialog
        isOpen={confirmRemove}
        onClose={() => setConfirmRemove(false)}
        title="Remove video?"
      >
        <p>The local video will be disconnected. Your captions will be kept.</p>
        <div className="cd-dialog-actions">
          <Button variant="secondary" onClick={() => setConfirmRemove(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              setConfirmRemove(false);
              remove();
            }}
          >
            Remove video
          </Button>
        </div>
      </ModalDialog>
    </>
  );
}
