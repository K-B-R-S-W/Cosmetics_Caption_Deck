"use client";

import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";

export function LegacyExportConfirmation({
  isOpen,
  characters,
  onCancel,
  onConfirm,
}: Readonly<{
  isOpen: boolean;
  characters: readonly string[];
  onCancel: () => void;
  onConfirm: () => void;
}>) {
  return (
    <ModalDialog isOpen={isOpen} onClose={onCancel} title="Export with Unicode fallback?">
      <p>
        These characters cannot be drawn in FM Abhaya: {characters.join(" ")}.
        They will use the Unicode font in the exported MP4.
      </p>
      <div className="cd-dialog-actions">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button onClick={onConfirm}>Export with Unicode fallback</Button>
      </div>
    </ModalDialog>
  );
}
