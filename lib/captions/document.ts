import type { RenderCaption, RenderStyle } from "@/lib/renderer/canvasRenderer";

export const PROJECT_DOCUMENT_VERSION = 1 as const;
export const MINIMUM_CUE_DURATION_MS = 300;

export type CaptionTransition = unknown;

export type TimedWord = {
  id: string;
  text: string;
  startMs: number;
  endMs: number;
  timingSource: "approximate" | "provider" | "manual";
};

export type CaptionCue = {
  id: string;
  startMs: number;
  endMs: number;
  text: string;
  words: TimedWord[];
  sourceSentenceId?: string;
  styleOverrideId?: string;
  transitionOverride?: CaptionTransition;
};

export type CaptionGlobalStyle = Omit<RenderStyle, "yPosition">;

export type CaptionPosition = {
  x: number;
  y: number;
};

export type ProjectDocument = {
  version: 1;
  cues: CaptionCue[];
  globalStyle: CaptionGlobalStyle;
  position: CaptionPosition;
  safeZone: boolean;
  selectedCueId: string | null;
  timelineZoom: number;
};

export const DEFAULT_GLOBAL_STYLE: CaptionGlobalStyle = {
  lay: "over",
  fs: 0.055,
  fc: "#ffffff",
  sc: "#000000",
  sw: 0.18,
  bold: true,
  bar: 0.22,
  pill: false,
};

export function createProjectDocument(
  overrides: Partial<ProjectDocument> = {},
): ProjectDocument {
  return {
    version: PROJECT_DOCUMENT_VERSION,
    cues: [],
    globalStyle: { ...DEFAULT_GLOBAL_STYLE },
    position: { x: 0.5, y: 0.72 },
    safeZone: false,
    selectedCueId: null,
    timelineZoom: 1,
    ...overrides,
  };
}

export type TranscriptionCaption = Readonly<{
  s: number;
  e: number;
  t: string;
}>;

type IdFactory = () => string;

let fallbackIdSequence = 0;

function defaultIdFactory(): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  fallbackIdSequence += 1;
  return `captiondeck-${Date.now().toString(36)}-${fallbackIdSequence.toString(36)}`;
}

function tokenize(text: string): string[] {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u) : [];
}

function approximateBoundaries(
  startMs: number,
  endMs: number,
  wordCount: number,
  index: number,
): Pick<TimedWord, "startMs" | "endMs"> {
  const durationMs = endMs - startMs;
  return {
    startMs: startMs + Math.round(durationMs * index / wordCount),
    endMs: startMs + Math.round(durationMs * (index + 1) / wordCount),
  };
}

export function recalculateApproximateWords(
  cue: CaptionCue,
  updates: Partial<Pick<CaptionCue, "text" | "startMs" | "endMs">> = {},
  createId: IdFactory = defaultIdFactory,
): CaptionCue {
  const next = { ...cue, ...updates };
  const tokens = tokenize(next.text);
  const words = tokens.map((text, index): TimedWord => {
    const existing = cue.words[index];
    if (
      existing &&
      existing.text === text &&
      existing.timingSource !== "approximate"
    ) {
      return { ...existing };
    }
    return {
      id: existing?.id ?? createId(),
      text,
      ...approximateBoundaries(next.startMs, next.endMs, tokens.length, index),
      timingSource: "approximate",
    };
  });
  return { ...next, words };
}

export function fromTranscriptionResult(
  captions: readonly TranscriptionCaption[],
  createId: IdFactory = defaultIdFactory,
): CaptionCue[] {
  return captions.map((caption, index) => {
    const cue: CaptionCue = {
      id: createId(),
      startMs: Math.round(caption.s * 1_000),
      endMs: Math.round(caption.e * 1_000),
      text: caption.t,
      words: [],
      sourceSentenceId: `sentence-${index + 1}`,
    };
    return recalculateApproximateWords(cue, {}, createId);
  });
}

export function toRenderCaptions(
  documentOrCues: Pick<ProjectDocument, "cues"> | readonly CaptionCue[],
): RenderCaption[] {
  const cues = "cues" in documentOrCues
    ? documentOrCues.cues
    : documentOrCues;
  return cues.map((cue) => ({
    s: cue.startMs / 1_000,
    e: cue.endMs / 1_000,
    t: cue.text,
  }));
}

export function hasApproximateTiming(document: ProjectDocument): boolean {
  return document.cues.some((cue) =>
    cue.words.some((word) => word.timingSource === "approximate")
  );
}

export type DocumentValidationErrorCode =
  | "TIME_NOT_FINITE"
  | "START_NEGATIVE"
  | "END_NOT_AFTER_START"
  | "CUE_TOO_SHORT"
  | "END_PAST_DURATION"
  | "WORD_OUTSIDE_CUE"
  | "CUE_OVERLAP"
  | "DUPLICATE_CUE_ID"
  | "DUPLICATE_WORD_ID";

export type DocumentValidationError = Readonly<{
  code: DocumentValidationErrorCode;
  cueId: string;
  wordId?: string;
}>;

export type DocumentValidationResult =
  | Readonly<{ valid: true; errors: readonly [] }>
  | Readonly<{ valid: false; errors: readonly DocumentValidationError[] }>;

export function validateDocument(
  document: ProjectDocument,
  videoDurationMs: number,
): DocumentValidationResult {
  const errors: DocumentValidationError[] = [];
  const cueIds = new Set<string>();
  const wordIds = new Set<string>();

  for (const cue of document.cues) {
    if (cueIds.has(cue.id)) {
      errors.push({ code: "DUPLICATE_CUE_ID", cueId: cue.id });
    }
    cueIds.add(cue.id);

    if (!Number.isFinite(cue.startMs) || !Number.isFinite(cue.endMs)) {
      errors.push({ code: "TIME_NOT_FINITE", cueId: cue.id });
      continue;
    }
    if (cue.startMs < 0) {
      errors.push({ code: "START_NEGATIVE", cueId: cue.id });
    }
    if (cue.endMs <= cue.startMs) {
      errors.push({ code: "END_NOT_AFTER_START", cueId: cue.id });
    } else if (cue.endMs - cue.startMs < MINIMUM_CUE_DURATION_MS) {
      errors.push({ code: "CUE_TOO_SHORT", cueId: cue.id });
    }
    if (cue.endMs > videoDurationMs) {
      errors.push({ code: "END_PAST_DURATION", cueId: cue.id });
    }

    for (const word of cue.words) {
      if (wordIds.has(word.id)) {
        errors.push({
          code: "DUPLICATE_WORD_ID",
          cueId: cue.id,
          wordId: word.id,
        });
      }
      wordIds.add(word.id);
      if (
        !Number.isFinite(word.startMs) ||
        !Number.isFinite(word.endMs) ||
        word.startMs < cue.startMs ||
        word.endMs > cue.endMs ||
        word.endMs <= word.startMs
      ) {
        errors.push({
          code: "WORD_OUTSIDE_CUE",
          cueId: cue.id,
          wordId: word.id,
        });
      }
    }
  }

  const chronological = [...document.cues].sort(
    (left, right) => left.startMs - right.startMs || left.endMs - right.endMs,
  );
  for (let index = 1; index < chronological.length; index += 1) {
    if (chronological[index].startMs < chronological[index - 1].endMs) {
      errors.push({ code: "CUE_OVERLAP", cueId: chronological[index].id });
    }
  }

  return errors.length === 0
    ? { valid: true, errors: [] }
    : { valid: false, errors };
}
