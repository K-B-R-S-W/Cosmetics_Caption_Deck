import {
  DEFAULT_HIGHLIGHT_SETTINGS,
  MINIMUM_CUE_DURATION_MS,
  recalculateApproximateWords,
  updateCueTextPreservingManualTiming,
  validateDocument,
  type CaptionCue,
  type CaptionGlobalStyle,
  type CaptionHighlightSettings,
  type CaptionPosition,
  type DocumentValidationErrorCode,
  type ProjectDocument,
  type RegroupMode,
} from "./document";
import {
  BASE_LAYER_ID, MAX_LAYERS, cleanLayerName, layerIdOfCue, layersOf, layersOverlapInTime,
  newLayerName, setLayerCues, withLayers,
} from "./layers";
import { isNeutralGrade, resolveGrade, type GradeSettings } from "./grade";
import { carryDepths, copyDepth } from "./depth";
import { isDefaultSmartStyle, resolveSmartStyle, type SmartStyleSettings } from "./smartStyle";
import { isDefaultExit, isDefaultLoop, resolveExit, resolveLoop, type ExitSettings, type LoopSettings } from "./motion";
import {
  DEFAULT_WORD_TIMING,
  normalizeWordTiming,
  type CaptionWordTiming,
} from "./wordTiming";
import {
  regroupCues,
  type RegroupErrorCode,
  type RegroupNotice,
  type RegroupNoticeCode,
} from "./regroup";
import {
  DEFAULT_CAPTION_TRANSITION,
  type CaptionTransition,
} from "./transitions";
import {
  applyStyleConfiguration,
  isProjectStyleConfiguration,
  type ProjectStyleConfiguration,
} from "./presets";
import { validateCaptionTextLimit } from "./textLimits";
import { proposeLongCaptionSplit } from "./textLimits";
import {
  planShift,
  planStretch,
  restoreRangeCueTiming,
  type RangeTimingErrorCode,
} from "./rangeTiming";
import { affineTimeMapper, retimeCue } from "./wordTimeMapping";
import { applyAlignmentToDocument, type AlignmentWordTime } from "./alignment";
import type { TranscriptionCaption } from "./document";
import {
  freezeWordTiming,
  planWordEdit,
  type WordTimingEdit,
  type WordEditIssue,
} from "./wordEditing";

export const CAPTION_HISTORY_LIMIT = 200;
export const DEFAULT_NEW_CUE_DURATION_MS = 2_000;

export type CaptionCommandNoticeCode =
  | DocumentValidationErrorCode
  | RegroupErrorCode
  | "CUE_NOT_FOUND"
  | "NO_AVAILABLE_GAP"
  | "SPLIT_NOT_AVAILABLE"
  | "VIDEO_DURATION_REQUIRED"
  | "INVALID_ZOOM"
  | "REGROUP_UNCHANGED"
  | RegroupNoticeCode
  | "STYLE_CONFIGURATION_INVALID"
  | "CAPTION_TEXT_TOO_LONG"
  | "LONG_CAPTION_SPLIT_UNAVAILABLE"
  | "NO_ORIGINAL_TIMING"
  | "RANGE_TIMING_APPLIED"
  | "RANGE_TIMING_RESET"
  | "WORD_EDIT_REJECTED"
  | "LAYER_NOT_FOUND"
  | "LAYER_LIMIT"
  | "LAYERS_OVERLAP"
  | "LAYER_OCCUPIED"
  | "WORD_TIMING_RESET_AFTER_TEXT_EDIT"
  | RangeTimingErrorCode;

export type CaptionCommandNotice = Readonly<{
  code: CaptionCommandNoticeCode;
  message: string;
}>;

export type StyleConfigurationSource = "template" | "preset";
export type StyleConfigurationOutcome = Readonly<{
  requestId: string;
  committed: boolean;
  notice: CaptionCommandNotice | null;
}>;

type TextEditMarker = Readonly<{
  cueId: string;
  at: number;
}>;
export type ProjectEffectKey = "grade" | "loopAnimation" | "exitAnimation" | "smartStyle";
type StyleEditMarker = Readonly<{
  scope: "global" | "cue";
  cueId?: string;
  property: keyof CaptionGlobalStyle | ProjectEffectKey;
  interactionId: string;
}>;
type HighlightEditMarker = Readonly<{
  scope: "global" | "cue";
  cueId?: string;
  interactionId: string;
}>;
type WordTimingEditMarker = Readonly<{
  scope: "global" | "cue";
  cueId?: string;
  interactionId: string;
}>;
type ManualWordEditMarker = Readonly<{
  cueId: string;
  wordId: string;
  interactionId: string;
}>;
type TransitionEditMarker = Readonly<{
  scope: "global" | "cue";
  cueId?: string;
  interactionId: string;
}>;

export type CaptionEditorState = Readonly<{
  past: readonly ProjectDocument[];
  present: ProjectDocument;
  future: readonly ProjectDocument[];
  videoDurationMs: number | null;
  notice: CaptionCommandNotice | null;
  lastTextEdit: TextEditMarker | null;
  lastStyleEdit: StyleEditMarker | null;
  lastHighlightEdit: HighlightEditMarker | null;
  lastWordTimingEdit: WordTimingEditMarker | null;
  lastManualWordEdit: ManualWordEditMarker | null;
  lastTransitionEdit: TransitionEditMarker | null;
  styleConfigurationOutcome: StyleConfigurationOutcome | null;
}>;

