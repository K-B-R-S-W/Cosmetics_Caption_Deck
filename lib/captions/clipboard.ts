import type { CaptionCue } from "./document";

/**
 * Copied captions, kept in memory for this tab (they carry words, timing and style, which plain text cannot).
 * The plain text also goes to the system clipboard so it pastes into other apps.
 */
let copied: readonly CaptionCue[] = [];
const listeners = new Set<() => void>();

function clone(cue: CaptionCue): CaptionCue {
  return {
    ...cue,
    words: cue.words.map((word) => ({ ...word })),
    styleOverride: cue.styleOverride ? { ...cue.styleOverride } : undefined,
    positionOverride: cue.positionOverride ? { ...cue.positionOverride } : undefined,
  };
}

export function copyCaptions(cues: readonly CaptionCue[]): string {
  copied = [...cues].sort((a, b) => a.startMs - b.startMs).map(clone);
  for (const listener of listeners) listener();
  return copied.map((cue) => cue.text).join("\n");
}
export function copiedCaptions(): readonly CaptionCue[] {
  return copied;
}
export function clearCopiedCaptions() {
  copied = [];
  for (const listener of listeners) listener();
}
export function subscribeCopiedCaptions(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
