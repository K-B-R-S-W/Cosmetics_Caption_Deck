"use client";

import { BASE_LAYER_ID, layersOf, setLayerCues } from "@/lib/captions/layers";
import { renderCaptionsOf } from "@/lib/captions/layers";
import { renderEffectsOf } from "@/lib/captions/renderEffects";
import { DEFAULT_DESIGN, ruleFonts } from "@/lib/captions/design";
import { resolveSmartStyle } from "@/lib/captions/smartStyle";
import { useShortcutBindings } from "./useShortcutBindings";
import { comboFromEvent, matchShortcut } from "@/lib/editor/shortcuts";
import { useFilmstrip } from "./useFilmstrip";
import { copiedCaptions, copyCaptions, subscribeCopiedCaptions } from "@/lib/captions/clipboard";
import type { TranscriptionCaption } from "@/lib/captions/document";
import {
useState,
useRef,
useEffect,
useCallback,
useMemo,
useReducer,
useSyncExternalStore,
} from "react";
import { useSourceReconnect } from "./useSourceReconnect";
import { useRouter } from "next/navigation";
import { captionExtent,sourceOutliers,type SourceCandidate } from "@/lib/media/sourceReconnect";
import type { SourceIdentity } from "@/lib/media/sourceIdentity";
import { useProjectPersistence } from "@/components/editor/useProjectPersistence";
import type { EditableProject } from "@/lib/projects/projectSaveCoordinator";
import { parseSourceMetadata } from "@/lib/projects/projectDocument";
import { type RangeTimingPreview } from "@/components/editor/RangeTimingPanel";
import {
getCaptionExportBlock,
proposeLongCaptionSplit
} from "@/lib/captions/textLimits";
import {
type PositionScope
} from "@/components/editor/PositionInspector";
import type { RenderStyle } from "@/lib/renderer/canvasRenderer";
import { exportCaptionedMp4 } from "@/lib/export/mediabunnyExporter";
import { ExportSession } from "@/lib/export/exportSession";
import { ExportArtifact } from "@/lib/export/exportArtifact";
import { safeExportError } from "@/lib/export/exportErrors";
import { reportClient } from "@/lib/monitoring/client";
import { exportExtension, exportKeyColor, type ExportSettings } from "@/lib/export/exportOptions";
import { useImportedFonts } from "@/lib/userFonts/useImportedFonts";
import { isImportedFontId } from "@/lib/userFonts/types";
import { ensureFontsLoaded,ensureRenderingFontsLoaded } from "@/lib/fonts/fontLoader";
import {
prepareLegacyRenderRuns,
warningCharacters,
} from "@/lib/legacyFonts/rendering";
import {
GENERIC_TRANSCRIPTION_ERROR_MESSAGE,
getTranscriptionErrorMessage,
getTranscriptionFailureMessage,resumeLatestTranscription,
retryTranscription,
transcribeVideo,
type TranscriptionResult
} from "@/lib/transcription/client";
import type { EditorMediaState } from "@/components/editor/EditorStateMessage";
import { useAlignmentProgress } from "@/components/editor/useAlignmentProgress";
import { useReadyTitle } from "@/components/editor/useReadyTitle";
import type { AlignedWordResult } from "@/lib/aligner/status";
import {
hasOpenEditorOverlay,
shouldHandleSelectedCueDelete,
} from "@/lib/editor/deleteShortcut";
import {
probeSource,
type SourceProbeMetadata,
} from "@/lib/media/sourceProbe";
import {
createSourceFingerprint,
type SourceFingerprintV1,
} from "@/lib/media/sourceFingerprint";
import { applyPlaybackRate } from "@/lib/media/playbackRate";
import { loadWaveformPeaks } from "@/lib/media/waveformClient";
import {
detectSilenceRegions,
type WaveformPeaks,
} from "@/lib/media/waveform";
import {
chooseSourceFile,
type SourceFileHandle,
} from "@/lib/media/sourceHandleStore";
import {
captionEditorReducer,
contiguousRangeIds,createCaptionEditorState,createProjectDocument,countManualTimingCaptions,
fromTranscriptionResult,
getHistoryShortcut,
isTimingOnlyCommand,
resolveCaptionStyle,
resolveCaptionPosition,toRenderCaptions,
type CaptionCommand,
type CaptionCommandNotice,
type RegroupMode,
type TimedWord
, createPasteCuesCommand } from "@/lib/captions";

type TranscriptionUiState = "idle" | "uploading" | "transcribing" | "waiting" | "retrying" | "cancelled" | "done" | "failed";
type TranscriptionLookupState = "idle" | "checking" | "failed";

const INITIAL_CAPTION_DOCUMENT = (() => {
  let id = 0;
  return createProjectDocument({
    cues: fromTranscriptionResult(
      [
        { s: 0, e: 2.5, t: "Welcome to Cosmetics.lk" },
        {
          s: 2.6,
          e: 5.2,
          t: "අද අපි බලමු හොඳම skincare products",
        },
      ],
      () => `prototype-${++id}`,
    ),
  });
})();

