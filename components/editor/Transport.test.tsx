// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EDITOR_PLAYBACK_RATES, applyPlaybackRate, isEditorPlaybackRate } from "@/lib/media/playbackRate";
import { Transport } from "./Transport";

afterEach(cleanup);

function renderTransport(overrides: Partial<React.ComponentProps<typeof Transport>> = {}) {
  const props: React.ComponentProps<typeof Transport> = {
    isPlaying: false,
    onPlayPause: vi.fn(),
    currentTime: 0,
    duration: 20,
    onSeek: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<Transport {...props} />) };
}

describe("Transport playback speed", () => {
  it("offers 0.25x, 0.5x, 0.75x and 1x and defaults to 1x", () => {
    renderTransport();
    const select = screen.getByLabelText("Playback speed");
    expect(select).toHaveValue("1");
    expect(screen.getAllByRole("option").map((option) => option.textContent))
      .toEqual(["0.25×", "0.5×", "0.75×", "1×"]);
    expect([...EDITOR_PLAYBACK_RATES]).toEqual([0.25, 0.5, 0.75, 1]);
  });

  it("reports the selected rate", () => {
    const onPlaybackRateChange = vi.fn();
    renderTransport({ playbackRate: 0.5, onPlaybackRateChange });
    expect(screen.getByLabelText("Playback speed")).toHaveValue("0.5");
    fireEvent.change(screen.getByLabelText("Playback speed"), { target: { value: "0.25" } });
    expect(onPlaybackRateChange).toHaveBeenCalledWith(0.25);
  });

  it("is keyboard focusable and labelled", () => {
    renderTransport();
    const select = screen.getByLabelText("Playback speed");
    select.focus();
    expect(select).toHaveFocus();
    expect(screen.getByText("Speed")).toBeVisible();
  });

  it("only accepts the four supported rates", () => {
    expect(isEditorPlaybackRate(0.5)).toBe(true);
    expect(isEditorPlaybackRate(2)).toBe(false);
  });
});

describe("applyPlaybackRate", () => {
  it("sets playbackRate and preserves pitch on a media element", () => {
    const video = document.createElement("video");
    applyPlaybackRate(video, 0.5);
    expect(video.playbackRate).toBe(0.5);
    expect(video.preservesPitch).toBe(true);
  });

  it("falls back to 1x for an unsupported rate", () => {
    const video = document.createElement("video");
    applyPlaybackRate(video, 2);
    expect(video.playbackRate).toBe(1);
  });
});
