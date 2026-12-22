"use client";

import type { RenderEffects } from "@/lib/captions/renderEffects";
import React, { useEffect, useRef, useState, useCallback } from "react";
import type { CaptionPosition } from "@/lib/captions/document";
import {
  centeredGuideAxes,
  type CenteredGuideAxes,
} from "@/lib/editor/centerGuides";
import type { PositionScope } from "./PositionInspector";
import {
  paintFrame,
  paintSafeZone,
  RenderCaption,
  RenderStyle,
} from "@/lib/renderer/canvasRenderer";
import {
  EditorStateMessage,
  type EditorShellState,
} from "./EditorStateMessage";
import { SavedVideoLoading } from "./v2/SavedVideoLoading";
import { loadPersonFinder, type PersonFinder } from "@/lib/segmentation/personSegmenter";
import { createSoundPlayer } from "@/lib/sound/effects";
import { needsPersonCutout } from "@/lib/captions/design";

export interface VideoStageProps {
  videoFile: File | null;
  sourceUnavailable?: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  captions: RenderCaption[];
  captionStyle: RenderStyle;
  captionPosition: CaptionPosition;
  positionScope?: PositionScope;
  selectedCueId?: string | null;
  onPositionCommit?: (position: CaptionPosition) => void;
  showSafeZone?: boolean;
  onFileSelect?: (file: File) => void;
  onChooseFile?: () => Promise<boolean>;
  stageState?: EditorShellState | "ready";
  stageDetail?: string;
  /** The project's saved video is coming back (0 to 1); shows a loading card instead of "Choose Video". */
  loadingSavedProgress?: number | null;
  reducedMotionPreview?: boolean;
  effects?: RenderEffects;
}

