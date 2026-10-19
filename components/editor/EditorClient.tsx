"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { TopBar } from "@/components/editor/TopBar";
import { VideoStage } from "@/components/editor/VideoStage";
import { Transport } from "@/components/editor/Transport";
import { InspectorPanel } from "@/components/ui/InspectorPanel";
import { Tabs } from "@/components/ui/Tabs";
import { Button } from "@/components/ui/Button";
import { RenderCaption, RenderStyle } from "@/lib/renderer/canvasRenderer";
import { exportCaptionedMp4 } from "@/lib/export/mediabunnyExporter";
import { ensureFontsLoaded } from "@/lib/fonts/fontLoader";
import {
  GENERIC_TRANSCRIPTION_ERROR_MESSAGE,
  getTranscriptionErrorMessage,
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
import {
  clearSourceHandle,
  chooseSourceFile,
  recoverSourceFile,
  saveSourceHandle,
  type SourceFileHandle,
} from "@/lib/media/sourceHandleStore";

type TranscriptionUiState = "idle" | "uploading" | "transcribing" | "done" | "failed";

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

  // Inspector panel state (non-modal, persistent tab bar)
  const [activeTab, setActiveTab] = useState<string>("captions");
  const [isInspectorOpen, setIsInspectorOpen] = useState(true);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<{
    type: "success" | "warning" | "error";
    message: string;
  } | null>(null);
  const [transcriptionState, setTranscriptionState] =
    useState<TranscriptionUiState>("idle");
  const [retryJob, setRetryJob] = useState<string | null>(null);
  const [transcriptionErrorMessage, setTranscriptionErrorMessage] =
    useState(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);

  const [fontStatus, setFontStatus] = useState<"loading" | "loaded" | "error">(
    "loading",
  );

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

  // Default prototype captions and styles
  const [captions, setCaptions] = useState<RenderCaption[]>([
    { s: 0.0, e: 2.5, t: "Welcome to Cosmetics.lk" },
    {
      s: 2.6,
      e: 5.2,
      t: "අද අපි බලමු හොඳම skincare products",
    },
  ]);

  const [style, setStyle] = useState<RenderStyle>({
    lay: "over",
    fs: 0.055,
    fc: "#ffffff",
    sc: "#000000",
    sw: 0.18,
    bold: true,
    bar: 0.22,
    pill: false,
    yPosition: 0.72,
  });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const videoUrlRef = useRef<string | null>(null);
  const sourceSelectionRef = useRef(0);
  const recoveryAttemptedForProjectRef = useRef<string | null>(null);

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
    setCurrentTime(0);
    setIsPlaying(false);
    setVideoFile(null);
    setSourceProbe(null);
    setSourceFingerprint(null);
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
    setMediaState("empty");
    setMediaStateDetail(undefined);
    setDuration(0);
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

  const handleSeek = (time: number) => {
    const v = videoRef.current;
    if (!v) return;
    v.currentTime = time;
    setCurrentTime(time);
  };

  // Keyboard shortcut: Spacebar play/pause
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.code === "Space" &&
        !["INPUT", "TEXTAREA", "SELECT"].includes(
          (document.activeElement as HTMLElement)?.tagName,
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
      setCaptions([...result.captions]);
      setTranscriptionState("done");
      setRetryJob(null);
      return;
    }
    setTranscriptionState("failed");
    setTranscriptionErrorMessage(GENERIC_TRANSCRIPTION_ERROR_MESSAGE);
    setRetryJob(result.retryAvailable ? result.jobId : null);
  }, []);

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
                setMediaState("video-unsupported");
                return;
              }
              setDuration(nextDuration);
              setMediaState("ready");
            }}
            onError={() => {
              setDuration(0);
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
            onStyleChange={setStyle}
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
          />

          {/* Timeline Shell (Interactive tracks added in Step 11/12) */}
          <div className="cd-timeline-shell">
            <div className="cd-timeline-toolbar">
              <span className="cd-timeline-meta">
                {captions.length} captions · {duration.toFixed(1)}s
              </span>
              <div className="cd-timeline-toolbar-actions">
                {videoFile && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={handleRemoveSource}
                  >
                    Remove Source
                  </Button>
                )}
                <label className="cd-safezone-toggle">
                  <input
                    type="checkbox"
                    checked={showSafeZone}
                    onChange={(e) => setShowSafeZone(e.target.checked)}
                  />
                  <span>Safe Zone</span>
                </label>
              </div>
            </div>
            <div className="cd-timeline-track-placeholder">
              {captions.map((c, i) => (
                <div key={i} className="cd-cue-chip">
                  <span className="cd-cue-num">#{i + 1}</span>
                  <span className="cd-cue-text">{c.t}</span>
                </div>
              ))}
            </div>
          </div>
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
                          const t = +(currentTime || 0).toFixed(2);
                          setCaptions([
                            ...captions,
                            { s: t, e: +(t + 2).toFixed(2), t: "New caption" },
                          ]);
                        }}
                      >
                        + Add Caption
                      </Button>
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
                    <div className="cd-caption-rows">
                      {captions.map((c, i) => (
                        <div key={i} className="cd-caption-item">
                          <div className="cd-caption-timing">
                            <span>
                              {c.s.toFixed(2)}s → {c.e.toFixed(2)}s
                            </span>
                            <button
                              className="cd-del-btn"
                              aria-label={`Delete caption ${i + 1}`}
                              onClick={() => {
                                setCaptions(
                                  captions.filter((_, idx) => idx !== i),
                                );
                              }}
                            >
                              ✕
                            </button>
                          </div>
                          <input
                            type="text"
                            className="cd-caption-input"
                            value={c.t}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCaptions(
                                captions.map((cap, idx) =>
                                  idx === i ? { ...cap, t: val } : cap,
                                ),
                              );
                            }}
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
                          setStyle({
                            ...style,
                            lay: e.target.value as "over" | "bar" | "above",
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
                          onChange={(e) =>
                            setStyle({ ...style, pill: e.target.checked })
                          }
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
                          onChange={(e) =>
                            setStyle({ ...style, bold: e.target.checked })
                          }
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
                        onChange={(e) =>
                          setStyle({
                            ...style,
                            yPosition: parseInt(e.target.value, 10) / 100,
                          })
                        }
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
    </div>
  );
}
