import {
  MINIMUM_CUE_DURATION_MS,
  recalculateApproximateWords,
  validateDocument,
  type CaptionCue,
  type CaptionGlobalStyle,
  type CaptionPosition,
  type DocumentValidationErrorCode,
  type ProjectDocument,
} from "./document";

export const CAPTION_HISTORY_LIMIT = 200;
export const DEFAULT_NEW_CUE_DURATION_MS = 2_000;

export type CaptionCommandNoticeCode =
  | DocumentValidationErrorCode
  | "CUE_NOT_FOUND"
  | "NO_AVAILABLE_GAP"
  | "VIDEO_DURATION_REQUIRED"
  | "INVALID_ZOOM";

export type CaptionCommandNotice = Readonly<{
  code: CaptionCommandNoticeCode;
  message: string;
}>;

type TextEditMarker = Readonly<{
  cueId: string;
  at: number;
}>;

export type CaptionEditorState = Readonly<{
  past: readonly ProjectDocument[];
  present: ProjectDocument;
  future: readonly ProjectDocument[];
  videoDurationMs: number | null;
  notice: CaptionCommandNotice | null;
  lastTextEdit: TextEditMarker | null;
}>;

export type CaptionCommand =
  | Readonly<{ type: "loadTranscription"; cues: readonly CaptionCue[] }>
  | Readonly<{ type: "updateCueText"; cueId: string; text: string; at: number }>
  | Readonly<{
      type: "addCue";
      playheadMs: number;
      cueId: string;
      wordId: string;
    }>
  | Readonly<{ type: "deleteCue"; cueId: string }>
  | Readonly<{ type: "removeAllCues" }>
  | Readonly<{ type: "setStyle"; style: CaptionGlobalStyle }>
  | Readonly<{ type: "setPosition"; position: CaptionPosition }>
  | Readonly<{ type: "setSafeZone"; safeZone: boolean }>
  | Readonly<{ type: "selectCue"; cueId: string | null }>
  | Readonly<{ type: "setTimelineZoom"; timelineZoom: number }>
  | Readonly<{ type: "setVideoDuration"; durationMs: number | null }>
  | Readonly<{ type: "clearNotice" }>
  | Readonly<{ type: "undo" }>
  | Readonly<{ type: "redo" }>;

let commandIdSequence = 0;

export function createCaptionId(prefix: "cue" | "word"): string {
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return `${prefix}-${globalThis.crypto.randomUUID()}`;
  }
  commandIdSequence += 1;
  return `${prefix}-${Date.now().toString(36)}-${commandIdSequence.toString(36)}`;
}

export function createAddCueCommand(playheadMs: number): CaptionCommand {
  return {
    type: "addCue",
    playheadMs,
    cueId: createCaptionId("cue"),
    wordId: createCaptionId("word"),
  };
}

export function createCaptionEditorState(
  document: ProjectDocument,
): CaptionEditorState {
  return {
    past: [],
    present: document,
    future: [],
    videoDurationMs: null,
    notice: null,
    lastTextEdit: null,
  };
}

function notice(
  code: CaptionCommandNoticeCode,
): CaptionCommandNotice {
  const message = code === "NO_AVAILABLE_GAP"
    ? "There is no free caption gap of at least 300 ms."
    : code === "VIDEO_DURATION_REQUIRED"
      ? "Load a video before adding a caption."
      : code === "CUE_NOT_FOUND"
        ? "That caption is no longer available."
        : code === "INVALID_ZOOM"
          ? "The timeline zoom value is invalid."
          : "That edit was not applied because it would create invalid caption timing.";
  return { code, message };
}

function reject(
  state: CaptionEditorState,
  code: CaptionCommandNoticeCode,
): CaptionEditorState {
  return { ...state, notice: notice(code) };
}

function historyDuration(state: CaptionEditorState, document: ProjectDocument): number {
  if (state.videoDurationMs !== null) return state.videoDurationMs;
  return Math.max(0, ...document.cues.map((cue) => cue.endMs));
}