export type CaptionCommand =
  | Readonly<{ type: "addLayer"; layerId: string }>
  | Readonly<{ type: "renameLayer"; layerId: string; name: string }>
  | Readonly<{ type: "setLayerHidden"; layerId: string; hidden: boolean }>
  | Readonly<{ type: "moveLayer"; layerId: string; direction: "back" | "front" }>
  | Readonly<{ type: "deleteLayer"; layerId: string }>
  | Readonly<{ type: "flattenLayers" }>
  /** Moves one caption, at the same time, onto another layer. */
  | Readonly<{ type: "moveCueToLayer"; cueId: string; toLayerId: string }>
  /** Runs an ordinary caption command on one layer's captions instead of the base layer's. */
  | Readonly<{ type: "onLayer"; layerId: string; command: CaptionCommand }>
  | Readonly<{ type: "loadTranscription"; cues: readonly CaptionCue[] }>
  | Readonly<{ type: "importSrt"; cues: readonly CaptionCue[] }>
  | Readonly<{ type: "updateCueText"; cueId: string; text: string; at: number }>
  | Readonly<{
      type: "addCue";
      playheadMs: number;
      cueId: string;
      wordId: string;
    }>
  | Readonly<{ type: "deleteCue"; cueId: string }>
  | Readonly<{ type: "moveCue"; cueId: string; deltaMs: number }>
  | Readonly<{
      type: "resizeCue";
      cueId: string;
      edge: "start" | "end";
      timeMs: number;
    }>
  | Readonly<{ type: "nudgeCue"; cueId: string; deltaMs: number }>
  | Readonly<{
      type: "setCueTiming";
      cueId: string;
      startMs: number;
      endMs: number;
    }>
  | Readonly<{ type: "resetCueTiming"; cueId: string }>
  | Readonly<{ type: "shiftCues"; cueIds: readonly string[]; deltaMs: number }>
  | Readonly<{
      type: "stretchCues";
      firstCueId: string;
      lastCueId: string;
      newStartMs: number;
      newEndMs: number;
    }>
  | Readonly<{ type: "resetCuesTiming"; cueIds: readonly string[] }>
  | Readonly<{
      type: "splitCue";
      cueId: string;
      playheadMs: number;
      newCueId: string;
      newWordIdPrefix: string;
    }>
  | Readonly<{ type: "mergeWithNext"; cueId: string }>
  | Readonly<{
      type: "duplicateCue";
      cueId: string;
      newCueId: string;
      newWordIdPrefix: string;
    }>
  | Readonly<{
      type: "pasteCues";
      /** Copied captions, in time order. Their own ids and times are ignored. */
      cues: readonly CaptionCue[];
      targetMs: number;
      cueIds: readonly string[];
      newWordIdPrefix: string;
    }>
  | Readonly<{
      type: "applyTextEdits";
      edits: readonly Readonly<{ cueId: string; text: string }>[];
      /** Captions with nothing left after the edit. */
      deleteCueIds: readonly string[];
    }>
  | Readonly<{
      type: "setProjectEffect";
      key: ProjectEffectKey;
      /** Null puts the setting back to its default. */
      value: Readonly<Record<string, unknown>> | null;
      interactionId?: string;
      /** Measured from the video rather than edited: saved without an undo step of its own. */
      quiet?: boolean;
    }>
  | Readonly<{ type: "removeAllCues" }>
  | Readonly<{ type: "regroupCues"; mode: RegroupMode }>
  | Readonly<{
      type: "applyAlignment";
      words: readonly AlignmentWordTime[];
      source: readonly TranscriptionCaption[];
    }>
  | Readonly<{ type: "setStyle"; style: CaptionGlobalStyle }>
  | Readonly<{
      type: "setGlobalStyleProperty";
      property: keyof CaptionGlobalStyle;
      value: CaptionGlobalStyle[keyof CaptionGlobalStyle];
      interactionId?: string;
    }>
  | Readonly<{
      type: "setCueStyleProperty";
      cueId: string;
      property: keyof CaptionGlobalStyle;
      value: CaptionGlobalStyle[keyof CaptionGlobalStyle];
      interactionId?: string;
    }>
  | Readonly<{
      type: "resetCueStyleProperty";
      cueId: string;
      property: keyof CaptionGlobalStyle;
    }>
  | Readonly<{ type: "resetCueStyle"; cueId: string }>
  | Readonly<{
      type: "setHighlight";
      highlight: CaptionHighlightSettings;
      interactionId?: string;
    }>
  | Readonly<{ type: "resetHighlight" }>
  | Readonly<{
      type: "setCueHighlight";
      cueId: string;
      highlight: CaptionHighlightSettings;
      interactionId?: string;
    }>
  | Readonly<{
      type: "autoSplitLongCue";
      cueId: string;
      newCueIds: readonly string[];
      newWordIdPrefixes: readonly string[];
    }>
  | Readonly<{ type: "resetCueHighlight"; cueId: string }>
  | Readonly<{
      type: "setGlobalWordTiming";
      wordTiming: CaptionWordTiming;
      interactionId?: string;
    }>
  | Readonly<{ type: "resetGlobalWordTiming" }>
  | Readonly<{
      type: "setCueWordTiming";
      cueId: string;
      wordTiming: CaptionWordTiming;
      interactionId?: string;
    }>
  | Readonly<{ type: "resetCueWordTiming"; cueId: string }>
  | Readonly<{
      type: "setWordTiming";
      cueId: string;
      wordId: string;
      edit: WordTimingEdit;
      interactionId?: string;
    }>
  | Readonly<{ type: "resetCueWordTimes"; cueId: string }>
  | Readonly<{
      type: "setGlobalTransition";
      transition: CaptionTransition;
      interactionId?: string;
    }>
  | Readonly<{
      type: "setCueTransition";
      cueId: string;
      transition: CaptionTransition;
      interactionId?: string;
    }>
  | Readonly<{ type: "resetGlobalTransition" }>
  | Readonly<{ type: "resetCueTransition"; cueId: string }>
  | Readonly<{
      type: "applyStyleConfiguration";
      configuration: ProjectStyleConfiguration;
      clearPerCueOverrides?: boolean;
      requestId?: string;
      source?: StyleConfigurationSource;
    }>
  | Readonly<{
      type: "setGlobalStylePatch";
      patch: Partial<CaptionGlobalStyle>;
      interactionId?: string;
      property?: keyof CaptionGlobalStyle;
    }>
  | Readonly<{
      type: "setCueStylePatch";
      cueId: string;
      patch: Partial<CaptionGlobalStyle>;
      interactionId?: string;
      property?: keyof CaptionGlobalStyle;
    }>
  | Readonly<{
      type: "applyTemplateColors";
      style: CaptionGlobalStyle;
      highlight: CaptionHighlightSettings;
    }>
  | Readonly<{
      type: "applyCueStyleConfiguration";
      cueId: string;
      configuration: ProjectStyleConfiguration;
      requestId?: string;
      source?: StyleConfigurationSource;
    }>
  | Readonly<{ type: "setPosition"; position: CaptionPosition }>
  | Readonly<{ type: "setCuePosition"; cueId: string; position: CaptionPosition }>
  | Readonly<{ type: "resetCuePosition"; cueId: string }>
  /** Runs the same per-caption edit on several captions as one undoable edit. */
  | Readonly<{ type: "batch"; commands: readonly CaptionCommand[] }>
  | Readonly<{ type: "setSafeZone"; safeZone: boolean }>
  | Readonly<{ type: "selectCue"; cueId: string | null }>
  | Readonly<{ type: "setTimelineZoom"; timelineZoom: number }>
  | Readonly<{ type: "setVideoDuration"; durationMs: number | null }>
  | Readonly<{ type: "clearNotice" }>
  | Readonly<{ type: "undo" }>
  | Readonly<{ type: "redo" }>;

/** Per-caption appearance commands that `batch` may repeat over several captions. */
export const BATCHABLE_COMMANDS: ReadonlySet<CaptionCommand["type"]> = new Set([
  "setCueStyleProperty",
  "setCueStylePatch",
  "resetCueStyleProperty",
  "resetCueStyle",
  "applyCueStyleConfiguration",
  "setCueHighlight",
  "resetCueHighlight",
  "setCueWordTiming",
  "resetCueWordTiming",
  "setCueTransition",
  "resetCueTransition",
  "setCuePosition",
  "resetCuePosition",
]);

const TIMING_ONLY_COMMANDS: ReadonlySet<CaptionCommand["type"]> = new Set([
  "moveCue",
  "resizeCue",
  "nudgeCue",
  "setCueTiming",
  "resetCueTiming",
  "shiftCues",
  "stretchCues",
  "resetCuesTiming",
  "setWordTiming",
  "resetCueWordTimes",
  "setCueWordTiming",
  "resetCueWordTiming",
]);

// Timing edits keep the playhead where the editor left it. Structural edits
// (split, merge, duplicate) still move it to the newly selected caption.
export function isTimingOnlyCommand(command: CaptionCommand): boolean {
  return TIMING_ONLY_COMMANDS.has(command.type);
}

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

export function createSplitCueCommand(
  cueId: string,
  playheadMs: number,
): CaptionCommand {
  return {
    type: "splitCue",
    cueId,
    playheadMs,
    newCueId: createCaptionId("cue"),
    newWordIdPrefix: createCaptionId("word"),
  };
}

export function createDuplicateCueCommand(cueId: string): CaptionCommand {
  return {
    type: "duplicateCue",
    cueId,
    newCueId: createCaptionId("cue"),
    newWordIdPrefix: createCaptionId("word"),
  };
}

export const MAX_PASTE_CUES = 200;
export function createPasteCuesCommand(
  copied: readonly CaptionCue[],
  targetMs: number,
): CaptionCommand {
  return {
    type: "pasteCues",
    cues: copied,
    targetMs,
    cueIds: copied.map(() => createCaptionId("cue")),
    newWordIdPrefix: createCaptionId("word"),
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
    lastStyleEdit: null,
    lastHighlightEdit: null,
    lastWordTimingEdit: null,
    lastManualWordEdit: null,
    lastTransitionEdit: null,
    styleConfigurationOutcome: null,
  };
}

