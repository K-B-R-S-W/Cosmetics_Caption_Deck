// @vitest-environment jsdom
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { GeneratingCaptions, generatingStep } from "./GeneratingCaptions";

afterEach(cleanup);

describe("generating captions card", () => {
  it.each([
    ["uploading", false, 0],
    ["transcribing", false, 1],
    ["waiting", false, 1],
    ["retrying", false, 1],
    ["done", true, 2],
    ["idle", true, 2],
    ["idle", false, null],
    ["failed", false, null],
    ["cancelled", false, null],
  ])("%s, aligning=%s -> %s", (state, aligning, expected) => {
    expect(generatingStep(state, aligning)).toBe(expected);
  });

  it("marks the running step", () => {
    render(<GeneratingCaptions transcriptionState="transcribing" alignmentInProgress={false} />);
    expect(screen.getByText("Writing captions").closest("li")?.getAttribute("aria-current")).toBe("step");
  });

  it("renders nothing when idle", () => {
    const { container } = render(<GeneratingCaptions transcriptionState="idle" alignmentInProgress={false} />);
    expect(container.firstChild).toBeNull();
  });
});
