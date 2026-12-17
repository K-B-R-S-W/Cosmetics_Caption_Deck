"use client";

import type { TranscriptionCaption } from "@/lib/captions/document";
import React, {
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
import { SourceReconnect } from "./SourceReconnect";
import { SourceVideoMenu } from "./SourceVideoMenu";
import { createPortal } from "react-dom";
import { captionExtent, sourceOutliers, type SourceCandidate } from "@/lib/media/sourceReconnect";
import type { SourceIdentity } from "@/lib/media/sourceIdentity";
import { TopBar } from "@/components/editor/TopBar";
import { SkipLink } from "@/components/ui/SkipLink";
import { useProjectPersistence } from "@/components/editor/useProjectPersistence";
import { ProjectSaveStatus } from "@/components/editor/ProjectSaveStatus";
import { ProjectConflictPanel } from "@/components/editor/ProjectConflictPanel";
import { ReplaceTranscriptionNotice } from "@/components/editor/ReplaceTranscriptionNotice";
import type { EditableProject } from "@/lib/projects/projectSaveCoordinator";
import { parseSourceMetadata } from "@/lib/projects/projectDocument";
import { VideoStage } from "@/components/editor/VideoStage";
import { Transport } from "@/components/editor/Transport";
import { Timeline } from "@/components/editor/Timeline";
import { RangeTimingPanel, type RangeTimingPreview } from "@/components/editor/RangeTimingPanel";
import { SrtImportControl } from "@/components/editor/SrtImportControl";
import { LegacyCaptionInput } from "@/components/editor/LegacyCaptionInput";
import { LegacyInputModeControl } from "@/components/editor/LegacyInputModeControl";
import {
  captionTextLimitWarning,
  findCaptionTextLimitFlags,
  getCaptionExportBlock,
  proposeLongCaptionSplit,
} from "@/lib/captions/textLimits";
import { StyleInspector } from "@/components/editor/StyleInspector";
import {
  PositionInspector,
  type PositionScope,
} from "@/components/editor/PositionInspector";
import {
  DisplayInspector,
} from "@/components/editor/DisplayInspector";
import { TransitionInspector } from "@/components/editor/TransitionInspector";
import { LegacyExportConfirmation } from "@/components/editor/LegacyExportConfirmation";
import { ExportOptionsDialog } from "@/components/editor/ExportOptionsDialog";
import { RetranscriptionConfirmation } from "@/components/editor/RetranscriptionConfirmation";
import { InspectorPanel } from "@/components/ui/InspectorPanel";
import { Tabs } from "@/components/ui/Tabs";
import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import type { RenderStyle } from "@/lib/renderer/canvasRenderer";
import { exportCaptionedMp4 } from "@/lib/export/mediabunnyExporter";
import { ExportSession } from "@/lib/export/exportSession";
import { ExportArtifact } from "@/lib/export/exportArtifact";
import { ExportRecovery } from "./ExportRecovery";
import { safeExportError } from "@/lib/export/exportErrors";
import { reportClient } from "@/lib/monitoring/client";
import type { ExportSettings } from "@/lib/export/exportOptions";
import { useImportedFonts } from "@/lib/userFonts/useImportedFonts";
import { isImportedFontId } from "@/lib/userFonts/types";
import { ensureFontsLoaded, ensureRenderingFontsLoaded } from "@/lib/fonts/fontLoader";
import {
  prepareLegacyRenderRuns,
  warningCharacters,
} from "@/lib/legacyFonts/rendering";
import {
  GENERIC_TRANSCRIPTION_ERROR_MESSAGE,
  getTranscriptionErrorMessage,
  getTranscriptionFailureMessage,
  cancelTranscription,
  resumeLatestTranscription,
  retryTranscription,
  transcribeVideo,
  type TranscriptionResult,
} from "@/lib/transcription/client";
import type { EditorMediaState } from "@/components/editor/EditorStateMessage";
import { AlignmentBanner } from "@/components/editor/AlignmentBanner";
import { AlignmentStatus } from "@/components/editor/AlignmentStatus";
import { useAlignmentProgress } from "@/components/editor/useAlignmentProgress";
import { useReadyTitle } from "@/components/editor/useReadyTitle";
import type { AlignedWordResult } from "@/lib/aligner/status";
import { isSupportedEditorDuration } from "@/lib/editor/editorShellState";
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
  contiguousRangeIds,
  createAddCueCommand,
  createAutoSplitLongCueCommand,
  createCaptionEditorState,
  createDuplicateCueCommand,
  createProjectDocument,
  createSplitCueCommand,
  countManualTimingCaptions,
  fromTranscriptionResult,
  getHistoryShortcut,
  isTimingOnlyCommand,
  resolveCaptionStyle,
  resolveCaptionPosition,
  resolveWordTiming,
  toRenderCaptions,
  type CaptionCommand,
  type CaptionCommandNotice,
  type RegroupMode,
  type TimedWord,
} from "@/lib/captions";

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