function notice(
  code: CaptionCommandNoticeCode,
): CaptionCommandNotice {
  const message = code === "NO_AVAILABLE_GAP"
    ? "There is no free caption gap of at least 300 ms."
    : code === "SPLIT_NOT_AVAILABLE"
      ? "This caption cannot be split at the current playhead position."
    : code === "VIDEO_DURATION_REQUIRED"
      ? "Load a video before adding a caption."
      : code === "CUE_NOT_FOUND"
        ? "That caption is no longer available."
        : code === "INVALID_ZOOM"
          ? "The timeline zoom value is invalid."
          : code === "NO_CAPTIONS"
            ? "Add or transcribe captions before changing word grouping."
            : code === "WORD_TEXT_MISMATCH"
              ? "Word grouping could not be applied because the caption text is out of sync."
              : code === "REGROUPING_IMPOSSIBLE"
                ? "Word grouping could not create valid caption timing."
                : code === "OVERLAPPING_CUES"
                  ? "Word grouping could not be applied because word timings overlap and cannot be trimmed safely."
                : code === "REGROUP_UNCHANGED"
                  ? "The captions already use this word grouping."
                : code === "STYLE_CONFIGURATION_INVALID"
                  ? "That template or preset contains invalid settings and was not applied."
                  : code === "CAPTION_TEXT_TOO_LONG"
                    ? "Shorten this caption to 200 Unicode code points and 100 grapheme clusters or fewer."
                    : code === "LONG_CAPTION_SPLIT_UNAVAILABLE"
                      ? "This caption cannot be split safely on word boundaries. Shorten the long word or edit the caption manually."
                      : code === "NO_ORIGINAL_TIMING"
                        ? "There is no original timing to restore for this caption."
                      : code === "WORD_TIMING_RESET_AFTER_TEXT_EDIT"
                        ? "Word timing for this caption was reset because its words changed."
          : "That edit was not applied because it would create invalid caption timing.";
  return { code, message };
}

function partialStyleConfigurationNotice(
  source: StyleConfigurationSource,
  code: RegroupErrorCode,
): CaptionCommandNotice {
  const subject = source === "template" ? "Template" : "Preset";
  const reason = code === "WORD_TEXT_MISMATCH"
    ? "the caption text is out of sync"
    : code === "REGROUPING_IMPOSSIBLE"
      ? "valid caption timing could not be created"
      : code === "OVERLAPPING_CUES"
        ? "word timings overlap and cannot be trimmed safely"
        : "there are no captions to regroup";
  return {
    code,
    message: `${subject} applied. Word grouping was not applied because ${reason}.`,
  };
}

