// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Cover } from "@/lib/captions/depth";
import { DEFAULT_DESIGN } from "@/lib/captions/design";
import { createProjectDocument, type ProjectDocument } from "@/lib/captions/document";

const lookAt = vi.hoisted(() => vi.fn());
vi.mock("@/lib/segmentation/personSegmenter", async (original) => ({ ...(await original<object>()), lookAt }));
vi.mock("@/lib/segmentation/presenterFinder", async (original) => ({ ...(await original<object>()), loadCoverSearch: async () => ({ glance: () => null, find: () => [] }) }));
import { useState } from "react";
import { useCovers } from "./useCovers";

const PERSON: Cover = { x: 0.5, y: 0.2, size: 0.1, color: [200, 150, 120] };
const file = new File(["video"], "a.mp4");
const cue = (n: number, startMs = n * 1000) => ({ id: `c${n}`, text: "words", startMs, endMs: startMs + 900 });
const coversOf = (document: ProjectDocument) => (document.smartStyle!.design as { covers?: Record<string, Cover[]> }).covers ?? {};

function setup(count: number, covers?: Record<string, readonly Cover[]>) {
  const depths = Object.fromEntries(Array.from({ length: count }, (_, n) => [`c${n}`, "behind"]));
  const start = { ...createProjectDocument({ cues: [] }), smartStyle: { design: { ...DEFAULT_DESIGN, depths, ...(covers ? { covers } : {}) } } } as unknown as ProjectDocument;
  return renderHook(({ cues }) => {
    const [document, setDocument] = useState(start);
    const left = useCovers({ document, videoFile: file, cues, dispatch: (command) => {
      if (command.type === "setProjectEffect") setDocument((old) => ({ ...old, smartStyle: command.value as Record<string, unknown> }));
    } });
    return { document, left };
  }, { initialProps: { cues: Array.from({ length: count }, (_, n) => cue(n)) } });
}
const settle = (ms = 600) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => { vi.useFakeTimers(); lookAt.mockReset(); lookAt.mockImplementation(async (_file: File, times: number[]) => times.map((_, i) => i % 7 === 4 ? [PERSON] : [])); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

test("saves a few captions at a time and says how many are left", async () => {
  const { result } = setup(6);
  expect(result.current.left).toBe(6);
  await settle();
  expect(Object.keys(coversOf(result.current.document))).toHaveLength(4);
  expect(result.current.left).toBe(2);
  await settle();
  expect(result.current.left).toBe(0);
  expect(coversOf(result.current.document).c5).toEqual([PERSON]);
  await settle();
  expect(lookAt).toHaveBeenCalledTimes(2);
});

test("looks again when a caption is moved in time, and keeps what was pointed at", async () => {
  const hand: Cover = { x: 0.1, y: 0.9, hand: true };
  const { result, rerender } = setup(1, { c0: [hand, { x: 0.9, y: 0.9, size: 0.3, color: [0, 0, 0] }] });
  await settle();
  // Found in an earlier visit: nothing to do.
  expect(lookAt).not.toHaveBeenCalled();
  rerender({ cues: [cue(0, 20_000)] });
  expect(result.current.left).toBe(1);
  await settle();
  expect(lookAt.mock.calls[0][1][4]).toBeCloseTo(20.45);
  expect(coversOf(result.current.document).c0).toEqual([hand, PERSON]);
  expect(result.current.left).toBe(0);
});

test("a video that cannot be looked at does not hold up an export or try for ever", async () => {
  lookAt.mockRejectedValue(new Error("VIDEO_TIMEOUT"));
  const { result } = setup(5);
  await settle(); await settle(); await settle();
  expect(result.current.left).toBe(0);
  expect(lookAt).toHaveBeenCalledTimes(2);
});

test("pointing at something does not stand in for looking, and is kept", async () => {
  const hand: Cover = { x: 0.1, y: 0.9, hand: true };
  const { result } = setup(1, { c0: [{ ...hand, early: true }] });
  expect(result.current.left).toBe(1);
  await settle();
  expect(coversOf(result.current.document).c0).toEqual([hand, PERSON]);
  expect(result.current.left).toBe(0);
  await settle();
  expect(lookAt).toHaveBeenCalledTimes(1);
});