function validationCode(
  state: CaptionEditorState,
  document: ProjectDocument,
): DocumentValidationErrorCode | null {
  const result = validateDocument(document, historyDuration(state, document));
  return result.valid ? null : result.errors[0].code;
}

function pushPast(
  past: readonly ProjectDocument[],
  document: ProjectDocument,
): readonly ProjectDocument[] {
  const next = [...past, document];
  return next.length > CAPTION_HISTORY_LIMIT
    ? next.slice(next.length - CAPTION_HISTORY_LIMIT)
    : next;
}

function commit(
  state: CaptionEditorState,
  document: ProjectDocument,
  options: Readonly<{
    textEdit?: TextEditMarker;
    coalesce?: boolean;
    validate?: boolean;
  }> = {},
): CaptionEditorState {
  if (document === state.present) {
    return { ...state, notice: null };
  }
  if (options.validate !== false) {
    const code = validationCode(state, document);
    if (code) return reject(state, code);
  }
  return {
    ...state,
    past: options.coalesce ? state.past : pushPast(state.past, state.present),
    present: document,
    future: [],
    notice: null,
    lastTextEdit: options.textEdit ?? null,
  };
}

function preserveNonUndoableState(
  snapshot: ProjectDocument,
  current: ProjectDocument,
): ProjectDocument {
  const selectedCueId = current.selectedCueId &&
      snapshot.cues.some((cue) => cue.id === current.selectedCueId)
    ? current.selectedCueId
    : null;
  return {
    ...snapshot,
    selectedCueId,
    timelineZoom: current.timelineZoom,
  };
}

type Gap = Readonly<{ startMs: number; endMs: number }>;

function findGaps(cues: readonly CaptionCue[], durationMs: number): Gap[] {
  const sorted = [...cues].sort((left, right) => left.startMs - right.startMs);
  const gaps: Gap[] = [];
  let cursor = 0;
  for (const cue of sorted) {
    if (cue.startMs - cursor >= MINIMUM_CUE_DURATION_MS) {
      gaps.push({ startMs: cursor, endMs: cue.startMs });
    }
    cursor = Math.max(cursor, cue.endMs);
  }
  if (durationMs - cursor >= MINIMUM_CUE_DURATION_MS) {
    gaps.push({ startMs: cursor, endMs: durationMs });
  }
  return gaps;
}

function distanceToGap(playheadMs: number, gap: Gap): number {
  if (playheadMs < gap.startMs) return gap.startMs - playheadMs;
  if (playheadMs > gap.endMs) return playheadMs - gap.endMs;
  return 0;
}

function addCue(
  state: CaptionEditorState,
  command: Extract<CaptionCommand, { type: "addCue" }>,
): CaptionEditorState {
  const durationMs = state.videoDurationMs;
  if (durationMs === null || durationMs <= 0) {
    return reject(state, "VIDEO_DURATION_REQUIRED");
  }
  const gaps = findGaps(state.present.cues, durationMs);
  if (gaps.length === 0) return reject(state, "NO_AVAILABLE_GAP");

  const playheadMs = Math.max(0, Math.min(durationMs, Math.round(command.playheadMs)));
  const gap = [...gaps].sort(
    (left, right) => distanceToGap(playheadMs, left) - distanceToGap(playheadMs, right),
  )[0];
  const cueDurationMs = Math.min(
    DEFAULT_NEW_CUE_DURATION_MS,
    gap.endMs - gap.startMs,
  );
  const startMs = Math.max(
    gap.startMs,
    Math.min(playheadMs, gap.endMs - cueDurationMs),
  );
  let wordIndex = 0;
  const nextCue = recalculateApproximateWords({
    id: command.cueId,
    startMs,
    endMs: startMs + cueDurationMs,
    text: "New caption",
    words: [],
  }, {}, () => `${command.wordId}-${++wordIndex}`);
  const cues = [...state.present.cues, nextCue].sort(
    (left, right) => left.startMs - right.startMs,
  );
  return commit(state, { ...state.present, cues, selectedCueId: nextCue.id });
}

