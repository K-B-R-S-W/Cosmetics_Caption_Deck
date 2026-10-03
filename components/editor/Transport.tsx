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

  return (
    <div className="cd-transport">
      <div className="cd-transport-controls">
        <IconButton
          variant="ghost"
          size="sm"
          aria-label="Previous caption"
          onClick={onPrevCue}
        >
          ⏮
        </IconButton>
        <IconButton
          variant="secondary"
          size="md"
          aria-label={isPlaying ? "Pause" : "Play"}
          onClick={onPlayPause}
        >
          {isPlaying ? "⏸" : "▶"}
        </IconButton>
        <IconButton
          variant="ghost"
          size="sm"
          aria-label="Next caption"
          onClick={onNextCue}
        >
          ⏭
        </IconButton>
      </div>

      <div className="cd-transport-scrubber">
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
          display: flex;
          align-items: center;
        }
        .cd-scrubber-slider {
          -webkit-appearance: none;
          width: 100%;
          height: 6px;
          background: var(--surface-3);
          border-radius: var(--r-sm);
          outline: none;
          cursor: pointer;
        }
        .cd-scrubber-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 14px;
          height: 14px;
          border-radius: 50%;
          background: var(--accent);
          cursor: pointer;
          border: 2px solid var(--surface-1);
          transition: transform var(--dur-fast) var(--ease-out);
        }
        .cd-scrubber-slider::-webkit-slider-thumb:hover {
          transform: scale(1.2);
        }
        .cd-scrubber-slider:focus-visible::-webkit-slider-thumb {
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