export function regroupNotice(
  notices: readonly RegroupNotice[],
): CaptionCommandNotice | null {
  if (notices.length === 0) return null;
  const merges = notices.filter((item) => item.code === "REGROUP_MERGED_SHORT_GROUP");
  const trims = notices.filter((item) => item.code === "REGROUP_TRIMMED_OVERLAPS");
  const trimText = trims.map((item) => item.message).join(" ");

  if (merges.length === 0) {
    return { code: notices[0].code, message: notices.map((item) => item.message).join(" ") };
  }
  if (merges.length === 1) {
    return {
      code: merges[0].code,
      message: trimText ? `${merges[0].message} ${trimText}` : merges[0].message,
    };
  }

  const example = merges[0].message.match(/“([^”]+)”/)?.[1];
  const summary = example
    ? `Merged ${merges.length} short groups because there was no silence to reach 300 ms (first: “${example}”).`
    : `Merged ${merges.length} short groups because there was no silence to reach 300 ms.`;
  return {
    code: merges[0].code,
    message: trimText ? `${summary} ${trimText}` : summary,
  };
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

function rejectWithMessage(
  state: CaptionEditorState,
  code: CaptionCommandNoticeCode,
  message: string,
): CaptionEditorState {
  return { ...state, notice: { code, message } };
}

export function createAutoSplitLongCueCommand(
  cueId: string,
  pieceCount: number,
): CaptionCommand {
  return {
    type: "autoSplitLongCue",
    cueId,
    newCueIds: Array.from(
      { length: Math.max(0, pieceCount - 1) },
      () => createCaptionId("cue"),
    ),
    newWordIdPrefixes: Array.from(
      { length: Math.max(0, pieceCount) },
      () => createCaptionId("word"),
    ),
  };
}

function cloneHighlight(highlight: CaptionHighlightSettings): CaptionHighlightSettings {
  return {
    ...highlight,
    activeWordBox: { ...highlight.activeWordBox },
  };
}

function cloneWordTiming(wordTiming: CaptionWordTiming): CaptionWordTiming {
  return { ...wordTiming };
}

function commit(
  state: CaptionEditorState,
  document: ProjectDocument,
  options: Readonly<{
    textEdit?: TextEditMarker;
    styleEdit?: StyleEditMarker;
    highlightEdit?: HighlightEditMarker;
    wordTimingEdit?: WordTimingEditMarker;
    manualWordEdit?: ManualWordEditMarker;
    transitionEdit?: TransitionEditMarker;
    coalesce?: boolean;
    validate?: boolean;
    notice?: CaptionCommandNotice | null;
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
    present: carryDepths(state.present, document),
    future: [],
    notice: options.notice ?? null,
    lastTextEdit: options.textEdit ?? null,
    lastStyleEdit: options.styleEdit ?? null,
    lastHighlightEdit: options.highlightEdit ?? null,
    lastWordTimingEdit: options.wordTimingEdit ?? null,
    lastManualWordEdit: options.manualWordEdit ?? null,
    lastTransitionEdit: options.transitionEdit ?? null,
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

function replaceCue(
  state: CaptionEditorState,
  cueId: string,
  update: (cue: CaptionCue, index: number) => CaptionCue | CaptionCue[],
): CaptionEditorState {
  const index = state.present.cues.findIndex((cue) => cue.id === cueId);
  if (index < 0) return reject(state, "CUE_NOT_FOUND");
  const replacement = update(state.present.cues[index], index);
  const cues = [
    ...state.present.cues.slice(0, index),
    ...(Array.isArray(replacement) ? replacement : [replacement]),
    ...state.present.cues.slice(index + 1),
  ].sort((left, right) => left.startMs - right.startMs);
  return commit(state, { ...state.present, cues });
}

function moveCue(
  state: CaptionEditorState,
  cueId: string,
  deltaMs: number,
): CaptionEditorState {
  if (!Number.isFinite(deltaMs)) return reject(state, "TIME_NOT_FINITE");
  const roundedDelta = Math.round(deltaMs);
  return replaceCue(state, cueId, (cue) => retimeCue(
    cue,
    cue.startMs + roundedDelta,
    cue.endMs + roundedDelta,
    (timeMs) => timeMs + roundedDelta,
  ));
}

function setCueTiming(
  state: CaptionEditorState,
  cueId: string,
  startMs: number,
  endMs: number,
): CaptionEditorState {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return reject(state, "TIME_NOT_FINITE");
  }
  const existing = state.present.cues.find((cue) => cue.id === cueId);
  if (!existing) return reject(state, "CUE_NOT_FOUND");
  if (
    Math.round(startMs) === existing.startMs &&
    Math.round(endMs) === existing.endMs
  ) {
    return { ...state, notice: null };
  }
  const nextStart = Math.round(startMs);
  const nextEnd = Math.round(endMs);
  return replaceCue(state, cueId, (cue) => retimeCue(
    cue,
    nextStart,
    nextEnd,
    affineTimeMapper(cue.startMs, cue.endMs, nextStart, nextEnd),
  ));
}

function autoSplitLongCue(
  state: CaptionEditorState,
  command: Extract<CaptionCommand, { type: "autoSplitLongCue" }>,
): CaptionEditorState {
  const source = state.present.cues.find((cue) => cue.id === command.cueId);
  if (!source) return reject(state, "CUE_NOT_FOUND");
  const proposal = proposeLongCaptionSplit(source);
  if (!proposal.ok || proposal.pieces.length < 2) {
    return reject(state, "LONG_CAPTION_SPLIT_UNAVAILABLE");
  }
  if (
    command.newCueIds.length !== proposal.pieces.length - 1 ||
    command.newWordIdPrefixes.length !== proposal.pieces.length
  ) {
    return reject(state, "LONG_CAPTION_SPLIT_UNAVAILABLE");
  }
  return replaceCue(state, command.cueId, (cue) => proposal.pieces.map((piece, index) => {
    let wordSequence = 0;
    const { originalTiming: _originalTiming, ...withoutOriginalTiming } = cue;
    return recalculateApproximateWords({
      ...withoutOriginalTiming,
      highlightOverride: cue.highlightOverride ? cloneHighlight(cue.highlightOverride) : undefined,
      wordTimingOverride: cue.wordTimingOverride ? cloneWordTiming(cue.wordTimingOverride) : undefined,
      id: index === 0 ? cue.id : command.newCueIds[index - 1],
      startMs: piece.startMs,
      endMs: piece.endMs,
      text: piece.text,
      words: [],
    }, {}, () => `${command.newWordIdPrefixes[index]}-${++wordSequence}`);
  }));
}

function splitCue(
  state: CaptionEditorState,
  command: Extract<CaptionCommand, { type: "splitCue" }>,
): CaptionEditorState {
  const existing = state.present.cues.find((cue) => cue.id === command.cueId);
  if (!existing) return reject(state, "CUE_NOT_FOUND");
  const splitMs = Math.round(command.playheadMs);
  if (
    splitMs - existing.startMs < MINIMUM_CUE_DURATION_MS ||
    existing.endMs - splitMs < MINIMUM_CUE_DURATION_MS ||
    existing.text.trim().split(/\s+/u).filter(Boolean).length < 2
  ) {
    return reject(state, "SPLIT_NOT_AVAILABLE");
  }
  const result = replaceCue(state, command.cueId, (cue) => {
    const exactBoundaryIndex = cue.words.findIndex((word, index) =>
      index < cue.words.length - 1 && word.endMs === splitMs &&
      cue.words[index + 1].startMs === splitMs
    );
    if (exactBoundaryIndex >= 0 && cue.words.some((word) => word.timingSource === "manual")) {
      const leftManualWords = cue.words.slice(0, exactBoundaryIndex + 1).map((word) => ({ ...word }));
      const rightManualWords = cue.words.slice(exactBoundaryIndex + 1).map((word) => ({ ...word }));
      const common = {
        ...cue,
        originalTiming: undefined,
        highlightOverride: cue.highlightOverride ? cloneHighlight(cue.highlightOverride) : undefined,
        wordTimingOverride: cue.wordTimingOverride ? cloneWordTiming(cue.wordTimingOverride) : undefined,
      };
      return [
        {
          ...common,
          text: leftManualWords.map((word) => word.text).join(" "),
          endMs: splitMs,
          words: leftManualWords,
        },
        {
          ...common,
          id: command.newCueId,
          text: rightManualWords.map((word) => word.text).join(" "),
          startMs: splitMs,
          words: rightManualWords,
        },
      ];
    }
    const leftWords: string[] = [];
    const rightWords: string[] = [];
    for (const word of cue.words) {
      if (word.endMs <= splitMs) leftWords.push(word.text);
      else if (word.startMs >= splitMs) rightWords.push(word.text);
      else {
        const leftDistance = splitMs - word.startMs;
        const rightDistance = word.endMs - splitMs;
        (leftDistance >= rightDistance ? leftWords : rightWords).push(word.text);
      }
    }
    if (leftWords.length === 0 || rightWords.length === 0) {
      const tokens = cue.text.trim().split(/\s+/u).filter(Boolean);
      const ratio = (splitMs - cue.startMs) / (cue.endMs - cue.startMs);
      const splitIndex = Math.max(1, Math.min(tokens.length - 1, Math.round(tokens.length * ratio)));
      leftWords.splice(0, leftWords.length, ...tokens.slice(0, splitIndex));
      rightWords.splice(0, rightWords.length, ...tokens.slice(splitIndex));
    }
    if (leftWords.length === 0 || rightWords.length === 0) {
      return cue;
    }
    let leftSequence = 0;
    let rightSequence = 0;
    const left = recalculateApproximateWords({
      ...cue,
      originalTiming: undefined,
      highlightOverride: cue.highlightOverride ? cloneHighlight(cue.highlightOverride) : undefined,
      wordTimingOverride: cue.wordTimingOverride ? cloneWordTiming(cue.wordTimingOverride) : undefined,
      text: leftWords.join(" "),
      endMs: splitMs,
      words: [],
    }, {}, () => `${cue.id}-split-${++leftSequence}`);
    const right = recalculateApproximateWords({
      ...cue,
      originalTiming: undefined,
      highlightOverride: cue.highlightOverride ? cloneHighlight(cue.highlightOverride) : undefined,
      wordTimingOverride: cue.wordTimingOverride ? cloneWordTiming(cue.wordTimingOverride) : undefined,
      id: command.newCueId,
      text: rightWords.join(" "),
      startMs: splitMs,
      words: [],
    }, {}, () => `${command.newWordIdPrefix}-${++rightSequence}`);
    return [left, right];
  });
  return result.present.cues.some((cue) => cue.id === command.newCueId)
    ? {
      ...result,
      present: { ...result.present, selectedCueId: command.newCueId },
    }
    : result;
}

function duplicateCue(
  state: CaptionEditorState,
  command: Extract<CaptionCommand, { type: "duplicateCue" }>,
): CaptionEditorState {
  const source = state.present.cues.find((cue) => cue.id === command.cueId);
  if (!source) return reject(state, "CUE_NOT_FOUND");
  const durationMs = state.videoDurationMs ?? historyDuration(state, state.present);
  const sourceDuration = source.endMs - source.startMs;
  const gaps = findGaps(state.present.cues, durationMs)
    .filter((gap) => gap.endMs - gap.startMs >= sourceDuration)
    .sort(
      (left, right) =>
        distanceToGap(source.endMs, left) - distanceToGap(source.endMs, right),
    );
  const gap = gaps[0];
  if (!gap) return reject(state, "NO_AVAILABLE_GAP");
  const startMs = Math.max(
    gap.startMs,
    Math.min(source.endMs, gap.endMs - sourceDuration),
  );
  const duplicateBase = {
    ...source,
    originalTiming: undefined,
    highlightOverride: source.highlightOverride
      ? cloneHighlight(source.highlightOverride)
      : undefined,
    wordTimingOverride: source.wordTimingOverride
      ? cloneWordTiming(source.wordTimingOverride)
      : undefined,
    id: command.newCueId,
    startMs,
    endMs: startMs + sourceDuration,
  };
  let wordSequence = 0;
  const duplicate = source.words.some((word) => word.timingSource === "manual")
    ? {
      ...duplicateBase,
      words: source.words.map((word) => ({
        ...word,
        id: `${command.newWordIdPrefix}-${++wordSequence}`,
        startMs: word.startMs + startMs - source.startMs,
        endMs: word.endMs + startMs - source.startMs,
      })),
    }
    : recalculateApproximateWords({ ...duplicateBase, words: [] }, {},
      () => `${command.newWordIdPrefix}-${++wordSequence}`);
  return commit(state, {
    ...copyDepth(state.present, source.id, duplicate.id),
    cues: [...state.present.cues, duplicate].sort(
      (left, right) => left.startMs - right.startMs,
    ),
    selectedCueId: duplicate.id,
  });
}

function pasteCues(
  state: CaptionEditorState,
  command: Extract<CaptionCommand, { type: "pasteCues" }>,
): CaptionEditorState {
  const copied = [...command.cues].sort((a, b) => a.startMs - b.startMs);
  if (
    copied.length === 0 ||
    copied.length > MAX_PASTE_CUES ||
    command.cueIds.length !== command.cues.length ||
    !Number.isFinite(command.targetMs)
  ) return reject(state, "CUE_NOT_FOUND");
  const firstStart = copied[0].startMs;
  const spanMs = Math.max(...copied.map((cue) => cue.endMs)) - firstStart;
  const durationMs = state.videoDurationMs ?? historyDuration(state, state.present);
  const target = Math.max(0, command.targetMs);
  // The block keeps the gaps between the copied captions, so it needs one free stretch the whole length.
  const gap = findGaps(state.present.cues, durationMs)
    .filter((candidate) => candidate.endMs - candidate.startMs >= spanMs)
    .sort((left, right) => distanceToGap(target, left) - distanceToGap(target, right))[0];
  if (!gap) return reject(state, "NO_AVAILABLE_GAP");
  const startMs = Math.max(gap.startMs, Math.min(target, gap.endMs - spanMs));
  const shift = startMs - firstStart;
  let wordSequence = 0;
  const pasted = copied.map((source, index) => {
    const base = {
      ...source,
      id: command.cueIds[index],
      startMs: source.startMs + shift,
      endMs: source.endMs + shift,
      originalTiming: undefined,
      sourceSentenceId: undefined,
      highlightOverride: source.highlightOverride ? cloneHighlight(source.highlightOverride) : undefined,
      wordTimingOverride: source.wordTimingOverride ? cloneWordTiming(source.wordTimingOverride) : undefined,
      styleOverride: source.styleOverride ? { ...source.styleOverride } : undefined,
      positionOverride: source.positionOverride ? { ...source.positionOverride } : undefined,
    };
    return source.words.some((word) => word.timingSource === "manual")
      ? {
        ...base,
        words: source.words.map((word) => ({
          ...word,
          id: `${command.newWordIdPrefix}-${++wordSequence}`,
          startMs: word.startMs + shift,
          endMs: word.endMs + shift,
        })),
      }
      : recalculateApproximateWords({ ...base, words: [] }, {}, () => `${command.newWordIdPrefix}-${++wordSequence}`);
  });
  return commit(state, {
    ...state.present,
    cues: [...state.present.cues, ...pasted].sort((left, right) => left.startMs - right.startMs),
    selectedCueId: pasted[0].id,
  });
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

/** Commands about the whole project or its history, never about one layer's captions. */
const UNSCOPED_COMMANDS: ReadonlySet<CaptionCommand["type"]> = new Set([
  "undo", "redo", "clearNotice", "setVideoDuration",
  "addLayer", "renameLayer", "setLayerHidden", "moveLayer", "deleteLayer", "flattenLayers", "moveCueToLayer", "onLayer",
]);

export function captionEditorReducer(
  state: CaptionEditorState,
  command: CaptionCommand,
): CaptionEditorState {
  switch (command.type) {
    case "batch": {
      let next = state;
      for (const item of command.commands) {
        if (!BATCHABLE_COMMANDS.has(item.type)) return state;
        const before = next.present;
        next = captionEditorReducer(next, item);
        // All or nothing: one refused caption leaves the document untouched.
        if (next.present === before && next.notice) {
          return { ...state, notice: next.notice, styleConfigurationOutcome: next.styleConfigurationOutcome };
        }
      }
      if (next.present === state.present) return next;
      const first = command.commands[0];
      const interactionId = first && "interactionId" in first ? first.interactionId : undefined;
      // A slider drag sends one batch per tick; only its first tick opens a history entry.
      const continuing = Boolean(interactionId) && [
        state.lastStyleEdit,
        state.lastHighlightEdit,
        state.lastTransitionEdit,
        state.lastWordTimingEdit,
      ].some((marker) => marker?.interactionId === interactionId);
      return { ...next, past: continuing ? state.past : pushPast(state.past, state.present) };
    }
    case "addLayer": {
      const stack = layersOf(state.present);
      if (stack.length >= MAX_LAYERS) return rejectWithMessage(state, "LAYER_LIMIT", `A project can have up to ${MAX_LAYERS} layers.`);
      if (stack.some((layer) => layer.id === command.layerId)) return state;
      return commit(state, withLayers(state.present, [...stack, { id: command.layerId, name: newLayerName(state.present), hidden: false, cues: [] }]), { validate: false });
    }
    case "renameLayer": {
      const name = cleanLayerName(command.name);
      const stack = layersOf(state.present);
      if (!name || !stack.some((layer) => layer.id === command.layerId)) return state;
      return commit(state, withLayers(state.present, stack.map((layer) => layer.id === command.layerId ? { ...layer, name } : layer)), { validate: false });
    }
    case "setLayerHidden": {
      const stack = layersOf(state.present);
      if (!stack.some((layer) => layer.id === command.layerId)) return state;
      return commit(state, withLayers(state.present, stack.map((layer) => layer.id === command.layerId ? { ...layer, hidden: command.hidden } : layer)), { validate: false });
    }
    case "moveLayer": {
      const stack = [...layersOf(state.present)];
      const from = stack.findIndex((layer) => layer.id === command.layerId);
      const to = command.direction === "back" ? from - 1 : from + 1;
      if (from < 0 || to < 0 || to >= stack.length) return state;
      [stack[from], stack[to]] = [stack[to], stack[from]];
      return commit(state, withLayers(state.present, stack), { validate: false });
    }
    case "deleteLayer": {
      const stack = layersOf(state.present);
      if (command.layerId === BASE_LAYER_ID || !stack.some((layer) => layer.id === command.layerId)) return state;
      const removedIds = new Set(stack.find((layer) => layer.id === command.layerId)?.cues.map((cue) => cue.id));
      const next = withLayers(state.present, stack.filter((layer) => layer.id !== command.layerId));
      return commit(state, removedIds.has(state.present.selectedCueId ?? "") ? { ...next, selectedCueId: null } : next, { validate: false });
    }
    case "flattenLayers": {
      const stack = layersOf(state.present);
      if (stack.length < 2) return state;
      if (layersOverlapInTime(state.present)) {
        return rejectWithMessage(state, "LAYERS_OVERLAP", "Captions on different layers show at the same time, so they cannot be merged into one. Move or delete the overlapping ones first.");
      }
      const visible = stack.filter((layer) => !layer.hidden);
      const merged = visible.flatMap((layer) => layer.id === BASE_LAYER_ID ? state.present.cues : layer.cues)
        .sort((a, b) => a.startMs - b.startMs);
      const next = withLayers({ ...state.present, cues: merged }, [stack.find((layer) => layer.id === BASE_LAYER_ID)!]);
      return commit(state, { ...next, selectedCueId: merged.some((cue) => cue.id === next.selectedCueId) ? next.selectedCueId : null }, { validate: false });
    }
    case "moveCueToLayer": {
      const fromId = layerIdOfCue(state.present, command.cueId);
      const stack = layersOf(state.present);
      if (!fromId || !stack.some((layer) => layer.id === command.toLayerId)) {
        return rejectWithMessage(state, "LAYER_NOT_FOUND", "That caption or layer is no longer available.");
      }
      if (fromId === command.toLayerId) return state;
      const source = fromId === BASE_LAYER_ID ? state.present.cues : stack.find((layer) => layer.id === fromId)!.cues;
      const moving = source.find((cue) => cue.id === command.cueId)!;
      const target = command.toLayerId === BASE_LAYER_ID ? state.present.cues : stack.find((layer) => layer.id === command.toLayerId)!.cues;
      if (target.some((cue) => cue.startMs < moving.endMs && cue.endMs > moving.startMs)) {
        return rejectWithMessage(state, "LAYER_OCCUPIED", "That layer already has a caption at that time.");
      }
      let next = setLayerCues(state.present, fromId, source.filter((cue) => cue.id !== command.cueId));
      next = setLayerCues(next, command.toLayerId, [...target, moving].sort((a, b) => a.startMs - b.startMs));
      return commit(state, { ...next, selectedCueId: command.cueId }, { validate: false });
    }
    case "onLayer": {
      if (command.layerId === BASE_LAYER_ID || UNSCOPED_COMMANDS.has(command.command.type)) {
        return captionEditorReducer(state, command.command);
      }
      const layer = layersOf(state.present).find((item) => item.id === command.layerId);
      if (!layer) return rejectWithMessage(state, "LAYER_NOT_FOUND", "That layer is no longer available.");
      const owns = (id: string | null) => id !== null && layer.cues.some((cue) => cue.id === id);
      if (command.command.type === "selectCue") {
        // Choosing a caption is not an edit, so it adds no undo step.
        const wanted = command.command.cueId;
        if (wanted !== null && !owns(wanted)) return reject(state, "CUE_NOT_FOUND");
        return { ...state, present: { ...state.present, selectedCueId: wanted }, notice: null, lastTextEdit: null, lastStyleEdit: null };
      }
      const view: ProjectDocument = {
        ...state.present,
        cues: [...layer.cues],
        selectedCueId: owns(state.present.selectedCueId) ? state.present.selectedCueId : null,
      };
      const inner = captionEditorReducer({ ...state, present: view, past: [], future: [] }, command.command);
      if (inner.present === view) return { ...state, notice: inner.notice };
      // Cues go to this layer. Everything else the command changed (style, position, zoom)
      // is project-wide, so it is kept. The base layer's own cues stay as they were.
      const written = setLayerCues({ ...inner.present, cues: state.present.cues, layers: state.present.layers }, command.layerId, inner.present.cues);
      const merged = {
        ...written,
        selectedCueId: inner.present.selectedCueId ?? (owns(state.present.selectedCueId) ? null : state.present.selectedCueId),
      };
      // An inner history of zero means it joined the previous step (typing, a slider drag).
      return commit(state, merged, {
        coalesce: inner.past.length === 0,
        validate: false,
        textEdit: inner.lastTextEdit ?? undefined,
        styleEdit: inner.lastStyleEdit ?? undefined,
        highlightEdit: inner.lastHighlightEdit ?? undefined,
        wordTimingEdit: inner.lastWordTimingEdit ?? undefined,
        manualWordEdit: inner.lastManualWordEdit ?? undefined,
        transitionEdit: inner.lastTransitionEdit ?? undefined,
        notice: inner.notice,
      });
    }
    case "loadTranscription":
    case "importSrt": {
      const cues = command.cues.map((cue) => ({
        ...cue,
        highlightOverride: cue.highlightOverride
          ? cloneHighlight(cue.highlightOverride)
          : undefined,
        wordTimingOverride: cue.wordTimingOverride
          ? cloneWordTiming(cue.wordTimingOverride)
          : undefined,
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
      if (!validateCaptionTextLimit(command.text).valid) {
        return reject(state, "CAPTION_TEXT_TOO_LONG");
      }
      const cues = [...state.present.cues];
      const textUpdate = updateCueTextPreservingManualTiming(cues[index], command.text);
      cues[index] = textUpdate.cue;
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
          notice: textUpdate.manualTimingReset
            ? notice("WORD_TIMING_RESET_AFTER_TEXT_EDIT")
            : null,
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
    case "moveCue":
      return moveCue(state, command.cueId, command.deltaMs);
    case "nudgeCue":
      return moveCue(state, command.cueId, command.deltaMs);
    case "setCueTiming":
      return setCueTiming(state, command.cueId, command.startMs, command.endMs);
    case "resetCueTiming": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      if (!cue.originalTiming) return reject(state, "NO_ORIGINAL_TIMING");
      const originalTiming = cue.originalTiming;
      if (cue.startMs === originalTiming.startMs && cue.endMs === originalTiming.endMs) {
        return reject(state, "NO_ORIGINAL_TIMING");
      }
      return replaceCue(state, command.cueId, restoreRangeCueTiming);
    }
    case "shiftCues": {
      const plan = planShift(
        state.present.cues,
        command.cueIds,
        command.deltaMs,
        historyDuration(state, state.present),
      );
      if (plan.errors[0]) {
        return rejectWithMessage(state, plan.errors[0].code, plan.errors[0].message);
      }
      if (plan.summary.deltaMs === 0) return { ...state, notice: null };
      return commit(
        state,
        { ...state.present, cues: [...plan.cues] },
        { notice: {
          code: "RANGE_TIMING_APPLIED",
          message: `${plan.summary.cueCount} captions shifted as one edit.`,
        } },
      );
    }
    case "stretchCues": {
      const plan = planStretch(
        state.present.cues,
        command.firstCueId,
        command.lastCueId,
        command.newStartMs,
        command.newEndMs,
        historyDuration(state, state.present),
      );
      if (plan.errors[0]) {
        return rejectWithMessage(state, plan.errors[0].code, plan.errors[0].message);
      }
      if (plan.summary.scale === 1 && plan.summary.newStartMs === plan.summary.oldStartMs) {
        return { ...state, notice: null };
      }
      return commit(
        state,
        { ...state.present, cues: [...plan.cues] },
        { notice: {
          code: "RANGE_TIMING_APPLIED",
          message: `${plan.summary.cueCount} captions stretched or compressed as one edit.`,
        } },
      );
    }
    case "resetCuesTiming": {
      const requested = new Set(command.cueIds);
      let restored = 0;
      let skipped = 0;
      const cues = state.present.cues.map((cue) => {
        if (!requested.has(cue.id)) return cue;
        if (!cue.originalTiming || (
          cue.startMs === cue.originalTiming.startMs &&
          cue.endMs === cue.originalTiming.endMs
        )) {
          skipped += 1;
          return cue;
        }
        restored += 1;
        return restoreRangeCueTiming(cue);
      });
      if (restored === 0) {
        return rejectWithMessage(
          state,
          "NO_ORIGINAL_TIMING",
          `${skipped} selected caption${skipped === 1 ? " has" : "s have"} no changed original timing to restore.`,
        );
      }
      return commit(
        state,
        { ...state.present, cues },
        { notice: {
          code: "RANGE_TIMING_RESET",
          message: `${restored} caption${restored === 1 ? "" : "s"} restored; ${skipped} skipped without changed original timing.`,
        } },
      );
    }
    case "resizeCue":
      if (!Number.isFinite(command.timeMs)) return reject(state, "TIME_NOT_FINITE");
      return replaceCue(state, command.cueId, (cue) => {
        const nextStart = command.edge === "start" ? Math.round(command.timeMs) : cue.startMs;
        const nextEnd = command.edge === "end" ? Math.round(command.timeMs) : cue.endMs;
        return retimeCue(
          cue,
          nextStart,
          nextEnd,
          affineTimeMapper(cue.startMs, cue.endMs, nextStart, nextEnd),
        );
      });
    case "splitCue":
      return splitCue(state, command);
    case "mergeWithNext": {
      const index = state.present.cues.findIndex((cue) => cue.id === command.cueId);
      if (index < 0 || index === state.present.cues.length - 1) {
        return reject(state, "CUE_NOT_FOUND");
      }
      const cue = state.present.cues[index];
      const next = state.present.cues[index + 1];
      const mergedText = `${cue.text} ${next.text}`.trim();
      if (!validateCaptionTextLimit(mergedText).valid) {
        return reject(state, "CAPTION_TEXT_TOO_LONG");
      }
      let sequence = 0;
      const hasManualWords = [...cue.words, ...next.words]
        .some((word) => word.timingSource === "manual");
      const mergedBase = {
        ...cue,
        originalTiming: undefined,
        endMs: next.endMs,
        text: mergedText,
      };
      const merged = hasManualWords
        ? { ...mergedBase, words: [...cue.words, ...next.words].map((word) => ({ ...word })) }
        : recalculateApproximateWords({ ...mergedBase, words: [] }, {},
          () => `${cue.id}-merge-${++sequence}`);
      return commit(state, {
        ...state.present,
        cues: [
          ...state.present.cues.slice(0, index),
          merged,
          ...state.present.cues.slice(index + 2),
        ],
        selectedCueId: cue.id,
      });
    }
    case "duplicateCue":
      return duplicateCue(state, command);
    case "pasteCues":
      return pasteCues(state, command);
    case "setProjectEffect": {
      const normalized = command.value === null ? null
        : command.key === "grade" ? resolveGrade(command.value)
        : command.key === "exitAnimation" ? resolveExit(command.value)
        : command.key === "smartStyle" ? resolveSmartStyle(command.value)
        : resolveLoop(command.value);
      const isDefault = normalized === null || (command.key === "grade"
        ? isNeutralGrade(normalized as GradeSettings)
        : command.key === "exitAnimation"
          ? isDefaultExit(normalized as ExitSettings)
          : command.key === "smartStyle"
            ? isDefaultSmartStyle(normalized as SmartStyleSettings)
            : isDefaultLoop(normalized as LoopSettings));
      const next = { ...state.present };
      if (isDefault) delete next[command.key];
      else next[command.key] = { ...normalized } as Readonly<Record<string, unknown>>;
      const styleEdit = command.interactionId
        ? { scope: "global" as const, property: command.key, interactionId: command.interactionId }
        : undefined;
      const coalesce = Boolean(
        styleEdit && state.lastStyleEdit &&
        state.lastStyleEdit.scope === "global" &&
        state.lastStyleEdit.property === command.key &&
        state.lastStyleEdit.interactionId === command.interactionId,
      );
      // A document with the same content is not a change, so it adds no undo step.
      if (JSON.stringify(next[command.key] ?? null) === JSON.stringify(state.present[command.key] ?? null)) {
        return { ...state, notice: null };
      }
      if (command.quiet) return { ...state, present: next, notice: null };
      return commit(state, next, { validate: false, coalesce, styleEdit });
    }
    case "applyTextEdits": {
      const edits = new Map(command.edits.map((edit) => [edit.cueId, edit.text]));
      const removed = new Set(command.deleteCueIds);
      if (edits.size === 0 && removed.size === 0) return reject(state, "CUE_NOT_FOUND");
      const known = new Set(state.present.cues.map((cue) => cue.id));
      if ([...edits.keys(), ...removed].some((id) => !known.has(id))) return reject(state, "CUE_NOT_FOUND");
      if ([...edits.values()].some((text) => !validateCaptionTextLimit(text).valid)) {
        return reject(state, "CAPTION_TEXT_TOO_LONG");
      }
      const cues = state.present.cues
        .filter((cue) => !removed.has(cue.id))
        .map((cue) => {
          const text = edits.get(cue.id);
          return text === undefined ? cue : updateCueTextPreservingManualTiming(cue, text).cue;
        });
      return commit(state, {
        ...state.present,
        cues,
        selectedCueId: state.present.selectedCueId && removed.has(state.present.selectedCueId)
          ? null
          : state.present.selectedCueId,
      });
    }
    case "autoSplitLongCue":
      return autoSplitLongCue(state, command);
    case "removeAllCues":
      return state.present.cues.length === 0
        ? { ...state, notice: null }
        : commit(state, { ...state.present, cues: [], selectedCueId: null });
    case "regroupCues": {
      const result = regroupCues(state.present, command.mode, {
        videoDurationMs: state.videoDurationMs ?? undefined,
      });
      if (!result.ok) return reject(state, result.error);
      if (!result.changed) return reject(state, "REGROUP_UNCHANGED");
      const code = validationCode(state, result.document);
      if (code) {
        return rejectWithMessage(
          state,
          code,
          `Word grouping could not create valid caption timing (${code}).`,
        );
      }
      return commit(state, result.document, {
        validate: false,
        notice: regroupNotice(result.notices),
      });
    }
    case "setStyle":
      return commit(
        state,
        { ...state.present, globalStyle: { ...command.style } },
        { validate: false },
      );
    case "setGlobalStyleProperty": {
      const styleEdit = command.interactionId
        ? {
          scope: "global" as const,
          property: command.property,
          interactionId: command.interactionId,
        }
        : undefined;
      const coalesce = Boolean(
        styleEdit && state.lastStyleEdit &&
        state.lastStyleEdit.scope === styleEdit.scope &&
        state.lastStyleEdit.property === styleEdit.property &&
        state.lastStyleEdit.interactionId === styleEdit.interactionId,
      );
      return commit(state, {
        ...state.present,
        globalStyle: {
          ...state.present.globalStyle,
          [command.property]: command.value,
        },
      }, { validate: false, coalesce, styleEdit });
    }
    case "setCueStyleProperty": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      const styleEdit = command.interactionId
        ? {
          scope: "cue" as const,
          cueId: cue.id,
          property: command.property,
          interactionId: command.interactionId,
        }
        : undefined;
      const coalesce = Boolean(
        styleEdit && state.lastStyleEdit &&
        state.lastStyleEdit.scope === styleEdit.scope &&
        state.lastStyleEdit.cueId === styleEdit.cueId &&
        state.lastStyleEdit.property === styleEdit.property &&
        state.lastStyleEdit.interactionId === styleEdit.interactionId,
      );
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? {
            ...item,
            styleOverride: {
              ...item.styleOverride,
              [command.property]: command.value,
            },
          }
          : item),
      }, { coalesce, styleEdit });
    }
    case "setGlobalStylePatch": {
      const styleEdit = command.interactionId && command.property
        ? { scope: "global" as const, property: command.property, interactionId: command.interactionId }
        : undefined;
      const coalesce = Boolean(styleEdit && state.lastStyleEdit &&
        state.lastStyleEdit.scope === "global" &&
        state.lastStyleEdit.property === styleEdit.property &&
        state.lastStyleEdit.interactionId === styleEdit.interactionId);
      return commit(state, {
        ...state.present,
        globalStyle: { ...state.present.globalStyle, ...command.patch },
      }, { validate: false, coalesce, styleEdit });
    }
    case "setCueStylePatch": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      const styleEdit = command.interactionId && command.property
        ? { scope: "cue" as const, cueId: cue.id, property: command.property, interactionId: command.interactionId }
        : undefined;
      const coalesce = Boolean(styleEdit && state.lastStyleEdit &&
        state.lastStyleEdit.scope === "cue" && state.lastStyleEdit.cueId === cue.id &&
        state.lastStyleEdit.property === styleEdit.property &&
        state.lastStyleEdit.interactionId === styleEdit.interactionId);
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? { ...item, styleOverride: { ...item.styleOverride, ...command.patch } }
          : item),
      }, { coalesce, styleEdit });
    }
    case "applyTemplateColors":
      return commit(state, {
        ...state.present,
        globalStyle: {
          ...structuredClone(command.style),
          ...(state.present.globalStyle.sinhalaSizeScale !== undefined
            ? { sinhalaSizeScale: state.present.globalStyle.sinhalaSizeScale }
            : {}),
          ...(state.present.globalStyle.latinSizeScale !== undefined
            ? { latinSizeScale: state.present.globalStyle.latinSizeScale }
            : {}),
          // Tilt and see-through are the user's own, not part of a template look.
          ...(state.present.globalStyle.rotationDeg !== undefined
            ? { rotationDeg: state.present.globalStyle.rotationDeg }
            : {}),
          ...(state.present.globalStyle.opacity !== undefined
            ? { opacity: state.present.globalStyle.opacity }
            : {}),
        },
        highlight: structuredClone(command.highlight),
      }, { validate: false });
    case "resetCueStyleProperty": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      if (!cue.styleOverride || !(command.property in cue.styleOverride)) {
        return { ...state, notice: null };
      }
      const styleOverride = { ...cue.styleOverride };
      delete styleOverride[command.property];
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? {
            ...item,
            styleOverride: Object.keys(styleOverride).length > 0
              ? styleOverride
              : undefined,
          }
          : item),
      });
    }
    case "resetCueStyle": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      if (!cue.styleOverride) return { ...state, notice: null };
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? { ...item, styleOverride: undefined }
          : item),
      });
    }
    case "setHighlight": {
      const highlightEdit = command.interactionId
        ? { scope: "global" as const, interactionId: command.interactionId }
        : undefined;
      const coalesce = Boolean(
        highlightEdit && state.lastHighlightEdit &&
        state.lastHighlightEdit.scope === "global" &&
        state.lastHighlightEdit.interactionId === highlightEdit.interactionId,
      );
      return commit(state, {
        ...state.present,
        highlight: cloneHighlight(command.highlight),
      }, { coalesce, highlightEdit });
    }
    case "resetHighlight":
      return commit(state, {
        ...state.present,
        highlight: cloneHighlight(DEFAULT_HIGHLIGHT_SETTINGS),
      });
    case "setCueHighlight": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      const highlightEdit = command.interactionId
        ? { scope: "cue" as const, cueId: cue.id, interactionId: command.interactionId }
        : undefined;
      const coalesce = Boolean(
        highlightEdit && state.lastHighlightEdit &&
        state.lastHighlightEdit.scope === "cue" &&
        state.lastHighlightEdit.cueId === cue.id &&
        state.lastHighlightEdit.interactionId === highlightEdit.interactionId,
      );
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? { ...item, highlightOverride: cloneHighlight(command.highlight) }
          : item),
      }, { coalesce, highlightEdit });
    }
    case "resetCueHighlight": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      if (!cue.highlightOverride) return { ...state, notice: null };
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? { ...item, highlightOverride: undefined }
          : item),
      });
    }
    case "setGlobalWordTiming": {
      const wordTimingEdit = command.interactionId
        ? { scope: "global" as const, interactionId: command.interactionId }
        : undefined;
      const coalesce = Boolean(
        wordTimingEdit && state.lastWordTimingEdit &&
        state.lastWordTimingEdit.scope === "global" &&
        state.lastWordTimingEdit.interactionId === wordTimingEdit.interactionId,
      );
      return commit(state, {
        ...state.present,
        wordTiming: normalizeWordTiming(command.wordTiming),
      }, { coalesce, wordTimingEdit });
    }
    case "resetGlobalWordTiming":
      return state.present.wordTiming.offsetMs === DEFAULT_WORD_TIMING.offsetMs &&
          state.present.wordTiming.speed === DEFAULT_WORD_TIMING.speed
        ? { ...state, notice: null }
        : commit(state, { ...state.present, wordTiming: { ...DEFAULT_WORD_TIMING } });
    case "setCueWordTiming": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      const wordTimingEdit = command.interactionId
        ? { scope: "cue" as const, cueId: cue.id, interactionId: command.interactionId }
        : undefined;
      const coalesce = Boolean(
        wordTimingEdit && state.lastWordTimingEdit &&
        state.lastWordTimingEdit.scope === "cue" &&
        state.lastWordTimingEdit.cueId === cue.id &&
        state.lastWordTimingEdit.interactionId === wordTimingEdit.interactionId,
      );
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? { ...item, wordTimingOverride: normalizeWordTiming(command.wordTiming) }
          : item),
      }, { coalesce, wordTimingEdit });
    }
    case "resetCueWordTiming": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      if (!cue.wordTimingOverride) return { ...state, notice: null };
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? { ...item, wordTimingOverride: undefined }
          : item),
      });
    }
    case "setWordTiming": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      const plan = planWordEdit(cue, command.wordId, command.edit);
      const firstError: WordEditIssue | undefined = plan.errors[0];
      if (firstError) return rejectWithMessage(state, "WORD_EDIT_REJECTED", firstError.message);
      const manualWordEdit = command.interactionId
        ? { cueId: cue.id, wordId: command.wordId, interactionId: command.interactionId }
        : undefined;
      const coalesce = Boolean(
        manualWordEdit && state.lastManualWordEdit &&
        state.lastManualWordEdit.cueId === cue.id &&
        state.lastManualWordEdit.wordId === command.wordId &&
        state.lastManualWordEdit.interactionId === manualWordEdit.interactionId,
      );
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? { ...item, words: freezeWordTiming(plan.words) }
          : item),
      }, { coalesce, manualWordEdit });
    }
    case "resetCueWordTimes": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      if (!cue.words.some((word) => word.timingSource === "manual")) {
        return { ...state, notice: null };
      }
      const approximate = recalculateApproximateWords({
        ...cue,
        words: cue.words.map((word) => ({ ...word, timingSource: "approximate" })),
      });
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id ? approximate : item),
      });
    }
    case "setGlobalTransition": {
      const transitionEdit = command.interactionId
        ? {
          scope: "global" as const,
          interactionId: command.interactionId,
        }
        : undefined;
      const coalesce = Boolean(
        transitionEdit && state.lastTransitionEdit &&
        state.lastTransitionEdit.scope === "global" &&
        state.lastTransitionEdit.interactionId === transitionEdit.interactionId,
      );
      return commit(state, {
        ...state.present,
        transition: { ...command.transition },
      }, { coalesce, transitionEdit });
    }
    case "setCueTransition": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      const transitionEdit = command.interactionId
        ? {
          scope: "cue" as const,
          cueId: cue.id,
          interactionId: command.interactionId,
        }
        : undefined;
      const coalesce = Boolean(
        transitionEdit && state.lastTransitionEdit &&
        state.lastTransitionEdit.scope === "cue" &&
        state.lastTransitionEdit.cueId === cue.id &&
        state.lastTransitionEdit.interactionId === transitionEdit.interactionId,
      );
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? { ...item, transitionOverride: { ...command.transition } }
          : item),
      }, { coalesce, transitionEdit });
    }
    case "resetGlobalTransition":
      return commit(state, {
        ...state.present,
        transition: { ...DEFAULT_CAPTION_TRANSITION },
      });
    case "resetCueTransition": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      if (!cue.transitionOverride) return { ...state, notice: null };
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? { ...item, transitionOverride: undefined }
          : item),
      });
    }
    case "applyStyleConfiguration": {
      const requestId = command.requestId;
      const withOutcome = (
        nextState: CaptionEditorState,
        committed: boolean,
      ): CaptionEditorState => requestId
        ? {
          ...nextState,
          styleConfigurationOutcome: {
            requestId,
            committed,
            notice: nextState.notice,
          },
        }
        : nextState;
      if (!isProjectStyleConfiguration(command.configuration)) {
        return withOutcome(reject(state, "STYLE_CONFIGURATION_INVALID"), false);
      }
      const configuredDocument = applyStyleConfiguration(
        state.present,
        command.configuration,
        command.clearPerCueOverrides,
        command.source === "template",
      );
      const groupedDocument = configuredDocument.cues.length > 0
        ? regroupCues(configuredDocument, command.configuration.grouping, {
          videoDurationMs: state.videoDurationMs ?? undefined,
        })
        : null;
      if (groupedDocument && !groupedDocument.ok) {
        const partialNotice = partialStyleConfigurationNotice(
          command.source ?? "template",
          groupedDocument.error,
        );
        return withOutcome(commit(
          state,
          {
            ...configuredDocument,
            cues: state.present.cues,
            wordGrouping: state.present.wordGrouping,
          },
          { validate: false, notice: partialNotice },
        ), true);
      }
      return withOutcome(commit(
        state,
        groupedDocument?.ok ? groupedDocument.document : configuredDocument,
        {
          validate: false,
          notice: groupedDocument?.ok ? regroupNotice(groupedDocument.notices) : null,
        },
      ), true);
    }
    case "applyCueStyleConfiguration": {
      const requestId = command.requestId;
      const withOutcome = (
        nextState: CaptionEditorState,
        committed: boolean,
      ): CaptionEditorState => requestId
        ? {
          ...nextState,
          styleConfigurationOutcome: {
            requestId,
            committed,
            notice: nextState.notice,
          },
        }
        : nextState;
      if (!isProjectStyleConfiguration(command.configuration)) {
        return withOutcome(reject(state, "STYLE_CONFIGURATION_INVALID"), false);
      }
      if (!state.present.cues.some((cue) => cue.id === command.cueId)) {
        return withOutcome(reject(state, "CUE_NOT_FOUND"), false);
      }
      const committedState = commit(state, {
        ...state.present,
        cues: state.present.cues.map((cue) => {
          if (cue.id !== command.cueId) return cue;
          const styleOverride = structuredClone(command.configuration.style);
          if (command.source === "template") {
            for (const key of ["sinhalaSizeScale", "latinSizeScale", "rotationDeg", "opacity"] as const) {
              const current = cue.styleOverride?.[key];
              if (current === undefined) delete styleOverride[key];
              else styleOverride[key] = current;
            }
          }
          return {
            ...cue,
            styleOverride,
            highlightOverride: structuredClone(command.configuration.highlight),
            transitionOverride: structuredClone(command.configuration.transition),
          };
        }),
      });
      return withOutcome(committedState, committedState.present !== state.present);
    }
    case "setPosition":
      return commit(
        state,
        { ...state.present, position: { ...command.position } },
      );
    case "setCuePosition": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? { ...item, positionOverride: { ...command.position } }
          : item),
      });
    }
    case "resetCuePosition": {
      const cue = state.present.cues.find((item) => item.id === command.cueId);
      if (!cue) return reject(state, "CUE_NOT_FOUND");
      if (!cue.positionOverride) return { ...state, notice: null };
      return commit(state, {
        ...state.present,
        cues: state.present.cues.map((item) => item.id === cue.id
          ? { ...item, positionOverride: undefined }
          : item),
      });
    }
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
        lastStyleEdit: null,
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
        lastStyleEdit: null,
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
    case "applyAlignment": {
      const next = applyAlignmentToDocument(
        state.present,
        command.words,
        command.source,
        state.videoDurationMs ?? historyDuration(state, state.present),
      );
      return commit(state, next);
    }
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
        lastStyleEdit: null,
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
        lastStyleEdit: null,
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
