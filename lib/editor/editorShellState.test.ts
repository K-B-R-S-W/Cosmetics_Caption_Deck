import { describe, expect, it } from "vitest";
import {
  isSupportedEditorDuration,
  MAX_EDITOR_VIDEO_SECONDS,
} from "./editorShellState";

describe("editor shell video checks", () => {
  it("accepts only positive finite durations up to four minutes", () => {
    expect(isSupportedEditorDuration(0)).toBe(false);
    expect(isSupportedEditorDuration(Number.NaN)).toBe(false);
    expect(isSupportedEditorDuration(MAX_EDITOR_VIDEO_SECONDS)).toBe(true);
    expect(isSupportedEditorDuration(MAX_EDITOR_VIDEO_SECONDS + 0.01)).toBe(
      false,
    );
  });
});
