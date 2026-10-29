"use client";
import { useState } from "react";
import { Button } from "../ui/Button";
import { ModalDialog } from "../ui/ModalDialog";

export function ExportRecovery({ hasArtifact, resourceFailure, busy, canRetry, onDownload, onDiscard, onRetry }: Readonly<{
  hasArtifact: boolean;
  resourceFailure: boolean;
  busy: boolean;
  canRetry: boolean;
  onDownload: () => void;
  onDiscard: () => void;
  onRetry: () => void;
}>) {
  const [confirmRetry, setConfirmRetry] = useState(false);
  if (!hasArtifact && !resourceFailure) return null;
  return (
    <div className="cd-project-recovery-actions" aria-label="Export recovery">
      {hasArtifact && <>
        <span>Download requested. You can download again while this page stays open. Reloading discards this download.</span>
        <Button type="button" variant="secondary" disabled={busy} onClick={onDownload}>Download again</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onDiscard}>Discard download</Button>
      </>}
      {resourceFailure && <>
        <Button type="button" variant="secondary" disabled={busy || !canRetry} onClick={() => setConfirmRetry(true)}>Retry at 720p/Medium</Button>
        <ModalDialog isOpen={confirmRetry} title="Retry export at 720p/Medium" onClose={() => setConfirmRetry(false)}>
          <p>Rerender at 720p/Medium, or the source size if smaller. Captions and copied source audio stay unchanged. Keep this tab open.</p>
          <div className="cd-dialog-actions">
            <Button type="button" variant="secondary" onClick={() => setConfirmRetry(false)}>Cancel</Button>
            <Button type="button" variant="primary" onClick={() => { setConfirmRetry(false); onRetry(); }}>Retry export</Button>
          </div>
        </ModalDialog>
      </>}
    </div>
  );
}
