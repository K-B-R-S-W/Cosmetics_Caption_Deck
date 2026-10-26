"use client";

import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";

export function RetranscriptionConfirmation({
  isOpen,
  manualCaptionCount,
  onCancel,
  onReplace,
}: Readonly<{
  isOpen: boolean;
  manualCaptionCount: number;
  onCancel: () => void;
  onReplace: () => void;
}>) {
  return (
    <ModalDialog isOpen={isOpen} onClose={onCancel} title="Replace hand-edited word timing?">
      <p>{manualCaptionCount} caption{manualCaptionCount === 1 ? " has" : "s have"} hand-edited word timing. Re-transcribing replaces it.</p>
      <div className="cd-dialog-actions">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button variant="danger" onClick={onReplace}>Replace</Button>
      </div>
    </ModalDialog>
  );
}
