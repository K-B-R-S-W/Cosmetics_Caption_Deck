import { describe, expect, it } from "vitest";
import {
  isSupportedEditorDuration,
  isSupportedEditorVideo,
  MAX_EDITOR_VIDEO_SECONDS,
} from "./editorShellState";

describe("editor shell video checks", () => {
  it.each([
    ["clip.mp4", "video/mp4"],
    ["clip.mov", "video/quicktime"],
    ["clip.webm", "video/webm"],
    ["clip.MP4", ""],
  ])("accepts supported input %s (%s)", (name, type) => {
    expect(isSupportedEditorVideo({ name, type })).toBe(true);
  });

  it.each([
    ["notes.txt", "text/plain"],
    ["clip.avi", "video/x-msvideo"],
    ["renamed.mp4", "application/octet-stream"],
  ])("rejects unsupported input %s (%s)", (name, type) => {
    expect(isSupportedEditorVideo({ name, type })).toBe(false);
  });

  it("accepts only positive finite durations up to four minutes", () => {
    expect(isSupportedEditorDuration(0)).toBe(false);
    expect(isSupportedEditorDuration(Number.NaN)).toBe(false);
    expect(isSupportedEditorDuration(MAX_EDITOR_VIDEO_SECONDS)).toBe(true);
    expect(isSupportedEditorDuration(MAX_EDITOR_VIDEO_SECONDS + 0.01)).toBe(
      false,
    );
  });
});
