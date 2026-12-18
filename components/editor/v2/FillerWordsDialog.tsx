"use client";

import React, { useMemo, useState } from "react";
import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import type { CaptionCue } from "@/lib/captions/document";
import { FILLER_KINDS, planFillerRemoval, type FillerKind } from "@/lib/captions/fillerWords";

type Props = Readonly<{
  isOpen: boolean;
  onClose: () => void;
  cues: readonly CaptionCue[];
  onApply: (edits: readonly { cueId: string; text: string }[], deleteCueIds: readonly string[]) => void;
}>;

export function FillerWordsDialog({ isOpen, onClose, cues, onApply }: Props) {
  const [kinds, setKinds] = useState<readonly FillerKind[]>(["sounds", "phrases", "sinhala"]);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const changes = useMemo(() => (isOpen ? planFillerRemoval(cues, kinds) : []), [cues, isOpen, kinds]);
  const chosen = changes.filter((change) => !skipped.has(change.cueId));
  const emptied = chosen.filter((change) => change.emptied).length;

  const toggleKind = (kind: FillerKind) =>
    setKinds((current) => (current.includes(kind) ? current.filter((id) => id !== kind) : [...current, kind]));
  const toggleCue = (cueId: string) =>
    setSkipped((current) => {
      const next = new Set(current);
      if (!next.delete(cueId)) next.add(cueId);
      return next;
    });

  return (
    <ModalDialog isOpen={isOpen} onClose={onClose} title="Remove filler words">
      <fieldset className="cd-filler-kinds">
        <legend>Remove</legend>
        {FILLER_KINDS.map((kind) => (
          <label key={kind.id}>
            <input type="checkbox" checked={kinds.includes(kind.id)} onChange={() => toggleKind(kind.id)} />
            <span>{kind.label}</span>
            <small>{kind.example}</small>
          </label>
        ))}
      </fieldset>
      {changes.length === 0 ? (
        <p className="cd-filler-empty" role="status">No filler words found in your captions.</p>
      ) : (
        <>
          <p className="cd-filler-count" role="status">
            {chosen.length} of {changes.length} {changes.length === 1 ? "caption" : "captions"} will change.
            {emptied > 0 && ` ${emptied} ${emptied === 1 ? "has" : "have"} nothing left, so will be deleted.`}
          </p>
          <ul className="cd-filler-list">
            {changes.map((change) => (
              <li key={change.cueId} data-skipped={skipped.has(change.cueId) || undefined}>
                <label>
                  <input type="checkbox" checked={!skipped.has(change.cueId)} onChange={() => toggleCue(change.cueId)}
                    aria-label={`Change caption: ${change.before}`} />
                  <span className="cd-filler-before">{change.before}</span>
                  <span className="cd-filler-after">{change.emptied ? "(deleted)" : change.after}</span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="cd-dialog-actions">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button
          variant="primary"
          disabled={chosen.length === 0}
          onClick={() => {
            onApply(
              chosen.filter((change) => !change.emptied).map((change) => ({ cueId: change.cueId, text: change.after })),
              chosen.filter((change) => change.emptied).map((change) => change.cueId),
            );
            setSkipped(new Set());
            onClose();
          }}
        >
          Remove from {chosen.length} {chosen.length === 1 ? "caption" : "captions"}
        </Button>
      </div>
    </ModalDialog>
  );
}