const NARROW_EDITOR_QUERY = "(max-width: 760px)";
function subscribeNarrowEditor(callback: () => void) {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(NARROW_EDITOR_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}
function narrowEditorSnapshot() {
  return typeof window.matchMedia === "function" &&
    window.matchMedia(NARROW_EDITOR_QUERY).matches;
}
function narrowEditorServerSnapshot() {
  return false;
}

export type EditorControllerProps = {
  fontImportEnabled?: boolean;
  projectId?: string;
  loadedProject?: EditableProject;
  accountId?: string;
  userEmail?: string;
};

/**
 * All editor state and actions, with no markup. Every editor UI renders on top of this.
 */
export function useEditorController({
  fontImportEnabled = false,
  projectId,
  loadedProject,
  accountId,
  userEmail = "editor@cosmetics.lk",
}: EditorControllerProps) {
  const [projectTitle, setProjectTitle] = useState(loadedProject?.title ?? "Untitled Caption Project");
  const [sourceSummary, setSourceSummary] = useState(loadedProject?.sourceMetadata ?? {});
  const [savedSourceIdentity,setSavedSourceIdentity] = useState<SourceIdentity|null>(loadedProject?.sourceFingerprint??null);
  const sourceBindingGeneration=useRef(0);
  const [pendingOldJob,setPendingOldJob]=useState<Extract<TranscriptionResult,{status:"completed"}>|null>(null);
  const [resumedOldJobProject,setResumedOldJobProject]=useState<string|null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [mediaState, setMediaState] = useState<EditorMediaState>("empty");
  const [mediaStateDetail, setMediaStateDetail] = useState<string>();
  const [sourceProbe, setSourceProbe] = useState<SourceProbeMetadata | null>(null);
  const [sourceFingerprint, setSourceFingerprint] =
    useState<SourceFingerprintV1 | null>(null);
  const [waveformState, setWaveformState] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [waveformProgress, setWaveformProgress] = useState(0);
  const [waveformPeaks, setWaveformPeaks] = useState<WaveformPeaks | null>(null);

  // Inspector panel state (non-modal, persistent tab bar)
  const [activeTab, setActiveTab] = useState<string>("captions");
  const [isInspectorOpen, setIsInspectorOpen] = useState(true);
  const isNarrow = useSyncExternalStore(
    subscribeNarrowEditor,
    narrowEditorSnapshot,
    narrowEditorServerSnapshot,
  );
  const [mobileSrtExpanded, setMobileSrtExpanded] = useState(false);
  const srtExpanded = !isNarrow || mobileSrtExpanded;
  const [reducedMotionPreview, setReducedMotionPreview] = useState(false);
  const [positionScope, setPositionScope] = useState<PositionScope>("global");
  const [isExporting, setIsExporting] = useState(false);
  const [removeAllOpen, setRemoveAllOpen] = useState(false);
  const [longCaptionPreviewCueId, setLongCaptionPreviewCueId] = useState<string | null>(null);
  const [legacyExportConfirmOpen, setLegacyExportConfirmOpen] = useState(false);
  const [exportOptionsOpen, setExportOptionsOpen] = useState(false);
  const [legacyTypingEnabled, setLegacyTypingEnabledRaw] = useState(false);
  const [singlishEnabled, setSinglishEnabledRaw] = useState(false);
  // Read after hydration so the server and first browser render agree.
  useEffect(() => {
    queueMicrotask(() => {
      try { if (localStorage.getItem("captiondeck:singlish") === "1") setSinglishEnabledRaw(true); } catch { /* private mode */ }
    });
  }, []);
  // Legacy FM and Singlish both take over typing, so only one can be on.
  const setLegacyTypingEnabled = useCallback((enabled: boolean) => {
    setLegacyTypingEnabledRaw(enabled);
    if (enabled) setSinglishEnabledRaw(false);
  }, []);
  const setSinglishEnabled = useCallback((enabled: boolean) => {
    setSinglishEnabledRaw(enabled);
    if (enabled) setLegacyTypingEnabledRaw(false);
    try { localStorage.setItem("captiondeck:singlish", enabled ? "1" : "0"); } catch { /* private mode */ }
  }, []);
  const [rangeSelection, setRangeSelection] = useState<Readonly<{
    anchorId: string;
    focusId: string;
    sourceIds: readonly string[];
  }> | null>(null);
  const [isPickingRangeEnd, setIsPickingRangeEnd] = useState(false);
  const [rangePreview, setRangePreview] = useState<RangeTimingPreview | null>(null);
  const rangePreviewFrameRef = useRef<number | null>(null);
  const [wordPreview, setWordPreview] = useState<Readonly<{
    cueId: string;
    words: readonly TimedWord[];
  }> | null>(null);
  const wordPreviewFrameRef = useRef<number | null>(null);
  const [exportNotice, setExportNotice] = useState<{
    type: "success" | "warning" | "error";
    message: string;
    /** Shown only while some caption is still over the text limit. */
    textLimit?: boolean;
  } | null>(null);
  const [transcriptionState, setTranscriptionState] =
    useState<TranscriptionUiState>("idle");
  const [transcriptionLookup, setTranscriptionLookup] =
    useState<TranscriptionLookupState>("idle");
  const [transcriptionLookupAttempt, setTranscriptionLookupAttempt] = useState(0);
  const resumedOldJob = Boolean(projectId) && resumedOldJobProject === projectId;
  const activeTranscriptionJob = useRef<string | null>(null);
  const transcriptionAbort = useRef<AbortController | null>(null);
  const transcriptionLookupAbort = useRef<AbortController | null>(null);
  const [providerAttempt, setProviderAttempt] = useState(1);
  const transcriptionBusy = ["uploading", "transcribing", "waiting", "retrying"].includes(transcriptionState);
  const transcriptionDependencies = (controller: AbortController) => ({
    signal: controller.signal,
    onJob: (jobId: string) => { if (transcriptionAbort.current === controller) activeTranscriptionJob.current = jobId; },
    onProgress: (progress: "uploading" | "transcribing" | "waiting" | "retrying", attempt?: number) => {
      if (transcriptionAbort.current !== controller || controller.signal.aborted) return;
      setTranscriptionState(progress);
      if (attempt) setProviderAttempt(attempt);
    },
  });
  const pendingTranscriptionRef=useRef<Extract<TranscriptionResult,{status:"completed"}>|null>(null);
  const [retryJob, setRetryJob] = useState<string | null>(null);
  const [transcriptionErrorMessage, setTranscriptionErrorMessage] =
    useState(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
  const [pendingTranscriptionResult, setPendingTranscriptionResult] = useState<
    Extract<TranscriptionResult, { status: "completed" }> | null
  >(null);

  useEffect(()=>{pendingTranscriptionRef.current=pendingTranscriptionResult;},[pendingTranscriptionResult]);
  const [fontStatus, setFontStatus] = useState<"loading" | "loaded" | "error">(
    "loading",
  );
  const [legacyFontStatus, setLegacyFontStatus] = useState<
    "idle" | "loading" | "loaded" | "error"
  >("idle");
  const [captionState, dispatchRaw] = useReducer(
    captionEditorReducer,
    loadedProject?.document ?? (projectId ? createProjectDocument() : INITIAL_CAPTION_DOCUMENT),
    createCaptionEditorState,
  );
  const fullDocument = captionState.present;
  // The caption editor works on one layer at a time. Everything below sees that layer's
  // captions as the document's captions; saving, drawing and export use the whole project.
  const [chosenLayerId, setChosenLayerId] = useState(BASE_LAYER_ID);
  const layerStack = useMemo(() => layersOf(fullDocument), [fullDocument]);
  const activeLayerId = layerStack.some((layer) => layer.id === chosenLayerId) ? chosenLayerId : BASE_LAYER_ID;
  const captionDocument = useMemo(() => {
    if (activeLayerId === BASE_LAYER_ID) return fullDocument;
    const layer = layerStack.find((item) => item.id === activeLayerId);
    const owns = layer?.cues.some((cue) => cue.id === fullDocument.selectedCueId) ?? false;
    return { ...fullDocument, cues: [...(layer?.cues ?? [])], selectedCueId: owns ? fullDocument.selectedCueId : null };
  }, [activeLayerId, fullDocument, layerStack]);
  const dispatchCaption = useCallback((command: CaptionCommand) => {
    dispatchRaw(activeLayerId === BASE_LAYER_ID ? command : { type: "onLayer", layerId: activeLayerId, command });
  }, [activeLayerId]);
  const [fontSectionOpened,setFontSectionOpened]=useState(false);
  const referencesImportedFonts=[captionDocument.globalStyle,...captionDocument.cues.map(cue=>resolveCaptionStyle(captionDocument,cue))].some(style=>isImportedFontId(style.fontFamily)||isImportedFontId(style.sinhalaFontFamily));
  const importedFonts=useImportedFonts(referencesImportedFonts||fontSectionOpened,fontImportEnabled);

  const persistence = useProjectPersistence(loadedProject, accountId, { document: fullDocument, title: projectTitle, sourceMetadata: sourceSummary, sourceFingerprint:savedSourceIdentity });
  const captionDocumentRef = useRef(captionDocument);
  const pendingCaptionFocus = useRef<string | null>(null);
  useEffect(() => {
    captionDocumentRef.current = captionDocument;
  }, [captionDocument]);
  useEffect(() => {
    const cueId = pendingCaptionFocus.current;
    if (!cueId) return;
    let frame = 0;
    let attempts = 0;
    const focusRow = () => {
      const row = document.querySelector<HTMLElement>(`.cd-caption-rows [data-cue-id="${CSS.escape(cueId)}"]`);
      if (!row) {
        if (attempts++ < 5) frame = requestAnimationFrame(focusRow);
        return;
      }
      pendingCaptionFocus.current = null;
      try {
        row.scrollIntoView({ block: "center" });
      } catch {
        // jsdom has no layout to scroll.
      }
      row.querySelector<HTMLElement>("input, textarea")?.focus();
    };
    frame = requestAnimationFrame(focusRow);
    return () => cancelAnimationFrame(frame);
  }, [captionDocument.cues]);
  const rangeIds = useMemo(() => {
    if (!rangeSelection) return [];
    if (rangeSelection.sourceIds.some((id) =>
      !captionDocument.cues.some((cue) => cue.id === id)
    )) return [];
    return contiguousRangeIds(
      captionDocument.cues,
      rangeSelection.anchorId,
      rangeSelection.focusId,
    );
  }, [captionDocument.cues, rangeSelection]);
  const selectedCue = captionDocument.cues.find(
    (cue) => cue.id === captionDocument.selectedCueId,
  );
  const longCaptionPreviewCue = captionDocument.cues.find(
    (cue) => cue.id === longCaptionPreviewCueId,
  );
  const longCaptionProposal = longCaptionPreviewCue
    ? proposeLongCaptionSplit(longCaptionPreviewCue)
    : null;
  const editablePosition = positionScope === "selected" && selectedCue
    ? resolveCaptionPosition(captionDocument, selectedCue)
    : captionDocument.position;
  const usesLegacyRendering = captionDocument.globalStyle.sinhalaRendering === "fm-abhaya" ||
    captionDocument.cues.some((cue) =>
      resolveCaptionStyle(captionDocument, cue).sinhalaRendering === "fm-abhaya"
    );
  const legacyWarningCharacters = useMemo(() => {
    if (!usesLegacyRendering) return [];
    return [...new Set(captionDocument.cues.flatMap((cue) => {
      if (resolveCaptionStyle(captionDocument, cue).sinhalaRendering !== "fm-abhaya") return [];
      const prepared = prepareLegacyRenderRuns(
        cue.text,
        resolveCaptionStyle(captionDocument, cue).sinhalaFontFamily,
      );
      return warningCharacters(cue.text, prepared.warnings);
    }))];
  }, [captionDocument, usesLegacyRendering]);
  const forceUnicodeRendering = legacyFontStatus === "error";
  const captions = useMemo(
    () => renderCaptionsOf(fullDocument, { forceUnicodeRendering }),
    [fullDocument, forceUnicodeRendering],
  );
  const previewCaptions = useMemo(
    () => {
      // Range and word previews edit the active layer, so they replace only that layer's cues.
      const activeCues = rangePreview && rangePreview.plan.errors.length === 0
        ? [...rangePreview.plan.cues]
        : captionDocument.cues;
      const previewCues = wordPreview
        ? activeCues.map((cue) => cue.id === wordPreview.cueId ? { ...cue, words: [...wordPreview.words] } : cue)
        : activeCues;
      const previewDocument = previewCues === captionDocument.cues ? fullDocument
        : activeLayerId === BASE_LAYER_ID ? { ...fullDocument, cues: previewCues }
        : setLayerCues(fullDocument, activeLayerId, previewCues);
      return renderCaptionsOf(previewDocument, { forceUnicodeRendering });
    },
    [activeLayerId, captionDocument.cues, fullDocument, rangePreview, wordPreview, forceUnicodeRendering],
  );
  const style = useMemo<RenderStyle>(() => ({
    ...captionDocument.globalStyle,
    ...(forceUnicodeRendering ? { sinhalaRendering: "unicode" as const } : {}),
    yPosition: captionDocument.position.y,
    placement: captionDocument.position,
  }), [captionDocument.globalStyle, captionDocument.position, forceUnicodeRendering]);
  const [sourceHeaderTarget, setSourceHeaderTarget] = useState<HTMLDivElement | null>(null);
  const showSafeZone = captionDocument.safeZone;


  useEffect(() => {
    if (typeof window !== "undefined") {
      (
        window as unknown as Window & {
          ensureFontsLoaded: typeof ensureFontsLoaded;
        }
      ).ensureFontsLoaded = ensureFontsLoaded;
    }
    ensureFontsLoaded()
      .then((faces) => {
        setFontStatus("loaded");
        if (typeof window !== "undefined") {
          (
            window as unknown as Window & {
              __CAPTIONDECK_FONTS__: unknown;
            }
          ).__CAPTIONDECK_FONTS__ = {
            status: "loaded",
            faces,
          };
        }
      })
      .catch(() => {
        setFontStatus("error");
        if (typeof window !== "undefined") {
          (
            window as unknown as Window & {
              __CAPTIONDECK_FONTS__: unknown;
            }
          ).__CAPTIONDECK_FONTS__ = {
            status: "error",
            errorCode: "FONT_LOAD_FAILED",
          };
        }
      });
  }, []);

  useEffect(() => {
    let active = true;
    const renderStyles = [
      captionDocument.globalStyle,
      ...captionDocument.cues.map((cue) => resolveCaptionStyle(captionDocument, cue)),
    ];
    // Fonts picked by caption instructions have to be ready before they are drawn.
    for (const chosen of ruleFonts(resolveSmartStyle(captionDocument.smartStyle).design ?? DEFAULT_DESIGN)) {
      renderStyles.push({
        ...captionDocument.globalStyle,
        ...(chosen.font ? { fontFamily: chosen.font } : {}),
        ...(chosen.sinhalaFont ? { sinhalaFontFamily: chosen.sinhalaFont } : {}),
      } as typeof captionDocument.globalStyle);
    }
    const uniqueSelections = [...new Map(renderStyles.map((renderStyle) => [
      `${renderStyle.sinhalaRendering}:${renderStyle.fontFamily}:${renderStyle.sinhalaFontFamily}`,
      renderStyle,
    ])).values()];
    void Promise.resolve().then(() => {
      if (active) setLegacyFontStatus("loading");
    });
    void Promise.all(uniqueSelections.map((renderStyle) => ensureRenderingFontsLoaded(
      renderStyle.sinhalaRendering,
      {
        englishFontFamily: renderStyle.fontFamily,
        sinhalaFontFamily: renderStyle.sinhalaFontFamily,
      },
    )))
      .then(() => {
        if (active) setLegacyFontStatus("loaded");
      })
      .catch(() => {
        if (active) setLegacyFontStatus("error");
      });
    return () => {
      active = false;
    };
  }, [captionDocument, importedFonts.fonts]);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoUrlRef = useRef<string | null>(null);
  const sourceSelectionRef = useRef(0);
  const transcriptionResumeProjectRef = useRef<string | null>(null);
  const resumedResultApplied = useRef(false);
  const offeredTranscriptions = useRef(new Set<string>());
  const [availableTranscription, setAvailableTranscription] = useState<TranscriptionResult | null>(null);

  const silenceRegions = useMemo(
    () => waveformPeaks ? detectSilenceRegions(waveformPeaks) : [],
    [waveformPeaks],
  );

  const filmstrip = useFilmstrip(videoFile, sourceProbe ? Math.round(sourceProbe.duration * 1000) : null, sourceFingerprint?.sampleSha256 ?? null);

  useEffect(() => {
    if (!videoFile || !sourceFingerprint) return;
    const controller = new AbortController();
    void loadWaveformPeaks(videoFile, sourceFingerprint, {
      signal: controller.signal,
      onProgress: setWaveformProgress,
    }).then((result) => {
      if (controller.signal.aborted) return;
      setWaveformPeaks(result.peaks);
      setWaveformProgress(1);
      setWaveformState("ready");
    }).catch((error: unknown) => {
      if (controller.signal.aborted || (error instanceof DOMException && error.name === "AbortError")) {
        return;
      }
      setWaveformPeaks(null);
      setWaveformState("error");
    });
    return () => controller.abort();
  }, [sourceFingerprint, videoFile]);

  useEffect(
    () => () => {
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
    },
    [],
  );

  const handleLocalFileSelect = useCallback(async (
    file: File,
    handle?: SourceFileHandle,
    recovered = false,
  ) => {
    const selection = sourceSelectionRef.current + 1;
    sourceSelectionRef.current = selection;
    setExportNotice(null);
    setTranscriptionState("idle");
    setRetryJob(null);
    setTranscriptionErrorMessage(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
    setDuration(0);
    dispatchCaption({ type: "setVideoDuration", durationMs: null });
    setCurrentTime(0);
    setIsPlaying(false);
    setPlaybackRateState(1);
    setVideoFile(null);
    setSourceProbe(null);
    setSourceFingerprint(null);
    setWaveformState("idle");
    setWaveformProgress(0);
    setWaveformPeaks(null);
    setMediaStateDetail(undefined);
    setMediaState("video-loading");

    const outcome = await probeSource(file);
    if (sourceSelectionRef.current !== selection) return;
    if (!outcome.ok) {
      setVideoFile(null);
      setMediaState("video-unsupported");
      setMediaStateDetail(outcome.message);
      const video = videoRef.current;
      if (video) {
        video.removeAttribute("src");
        video.load();
      }
      return;
    }

    let fingerprint: SourceFingerprintV1;
    try {
      fingerprint = await createSourceFingerprint(file, outcome.metadata);
    } catch {
      if (sourceSelectionRef.current !== selection) return;
      setMediaState("video-unsupported");
      setMediaStateDetail(
        "This file could not be fingerprinted safely. Choose the file again or convert it to H.264/AAC MP4.",
      );
      return;
    }
    if (sourceSelectionRef.current !== selection) return;

    setSourceProbe(outcome.metadata);
    setWaveformState("loading");
    setWaveformProgress(0);
    setWaveformPeaks(null);
    setSourceFingerprint(fingerprint);
    setVideoFile(file);
    if (!loadedProject) setProjectTitle(file.name.replace(/\.[^.]+$/, ""));
    else if (!recovered) {
      try {
        setSourceSummary(parseSourceMetadata({ fileName: file.name, duration: outcome.metadata.duration,
          width: outcome.metadata.width, height: outcome.metadata.height, container: outcome.metadata.container }));
      } catch { /* Keep the prior summary if this filename cannot be represented safely. */ }
    }
    const v = videoRef.current;
    if (v) {
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = URL.createObjectURL(file);
      v.src = videoUrlRef.current;
      v.currentTime = 0;
      v.load();
    }
  }, [loadedProject, dispatchCaption]);

  const releaseOwnedSource=useCallback(()=>{
    sourceSelectionRef.current++;
    if(videoUrlRef.current){URL.revokeObjectURL(videoUrlRef.current);videoUrlRef.current=null;}
    const video=videoRef.current;if(video){video.pause();video.removeAttribute("src");video.load();}
    setVideoFile(null);setSourceProbe(null);setSourceFingerprint(null);setWaveformPeaks(null);setWaveformState("idle");setWaveformProgress(0);
    setMediaState("empty");setDuration(0);setCurrentTime(0);setIsPlaying(false);setPlaybackRateState(1);
  },[]);
  const attachOwnedSource=useCallback((candidate:SourceCandidate,bind:boolean)=>{
    sourceSelectionRef.current++;
    if(videoUrlRef.current)URL.revokeObjectURL(videoUrlRef.current);
    const video=videoRef.current;video?.pause();
    videoUrlRef.current=URL.createObjectURL(candidate.file);
    setVideoFile(candidate.file);setSourceProbe(candidate.metadata);setSourceFingerprint(candidate.identity);
    setWaveformPeaks(null);setWaveformState("loading");setMediaState("video-loading");setCurrentTime(0);setIsPlaying(false);setPlaybackRateState(1);
    if(bind){sourceBindingGeneration.current++;setSourceSummary(candidate.summary);setSavedSourceIdentity(candidate.identity);if(pendingTranscriptionRef.current){setAvailableTranscription(pendingTranscriptionRef.current);setPendingTranscriptionResult(null);}}
    if(video){video.src=videoUrlRef.current;video.currentTime=0;video.load();}
  },[]);
  const router = useRouter();
  const reconnect=useSourceReconnect(loadedProject,accountId,{cues:()=>captionDocumentRef.current.cues,attach:attachOwnedSource,release:releaseOwnedSource});
  useEffect(() => {
    if (persistence.state.status === "unavailable") reconnect.coordinator.sessionInvalidated();
  }, [persistence.state.status, reconnect.coordinator]);
  const logicalDurationMs=loadedProject?Math.max(captionExtent(captionDocument.cues),Math.round(duration*1000),captionDocument.cues.length?0:2000):Math.round(duration*1000);
  const timingOutliers=videoFile?sourceOutliers(captionDocument.cues,Math.round(duration*1000)):[];
  const mediaReady=Boolean(videoFile)&&mediaState==="ready"&&reconnect.state.phase!=="session-ended";
  useEffect(()=>{if(loadedProject)dispatchCaption({type:"setVideoDuration",durationMs:logicalDurationMs});},[loadedProject,logicalDurationMs, dispatchCaption]);
  const handleFileSelect=useCallback((file:File,handle?:SourceFileHandle)=>{
    if(loadedProject)void reconnect.coordinator.pick(file,handle);else void handleLocalFileSelect(file,handle);
  },[loadedProject,reconnect.coordinator,handleLocalFileSelect]);
  const handleChooseFile=useCallback(async()=>{
    const result=await chooseSourceFile();if(result.status==="unsupported")return false;
    if(result.status==="selected")handleFileSelect(result.file,result.handle);return true;
  },[handleFileSelect]);
  const handleRemoveSource=useCallback(()=>{
    if(loadedProject)void reconnect.coordinator.disconnect();else releaseOwnedSource();
  },[loadedProject,reconnect.coordinator,releaseOwnedSource]);

  const setPlaybackRate = useCallback((rate: number) => {
    setPlaybackRateState(rate);
    const video = videoRef.current;
    if (video) applyPlaybackRate(video, rate);
  }, []);

  // Speed is editor-only state: not persisted, not applied to export. It resets
  // in the source attach/detach paths above; project switches remount this
  // component from app/editor/page.tsx.
  useEffect(() => {
    const video = videoRef.current;
    if (video) applyPlaybackRate(video, playbackRate);
  }, [playbackRate, videoFile, mediaState]);

  const handlePlayPause = useCallback(() => {
    const v = videoRef.current;
    if (!v || !mediaReady) return;
    if (v.paused) {
      v.play().catch(() => {});
      setIsPlaying(true);
    } else {
      v.pause();
      setIsPlaying(false);
    }
  }, [mediaReady]);

  const handleSeek = useCallback((time: number) => {
    const v = videoRef.current;
    if (!v || (loadedProject ? (!mediaReady || time < 0 || time > duration) : !videoFile)) return;
    v.currentTime = time;
    setCurrentTime(time);
  }, [loadedProject,mediaReady,duration,videoFile]);

  const updateRangePreview = useCallback((preview: RangeTimingPreview | null) => {
    if (rangePreviewFrameRef.current !== null) {
      cancelAnimationFrame(rangePreviewFrameRef.current);
      rangePreviewFrameRef.current = null;
    }
    if (preview === null) {
      setRangePreview(null);
      return;
    }
    rangePreviewFrameRef.current = requestAnimationFrame(() => {
      rangePreviewFrameRef.current = null;
      setRangePreview(preview);
    });
  }, []);

  const updateWordPreview = useCallback((
    cueId: string,
    words: readonly TimedWord[] | null,
  ) => {
    if (wordPreviewFrameRef.current !== null) {
      cancelAnimationFrame(wordPreviewFrameRef.current);
      wordPreviewFrameRef.current = null;
    }
    if (words === null) {
      setWordPreview(null);
      return;
    }
    wordPreviewFrameRef.current = requestAnimationFrame(() => {
      wordPreviewFrameRef.current = null;
      setWordPreview({ cueId, words });
    });
  }, []);

  useEffect(() => () => {
    if (rangePreviewFrameRef.current !== null) {
      cancelAnimationFrame(rangePreviewFrameRef.current);
    }
    if (wordPreviewFrameRef.current !== null) {
      cancelAnimationFrame(wordPreviewFrameRef.current);
    }
  }, []);

  const selectCueAndSeek = useCallback((cueId: string, extendRange = false, seek = true) => {
    const cue = captionDocument.cues.find((item) => item.id === cueId);
    if (!cue) return;
    if (extendRange || isPickingRangeEnd) {
      const anchorId = rangeSelection?.anchorId ?? captionDocument.selectedCueId ?? cueId;
      const nextIds = contiguousRangeIds(captionDocument.cues, anchorId, cueId);
      setRangeSelection({ anchorId, focusId: cueId, sourceIds: nextIds });
      updateRangePreview(null);
      setIsPickingRangeEnd(false);
    } else {
      setRangeSelection(null);
      updateRangePreview(null);
      setIsPickingRangeEnd(false);
    }
    dispatchCaption({ type: "selectCue", cueId });
    if (seek) handleSeek(cue.startMs / 1_000);
  }, [captionDocument.cues, captionDocument.selectedCueId, handleSeek, isPickingRangeEnd, rangeSelection, updateRangePreview, dispatchCaption]);

  const applyTimingCommand = useCallback((command: CaptionCommand): CaptionCommandNotice | null => {
    const nextState = captionEditorReducer(captionState, command);
    dispatchCaption(command);
    if (nextState.present === captionState.present) return nextState.notice;
    // Timing-only edits leave the playhead where the user put it; structural
    // edits still follow the newly selected caption.
    if (isTimingOnlyCommand(command)) return null;
    const selected = nextState.present.selectedCueId
      ? nextState.present.cues.find(
        (cue) => cue.id === nextState.present.selectedCueId,
      )
      : null;
    if (selected) handleSeek(selected.startMs / 1_000);
    return null;
  }, [captionState, handleSeek, dispatchCaption]);

  const handleRegroup = useCallback((mode: RegroupMode) => {
    const command = { type: "regroupCues", mode } as const;
    const nextState = captionEditorReducer(captionState, command);
    dispatchCaption(command);
    return nextState.notice?.message ?? null;
  }, [captionState, dispatchCaption]);

  const seekAdjacentCue = useCallback((direction: -1 | 1) => {
    if (captionDocument.cues.length === 0) return;
    const currentIndex = captionDocument.selectedCueId
      ? captionDocument.cues.findIndex(
        (cue) => cue.id === captionDocument.selectedCueId,
      )
      : captionDocument.cues.findIndex(
        (cue) => currentTime * 1_000 < cue.endMs,
      );
    const fallbackIndex = direction < 0
      ? captionDocument.cues.length - 1
      : 0;
    const targetIndex = Math.max(
      0,
      Math.min(
        captionDocument.cues.length - 1,
        (currentIndex < 0 ? fallbackIndex : currentIndex) + direction,
      ),
    );
    selectCueAndSeek(captionDocument.cues[targetIndex].id);
  }, [captionDocument.cues, captionDocument.selectedCueId, currentTime, selectCueAndSeek]);

  const deletionBlocked = isExporting || transcriptionBusy || Boolean(
    loadedProject && ["conflict", "signed-out", "unavailable"].includes(
      persistence.state.status,
    )
  );
  const deleteCaption = useCallback((cueId?: string) => {
    const targetCueId = typeof cueId === "string" ? cueId : captionDocument.selectedCueId;
    if (!targetCueId) return;
    dispatchCaption({ type: "deleteCue", cueId: targetCueId });
  }, [captionDocument.selectedCueId, dispatchCaption]);

  const copiedCount = useSyncExternalStore(subscribeCopiedCaptions, () => copiedCaptions().length, () => 0);
  const copySelectedCaptions = useCallback(() => {
    const ids = rangeIds.length ? rangeIds : captionDocument.selectedCueId ? [captionDocument.selectedCueId] : [];
    const cues = captionDocument.cues.filter((cue) => ids.includes(cue.id));
    if (cues.length === 0) return false;
    // The system clipboard gets the plain text; the styled captions stay in memory for paste.
    void navigator.clipboard?.writeText(copyCaptions(cues)).catch(() => {});
    return true;
  }, [captionDocument.cues, captionDocument.selectedCueId, rangeIds]);
  const pasteCopiedCaptions = useCallback(() => {
    const copied = copiedCaptions();
    if (copied.length === 0) return false;
    applyTimingCommand(createPasteCuesCommand(copied, Math.round(currentTime * 1000)));
    return true;
  }, [applyTimingCommand, currentTime]);

  const { bindings: shortcutBindings } = useShortcutBindings();
  // Keyboard shortcuts: playback plus document history outside native fields.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      const action = matchShortcut(shortcutBindings, e);
      const inNativeField = ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "") || Boolean(target?.isContentEditable);
      // Mod+Y always redoes, whatever redo is set to.
      const historyShortcut = inNativeField ? null
        : action === "undo" ? "undo"
        : action === "redo" || comboFromEvent(e) === "Mod+Y" ? "redo"
        : null;
      if (historyShortcut) {
        e.preventDefault();
        dispatchCaption({ type: historyShortcut });
        return;
      }
      if (shouldHandleSelectedCueDelete(e, {
        selectedCueId: captionDocument.selectedCueId,
        rangeActive: rangeIds.length > 0,
        deletionBlocked,
        overlayOpen: hasOpenEditorOverlay(document),
      })) {
        e.preventDefault();
        deleteCaption();
        return;
      }
      const inField = ["INPUT", "TEXTAREA", "SELECT"].includes(target?.tagName ?? "") || Boolean(target?.isContentEditable);
      if ((action === "copyCaptions" || action === "pasteCaptions") && !inField && !hasOpenEditorOverlay(document)
        && !window.getSelection()?.toString()) {
        // Nothing to copy or paste means the browser keeps its own behaviour.
        if (action === "copyCaptions" ? copySelectedCaptions() : pasteCopiedCaptions()) {
          e.preventDefault();
          return;
        }
      }
      if (e.key === "Escape" && rangeIds.length > 0) {
        e.preventDefault();
        setRangeSelection(null);
        updateRangePreview(null);
        setIsPickingRangeEnd(false);
        return;
      }
      if (
        action === "playPause" &&
        !target?.closest("[data-space-activates]") &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(
          target?.tagName ?? "",
        )
      ) {
        e.preventDefault();
        handlePlayPause();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [captionDocument.selectedCueId, copySelectedCaptions, deleteCaption, deletionBlocked, handlePlayPause, pasteCopiedCaptions, rangeIds.length, shortcutBindings, updateRangePreview, dispatchCaption]);

  const exportSession = useRef(new ExportSession());
  const exportArtifact = useRef(new ExportArtifact());
  const retryAfterLegacyConfirmationRef = useRef(false);
  const [hasExportArtifact, setHasExportArtifact] = useState(false);
  const [exportResourceFailure, setExportResourceFailure] = useState(false);
  useEffect(() => {
    const session = exportSession.current;
    const artifact = exportArtifact.current;
    return () => { session.cancel(); artifact.clear(); };
  }, []);
  const [exportProgressText, setExportProgressText] = useState("");
  useEffect(() => {
    if (!isExporting) return;
    const warnExportUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warnExportUnload);
    return () => window.removeEventListener("beforeunload", warnExportUnload);
  }, [isExporting]);

  const alignmentSource = useRef<readonly TranscriptionCaption[]>([]);
  const applyAlignedWords = useCallback((words: readonly AlignedWordResult[]) => {
    dispatchCaption({ type: "applyAlignment", words, source: alignmentSource.current });
  }, [dispatchCaption]);
  const {
    start: startAlignmentPolling,
    state: alignmentState,
    dismissed: alignmentDismissed,
    dismiss: dismissAlignmentNotice,
    inProgress: alignmentInProgress,
    completionSignal: alignmentCompletionSignal,
  } = useAlignmentProgress(applyAlignedWords, { resetKey: projectId });
  useReadyTitle(alignmentCompletionSignal, projectId);
  // Word timing is an enhancement: the user can choose not to wait for it.
  const [exportWithoutTiming, setExportWithoutTiming] = useState(false);
  const exportWaitsForTiming = alignmentInProgress && !exportWithoutTiming;
  const lastAlignmentCompletionSignal = useRef(0);
  useEffect(() => {
    if (
      !alignmentCompletionSignal ||
      lastAlignmentCompletionSignal.current === alignmentCompletionSignal
    ) return;
    lastAlignmentCompletionSignal.current = alignmentCompletionSignal;
    setExportNotice({ type: "success", message: "Word timing ready" });
  }, [alignmentCompletionSignal]);

  const performExport = async (settings: ExportSettings) => {
    if (exportWaitsForTiming) {
      setExportNotice({ type: "warning", message: "Waiting for word timing" });
      return;
    }
    if (!videoFile || !mediaReady || timingOutliers.length) return;
    const textLimitBlock = getCaptionExportBlock(captionDocument.cues);
    if (textLimitBlock.blocked) {
      setExportNotice({ type: "error", message: textLimitBlock.message, textLimit: true });
      return;
    }
    const attempt = exportSession.current.begin();
    exportArtifact.current.clear();
    setHasExportArtifact(false);
    setExportResourceFailure(false);
    setIsExporting(true);
    setExportNotice(null);
    setExportProgressText("Preparing · Keep this tab open");
    let failureStage = "Preparing";

    const keyColor = exportKeyColor(settings);
    const captionsOnly = settings.kind === "transparent"
      ? { backdrop: "transparent" as const, withSound: settings.withSound === true }
      : keyColor ? { backdrop: "key" as const, color: keyColor, withSound: settings.withSound === true } : undefined;
    try {
      const result = await exportCaptionedMp4({
        videoFile,
        captions,
        style,
        resolution: settings.resolution,
        quality: settings.quality,
        effects: renderEffectsOf(fullDocument),
        captionsOnly,
        signal: attempt.signal,
        onProgress: (p) => {
          if (!attempt.isCurrent()) return;
          failureStage = p.stage;
          setExportProgressText(`${p.stage}${p.stage === "Encoding" ? ` ${p.percent}%` : ""} · Keep this tab open`);
        },
      });
      if (!attempt.isCurrent()) return;
      exportArtifact.current.retain(result, projectTitle || "captioned", attempt.signal, {
        extension: exportExtension(settings),
        suffix: settings.kind === "transparent" ? "-transparent" : captionsOnly ? `-${settings.kind}screen` : "",
      });
      setHasExportArtifact(true);
      exportArtifact.current.requestDownload(attempt.signal);

      const speedInfo = `${result.elapsedSec}s (${result.speedMultiplier}x real-time)`;
      if (captionsOnly) {
        setExportNotice({
          type: "success",
          message: `Export finished in ${speedInfo}! Download requested. Captions only${settings.kind === "transparent" ? ", on a transparent background" : ` on ${settings.kind === "custom" ? "your key colour" : `a ${settings.kind} screen`}`}${result.audioTrackFound ? ", with the original sound." : ", without sound."}`,
        });
      } else if (result.audioTrackFound && result.audioConverted) {
        setExportNotice({
          type: "success",
          message: `Export finished in ${speedInfo}! Download requested. Audio converted to AAC.`,
        });
      } else if (result.audioTrackFound && result.audioCodec !== "aac") {
        setExportNotice({
          type: "warning",
          message: `Export finished in ${speedInfo}! Download requested. This browser can't convert the audio to AAC, so it was kept as ${String(result.audioCodec).toUpperCase()} and some apps may not play it.`,
        });
      } else if (result.audioTrackFound) {
        setExportNotice({
          type: "success",
          message: `Export finished in ${speedInfo}! Download requested. Audio: ${result.audioPacketsCopied} packets copied untouched.`,
        });
      } else {
        setExportNotice({
          type: "success",
          message: `Export finished in ${speedInfo}! Download requested. (Source file has no audio track)`,
        });
      }
    } catch (error) {
      if (!attempt.isCurrent()) return;
      const safe = safeExportError(error, attempt.signal);
      if (safe.code !== "CANCELLED") reportClient("export", { code: safe.code, stage: failureStage, cause_class: safe.cause_class, resolution: settings.resolution, quality: settings.quality, verifyMs: safe.verifyMs });
      setExportResourceFailure(safe.code === "OUT_OF_MEMORY" || safe.code === "EMPTY_OUTPUT" || safe.code === "UNSUPPORTED_ENCODER");
      setExportNotice({ type: safe.code === "CANCELLED" ? "warning" : "error", message: safe.message });
    } finally {
      if (attempt.isCurrent()) {
        setIsExporting(false);
        setExportProgressText("");
        attempt.finish();
      }
    }
  };

  const handleExport = () => {
    if (exportWaitsForTiming) {
      setExportNotice({ type: "warning", message: "Waiting for word timing" });
      return;
    }
    openExport();
  };

  const openExport = () => {
    retryAfterLegacyConfirmationRef.current = false;
    const textLimitBlock = getCaptionExportBlock(captionDocument.cues);
    if (textLimitBlock.blocked) {
      setExportNotice({
        type: "error",
        message: textLimitBlock.message,
        textLimit: true,
      });
      return;
    }
    if (legacyWarningCharacters.length > 0) {
      setLegacyExportConfirmOpen(true);
      return;
    }
    setExportOptionsOpen(true);
  };

  const handleCancelExport = () => {
    exportSession.current.cancel();
    setIsExporting(false);
    setExportProgressText("");
    setExportNotice({ type: "warning", message: "Export canceled." });
  };

  // Read through a ref: the resume effect must not restart when duration changes.
  const projectDurationRef = useRef<number | null>(null);
  useEffect(() => {
    projectDurationRef.current = loadedProject ? logicalDurationMs : null;
  }, [loadedProject, logicalDurationMs]);
  const commitCompletedTranscription = useCallback((
    result: Extract<TranscriptionResult, { status: "completed" }>,
  ) => {
      const cues = fromTranscriptionResult(result.captions);
      // A project reopened without its video has only a placeholder duration.
      if (projectDurationRef.current !== null) {
        dispatchCaption({
          type: "setVideoDuration",
          durationMs: Math.max(projectDurationRef.current, captionExtent(cues)),
        });
      }
      dispatchCaption({ type: "loadTranscription", cues });
      setTranscriptionState("done");
      setRetryJob(null);
      setExportWithoutTiming(false);
      alignmentSource.current = result.captions;
      startAlignmentPolling(result.jobId);
  }, [startAlignmentPolling, dispatchCaption]);

  const applyTranscriptionResult = useCallback((result: TranscriptionResult) => {
    if (result.status === "cancelled") {
      setTranscriptionState("cancelled"); setRetryJob(null); return;
    }
    if (result.status === "completed") {
      if (countManualTimingCaptions(captionDocumentRef.current.cues) > 0) {
        setPendingTranscriptionResult(result);
        return;
      }
      commitCompletedTranscription(result);
      return;
    }
    setTranscriptionState("failed");
    setTranscriptionErrorMessage(getTranscriptionFailureMessage("errorCode" in result ? result.errorCode : undefined));
    setRetryJob(result.retryAvailable ? result.jobId : null);
  }, [commitCompletedTranscription]);

  useEffect(() => {
    if (!projectId) return;
    const resumeKey = `${projectId}:${transcriptionLookupAttempt}`;
    if (transcriptionResumeProjectRef.current === resumeKey) return;
    transcriptionResumeProjectRef.current = resumeKey;
    setTranscriptionLookup("checking");
    setTranscriptionState("idle");
    setRetryJob(null);
    const controller = new AbortController();
    transcriptionLookupAbort.current = controller;
    void resumeLatestTranscription(projectId, {
      signal: controller.signal,
      onJob: (jobId) => { if (transcriptionLookupAbort.current === controller) activeTranscriptionJob.current = jobId; },
      onProgress: (progress, attempt) => {
        if (transcriptionLookupAbort.current !== controller || controller.signal.aborted) return;
        setTranscriptionLookup("idle");
        setTranscriptionState(progress);
        if (attempt) setProviderAttempt(attempt);
      },
    }).then((result) => {
      if (transcriptionLookupAbort.current !== controller) return;
      if (controller.signal.aborted) {
        setTranscriptionLookup("idle");
        return;
      }
      setTranscriptionLookup("idle");
      if (!result) {
        setTranscriptionState("idle");
        return;
      }
      if (result.status === "completed" && (loadedProject?.kind !== "empty" || !persistence.coordinator?.canResume() || resumedResultApplied.current || sourceBindingGeneration.current>0)) {
        alignmentSource.current = result.captions;
        startAlignmentPolling(result.jobId);
        if (loadedProject?.kind && !offeredTranscriptions.current.has(result.jobId)) {
          offeredTranscriptions.current.add(result.jobId);
          setAvailableTranscription(result);
        }
        setTranscriptionState("done");
        return;
      }
      if (result.status === "completed") {
        resumedResultApplied.current = true;
        setResumedOldJobProject(projectId);
      }
      applyTranscriptionResult(result);
    }).catch(() => {
      if (transcriptionLookupAbort.current !== controller) return;
      if (controller.signal.aborted) {
        setTranscriptionLookup("idle");
        return;
      }
      setTranscriptionLookup("failed");
      setTranscriptionState("idle");
      setRetryJob(null);
    });
    return () => {
      controller.abort();
      if (transcriptionLookupAbort.current === controller) transcriptionLookupAbort.current = null;
      if (transcriptionResumeProjectRef.current === resumeKey) transcriptionResumeProjectRef.current = null;
      setTranscriptionLookup("idle");
    };
  }, [applyTranscriptionResult, projectId, loadedProject?.kind, persistence.coordinator, startAlignmentPolling, transcriptionLookupAttempt]);

  const cancelTranscriptionLookup = () => {
    const controller = transcriptionLookupAbort.current;
    transcriptionLookupAbort.current = null;
    controller?.abort();
    setTranscriptionLookup("idle");
  };

  const handleTranscribe = async () => {
    if (!videoFile || !sourceFingerprint || !projectId) {
      setTranscriptionState("failed");
      setTranscriptionErrorMessage("Open a saved project before starting transcription.");
      setRetryJob(null);
      return;
    }
    setRetryJob(null);
    setTranscriptionErrorMessage(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
    setResumedOldJobProject(null);
    cancelTranscriptionLookup();
    const controller = new AbortController();
    transcriptionAbort.current = controller;
    activeTranscriptionJob.current = null;
    try {
      const generation=sourceBindingGeneration.current;
      const result = await transcribeVideo({
        video: videoFile,
        projectId,
        onProgress: (progress) => { if (transcriptionAbort.current === controller && !controller.signal.aborted) setTranscriptionState(progress); },
      }, transcriptionDependencies(controller));
      if (transcriptionAbort.current !== controller) return;
      if(result.status==="completed" && generation!==sourceBindingGeneration.current){setAvailableTranscription(result);return;}
      applyTranscriptionResult(result);
    } catch (error) {
      if (transcriptionAbort.current !== controller) return;
      if (controller.signal.aborted) { setTranscriptionState("cancelled"); return; }
      setTranscriptionState("failed");
      setTranscriptionErrorMessage(getTranscriptionErrorMessage(error));
      setRetryJob(null);
    }
  };

  const handleTranscriptionRetry = async () => {
    if (!retryJob) return;
    setTranscriptionState("transcribing");
    setTranscriptionErrorMessage(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
    setResumedOldJobProject(null);
    cancelTranscriptionLookup();
    const controller = new AbortController();
    transcriptionAbort.current = controller;
    try {
      activeTranscriptionJob.current = retryJob;
      const result = await retryTranscription(retryJob, transcriptionDependencies(controller));
      if (transcriptionAbort.current !== controller || controller.signal.aborted) return;
      if(result.status==="completed" && sourceBindingGeneration.current>0){setAvailableTranscription(result);return;}
      applyTranscriptionResult(result);
    } catch (error) {
      if (transcriptionAbort.current !== controller || controller.signal.aborted) return;
      setTranscriptionState("failed");
      setTranscriptionErrorMessage(getTranscriptionErrorMessage(error));
      setRetryJob(null);
    }
  };

  const stageState: React.ComponentProps<typeof import("./VideoStage").VideoStage>["stageState"] =
    fontStatus === "loading" || legacyFontStatus === "loading"
      ? "fonts-loading"
      : fontStatus === "error"
        ? "fonts-error"
        : mediaState;

  return {
    activeTab,
    activeTranscriptionJob,
    alignmentDismissed,
    alignmentInProgress,
    alignmentState,
    applyTimingCommand,
    applyTranscriptionResult,
    availableTranscription,
    cancelTranscriptionLookup,
    captionDocument,
    fullDocument,
    captionState,
    commitCompletedTranscription,
    currentTime,
    deleteCaption,
    dismissAlignmentNotice,
    dispatchCaption,
    duration,
    editablePosition,
    exportArtifact,
    exportNotice,
    exportOptionsOpen,
    exportProgressText,
    exportResourceFailure,
    exportWaitsForTiming,
    exportWithoutTiming,
    fontStatus,
    handleCancelExport,
    handleChooseFile,
    handleExport,
    handleFileSelect,
    handlePlayPause,
    handleRegroup,
    handleRemoveSource,
    handleSeek,
    handleTranscribe,
    handleTranscriptionRetry,
    hasExportArtifact,
    importedFonts,
    isExporting,
    isInspectorOpen,
    isNarrow,
    isPickingRangeEnd,
    isPlaying,
    legacyExportConfirmOpen,
    legacyFontStatus,
    legacyTypingEnabled,
    singlishEnabled,
    setSinglishEnabled,
    legacyWarningCharacters,
    logicalDurationMs,
    longCaptionPreviewCue,
    longCaptionPreviewCueId,
    longCaptionProposal,
    mediaReady,
    mediaState,
    mediaStateDetail,
    openExport,
    pendingCaptionFocus,
    pendingOldJob,
    pendingTranscriptionResult,
    performExport,
    persistence,
    playbackRate,
    positionScope,
    previewCaptions,
    layerStack: layerStack.map((layer) => layer.id === BASE_LAYER_ID ? { ...layer, cues: fullDocument.cues } : layer),
    dispatchOnLayer: (layerId: string, command: CaptionCommand) => dispatchRaw({ type: "onLayer", layerId, command }),
    activeLayerId,
    setChosenLayerId,
    projectTitle,
    providerAttempt,
    rangeIds,
    rangePreview,
    reconnect,
    copySelectedCaptions,
    pasteCopiedCaptions,
    copiedCount,
    reducedMotionPreview,
    referencesImportedFonts,
    removeAllOpen,
    resumedOldJob,
    retryAfterLegacyConfirmationRef,
    retryJob,
    router,
    savedSourceIdentity,
    seekAdjacentCue,
    selectCueAndSeek,
    setActiveTab,
    setAvailableTranscription,
    setCurrentTime,
    setDuration,
    setExportNotice,
    setExportOptionsOpen,
    setExportWithoutTiming,
    setFontSectionOpened,
    setHasExportArtifact,
    setIsInspectorOpen,
    setIsPickingRangeEnd,
    setIsPlaying,
    setLegacyExportConfirmOpen,
    setLegacyTypingEnabled,
    setLongCaptionPreviewCueId,
    setMediaState,
    setMobileSrtExpanded,
    setPendingOldJob,
    setPendingTranscriptionResult,
    setPlaybackRate,
    setPositionScope,
    setProjectTitle,
    setRangeSelection,
    setReducedMotionPreview,
    setRemoveAllOpen,
    setResumedOldJobProject,
    setRetryJob,
    setSourceHeaderTarget,
    setTranscriptionErrorMessage,
    setTranscriptionLookupAttempt,
    setTranscriptionState,
    showSafeZone,
    silenceRegions,
    sourceBindingGeneration,
    sourceHeaderTarget,
    sourceProbe,
    sourceSummary,
    srtExpanded,
    stageState,
    style,
    timingOutliers,
    transcriptionAbort,
    transcriptionBusy,
    transcriptionErrorMessage,
    transcriptionLookup,
    transcriptionState,
    updateRangePreview,
    updateWordPreview,
    videoFile,
    videoRef,
    waveformPeaks,
    filmstrip,
    waveformProgress,
    waveformState,
  };
}