export function captionEditorReducer(
  state: CaptionEditorState,
  command: CaptionCommand,
): CaptionEditorState {
  switch (command.type) {
    case "loadTranscription": {
      const cues = command.cues.map((cue) => ({
        ...cue,
        words: cue.words.map((word) => ({ ...word })),
      }));
      return commit(state, {
        ...state.present,
        cues,
        selectedCueId: null,
      });
    }
    case "updateCueText": {
      const index = state.present.cues.findIndex((cue) => cue.id === command.cueId);
      if (index < 0) return reject(state, "CUE_NOT_FOUND");
      const cues = [...state.present.cues];
      cues[index] = recalculateApproximateWords(cues[index], { text: command.text });
      const coalesce = Boolean(
        state.lastTextEdit &&
        state.lastTextEdit.cueId === command.cueId &&
        command.at >= state.lastTextEdit.at &&
        command.at - state.lastTextEdit.at <= 1_000,
      );
      return commit(
        state,
        { ...state.present, cues },
        {
          coalesce,
          textEdit: { cueId: command.cueId, at: command.at },
        },
      );
    }
    case "addCue":
      return addCue(state, command);
    case "deleteCue": {
      if (!state.present.cues.some((cue) => cue.id === command.cueId)) {
        return reject(state, "CUE_NOT_FOUND");
      }
      return commit(state, {
        ...state.present,
        cues: state.present.cues.filter((cue) => cue.id !== command.cueId),
        selectedCueId: state.present.selectedCueId === command.cueId
          ? null
          : state.present.selectedCueId,
      });
    }
    case "removeAllCues":
      return state.present.cues.length === 0
        ? { ...state, notice: null }
        : commit(state, { ...state.present, cues: [], selectedCueId: null });
    case "setStyle":
      return commit(
        state,
        { ...state.present, globalStyle: { ...command.style } },
        { validate: false },
      );
    case "setPosition":
      return commit(
        state,
        { ...state.present, position: { ...command.position } },
        { validate: false },
      );
    case "setSafeZone":
      return commit(
        state,
        { ...state.present, safeZone: command.safeZone },
        { validate: false },
      );
    case "selectCue":
      if (
        command.cueId !== null &&
        !state.present.cues.some((cue) => cue.id === command.cueId)
      ) {
        return reject(state, "CUE_NOT_FOUND");
      }
      return {
        ...state,
        present: { ...state.present, selectedCueId: command.cueId },
        notice: null,
        lastTextEdit: null,
      };
    case "setTimelineZoom":
      if (!Number.isFinite(command.timelineZoom) || command.timelineZoom <= 0) {
        return reject(state, "INVALID_ZOOM");
      }
      return {
        ...state,
        present: { ...state.present, timelineZoom: command.timelineZoom },
        notice: null,
        lastTextEdit: null,
      };
    case "setVideoDuration":
      return {
        ...state,
        videoDurationMs: command.durationMs,
        notice: null,
        lastTextEdit: null,
      };
    case "clearNotice":
      return { ...state, notice: null };
    case "undo": {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return {
        ...state,
        past: state.past.slice(0, -1),
        present: preserveNonUndoableState(previous, state.present),
        future: [state.present, ...state.future].slice(0, CAPTION_HISTORY_LIMIT),
        notice: null,
        lastTextEdit: null,
      };
    }
    case "redo": {
      const [next, ...remaining] = state.future;
      if (!next) return state;
      return {
        ...state,
        past: pushPast(state.past, state.present),
        present: preserveNonUndoableState(next, state.present),
        future: remaining,
        notice: null,
        lastTextEdit: null,
      };
    }
  }
}

export type HistoryShortcut = "undo" | "redo" | null;

export function getHistoryShortcut(
  input: Readonly<{
    key: string;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    targetTagName?: string;
    targetIsContentEditable?: boolean;
  }>,
): HistoryShortcut {
  if (
    ["INPUT", "TEXTAREA", "SELECT"].includes(input.targetTagName ?? "") ||
    input.targetIsContentEditable
  ) {
    return null;
  }
  if (!input.ctrlKey && !input.metaKey) return null;
  const key = input.key.toLowerCase();
  if (key === "z") return input.shiftKey ? "redo" : "undo";
  if (key === "y" && !input.shiftKey) return "redo";
  return null;
}
