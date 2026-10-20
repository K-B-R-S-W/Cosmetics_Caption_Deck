"use client";

import React, {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  useReducer,
} from "react";
import { TopBar } from "@/components/editor/TopBar";
import { VideoStage } from "@/components/editor/VideoStage";
import { Transport } from "@/components/editor/Transport";
import { Timeline } from "@/components/editor/Timeline";
import { SrtImportControl } from "@/components/editor/SrtImportControl";
import { WordGroupingControl } from "@/components/editor/WordGroupingControl";
import { InspectorPanel } from "@/components/ui/InspectorPanel";
import { Tabs } from "@/components/ui/Tabs";
import { Button } from "@/components/ui/Button";
import { ModalDialog } from "@/components/ui/ModalDialog";
import type { RenderStyle } from "@/lib/renderer/canvasRenderer";
import { exportCaptionedMp4 } from "@/lib/export/mediabunnyExporter";
import { ensureFontsLoaded } from "@/lib/fonts/fontLoader";
import {
  GENERIC_TRANSCRIPTION_ERROR_MESSAGE,
  getTranscriptionErrorMessage,
  resumeLatestTranscription,
  retryTranscription,
  transcribeVideo,
  type TranscriptionResult,
} from "@/lib/transcription/client";
import type { EditorMediaState } from "@/components/editor/EditorStateMessage";
import { isSupportedEditorDuration } from "@/lib/editor/editorShellState";
import {
  probeSource,
  type SourceProbeMetadata,
} from "@/lib/media/sourceProbe";
import {
  createSourceFingerprint,
  type SourceFingerprintV1,
} from "@/lib/media/sourceFingerprint";
import { loadWaveformPeaks } from "@/lib/media/waveformClient";
import {
  detectSilenceRegions,
  type WaveformPeaks,
} from "@/lib/media/waveform";
import {
  clearSourceHandle,
  chooseSourceFile,
  recoverSourceFile,
  saveSourceHandle,
  type SourceFileHandle,
} from "@/lib/media/sourceHandleStore";
import {
  captionEditorReducer,
  createAddCueCommand,
  createCaptionEditorState,
  createDuplicateCueCommand,
  createProjectDocument,
  createSplitCueCommand,
  fromTranscriptionResult,
  getHistoryShortcut,
  toRenderCaptions,
  type CaptionCommand,
  type RegroupMode,
} from "@/lib/captions";

type TranscriptionUiState = "idle" | "uploading" | "transcribing" | "done" | "failed";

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

function sameGlobalStyle(left: RenderStyle, right: RenderStyle): boolean {
  return left.lay === right.lay &&
    left.fs === right.fs &&
    left.fc === right.fc &&
    left.sc === right.sc &&
    left.sw === right.sw &&
    left.bold === right.bold &&
    left.bar === right.bar &&
    left.pill === right.pill;
}

