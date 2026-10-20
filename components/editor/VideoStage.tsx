"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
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

export interface VideoStageProps {
  videoFile: File | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  captions: RenderCaption[];
  captionStyle: RenderStyle;
  onStyleChange?: (style: RenderStyle) => void;
  showSafeZone?: boolean;
  onFileSelect?: (file: File) => void;
  onChooseFile?: () => Promise<boolean>;
  stageState?: EditorShellState | "ready";
  stageDetail?: string;
}

export function VideoStage({
  videoFile,
  videoRef,
  captions,
  captionStyle,
  onStyleChange,
  showSafeZone = false,
  onFileSelect,
  onChooseFile,
  stageState = videoFile ? "ready" : "empty",
  stageDetail,
}: VideoStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDraggingY, setIsDraggingY] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

      paintFrame(
        ctx,
        videoElement,
        canvas.width,
        canvas.height,
        videoElement.currentTime,
        captions,
        captionStyle,
        videoElement.videoWidth,
        videoElement.videoHeight,
      );

      if (showSafeZone) {
        paintSafeZone(ctx, canvas.width, canvas.height);
      }
    } else {
      ctx.fillStyle = "black";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }, [videoRef, captions, captionStyle, showSafeZone]);

  useEffect(() => {
    let animId: number;
    const loop = () => {
      draw();
      animId = requestAnimationFrame(loop);
    };
    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [draw]);

  // Pointer drag for vertical caption positioning (Y normalized 0.08 to 0.95)
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (captionStyle.lay !== "over") return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    setIsDraggingY(true);
    updateYPosition(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isDraggingY && captionStyle.lay === "over") {
      updateYPosition(e.clientY);
    }
  };

  const handlePointerUp = () => {
    setIsDraggingY(false);
  };

  const updateYPosition = (clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const normalizedY = Math.min(
      0.95,
      Math.max(0.08, (clientY - rect.top) / rect.height),
    );
    onStyleChange?.({
      ...captionStyle,
      yPosition: normalizedY,
    });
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
      <div className="cd-canvas-container">
        <canvas
          ref={canvasRef}
          width={540}
          height={960}
          className="cd-video-canvas"
          data-caption-drag={
            captionStyle.lay === "over" ? "enabled" : "disabled"
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          title={
            captionStyle.lay === "over"
              ? "Drag vertically to move captions"
              : undefined
          }
        />

        {stageState !== "ready" && (
          <div className="cd-stage-empty">
            <EditorStateMessage state={stageState} detail={stageDetail}>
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
            </EditorStateMessage>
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
