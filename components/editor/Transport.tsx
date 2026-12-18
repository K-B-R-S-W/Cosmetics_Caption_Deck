"use client";

import React from "react";
import { EDITOR_PLAYBACK_RATES } from "@/lib/media/playbackRate";
import { IconButton } from "../ui/IconButton";

export interface TransportProps {
  trailingControl?: React.ReactNode;
  isPlaying: boolean;
  onPlayPause: () => void;
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
  onPrevCue?: () => void;
  onNextCue?: () => void;
  playbackRate?: number;
  onPlaybackRateChange?: (rate: number) => void;
  /** Advanced editor: no seek bar; the timeline ruler does the seeking. */
  hideScrubber?: boolean;
  /** Sits inside the timeline toolbar instead of being its own row. */
  inline?: boolean;
}

export function Transport({
  trailingControl,
  isPlaying,
  onPlayPause,
  currentTime,
  duration,
  onSeek,
  onPrevCue,
  onNextCue,
  playbackRate = 1,
  onPlaybackRateChange,
  hideScrubber = false,
  inline = false,
}: TransportProps) {
  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${String(secs).padStart(2, "0")}`;
  };

  const progressPct =
    duration > 0
      ? Math.min(100, Math.max(0, (currentTime / duration) * 100))
      : 0;
  const hasDuration = duration > 0;

  return (
    <div className="cd-transport" data-no-scrubber={hideScrubber ? "true" : undefined} data-inline={inline ? "true" : undefined}>
      <div className="cd-transport-controls">
        <IconButton
          variant="ghost"
          size="sm"
          aria-label="Previous caption"
          onClick={onPrevCue}
          disabled={!hasDuration}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M6 6h2v12H6zm3.5 6 8.5 6V6z" />
          </svg>
        </IconButton>
        <IconButton
          variant="secondary"
          size="md"
          aria-label={isPlaying ? "Pause" : "Play"}
          onClick={onPlayPause}
          disabled={!hasDuration}
        >
          {isPlaying ? (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
            </svg>
          ) : (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <path d="M8 5v14l11-7z" />
            </svg>
          )}
        </IconButton>
        <IconButton
          variant="ghost"
          size="sm"
          aria-label="Next caption"
          onClick={onNextCue}
          disabled={!hasDuration}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="m6 18 8.5-6L6 6v12zM16 6v12h2V6h-2z" />
          </svg>
        </IconButton>
      </div>

      {!hideScrubber && <div className="cd-transport-scrubber">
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
          value={hasDuration ? currentTime : 0}
          onChange={(e) => onSeek(parseFloat(e.target.value))}
          className="cd-scrubber-slider"
          aria-label="Video scrubber"
          disabled={!hasDuration}
          aria-disabled={!hasDuration}
        />
      </div>}

      <div className="cd-transport-time" aria-live="off">
        <span>{formatTime(currentTime)}</span>
        <span className="cd-time-sep">/</span>
        <span>{formatTime(duration)}</span>
      </div>
      <label className="cd-speed-control">
        <span className="cd-speed-label">Speed</span>
        <select
          aria-label="Playback speed"
          value={String(playbackRate)}
          onChange={(event) => onPlaybackRateChange?.(Number(event.target.value))}
        >
          {EDITOR_PLAYBACK_RATES.map((rate) => (
            <option key={rate} value={String(rate)}>{rate}×</option>
          ))}
        </select>
      </label>
      {trailingControl}
    </div>
  );
}