export function VideoStage({
  videoFile,
  sourceUnavailable = false,
  videoRef,
  captions,
  captionStyle,
  captionPosition,
  positionScope = "global",
  selectedCueId = null,
  onPositionCommit,
  showSafeZone = false,
  onFileSelect,
  onChooseFile,
  stageState = videoFile ? "ready" : "empty",
  stageDetail,
  loadingSavedProgress = null,
  reducedMotionPreview = false,
  effects,
}: VideoStageProps) {
  const canvasContainerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const centerGuidesRef = useRef<HTMLDivElement>(null);
  const [dragPosition, setDragPosition] = useState<CaptionPosition | null>(null);
  const dragPositionRef = useRef<CaptionPosition | null>(null);
  const [centeredAxes, setCenteredAxes] = useState<CenteredGuideAxes>({
    horizontal: false,
    vertical: false,
  });
  const centeredAxesRef = useRef(centeredAxes);
  const [safeZoneWarning, setSafeZoneWarning] = useState<string | null>(null);
  const safeZoneWarningRef = useRef<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const personRef = useRef<PersonFinder | null>(null);
  const [personFailed, setPersonFailed] = useState(false);
  const soundRef = useRef<ReturnType<typeof createSoundPlayer> | null>(null);
  const design = effects?.design;
  const needsPerson = Boolean(design && needsPersonCutout(design));
  useEffect(() => {
    if (!needsPerson || personRef.current) return;
    let live = true;
    loadPersonFinder().then(
      (finder) => { if (live) { personRef.current = finder; setPersonFailed(false); } },
      () => { if (live) setPersonFailed(true); },
    );
    return () => { live = false; };
  }, [needsPerson]);
  useEffect(() => () => { soundRef.current?.close(); soundRef.current = null; }, []);

  const updateCenteredAxes = useCallback((next: CenteredGuideAxes) => {
    const previous = centeredAxesRef.current;
    if (
      previous.horizontal === next.horizontal &&
      previous.vertical === next.vertical
    ) return;
    centeredAxesRef.current = next;
    setCenteredAxes(next);
  }, []);

  const syncCenterGuideGeometry = useCallback(() => {
    const canvas = canvasRef.current;
    const container = canvasContainerRef.current;
    const guides = centerGuidesRef.current;
    if (!canvas || !container || !guides) return;
    const canvasBounds = canvas.getBoundingClientRect();
    const containerBounds = container.getBoundingClientRect();
    guides.style.left = `${canvasBounds.left - containerBounds.left}px`;
    guides.style.top = `${canvasBounds.top - containerBounds.top}px`;
    guides.style.width = `${canvasBounds.width}px`;
    guides.style.height = `${canvasBounds.height}px`;
  }, []);

  useEffect(() => {
    syncCenterGuideGeometry();
    const canvas = canvasRef.current;
    const container = canvasContainerRef.current;
    if (typeof ResizeObserver === "undefined" || !canvas || !container) {
      window.addEventListener("resize", syncCenterGuideGeometry);
      return () => window.removeEventListener("resize", syncCenterGuideGeometry);
    }
    const observer = new ResizeObserver(syncCenterGuideGeometry);
    observer.observe(canvas);
    observer.observe(container);
    window.addEventListener("resize", syncCenterGuideGeometry);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", syncCenterGuideGeometry);
    };
  }, [syncCenterGuideGeometry]);

  // Render loop
  const draw = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const videoElement = videoRef.current;
    if (videoElement && videoElement.videoWidth && videoElement.videoHeight) {
      canvas.width = videoElement.videoWidth;
      canvas.height = videoElement.videoHeight;

      const previewCaptions = dragPosition
        ? captions.map((caption) => {
          const affected = positionScope === "selected"
            ? caption.cueId === selectedCueId
            : !caption.hasPositionOverride;
          return affected
            ? {
              ...caption,
              style: { ...captionStyle, ...caption.style, placement: dragPosition },
            }
            : caption;
        })
        : captions;
      const result = paintFrame(
        ctx,
        videoElement,
        canvas.width,
        canvas.height,
        videoElement.currentTime,
        previewCaptions,
        {
          ...captionStyle,
          placement: dragPosition ?? captionPosition,
        },
        videoElement.videoWidth,
        videoElement.videoHeight,
        {
          reducedMotion: reducedMotionPreview, motion: effects?.motion, grade: effects?.grade,
          design: effects?.design, zooms: effects?.zooms, person: personRef.current ?? undefined,
          durationSec: Number.isFinite(videoElement.duration) ? videoElement.duration : 0,
          settled: videoElement.paused,
        },
      );
      if (effects?.design?.sound) {
        soundRef.current ??= createSoundPlayer();
        soundRef.current.tick(videoElement.currentTime, !videoElement.paused, effects.sounds);
      }
      const warning = result.captionPlacement?.outsideSafeZone
        ? `Caption extends outside the ${result.captionPlacement.safeZone.label}.`
        : null;
      if (warning !== safeZoneWarningRef.current) {
        safeZoneWarningRef.current = warning;
        setSafeZoneWarning(warning);
      }
      updateCenteredAxes(
        dragPositionRef.current && result.captionPlacement
          ? centeredGuideAxes(result.captionPlacement, {
            width: canvas.width,
            height: canvas.height,
          })
          : { horizontal: false, vertical: false },
      );

      if (showSafeZone) {
        paintSafeZone(ctx, canvas.width, canvas.height);
      }
    } else {
      ctx.fillStyle = "black";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }, [videoRef, captions, captionStyle, captionPosition, dragPosition, positionScope, selectedCueId, showSafeZone, reducedMotionPreview, effects, updateCenteredAxes]);

  useEffect(() => {
    let animId: number;
    const loop = () => {
      draw();
      animId = requestAnimationFrame(loop);
    };
    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [draw]);

  // Pointer movement is preview-only; pointer-up commits one history entry.
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (sourceUnavailable || captionStyle.lay !== "over") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.focus();
    canvas.setPointerCapture(e.pointerId);
    syncCenterGuideGeometry();
    updateCenteredAxes({ horizontal: false, vertical: false });
    updatePosition(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (dragPositionRef.current && captionStyle.lay === "over") {
      updatePosition(e.clientX, e.clientY);
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const finalPosition = dragPositionRef.current;
    if (!finalPosition) return;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    dragPositionRef.current = null;
    setDragPosition(null);
    updateCenteredAxes({ horizontal: false, vertical: false });
    onPositionCommit?.(finalPosition);
  };

  const cancelPositionDrag = () => {
    dragPositionRef.current = null;
    setDragPosition(null);
    updateCenteredAxes({ horizontal: false, vertical: false });
  };

  const updatePosition = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const next = {
      ...captionPosition,
      x: Math.min(1, Math.max(0, (clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (clientY - rect.top) / rect.height)),
    };
    dragPositionRef.current = next;
    setDragPosition(next);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const f = e.dataTransfer.files[0];
      if (f.type.startsWith("video/")) {
        onFileSelect?.(f);
      }
    }
  };

  return (
    <div
      className={`cd-video-stage ${isDragOver ? "cd-stage-dragover" : ""}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      <div ref={canvasContainerRef} className="cd-canvas-container">
        <canvas
          ref={canvasRef}
          width={540}
          height={960}
          className="cd-video-canvas"
          tabIndex={!sourceUnavailable && captionStyle.lay === "over" ? 0 : -1}
          aria-label={sourceUnavailable?"Reconnect a local video to preview frames.":"Caption preview. Drag to position the caption."}
          data-caption-drag={
            !sourceUnavailable && captionStyle.lay === "over" ? "enabled" : "disabled"
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={cancelPositionDrag}
          onKeyDown={(event) => {
            if (event.key === "Escape" && dragPositionRef.current) {
              event.preventDefault();
              cancelPositionDrag();
            }
          }}
          title={
            captionStyle.lay === "over"
              ? "Drag to move captions"
              : undefined
          }
        />
        <div
          ref={centerGuidesRef}
          className="cd-center-guides"
          aria-hidden="true"
          data-visible={dragPosition !== null}
          data-horizontal-centered={centeredAxes.horizontal}
          data-vertical-centered={centeredAxes.vertical}
        >
          <span className="cd-center-guide cd-center-guide-vertical" />
          <span className="cd-center-guide cd-center-guide-horizontal" />
        </div>
        {dragPosition && (
          <output className="cd-position-live" aria-live="polite">
            X {Math.round(dragPosition.x * 100)}% · Y {Math.round(dragPosition.y * 100)}%
            {centeredAxes.horizontal && centeredAxes.vertical
              ? " · Centred both axes"
              : centeredAxes.horizontal
                ? " · Centred horizontally"
                : centeredAxes.vertical
                  ? " · Centred vertically"
                  : ""}
          </output>
        )}
        {personFailed && needsPerson && (
          <p className="cd-safe-zone-warning" role="status">
            The behind-the-person effect could not load. Reload the page to try again.
          </p>
        )}
        {safeZoneWarning && (
          <p className="cd-safe-zone-warning" role="status">
            {safeZoneWarning}
          </p>
        )}

        {stageState !== "ready" && (
          <div className="cd-stage-empty">
            {stageState === "empty" && loadingSavedProgress !== null ? <SavedVideoLoading progress={loadingSavedProgress} /> : <EditorStateMessage state={stageState} detail={stageDetail}>
              {(stageState === "empty" ||
                stageState === "video-unsupported" ||
                stageState === "video-error") && (
                <button
                  type="button"
                  className="cd-select-file-btn"
                  onClick={async () => {
                    const handled = await onChooseFile?.() ?? false;
                    if (!handled) fileInputRef.current?.click();
                  }}
                >
                  {stageState === "empty" ? "Choose Video" : "Choose Another Video"}
                </button>
              )}
            </EditorStateMessage>}
          </div>
        )}
        <input
          ref={fileInputRef}
          type="file"
          accept="video/mp4,video/quicktime,.mp4,.m4v,.mov"
          className="cd-hidden-file-input"
          onChange={(event) => {
            if (event.target.files?.[0]) onFileSelect?.(event.target.files[0]);
            event.target.value = "";
          }}
        />
      </div>
    </div>
  );
}