export function EditorClient({ projectId }: { projectId?: string }) {
  const [projectTitle, setProjectTitle] = useState("Untitled Caption Project");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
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
  const [isExporting, setIsExporting] = useState(false);
  const [removeAllOpen, setRemoveAllOpen] = useState(false);
  const [exportNotice, setExportNotice] = useState<{
    type: "success" | "warning" | "error";
    message: string;
  } | null>(null);
  const [transcriptionState, setTranscriptionState] =
    useState<TranscriptionUiState>("idle");
  const [retryJob, setRetryJob] = useState<string | null>(null);
  const [transcriptionErrorMessage, setTranscriptionErrorMessage] =
    useState(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
  const [wordGrouping, setWordGrouping] = useState<RegroupMode | null>(null);

  const [fontStatus, setFontStatus] = useState<"loading" | "loaded" | "error">(
    "loading",
  );
  const [captionState, dispatchCaption] = useReducer(
    captionEditorReducer,
    projectId ? createProjectDocument() : INITIAL_CAPTION_DOCUMENT,
    createCaptionEditorState,
  );
  const captionDocument = captionState.present;
  const captions = useMemo(
    () => toRenderCaptions(captionDocument),
    [captionDocument],
  );
  const style = useMemo<RenderStyle>(() => ({
    ...captionDocument.globalStyle,
    yPosition: captionDocument.position.y,
  }), [captionDocument.globalStyle, captionDocument.position.y]);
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

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoUrlRef = useRef<string | null>(null);
  const sourceSelectionRef = useRef(0);
  const recoveryAttemptedForProjectRef = useRef<string | null>(null);
  const transcriptionResumeProjectRef = useRef<string | null>(null);
  const captionCountRef = useRef(captionDocument.cues.length);

  useEffect(() => {
    captionCountRef.current = captionDocument.cues.length;
  }, [captionDocument.cues.length]);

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

  const handleFileSelect = useCallback(async (
    file: File,
    handle?: SourceFileHandle,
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
    if (projectId && handle) {
      void saveSourceHandle(projectId, handle).catch(() => {});
    }
    setProjectTitle(file.name.replace(/\.[^.]+$/, ""));
    const v = videoRef.current;
    if (v) {
      if (videoUrlRef.current) URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = URL.createObjectURL(file);
      v.src = videoUrlRef.current;
      v.currentTime = 0;
      v.load();
    }
  }, [projectId]);

  const handleChooseFile = useCallback(async () => {
    const result = await chooseSourceFile();
    if (result.status === "unsupported") return false;
    if (result.status === "selected") {
      await handleFileSelect(result.file, result.handle);
    }
    return true;
  }, [handleFileSelect]);

  useEffect(() => {
    if (
      !projectId ||
      recoveryAttemptedForProjectRef.current === projectId
    ) return;
    recoveryAttemptedForProjectRef.current = projectId;
    let cancelled = false;

    void recoverSourceFile(projectId).then((result) => {
      if (!cancelled && result.status === "recovered") {
        void handleFileSelect(result.file, result.handle);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [handleFileSelect, projectId]);

  const handleRemoveSource = useCallback(() => {
    sourceSelectionRef.current += 1;
    if (videoUrlRef.current) {
      URL.revokeObjectURL(videoUrlRef.current);
      videoUrlRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      video.removeAttribute("src");
      video.load();
    }
    setVideoFile(null);
    setSourceProbe(null);
    setSourceFingerprint(null);
    setWaveformState("idle");
    setWaveformProgress(0);
    setWaveformPeaks(null);
    setMediaState("empty");
    setMediaStateDetail(undefined);
    setDuration(0);
    dispatchCaption({ type: "setVideoDuration", durationMs: null });
    setCurrentTime(0);
    setIsPlaying(false);
    if (projectId) {
      void clearSourceHandle(projectId).catch(() => {});
    }
  }, [projectId]);

  const handlePlayPause = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setIsPlaying(true);
    } else {
      v.pause();
      setIsPlaying(false);
    }
  }, []);

  const handleSeek = useCallback((time: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = time;
    setCurrentTime(time);
  }, []);

  const selectCueAndSeek = useCallback((cueId: string) => {
    const cue = captionDocument.cues.find((item) => item.id === cueId);
    if (!cue) return;
    dispatchCaption({ type: "selectCue", cueId });
    handleSeek(cue.startMs / 1_000);
  }, [captionDocument.cues, handleSeek]);

  const applyTimingCommand = useCallback((command: CaptionCommand) => {
    const nextState = captionEditorReducer(captionState, command);
    dispatchCaption(command);
    if (nextState.present === captionState.present) return;
    const selected = nextState.present.selectedCueId
      ? nextState.present.cues.find(
        (cue) => cue.id === nextState.present.selectedCueId,
      )
      : null;
    if (selected) handleSeek(selected.startMs / 1_000);
  }, [captionState, handleSeek]);

  const handleRegroup = useCallback((mode: RegroupMode) => {
    const command = { type: "regroupCues", mode } as const;
    const nextState = captionEditorReducer(captionState, command);
    dispatchCaption(command);
    if (nextState.present !== captionState.present) setWordGrouping(mode);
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
      if (
        e.code === "Space" &&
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
  }, [handlePlayPause]);

  const exportAbortRef = useRef<AbortController | null>(null);
  const [exportProgressText, setExportProgressText] = useState("");

  const handleExport = async () => {
    if (!videoFile) return;
    const controller = new AbortController();
    exportAbortRef.current = controller;
    setIsExporting(true);
    setExportNotice(null);
    setExportProgressText("Preparing…");

    try {
      const result = await exportCaptionedMp4({
        videoFile,
        captions,
        style,
        quality: "high",
        signal: controller.signal,
        onProgress: (p) => {
          setExportProgressText(`${p.percent}% · ${p.speedMultiplier || 1}x`);
        },
      });
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${projectTitle || "captioned"}.mp4`;
      a.click();
      URL.revokeObjectURL(url);

      const speedInfo = `${result.elapsedSec}s (${result.speedMultiplier}x real-time)`;
      if (result.audioWarning) {
        setExportNotice({
          type: "warning",
          message: `Export finished in ${speedInfo} with audio warning: ${result.audioWarning}. (${result.audioPacketsCopied} audio packets copied).`,
        });
      } else if (result.audioTrackFound) {
        setExportNotice({
          type: "success",
          message: `Export finished in ${speedInfo}! Audio: ${result.audioPacketsCopied} packets copied untouched.`,
        });
      } else {
        setExportNotice({
          type: "success",
          message: `Export finished in ${speedInfo}! (Source file has no audio track)`,
        });
      }
    } catch {
      setExportNotice({
        type: controller.signal.aborted ? "warning" : "error",
        message: controller.signal.aborted
          ? "Export canceled."
          : "Export could not be completed. Your project is unchanged. Check the source video and try again.",
      });
    } finally {
      setIsExporting(false);
      setExportProgressText("");
      exportAbortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    exportAbortRef.current?.abort();
  };

  const applyTranscriptionResult = useCallback((result: TranscriptionResult) => {
    if (result.status === "completed") {
      dispatchCaption({
        type: "loadTranscription",
        cues: fromTranscriptionResult(result.captions),
      });
      setTranscriptionState("done");
      setRetryJob(null);
      return;
    }
    setTranscriptionState("failed");
    setTranscriptionErrorMessage(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
    setRetryJob(result.retryAvailable ? result.jobId : null);
  }, []);

  useEffect(() => {
    if (!projectId || transcriptionResumeProjectRef.current === projectId) return;
    transcriptionResumeProjectRef.current = projectId;
    setTranscriptionState("transcribing");
    void resumeLatestTranscription(projectId).then((result) => {
      if (!result) {
        setTranscriptionState("idle");
        return;
      }
      if (result.status === "completed" && captionCountRef.current > 0) {
        setTranscriptionState("done");
        return;
      }
      applyTranscriptionResult(result);
    }).catch(() => {
      setTranscriptionState("failed");
      setTranscriptionErrorMessage(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
      setRetryJob(null);
    });
  }, [applyTranscriptionResult, projectId]);

  const handleTranscribe = async () => {
    if (!videoFile || !sourceFingerprint || !projectId) {
      setTranscriptionState("failed");
      setTranscriptionErrorMessage("Open a saved project before starting transcription.");
      setRetryJob(null);
      return;
    }
    setRetryJob(null);
    setTranscriptionErrorMessage(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
    try {
      const result = await transcribeVideo({
        video: videoFile,
        projectId,
        onProgress: setTranscriptionState,
      });
      applyTranscriptionResult(result);
    } catch (error) {
      setTranscriptionState("failed");
      setTranscriptionErrorMessage(getTranscriptionErrorMessage(error));
      setRetryJob(null);
    }
  };

  const handleTranscriptionRetry = async () => {
    if (!retryJob) return;
    setTranscriptionState("transcribing");
    setTranscriptionErrorMessage(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
    try {
      applyTranscriptionResult(await retryTranscription(retryJob));
    } catch (error) {
      setTranscriptionState("failed");
      setTranscriptionErrorMessage(getTranscriptionErrorMessage(error));
      setRetryJob(null);
    }
  };

  const stageState =
    fontStatus === "loading"
      ? "fonts-loading"
      : fontStatus === "error"
        ? "fonts-error"
        : mediaState;

  return (
    <div className="cd-editor-root" data-font-status={fontStatus}>
      <TopBar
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
          Boolean(videoFile) &&
          mediaState === "ready" &&
          fontStatus === "loaded"
        }
        exportProgressText={exportProgressText}
      />

      {exportNotice && (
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

      <div className="cd-editor-body">
        <main className="cd-editor-stage-area">
          <video
            ref={videoRef}
            playsInline
            className="cd-editor-video-source"
            onLoadedMetadata={() => {
              const nextDuration = sourceProbe?.duration ?? videoRef.current?.duration ?? 0;
              if (!isSupportedEditorDuration(nextDuration)) {
                setDuration(0);
                dispatchCaption({ type: "setVideoDuration", durationMs: null });
                setMediaState("video-unsupported");
                return;
              }
              setDuration(nextDuration);
              dispatchCaption({
                type: "setVideoDuration",
                durationMs: Math.round(nextDuration * 1_000),
              });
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
            videoFile={videoFile}
            videoRef={videoRef}
            captions={captions}
            captionStyle={style}
            onStyleChange={(nextStyle) => {
              const { yPosition, ...globalStyle } = nextStyle;
              if (!sameGlobalStyle(style, nextStyle)) {
                dispatchCaption({
                  type: "setStyle",
                  style: { ...captionDocument.globalStyle, ...globalStyle },
                });
              }
              if (
                yPosition !== undefined &&
                yPosition !== captionDocument.position.y
              ) {
                dispatchCaption({
                  type: "setPosition",
                  position: { ...captionDocument.position, y: yPosition },
                });
              }
            }}
            showSafeZone={showSafeZone}
            onFileSelect={handleFileSelect}
            onChooseFile={handleChooseFile}
            stageState={stageState}
            stageDetail={mediaStateDetail}
          />

          <Transport
            isPlaying={isPlaying}
            onPlayPause={handlePlayPause}
            currentTime={currentTime}
            duration={duration}
            onSeek={handleSeek}
            onPrevCue={() => seekAdjacentCue(-1)}
            onNextCue={() => seekAdjacentCue(1)}
          />

          <div className="cd-editor-source-actions">
            {videoFile && (
              <Button size="sm" variant="secondary" onClick={handleRemoveSource}>
                Remove Source
              </Button>
            )}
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
          </div>
          <Timeline
            cues={captionDocument.cues}
            durationMs={Math.round(duration * 1_000)}
            currentTimeMs={Math.round(currentTime * 1_000)}
            zoom={captionDocument.timelineZoom}
            selectedCueId={captionDocument.selectedCueId}
            canUndo={captionState.past.length > 0}
            canRedo={captionState.future.length > 0}
            onSeek={(timeMs) => handleSeek(timeMs / 1_000)}
            onSelectCue={(cueId) => dispatchCaption({ type: "selectCue", cueId })}
            onZoomChange={(timelineZoom) => dispatchCaption({
              type: "setTimelineZoom",
              timelineZoom,
            })}
            onUndo={() => dispatchCaption({ type: "undo" })}
            onRedo={() => dispatchCaption({ type: "redo" })}
            onAdd={() => dispatchCaption(createAddCueCommand(
              Math.round(currentTime * 1_000),
            ))}
            onDelete={() => {
              if (captionDocument.selectedCueId) {
                dispatchCaption({
                  type: "deleteCue",
                  cueId: captionDocument.selectedCueId,
                });
              }
            }}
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
            waveformStatus={waveformState}
            waveformProgress={waveformProgress}
            waveformPeaks={waveformPeaks}
            silenceRegions={silenceRegions}
          />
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
              >
                {activeTab === "captions" && (
                  <div className="cd-panel-section">
                    <div className="cd-panel-row">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={
                          !videoFile ||
                          mediaState !== "ready" ||
                          transcriptionState === "uploading" ||
                          transcriptionState === "transcribing"
                        }
                        onClick={handleTranscribe}
                      >
                        {transcriptionState === "uploading"
                          ? "Uploading audio…"
                          : transcriptionState === "transcribing"
                            ? "Transcribing…"
                            : "Transcribe Video"}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          dispatchCaption(createAddCueCommand(
                            Math.round(currentTime * 1_000),
                          ));
                        }}
                      >
                        + Add Caption
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={captionDocument.cues.length === 0}
                        onClick={() => setRemoveAllOpen(true)}
                      >
                        Remove All Captions
                      </Button>
                      <SrtImportControl
                        durationMs={Math.round(duration * 1_000)}
                        existingCueCount={captionDocument.cues.length}
                        disabled={!videoFile || mediaState !== "ready"}
                        onConfirm={(cues) => dispatchCaption({
                          type: "importSrt",
                          cues,
                        })}
                      />
                    </div>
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
                        {transcriptionState === "done" &&
                          "Transcription complete. Captions are ready to review."}
                        {transcriptionState === "failed" &&
                          transcriptionErrorMessage}
                        {transcriptionState === "failed" && retryJob && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={handleTranscriptionRetry}
                          >
                            Retry Transcription
                          </Button>
                        )}
                      </div>
                    )}
                    {captionState.notice && (
                      <div className="cd-panel-desc" role="alert">
                        {captionState.notice.message}
                      </div>
                    )}
                    <WordGroupingControl
                      value={wordGrouping}
                      disabled={captionDocument.cues.length === 0}
                      onChange={handleRegroup}
                    />
                    <div className="cd-caption-rows">
                      {captionDocument.cues.map((cue, i) => (
                        <div
                          key={cue.id}
                          className={`cd-caption-item${
                            captionDocument.selectedCueId === cue.id
                              ? " cd-caption-item-selected"
                              : ""
                          }`}
                          data-selected={captionDocument.selectedCueId === cue.id}
                          onClick={() => selectCueAndSeek(cue.id)}
                        >
                          <div className="cd-caption-timing">
                            <span>
                              {(cue.startMs / 1_000).toFixed(2)}s →{" "}
                              {(cue.endMs / 1_000).toFixed(2)}s
                            </span>
                            <button
                              className="cd-del-btn"
                              aria-label={`Delete caption ${i + 1}`}
                              onClick={() => dispatchCaption({
                                type: "deleteCue",
                                cueId: cue.id,
                              })}
                            >
                              ✕
                            </button>
                          </div>
                          <input
                            type="text"
                            className="cd-caption-input"
                            value={cue.text}
                            onFocus={() => selectCueAndSeek(cue.id)}
                            onChange={(e) => dispatchCaption({
                              type: "updateCueText",
                              cueId: cue.id,
                              text: e.target.value,
                              at: Date.now(),
                            })}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeTab === "styles" && (
                  <div className="cd-panel-section">
                    <div className="cd-control-group">
                      <label className="cd-control-label">Layout</label>
                      <select
                        className="cd-control-select"
                        value={style.lay}
                        onChange={(e) =>
                          dispatchCaption({
                            type: "setStyle",
                            style: {
                              ...captionDocument.globalStyle,
                              lay: e.target.value as "over" | "bar" | "above",
                            },
                          })
                        }
                      >
                        <option value="over">Overlay on video</option>
                        <option value="bar">Bar below video</option>
                        <option value="above">Bar above video</option>
                      </select>
                    </div>

                    <div className="cd-control-group">
                      <label className="cd-control-label">
                        Box Pill Background
                      </label>
                      <label className="cd-checkbox-label">
                        <input
                          type="checkbox"
                          checked={style.pill}
                          onChange={(e) => dispatchCaption({
                            type: "setStyle",
                            style: {
                              ...captionDocument.globalStyle,
                              pill: e.target.checked,
                            },
                          })}
                        />
                        <span>Enable dark pill background</span>
                      </label>
                    </div>

                    <div className="cd-control-group">
                      <label className="cd-control-label">Bold Weight</label>
                      <label className="cd-checkbox-label">
                        <input
                          type="checkbox"
                          checked={style.bold}
                          onChange={(e) => dispatchCaption({
                            type: "setStyle",
                            style: {
                              ...captionDocument.globalStyle,
                              bold: e.target.checked,
                            },
                          })}
                        />
                        <span>Bold typography</span>
                      </label>
                    </div>
                  </div>
                )}

                {activeTab === "position" && (
                  <div className="cd-panel-section">
                    <p className="cd-panel-desc">
                      Drag the caption vertically on the video preview, or use
                      safe zone boundaries.
                    </p>
                    <div className="cd-control-group">
                      <label className="cd-control-label">
                        Vertical Position:{" "}
                        {Math.round((style.yPosition ?? 0.72) * 100)}%
                      </label>
                      <input
                        type="range"
                        min={8}
                        max={95}
                        value={Math.round((style.yPosition ?? 0.72) * 100)}
                        onChange={(e) => dispatchCaption({
                          type: "setPosition",
                          position: {
                            ...captionDocument.position,
                            y: parseInt(e.target.value, 10) / 100,
                          },
                        })}
                        className="cd-panel-range"
                      />
                    </div>
                  </div>
                )}

                {(activeTab === "display" || activeTab === "transitions") && (
                  <div className="cd-panel-section">
                    <p className="cd-panel-desc">
                      Configured in Phase 3 styles and animation engine.
                    </p>
                  </div>
                )}
              </InspectorPanel>
            )}
          </Tabs>
        </div>
      </div>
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
    </div>
  );
}
