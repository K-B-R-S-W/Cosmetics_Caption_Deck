"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import {
  paintFrame,
  paintSafeZone,
  RenderCaption,
  RenderStyle,
} from "@/lib/renderer/canvasRenderer";

export interface VideoStageProps {
  videoFile: File | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  captions: RenderCaption[];
  captionStyle: RenderStyle;
  onStyleChange?: (style: RenderStyle) => void;
  showSafeZone?: boolean;
  onFileSelect?: (file: File) => void;
}

export function VideoStage({
  videoFile,
  videoRef,
  captions,
  captionStyle,
  onStyleChange,
  showSafeZone = false,
  onFileSelect,
}: VideoStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isDraggingY, setIsDraggingY] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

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

        {!videoFile && (
          <div className="cd-stage-empty">
            <span className="cd-empty-icon" aria-hidden="true">
              <svg
                width="40"
                height="40"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18" />
                <line x1="7" y1="2" x2="7" y2="22" />
                <line x1="17" y1="2" x2="17" y2="22" />
                <line x1="2" y1="12" x2="22" y2="12" />
                <line x1="2" y1="7" x2="7" y2="7" />
                <line x1="2" y1="17" x2="7" y2="17" />
                <line x1="17" y1="17" x2="22" y2="17" />
                <line x1="17" y1="7" x2="22" y2="7" />
              </svg>
            </span>
            <p className="cd-empty-title">Select a video to edit</p>
            <p className="cd-empty-sub">
              MP4, MOV, or WebM (max 4 minutes). Original stays on your device.
            </p>
            <label className="cd-select-file-btn">
              Choose Video
              <input
                type="file"
                accept="video/*"
                className="cd-hidden-file-input"
                onChange={(e) => {
                  if (e.target.files?.[0]) onFileSelect?.(e.target.files[0]);
                }}
              />
            </label>
          </div>
        )}
      </div>
    </div>
  );
}
