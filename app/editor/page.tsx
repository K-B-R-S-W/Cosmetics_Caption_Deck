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

export default function EditorPage() {
  const [projectTitle, setProjectTitle] = useState("Untitled Caption Project");
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  // Inspector panel state (non-modal, persistent tab bar)
  const [activeTab, setActiveTab] = useState<string>("captions");
  const [isInspectorOpen, setIsInspectorOpen] = useState(true);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<{ type: "success" | "warning"; message: string } | null>(null);

  const [fontStatus, setFontStatus] = useState<"loading" | "loaded" | "error">("loading");

  useEffect(() => {
    if (typeof window !== "undefined") {
      (window as unknown as Window & { ensureFontsLoaded: typeof ensureFontsLoaded }).ensureFontsLoaded = ensureFontsLoaded;
    }
    ensureFontsLoaded()
      .then((faces) => {
        setFontStatus("loaded");
        if (typeof window !== "undefined") {
          (window as unknown as Window & {
            __CAPTIONDECK_FONTS__: unknown;
          }).__CAPTIONDECK_FONTS__ = {
            status: "loaded",
            faces,
          };
        }
      })
      .catch((err) => {
        setFontStatus("error");
        if (typeof window !== "undefined") {
          (window as unknown as Window & {
            __CAPTIONDECK_FONTS__: unknown;
          }).__CAPTIONDECK_FONTS__ = {
            status: "error",
            error: err instanceof Error ? err.message : String(err),
          };
        }
      });
  }, []);

  // Default prototype captions and styles
  const [captions, setCaptions] = useState<RenderCaption[]>([
    { s: 0.0, e: 2.5, t: "Welcome to Cosmetics.lk" },
    { s: 2.6, e: 5.2, t: "අද අපි බලමු හොඳම skincare products" },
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

  const handleFileSelect = useCallback((file: File) => {
    setVideoFile(file);
    setProjectTitle(file.name.replace(/\.[^.]+$/, ""));
    const v = videoRef.current;
    if (v) {
      v.src = URL.createObjectURL(file);
      v.currentTime = 0;
      setIsPlaying(false);
    }
  }, []);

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
          (document.activeElement as HTMLElement)?.tagName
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
          setExportProgressText(
            `${p.percent}% · ${p.speedMultiplier || 1}x`
          );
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
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      setExportNotice({
        type: "warning",
        message: message.includes("canceled") ? "Export canceled." : `Export error: ${message}`,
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

  return (
    <div className="cd-editor-root" data-font-status={fontStatus}>
      <TopBar
        projectTitle={projectTitle}
        onTitleChange={setProjectTitle}
        onExport={handleExport}
        onCancelExport={handleCancelExport}
        isExporting={isExporting}
        canExport={Boolean(videoFile)}
        exportProgressText={exportProgressText}
      />

      {exportNotice && (
        <div
          className={`cd-export-notice cd-export-${exportNotice.type}`}
          role="status"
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
              setDuration(videoRef.current?.duration || 0);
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
            style={style}
            onStyleChange={setStyle}
            showSafeZone={showSafeZone}
            onFileSelect={handleFileSelect}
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
              <label className="cd-safezone-toggle">
                <input
                  type="checkbox"
                  checked={showSafeZone}
                  onChange={(e) => setShowSafeZone(e.target.checked)}
                />
                <span>Safe Zone</span>
              </label>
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
          />

          <InspectorPanel
            isOpen={isInspectorOpen}
            onClose={() => setIsInspectorOpen(false)}
            title={activeTab.charAt(0).toUpperCase() + activeTab.slice(1)}
          >
            {activeTab === "captions" && (
              <div className="cd-panel-section">
                <div className="cd-panel-row">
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
                <div className="cd-caption-rows">
                  {captions.map((c, i) => (
                    <div key={i} className="cd-caption-item">
                      <div className="cd-caption-timing">
                        <span>{c.s.toFixed(2)}s → {c.e.toFixed(2)}s</span>
                        <button
                          className="cd-del-btn"
                          aria-label={`Delete caption ${i + 1}`}
                          onClick={() => {
                            setCaptions(captions.filter((_, idx) => idx !== i));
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
                              idx === i ? { ...cap, t: val } : cap
                            )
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
                  <label className="cd-control-label">Box Pill Background</label>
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
                  Drag the caption vertically on the video preview, or use safe zone boundaries.
                </p>
                <div className="cd-control-group">
                  <label className="cd-control-label">
                    Vertical Position: {Math.round((style.yPosition ?? 0.72) * 100)}%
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
        </div>
      </div>

      <style jsx>{`
        .cd-editor-root {
          display: flex;
          flex-direction: column;
          height: 100vh;
          overflow: hidden;
          background-color: var(--canvas);
        }
        .cd-editor-body {
          flex: 1;
          display: flex;
          overflow: hidden;
        }
        .cd-editor-stage-area {
          flex: 1;
          display: flex;
          flex-direction: column;
          overflow: hidden;
          background-color: var(--stage-black);
        }
        .cd-editor-video-source {
          display: none;
        }
        .cd-editor-sidebar {
          width: 380px;
          flex-shrink: 0;
          display: flex;
          flex-direction: column;
          background-color: var(--surface-1);
          border-left: 1px solid var(--border);
          height: 100%;
          overflow: hidden;
        }
        .cd-timeline-shell {
          background-color: var(--surface-1);
          border-top: 1px solid var(--border);
          padding: var(--sp-2) var(--sp-4);
          max-height: 140px;
          display: flex;
          flex-direction: column;
          gap: var(--sp-2);
        }
        .cd-export-notice {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding: var(--sp-2) var(--sp-4);
          font-size: var(--fs-caption);
          border-bottom: 1px solid var(--border);
        }
        .cd-export-success {
          background-color: var(--success-wash);
          color: var(--success);
        }
        .cd-export-warning {
          background-color: var(--warning-wash);
          color: var(--warning);
        }
        .cd-notice-dismiss {
          background: transparent;
          border: none;
          color: inherit;
          cursor: pointer;
          padding: var(--sp-1);
          font-size: var(--fs-body);
        }
        .cd-timeline-toolbar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: var(--fs-caption);
          color: var(--text-tertiary);
        }
        .cd-safezone-toggle {
          display: inline-flex;
          align-items: center;
          gap: var(--sp-1);
          cursor: pointer;
        }
        .cd-timeline-track-placeholder {
          display: flex;
          gap: var(--sp-2);
          overflow-x: auto;
          padding: var(--sp-2) 0;
          scrollbar-width: thin;
        }
        .cd-cue-chip {
          display: inline-flex;
          align-items: center;
          gap: var(--sp-1);
          background-color: var(--surface-2);
          border: 1px solid var(--border);
          border-radius: var(--r-sm);
          padding: var(--sp-1) var(--sp-2);
          white-space: nowrap;
          font-size: var(--fs-caption);
          min-height: 28px;
        }
        .cd-cue-num {
          color: var(--accent-text);
          font-weight: 600;
        }
        .cd-cue-text {
          color: var(--text-primary);
          max-width: 140px;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .cd-panel-section {
          display: flex;
          flex-direction: column;
          gap: var(--sp-4);
        }
        .cd-panel-row {
          display: flex;
          justify-content: flex-end;
        }
        .cd-caption-rows {
          display: flex;
          flex-direction: column;
          gap: var(--sp-2);
        }
        .cd-caption-item {
          background-color: var(--surface-2);
          border: 1px solid var(--border);
          border-radius: var(--r-sm);
          padding: var(--sp-2);
          display: flex;
          flex-direction: column;
          gap: var(--sp-1);
        }
        .cd-caption-timing {
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: var(--fs-caption);
          font-variant-numeric: tabular-nums;
          color: var(--text-tertiary);
        }
        .cd-del-btn {
          background: transparent;
          border: none;
          color: var(--text-tertiary);
          cursor: pointer;
          padding: 2px;
        }
        .cd-del-btn:hover {
          color: var(--danger);
        }
        .cd-caption-input {
          background-color: var(--input);
          color: var(--text-primary);
          border: 1px solid var(--border-soft);
          border-radius: var(--r-sm);
          padding: var(--sp-1) var(--sp-2);
          font-family: var(--font-sinhala);
          font-size: var(--fs-body);
          outline: none;
        }
        .cd-caption-input:focus {
          border-color: var(--accent);
        }
        .cd-control-group {
          display: flex;
          flex-direction: column;
          gap: var(--sp-1);
        }
        .cd-control-label {
          font-size: var(--fs-caption);
          color: var(--text-secondary);
          font-weight: 500;
        }
        .cd-control-select {
          background-color: var(--input);
          color: var(--text-primary);
          border: 1px solid var(--border);
          border-radius: var(--r-sm);
          padding: var(--sp-2);
          font-size: var(--fs-body);
        }
        .cd-checkbox-label {
          display: flex;
          align-items: center;
          gap: var(--sp-2);
          font-size: var(--fs-body);
          color: var(--text-primary);
          cursor: pointer;
        }
        .cd-panel-desc {
          font-size: var(--fs-caption);
          color: var(--text-tertiary);
          line-height: 1.5;
          margin: 0;
        }
        .cd-panel-range {
          width: 100%;
          cursor: pointer;
        }
      `}</style>
    </div>
  );
}