export function EditorClient({
  fontImportEnabled = false,
  projectId,
  loadedProject,
  accountId,
  userEmail = "editor@cosmetics.lk",
}: {
  fontImportEnabled?: boolean;
  projectId?: string;
  loadedProject?: EditableProject;
  accountId?: string;
  userEmail?: string;
}) {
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
  const [legacyTypingEnabled, setLegacyTypingEnabled] = useState(false);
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
  const [captionState, dispatchCaption] = useReducer(
    captionEditorReducer,
    loadedProject?.document ?? (projectId ? createProjectDocument() : INITIAL_CAPTION_DOCUMENT),
    createCaptionEditorState,
  );
  const captionDocument = captionState.present;
  const [fontSectionOpened,setFontSectionOpened]=useState(false);
  const referencesImportedFonts=[captionDocument.globalStyle,...captionDocument.cues.map(cue=>resolveCaptionStyle(captionDocument,cue))].some(style=>isImportedFontId(style.fontFamily)||isImportedFontId(style.sinhalaFontFamily));
  const importedFonts=useImportedFonts(referencesImportedFonts||fontSectionOpened,fontImportEnabled);

  const persistence = useProjectPersistence(loadedProject, accountId, { document: captionDocument, title: projectTitle, sourceMetadata: sourceSummary, sourceFingerprint:savedSourceIdentity });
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
      row.querySelector<HTMLInputElement>("input")?.focus();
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
    () => toRenderCaptions(captionDocument, { forceUnicodeRendering }),
    [captionDocument, forceUnicodeRendering],
  );
  const previewCaptions = useMemo(
    () => {
      const rangeDocument = rangePreview && rangePreview.plan.errors.length === 0
        ? { ...captionDocument, cues: [...rangePreview.plan.cues] }
        : captionDocument;
      const previewDocument = wordPreview
        ? {
          ...rangeDocument,
          cues: rangeDocument.cues.map((cue) => cue.id === wordPreview.cueId
            ? { ...cue, words: [...wordPreview.words] }
            : cue),
        }
        : rangeDocument;
      return toRenderCaptions(previewDocument, { forceUnicodeRendering });
    },
    [captionDocument, rangePreview, wordPreview, forceUnicodeRendering],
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
  }, [loadedProject]);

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
  useEffect(()=>{if(loadedProject)dispatchCaption({type:"setVideoDuration",durationMs:logicalDurationMs});},[loadedProject,logicalDurationMs]);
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
  }, [captionDocument.cues, captionDocument.selectedCueId, handleSeek, isPickingRangeEnd, rangeSelection, updateRangePreview]);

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
  }, [captionState, handleSeek]);

  const handleRegroup = useCallback((mode: RegroupMode) => {
    const command = { type: "regroupCues", mode } as const;
    const nextState = captionEditorReducer(captionState, command);
    dispatchCaption(command);
    return nextState.notice?.message ?? null;
  }, [captionState]);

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
  }, [captionDocument.selectedCueId]);

  // Keyboard shortcuts: playback plus document history outside native fields.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      const historyShortcut = getHistoryShortcut({
        key: e.key,
        ctrlKey: e.ctrlKey,
        metaKey: e.metaKey,
        shiftKey: e.shiftKey,
        targetTagName: target?.tagName,
        targetIsContentEditable: target?.isContentEditable,
      });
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
      if (e.key === "Escape" && rangeIds.length > 0) {
        e.preventDefault();
        setRangeSelection(null);
        updateRangePreview(null);
        setIsPickingRangeEnd(false);
        return;
      }
      if (
        e.code === "Space" &&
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
  }, [captionDocument.selectedCueId, deleteCaption, deletionBlocked, handlePlayPause, rangeIds.length, updateRangePreview]);

  const exportSession = useRef(new ExportSession());
  const exportArtifact = useRef(new ExportArtifact());
  const retryAfterLegacyConfirmation = useRef(false);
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

    try {
      const result = await exportCaptionedMp4({
        videoFile,
        captions,
        style,
        resolution: settings.resolution,
        quality: settings.quality,
        signal: attempt.signal,
        onProgress: (p) => {
          if (!attempt.isCurrent()) return;
          failureStage = p.stage;
          setExportProgressText(`${p.stage}${p.stage === "Encoding" ? ` ${p.percent}%` : ""} · Keep this tab open`);
        },
      });
      if (!attempt.isCurrent()) return;
      exportArtifact.current.retain(result, projectTitle || "captioned", attempt.signal);
      setHasExportArtifact(true);
      exportArtifact.current.requestDownload(attempt.signal);

      const speedInfo = `${result.elapsedSec}s (${result.speedMultiplier}x real-time)`;
      if (result.audioTrackFound && result.audioConverted) {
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
    retryAfterLegacyConfirmation.current = false;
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
  }, [startAlignmentPolling]);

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

  const stageState =
    fontStatus === "loading" || legacyFontStatus === "loading"
      ? "fonts-loading"
      : fontStatus === "error"
        ? "fonts-error"
        : mediaState;

  return (
    <div className="cd-editor-root" data-font-status={fontStatus} data-transcription-lookup={transcriptionLookup}
      onPointerDownCapture={event => persistence.coordinator?.beginPointer(event.pointerId)}
      onPointerUp={event => persistence.coordinator?.endPointer(event.pointerId)}
      onPointerCancel={event => persistence.coordinator?.endPointer(event.pointerId)}
      onLostPointerCapture={event => persistence.coordinator?.endPointer(event.pointerId)}>
      <SkipLink />
      <TopBar
        sourceStatusRef={setSourceHeaderTarget}
        hasCaptions={captionState.present.cues.length > 0}
        unsavedProjectChanges={loadedProject ? persistence.state.unsaved : undefined}
        saveStatus={loadedProject ? <ProjectSaveStatus state={persistence.state} retry={() => persistence.coordinator?.retry()} /> : undefined}
        flushAndWait={persistence.coordinator?.flushAndWait}
        haltForSignOut={loadedProject ? ()=>{reconnect.signOutStart();persistence.haltForSignOut();} : undefined}
        onSignOutSuccess={loadedProject?reconnect.signOutSuccess:undefined}
        resumeAfterFailedSignOut={loadedProject ? async()=>{await reconnect.signOutFailed();if(reconnect.coordinator.getSnapshot().phase!=="session-ended")persistence.resumeAfterFailedSignOut?.();} : undefined}
        titleError={loadedProject && persistence.state.status === "invalid-title" ? "Enter a title of 1 to 120 characters" : undefined}
        projectTitle={projectTitle}
        onTitleChange={setProjectTitle}
        canUndo={captionState.past.length > 0}
        canRedo={captionState.future.length > 0}
        onUndo={() => dispatchCaption({ type: "undo" })}
        onRedo={() => dispatchCaption({ type: "redo" })}
        onExport={handleExport}
        onCancelExport={handleCancelExport}
        isExporting={isExporting}
        canExport={
          mediaReady && timingOutliers.length === 0 &&
          fontStatus === "loaded"
          && legacyFontStatus !== "loading"
          && !exportWaitsForTiming
        }
        exportBlockedReason={exportWaitsForTiming ? "Waiting for word timing" : undefined}
        exportProgressText={exportProgressText}
        userEmail={userEmail}
      />

      {!loadedProject && mediaReady && sourceHeaderTarget && createPortal(<SourceVideoMenu change={()=>{void handleChooseFile().then(handled=>{if(!handled)document.querySelector<HTMLInputElement>("input.cd-hidden-file-input")?.click();});}} remove={handleRemoveSource}/>,sourceHeaderTarget)}
      {loadedProject && persistence.state.status !== "unavailable" && <SourceReconnect headerTarget={sourceHeaderTarget} onRemove={handleRemoveSource} coordinator={reconnect.coordinator} state={reconnect.state} saved={sourceSummary} savedIdentity={savedSourceIdentity} cues={captionDocument.cues} attached={mediaReady} unsaved={persistence.state.unsaved} outliers={mediaReady?timingOutliers:[]} jump={id=>{dispatchCaption({type:"selectCue",cueId:id});setActiveTab("captions");setIsInspectorOpen(true);requestAnimationFrame(()=>{const index=captionDocument.cues.findIndex(cue=>cue.id===id);document.querySelector<HTMLTextAreaElement>(`[aria-label="Caption ${index+1} text"]`)?.focus();});}} />}
      {loadedProject && persistence.state.status === "conflict" && <ProjectConflictPanel document={captionDocument} title={projectTitle} reload={persistence.reloadLatest} />}
      {loadedProject && persistence.state.status === "unavailable" && <ProjectConflictPanel document={captionDocument} title={projectTitle} reload={persistence.reloadLatest} unavailable={persistence.unavailableReason} backToProjects={() => persistence.leaveUnavailable(() => router.push("/projects"))} />}
      {availableTranscription && <ReplaceTranscriptionNotice
        replace={() => {if(availableTranscription.status==="completed")setPendingOldJob(availableTranscription);}}
        dismiss={() => setAvailableTranscription(null)} />}

      {exportNotice && (!exportNotice.textLimit || getCaptionExportBlock(captionDocument.cues).blocked) && (
        <div
          className={`cd-export-notice cd-export-${exportNotice.type}`}
          role={exportNotice.type === "error" ? "alert" : "status"}
          aria-live="polite"
        >
          <span className="cd-notice-text">{exportNotice.message}</span>
          <button
            type="button"
            className="cd-notice-dismiss"
            onClick={() => setExportNotice(null)}
            aria-label="Dismiss notice"
          >
            ✕
          </button>
        </div>
      )}

      <ExportRecovery
        hasArtifact={hasExportArtifact}
        resourceFailure={exportResourceFailure}
        busy={isExporting}
        canRetry={mediaReady && !exportWaitsForTiming}
        onDownload={() => {
          try {
            if (exportArtifact.current.requestDownload()) setExportNotice({ type: "success", message: "Download requested again." });
          } catch (error) {
            setExportNotice({ type: "error", message: safeExportError(error).message });
          }
        }}
        onDiscard={() => {
          exportArtifact.current.clear(); setHasExportArtifact(false);
          setExportNotice({ type: "warning", message: "Export download discarded. Export again to create another download." });
        }}
        onRetry={() => {
          if (legacyWarningCharacters.length > 0) {
            retryAfterLegacyConfirmation.current = true;
            setLegacyExportConfirmOpen(true);
          } else void performExport({ resolution: "720p", quality: "medium" });
        }}
      />

      {legacyWarningCharacters.length > 0 && (
        <div className="cd-export-notice cd-export-warning" role="status" aria-live="polite">
          <span className="cd-notice-text">
            Legacy-font fallback: {legacyWarningCharacters.join(" ")} will use Unicode Noto Sans Sinhala.
          </span>
        </div>
      )}

      <div className="cd-editor-body">
        <main className="cd-editor-stage-area" id="main-content" tabIndex={-1}>
          {alignmentInProgress && (
            <AlignmentBanner
              state={alignmentState}
              exportUnlocked={exportWithoutTiming}
              onExportWithoutTiming={
                mediaReady && timingOutliers.length === 0 && fontStatus === "loaded" && !isExporting
                  ? () => {
                      setExportWithoutTiming(true);
                      setExportNotice(null);
                      openExport();
                    }
                  : undefined
              }
            />
          )}
          <video
            ref={videoRef}
            playsInline
            preload="auto"
            className="cd-editor-video-source"
            onLoadedMetadata={() => {
              const nextDuration = sourceProbe?.duration ?? videoRef.current?.duration ?? 0;
              if (videoRef.current) applyPlaybackRate(videoRef.current, playbackRate);
              if (!isSupportedEditorDuration(nextDuration)) {
                setDuration(0);
                dispatchCaption({ type: "setVideoDuration", durationMs: null });
                setMediaState("video-unsupported");
                return;
              }
              setDuration(nextDuration);
              dispatchCaption({type:"setVideoDuration",durationMs:loadedProject?Math.max(captionExtent(captionDocument.cues),Math.round(nextDuration*1000)):Math.round(nextDuration*1000)});
              setMediaState("ready");
            }}
            onError={() => {
              setDuration(0);
              dispatchCaption({ type: "setVideoDuration", durationMs: null });
              setIsPlaying(false);
              setMediaState((state) =>
                state === "video-unsupported" ? state : "video-error",
              );
            }}
            onTimeUpdate={() => {
              setCurrentTime(videoRef.current?.currentTime || 0);
            }}
            onEnded={() => {
              setIsPlaying(false);
            }}
          />
          <VideoStage
            sourceUnavailable={Boolean(loadedProject)&&!mediaReady}
            videoFile={videoFile}
            videoRef={videoRef}
            captions={previewCaptions}
            captionStyle={style}
            captionPosition={editablePosition}
            positionScope={positionScope}
            selectedCueId={captionDocument.selectedCueId}
            onPositionCommit={(position) => dispatchCaption({
              ...(positionScope === "selected" && captionDocument.selectedCueId
                ? {
                  type: "setCuePosition" as const,
                  cueId: captionDocument.selectedCueId,
                  position,
                }
                : { type: "setPosition" as const, position }),
            })}
            showSafeZone={showSafeZone}
            onFileSelect={handleFileSelect}
            onChooseFile={handleChooseFile}
            stageState={stageState}
            stageDetail={mediaStateDetail}
            reducedMotionPreview={reducedMotionPreview}
          />

          <Transport
            trailingControl={
            <label className="cd-safezone-toggle">
              <input
                type="checkbox"
                checked={showSafeZone}
                onChange={(event) => dispatchCaption({
                  type: "setSafeZone",
                  safeZone: event.target.checked,
                })}
              />
              <span>Safe Zone</span>
            </label>
            }
            isPlaying={isPlaying}
            onPlayPause={handlePlayPause}
            currentTime={currentTime}
            duration={duration}
            onSeek={handleSeek}
            onPrevCue={() => seekAdjacentCue(-1)}
            onNextCue={() => seekAdjacentCue(1)}
            playbackRate={playbackRate}
            onPlaybackRateChange={setPlaybackRate}
          />

          {referencesImportedFonts&&importedFonts.notice&&<p role="status">{importedFonts.notice}</p>}
          <Timeline
            cues={captionDocument.cues}
            previewCues={rangePreview?.plan.errors.length === 0 ? rangePreview.plan.cues : null}
            rangeIds={rangeIds}
            isPickingRangeEnd={isPickingRangeEnd}
            durationMs={logicalDurationMs}
            mediaAvailable={loadedProject?mediaReady:Boolean(videoFile)}
            currentTimeMs={Math.round(currentTime * 1_000)}
            zoom={captionDocument.timelineZoom}
            selectedCueId={captionDocument.selectedCueId}
            onSeek={(timeMs) => handleSeek(timeMs / 1_000)}
            onSelectCue={selectCueAndSeek}
            onRangeToEnd={() => {
              const anchorId = captionDocument.selectedCueId;
              const focusId = captionDocument.cues.at(-1)?.id;
              if (!anchorId || !focusId) return;
              setRangeSelection({
                anchorId,
                focusId,
                sourceIds: contiguousRangeIds(captionDocument.cues, anchorId, focusId),
              });
              updateRangePreview(null);
              setIsPickingRangeEnd(false);
            }}
            onStartRangeBetween={() => {
              const anchorId = captionDocument.selectedCueId;
              if (!anchorId) return;
              setRangeSelection({ anchorId, focusId: anchorId, sourceIds: [anchorId] });
              updateRangePreview(null);
              setIsPickingRangeEnd(true);
            }}
            onClearRange={() => {
              setRangeSelection(null);
              updateRangePreview(null);
              setIsPickingRangeEnd(false);
            }}
            onZoomChange={(timelineZoom) => dispatchCaption({
              type: "setTimelineZoom",
              timelineZoom,
            })}
            onAdd={() => dispatchCaption(createAddCueCommand(
              Math.round(currentTime * 1_000),
            ))}
            onDelete={() => deleteCaption()}
            onMoveCue={(cueId, deltaMs) => applyTimingCommand({
              type: "moveCue",
              cueId,
              deltaMs,
            })}
            onResizeCue={(cueId, edge, timeMs) => applyTimingCommand({
              type: "resizeCue",
              cueId,
              edge,
              timeMs,
            })}
            onNudgeCue={(cueId, deltaMs) => applyTimingCommand({
              type: "nudgeCue",
              cueId,
              deltaMs,
            })}
            onSetCueTiming={(cueId, startMs, endMs) => applyTimingCommand({
              type: "setCueTiming",
              cueId,
              startMs,
              endMs,
            })?.message ?? null}
            onResetCueTiming={(cueId) => applyTimingCommand({
              type: "resetCueTiming",
              cueId,
            })?.message ?? null}
            onSplitCue={(cueId) => applyTimingCommand(
              createSplitCueCommand(cueId, Math.round(currentTime * 1_000)),
            )}
            onMergeCue={(cueId) => applyTimingCommand({
              type: "mergeWithNext",
              cueId,
            })}
            onDuplicateCue={(cueId) => applyTimingCommand(
              createDuplicateCueCommand(cueId),
            )}
            wordTiming={resolveWordTiming(captionDocument, captionDocument.cues.find(
              (cue) => cue.id === captionDocument.selectedCueId,
            ))}
            onPreviewWordTiming={updateWordPreview}
            onSetWordTiming={(cueId, wordId, edit, interactionId) =>
              applyTimingCommand({
                type: "setWordTiming",
                cueId,
                wordId,
                edit,
                interactionId,
              })?.message ?? null}
            onResetCueWordTimes={(cueId) => applyTimingCommand({
              type: "resetCueWordTimes",
              cueId,
            })}
            waveformStatus={waveformState}
            waveformProgress={waveformProgress}
            waveformPeaks={waveformPeaks}
            silenceRegions={silenceRegions}
          />
          {rangeIds.length > 0 && (
            <RangeTimingPanel
              key={`${rangeIds.join(":")}:${captionDocument.cues.map((cue) => cue.id).join(":")}`}
              cues={captionDocument.cues}
              rangeIds={rangeIds}
              videoDurationMs={logicalDurationMs || Math.max(...captionDocument.cues.map((cue) => cue.endMs), 0)}
              onPreview={updateRangePreview}
              onApply={(command) => {
                applyTimingCommand(command);
                updateRangePreview(null);
              }}
              onCancel={() => {
                setRangeSelection(null);
                updateRangePreview(null);
                setIsPickingRangeEnd(false);
              }}
              onReset={() => {
                applyTimingCommand({ type: "resetCuesTiming", cueIds: rangeIds });
                updateRangePreview(null);
              }}
              notice={captionState.notice?.code === "RANGE_TIMING_APPLIED" ||
                captionState.notice?.code === "RANGE_TIMING_RESET"
                ? captionState.notice.message
                : null}
            />
          )}
        </main>

        {/* Non-modal Inspector Sidebar */}
        <div className="cd-editor-sidebar">
          <Tabs
            items={[
              { id: "captions", label: "Captions" },
              { id: "styles", label: "Styles" },
              { id: "display", label: "Display" },
              { id: "transitions", label: "Transitions" },
              { id: "position", label: "Position" },
            ]}
            activeId={activeTab}
            onChange={(id) => {
              setActiveTab(id);
              setIsInspectorOpen(true);
            }}
          >
            {({ activeItem, panelId, labelledBy }) => (
              <InspectorPanel
                id={panelId}
                ariaLabelledBy={labelledBy}
                isOpen={isInspectorOpen}
                onClose={() => setIsInspectorOpen(false)}
                title={activeItem.label}
                closeOnSmallScreensOnly
              >
                {activeTab === "captions" && (
                  <div className="cd-panel-section">
                    <div className="cd-caption-action-card">
                      <LegacyInputModeControl
                        enabled={legacyTypingEnabled}
                        onChange={setLegacyTypingEnabled}
                      />
                      <div className="cd-caption-primary-actions">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={
                          !videoFile ||
                          mediaState !== "ready" ||
                          transcriptionBusy
                        }
                        onClick={handleTranscribe}
                      >
                        {transcriptionState === "uploading"
                          ? "Uploading audio…"
                          : transcriptionState === "transcribing"
                            ? "Transcribing…"
                            : "Transcribe Video"}
                      </Button>
                      {transcriptionBusy && (
                        <Button size="sm" variant="secondary" onClick={async () => {
                          try {
                            const jobId = activeTranscriptionJob.current;
                            if (jobId) {
                              const status = await cancelTranscription(jobId);
                              if (status !== "cancelled") return;
                            }
                            transcriptionAbort.current?.abort();
                            cancelTranscriptionLookup();
                            setTranscriptionState("cancelled"); setRetryJob(null);
                          } catch { setTranscriptionErrorMessage("Unable to cancel transcription. Please try again."); }
                        }}>Cancel transcription</Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          const command = createAddCueCommand(
                            Math.round(currentTime * 1_000),
                          );
                          if (command.type === "addCue") {
                            pendingCaptionFocus.current = command.cueId;
                          }
                          dispatchCaption(command);
                        }}
                      >
                        + Add Caption
                      </Button>
                      </div>
                      <div className="cd-caption-destructive-row">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={captionDocument.cues.length === 0}
                          onClick={() => setRemoveAllOpen(true)}
                        >
                          Remove All Captions
                        </Button>
                      </div>
                    </div>
                    <section className="cd-srt-import-card" aria-labelledby="srt-import-heading">
                      {isNarrow ? (
                        <h3 id="srt-import-heading">
                          <button
                            type="button"
                            className="cd-srt-import-toggle"
                            data-space-activates
                            aria-expanded={srtExpanded}
                            aria-controls="srt-import-content"
                            onClick={() => setMobileSrtExpanded((expanded) => !expanded)}
                          >
                            <span>Import SRT</span>
                            <span className="cd-srt-import-chevron" aria-hidden="true" />
                          </button>
                        </h3>
                      ) : (
                        <h3 id="srt-import-heading">Import SRT</h3>
                      )}
                      <div
                        id="srt-import-content"
                        className="cd-srt-import-content"
                        hidden={isNarrow && !srtExpanded}
                      >
                        <SrtImportControl
                          durationMs={logicalDurationMs}
                          documentOnly={Boolean(loadedProject)}
                          existingCueCount={captionDocument.cues.length}
                          disabled={!loadedProject && !mediaReady}
                          onConfirm={(cues) => {if(loadedProject)dispatchCaption({type:"setVideoDuration",durationMs:Math.max(logicalDurationMs,captionExtent(cues))});dispatchCaption({type:"importSrt",cues});}}
                        />
                      </div>
                    </section>
                    {loadedProject && transcriptionLookup === "failed" && transcriptionState === "idle" && (
                      <div className="cd-panel-desc" role="status">
                        {"Couldn't check transcription status."}{" "}
                        <button
                          type="button"
                          className="cd-notice-dismiss"
                          onClick={() => setTranscriptionLookupAttempt((attempt) => attempt + 1)}
                        >
                          Try again
                        </button>
                      </div>
                    )}
                    {loadedProject && Boolean(availableTranscription || pendingOldJob || resumedOldJob) && <p className="cd-source-audio-notice">from previously submitted audio; source not verified</p>}
                    {transcriptionState !== "idle" && (
                      <div
                        className="cd-panel-desc"
                        role={transcriptionState === "failed" ? "alert" : "status"}
                        aria-live="polite"
                      >
                        {transcriptionState === "uploading" &&
                          "Preparing and uploading audio…"}
                        {transcriptionState === "transcribing" &&
                          "Transcribing. You can keep this page open while CaptionDeck checks progress."}
                        {transcriptionState === "waiting" && "Waiting for a transcription slot. Your job will start automatically."}
                        {transcriptionState === "retrying" && `Transcription is taking another attempt (${providerAttempt}). Please keep this page open.`}
                        {transcriptionState === "cancelled" && "Transcription cancelled. You can start a new job."}
                        {transcriptionState === "done" &&
                          "Transcription complete. This is a draft, so please review and correct the captions before exporting."}
                        {transcriptionState === "failed" &&
                          transcriptionErrorMessage}
                        {transcriptionState === "failed" && retryJob && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={sourceBindingGeneration.current>0}
                            title={sourceBindingGeneration.current>0?"This job uses previously submitted audio, not the replacement video.":undefined}
                            onClick={handleTranscriptionRetry}
                          >
                            Try again
                          </Button>
                        )}
                      </div>
                    )}
                    {!alignmentDismissed && (
                      <AlignmentStatus
                        state={alignmentState}
                        onDismiss={dismissAlignmentNotice}
                      />
                    )}
                    {captionState.notice && (
                      <div className="cd-panel-desc" role="alert">
                        {captionState.notice.message}
                      </div>
                    )}
                    <div className="cd-caption-rows">
                      {captionDocument.cues.map((cue, i) => {
                        const textLimitFlag = findCaptionTextLimitFlags([cue])[0];
                        return (
                        <div
                          key={cue.id}
                          data-cue-id={cue.id}
                          className={`cd-caption-item${
                            captionDocument.selectedCueId === cue.id
                              ? " cd-caption-item-selected"
                              : ""
                          }${rangeIds.includes(cue.id) ? " cd-caption-item-range" : ""}`}
                          data-selected={captionDocument.selectedCueId === cue.id}
                          onClick={(event) => selectCueAndSeek(cue.id, event.shiftKey)}
                        >
                          <div className="cd-caption-timing">
                            <span>
                              {(cue.startMs / 1_000).toFixed(2)}s →{" "}
                              {(cue.endMs / 1_000).toFixed(2)}s
                            </span>
                            <button
                              className="cd-del-btn"
                              aria-label={`Delete caption ${i + 1}`}
                              onClick={() => deleteCaption(cue.id)}
                            >
                              ✕
                            </button>
                          </div>
                          <LegacyCaptionInput
                            onTypingChange={persistence.coordinator?.setComposing}
                            ariaLabel={`Caption ${i + 1} text`}
                            value={cue.text}
                            legacyMode={legacyTypingEnabled}
                            onFocus={() => selectCueAndSeek(cue.id)}
                            onCommit={(text) => dispatchCaption({
                              type: "updateCueText",
                              cueId: cue.id,
                              text,
                              at: Date.now(),
                            })}
                          />
                          {textLimitFlag && (
                            <div className="cd-caption-limit-warning" role="alert">
                              <p>{captionTextLimitWarning(textLimitFlag)}</p>
                              <Button
                                size="sm"
                                variant="secondary"
                                onClick={() => setLongCaptionPreviewCueId(cue.id)}
                              >
                                Auto-split long caption
                              </Button>
                            </div>
                          )}
                        </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {activeTab === "styles" && (
                  <StyleInspector
                    document={captionDocument}
                    dispatch={dispatchCaption}
                    styleConfigurationOutcome={captionState.styleConfigurationOutcome}
                    importedFonts={importedFonts}
                    onFontsOpen={()=>setFontSectionOpened(true)}
                    legacyFontStatus={legacyFontStatus}
                    legacyWarningCharacters={legacyWarningCharacters}
                  />
                )}

                {activeTab === "position" && (
                  <PositionInspector
                    document={captionDocument}
                    scope={positionScope}
                    onScopeChange={setPositionScope}
                    dispatch={dispatchCaption}
                  />
                )}

                {activeTab === "display" && (
                  <DisplayInspector
                    document={captionDocument}
                    dispatch={dispatchCaption}
                    wordGrouping={captionDocument.wordGrouping}
                    onWordGroupingChange={handleRegroup}
                  />
                )}

                {activeTab === "transitions" && (
                  <TransitionInspector
                    document={captionDocument}
                    dispatch={dispatchCaption}
                    reducedMotionPreview={reducedMotionPreview}
                    onReducedMotionPreviewChange={setReducedMotionPreview}
                  />
                )}
              </InspectorPanel>
            )}
          </Tabs>
        </div>
      </div>
      <ModalDialog
        isOpen={Boolean(longCaptionPreviewCueId)}
        onClose={() => setLongCaptionPreviewCueId(null)}
        title="Auto-split long caption"
      >
        {longCaptionProposal?.ok ? (
          <>
            <p>Review the proposed pieces and timing before applying.</p>
            <ol className="cd-long-caption-preview">
              {longCaptionProposal.pieces.map((piece) => (
                <li key={`${piece.wordStartIndex}-${piece.wordEndIndex}`}>
                  <span>{(piece.startMs / 1_000).toFixed(3)}s–{(piece.endMs / 1_000).toFixed(3)}s</span>
                  <p>{piece.text}</p>
                </li>
              ))}
            </ol>
            <div className="cd-dialog-actions">
              <Button variant="secondary" onClick={() => setLongCaptionPreviewCueId(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  if (!longCaptionPreviewCue || !longCaptionProposal.ok) return;
                  dispatchCaption(createAutoSplitLongCueCommand(
                    longCaptionPreviewCue.id,
                    longCaptionProposal.pieces.length,
                  ));
                  setLongCaptionPreviewCueId(null);
                }}
              >
                Apply split
              </Button>
            </div>
          </>
        ) : (
          <>
            <p role="alert">
              {longCaptionProposal?.message ?? "This caption is no longer available."}
            </p>
            <div className="cd-dialog-actions">
              <Button variant="secondary" onClick={() => setLongCaptionPreviewCueId(null)}>
                Close
              </Button>
            </div>
          </>
        )}
      </ModalDialog>
      <ModalDialog
        isOpen={removeAllOpen}
        onClose={() => setRemoveAllOpen(false)}
        title="Remove all captions?"
      >
        <p>This removes every caption as one undoable edit.</p>
        <div className="cd-dialog-actions">
          <Button variant="secondary" onClick={() => setRemoveAllOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              dispatchCaption({ type: "removeAllCues" });
              setRemoveAllOpen(false);
            }}
          >
            Remove All
          </Button>
        </div>
      </ModalDialog>
      <ModalDialog isOpen={pendingOldJob!==null} onClose={()=>setPendingOldJob(null)} title="Use previously submitted audio?">
        <p>This result is from previously submitted audio; source not verified. It replaces captions, not the local video. All timing will be retained and checked against the video.</p>
        <div className="cd-dialog-actions"><Button onClick={()=>{if(!pendingOldJob)return;const cues=fromTranscriptionResult(pendingOldJob.captions);dispatchCaption({type:"setVideoDuration",durationMs:Math.max(logicalDurationMs,captionExtent(cues))});applyTranscriptionResult(pendingOldJob);setResumedOldJobProject(projectId ?? null);setPendingOldJob(null);}}>Apply previously submitted audio</Button><Button variant="ghost" onClick={()=>setPendingOldJob(null)}>Cancel</Button></div>
      </ModalDialog>
      <RetranscriptionConfirmation
        isOpen={pendingTranscriptionResult !== null}
        manualCaptionCount={countManualTimingCaptions(captionDocument.cues)}
        onCancel={() => {
          setPendingTranscriptionResult(null);
          setTranscriptionState("done");
          setResumedOldJobProject((current) => current === projectId ? null : current);
        }}
        onReplace={() => {
          if (!pendingTranscriptionResult) return;
          commitCompletedTranscription(pendingTranscriptionResult);
          setPendingTranscriptionResult(null);
        }}
      />
      <LegacyExportConfirmation
        isOpen={legacyExportConfirmOpen}
        characters={legacyWarningCharacters}
        fontName="the selected legacy font"
        onCancel={() => { retryAfterLegacyConfirmation.current = false; setLegacyExportConfirmOpen(false); }}
        onConfirm={() => {
          setLegacyExportConfirmOpen(false);
          if (exportWaitsForTiming) {
            retryAfterLegacyConfirmation.current = false;
            setExportNotice({ type: "warning", message: "Waiting for word timing" });
            return;
          }
          if (retryAfterLegacyConfirmation.current) {
            retryAfterLegacyConfirmation.current = false;
            void performExport({ resolution: "720p", quality: "medium" });
          } else setExportOptionsOpen(true);
        }}
      />
      {exportOptionsOpen && (
        <ExportOptionsDialog
          isOpen
          sourceWidth={sourceProbe?.width ?? 0}
          sourceHeight={sourceProbe?.height ?? 0}
          durationSeconds={sourceProbe?.duration ?? duration}
          onClose={() => setExportOptionsOpen(false)}
          onExport={(settings) => {
            setExportOptionsOpen(false);
            void performExport(settings);
          }}
        />
      )}
    </div>
  );
}
