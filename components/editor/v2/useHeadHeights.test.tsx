// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { DEFAULT_DESIGN } from "@/lib/captions/design";
import { createProjectDocument, type ProjectDocument } from "@/lib/captions/document";

const headTopsAt = vi.hoisted(() => vi.fn());
vi.mock("@/lib/segmentation/personSegmenter", async (original) => ({ ...(await original<object>()), headTopsAt }));
import { useHeadHeights } from "./useHeadHeights";

const file = new File(["video"], "a.mp4");
const cue = (startMs: number) => ({ id: "c0", text: "words", startMs, endMs: startMs + 1000 });
const heads = (document: ProjectDocument) => (document.smartStyle!.design as { heads?: Record<string, number> }).heads;

function setup(saved?: Record<string, number>) {
  const rules = [{ id: "r", target: { kind: "all" }, style: { depth: "behind" } }];
  const start = { ...createProjectDocument({ cues: [] }), smartStyle: { design: { ...DEFAULT_DESIGN, rules, ...(saved ? { heads: saved, headsVersion: 2 } : {}) } } } as unknown as ProjectDocument;
  return renderHook(({ cues }) => {
    const [document, setDocument] = useState(start);
    useHeadHeights({ document, videoFile: file, cues, dispatch: (command) => {
      if (command.type === "setProjectEffect") setDocument((old) => ({ ...old, smartStyle: command.value as Record<string, unknown> }));
    } });
    return document;
  }, { initialProps: { cues: [cue(0)] } });
}
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(500); });

beforeEach(() => { vi.useFakeTimers(); headTopsAt.mockReset(); headTopsAt.mockResolvedValue([0.3]); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

test("measures once, and again when the caption is moved in time", async () => {
  const { result, rerender } = setup();
  await settle(); await settle();
  expect(headTopsAt).toHaveBeenCalledTimes(1);
  expect(headTopsAt.mock.calls[0][1]).toEqual([0.5]);
  expect(heads(result.current)!.c0).toBeCloseTo(0.285);
  headTopsAt.mockResolvedValue([0.2]);
  rerender({ cues: [cue(8000)] });
  await settle(); await settle();
  expect(headTopsAt).toHaveBeenCalledTimes(2);
  expect(headTopsAt.mock.calls[1][1]).toEqual([8.5]);
  expect(heads(result.current)!.c0).toBeCloseTo(0.185);
});

test("a height saved on an earlier visit is not measured again until the caption moves", async () => {
  const { rerender } = setup({ c0: 0.4 });
  await settle();
  expect(headTopsAt).not.toHaveBeenCalled();
  rerender({ cues: [cue(3000)] });
  await settle();
  expect(headTopsAt).toHaveBeenCalledTimes(1);
});
