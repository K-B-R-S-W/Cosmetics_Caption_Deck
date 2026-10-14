"use client";

import React from "react";
import { IconButton } from "../ui/IconButton";

export interface TransportProps {
  isPlaying: boolean;
  onPlayPause: () => void;
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
  onPrevCue?: () => void;
  onNextCue?: () => void;
}

export function Transport({
  isPlaying,
  onPlayPause,
  currentTime,
  duration,
  onSeek,
  onPrevCue,
  onNextCue,
}: TransportProps) {
  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${String(secs).padStart(2, "0")}`;
  };

  const progressPct =
    duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div className="cd-transport">
      <div className="cd-transport-controls">
        <IconButton
          variant="ghost"
          size="sm"
          aria-label="Previous caption"
          onClick={onPrevCue}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z" />
          </svg>
        </IconButton>
        <IconButton
          variant="secondary"
          size="md"
          aria-label={isPlaying ? "Pause" : "Play"}
          onClick={onPlayPause}
        >
          {isPlaying ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </IconButton>
        <IconButton
          variant="ghost"
          size="sm"
          aria-label="Next caption"
          onClick={onNextCue}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="m6 18 8.5-6L6 6v12zM16 6v12h2V6h-2z" />
          </svg>
        </IconButton>
      </div>

      <div className="cd-transport-scrubber">
        <progress
          className="cd-scrubber-progress"
          max={100}
          value={progressPct}
          aria-hidden="true"
        />
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.01}
          value={currentTime}
          onChange={(e) => onSeek(parseFloat(e.target.value))}
          className="cd-scrubber-slider"
          aria-label="Video scrubber"
        />
      </div>

      <div className="cd-transport-time" aria-live="off">
        <span>{formatTime(currentTime)}</span>
        <span className="cd-time-sep">/</span>
        <span>{formatTime(duration)}</span>
      </div>

      <style jsx>{`
        .cd-transport {
          display: flex;
          align-items: center;
          gap: var(--sp-4);
          padding: var(--sp-2) var(--sp-4);
          background-color: var(--surface-1);
          border-top: 1px solid var(--border);
          min-height: 48px;
          user-select: none;
        }
        .cd-transport-controls {
          display: flex;
          align-items: center;
          gap: var(--sp-1);
        }
        .cd-transport-scrubber {
          flex: 1;
          position: relative;
          display: flex;
          align-items: center;
          padding: var(--sp-1) 0;
        }
        .cd-scrubber-progress {
          position: absolute;
          inset: 8px 0;
          width: 100%;
          height: 8px;
          appearance: none;
          border: 0;
          border-radius: var(--r-full);
          overflow: hidden;
          pointer-events: none;
        }
        .cd-scrubber-progress::-webkit-progress-bar {
          background: var(--track-bg);
        }
        .cd-scrubber-progress::-webkit-progress-value {
          background: var(--track-fill);
        }
        .cd-scrubber-progress::-moz-progress-bar {
          background: var(--track-fill);
        }
        .cd-scrubber-slider {
          -webkit-appearance: none;
          appearance: none;
          position: relative;
          width: 100%;
          height: 24px;
          background: transparent;
          outline: none;
          cursor: pointer;
        }
        .cd-scrubber-slider::-webkit-slider-runnable-track {
          height: 8px;
          background: transparent;
        }
        .cd-scrubber-slider::-moz-range-track {
          height: 8px;
          background: transparent;
        }
        .cd-scrubber-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: var(--accent);
          cursor: pointer;
          border: 2px solid var(--surface-1);
          box-shadow: var(--shadow-sm);
          transition: transform var(--dur-fast) var(--ease-out);
        }
        .cd-scrubber-slider::-moz-range-thumb {
          width: 16px;
          height: 16px;
          border-radius: 50%;
          background: var(--accent);
          cursor: pointer;
          border: 2px solid var(--surface-1);
          box-shadow: var(--shadow-sm);
          transition: transform var(--dur-fast) var(--ease-out);
        }
        .cd-scrubber-slider::-webkit-slider-thumb:hover {
          transform: scale(1.2);
        }
        .cd-scrubber-slider:focus-visible::-webkit-slider-thumb {
          outline: 2px solid var(--focus-ring);
          outline-offset: 2px;
        }
        .cd-scrubber-slider:focus-visible::-moz-range-thumb {
          outline: 2px solid var(--focus-ring);
          outline-offset: 2px;
        }
        .cd-transport-time {
          font-family: var(--font-ui);
          font-size: var(--fs-caption);
          font-variant-numeric: tabular-nums;
          color: var(--text-secondary);
          display: flex;
          gap: var(--sp-1);
          white-space: nowrap;
          min-width: 80px;
          justify-content: flex-end;
        }
        .cd-time-sep {
          color: var(--text-tertiary);
        }
      `}</style>
    </div>
  );
}
