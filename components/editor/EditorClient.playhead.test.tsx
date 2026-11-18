// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorClient } from "./EditorClient";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("@/components/editor/useProjectPersistence", () => ({
  useProjectPersistence: () => ({
    state: { status: "saved", unsaved: false },
    coordinator: undefined,
    reloadLatest: vi.fn(),
    unavailableReason: "checking",
    leaveUnavailable: vi.fn(),
    haltForSignOut: vi.fn(),
    resumeAfterFailedSignOut: undefined,
  }),
}));
vi.mock("@/components/editor/VideoStage", () => ({
  VideoStage: ({ onFileSelect }: { onFileSelect: (file: File) => void }) => (
    <button onClick={() => onFileSelect(new File(["fixture"], "local.mp4", { type: "video/mp4" }))}>
      Attach local fixture
    </button>
  ),
}));
vi.mock("@/components/editor/Timeline", () => ({
  Timeline: ({
    cues,
    onSelectCue,
    onMoveCue,
    onResizeCue,
    onNudgeCue,
    onSplitCue,
  }: {
    cues: ReadonlyArray<{ id: string }>;
    onSelectCue: (cueId: string) => void;
    onMoveCue: (cueId: string, deltaMs: number) => void;
    onResizeCue: (cueId: string, edge: "start" | "end", timeMs: number) => void;
    onNudgeCue: (cueId: string, deltaMs: number) => void;
    onSplitCue: (cueId: string) => void;
  }) => (
    <div>
      <button onClick={() => cues[1] && onSelectCue(cues[1].id)}>Select second caption</button>
      <button onClick={() => cues[1] && onMoveCue(cues[1].id, 100)}>Move second caption</button>
      <button onClick={() => cues[1] && onResizeCue(cues[1].id, "end", 8_000)}>Resize second caption</button>
      <button onClick={() => cues[1] && onNudgeCue(cues[1].id, 30)}>Nudge second caption</button>
      <button onClick={() => cues[1] && onSplitCue(cues[1].id)}>Split second caption</button>
    </div>
  ),
}));
vi.mock("@/lib/fonts/fontLoader", () => ({
  ensureFontsLoaded: vi.fn(async () => []),
  ensureRenderingFontsLoaded: vi.fn(async () => []),
}));
vi.mock("@/lib/media/sourceProbe", () => ({
  probeSource: vi.fn(async () => ({
    ok: true,
    metadata: {
      container: "video/mp4", duration: 20, width: 1080, height: 1920, rotation: 0,
      videoCodec: "avc", audioCodec: "aac", videoDecodable: true, audioDecodable: true,
    },
  })),
}));
vi.mock("@/lib/media/sourceFingerprint", () => ({
  createSourceFingerprint: vi.fn(async () => ({
    version: "v1", size: 7, lastModified: 0, duration: 20, width: 1080, height: 1920, rotation: 0,
    videoCodec: "avc", audioCodec: "aac", sampleSha256: "a".repeat(64),
  })),
}));
vi.mock("@/lib/media/waveformClient", () => ({
  loadWaveformPeaks: vi.fn(() => new Promise(() => {})),
}));

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:local-fixture"),
  });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function mountReady() {
  const view = render(<EditorClient />);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Attach local fixture" }));
  });
  const video = view.container.querySelector("video")!;
  await waitFor(() => expect(video).toHaveAttribute("src", "blob:local-fixture"));
  fireEvent.loadedMetadata(video);
  await waitFor(() => expect(screen.getByLabelText("Video scrubber")).toBeEnabled());
  return { view, video };
}

function playheadAt(video: HTMLVideoElement, seconds: number) {
  video.currentTime = seconds;
  act(() => {
    fireEvent.timeUpdate(video);
  });
  expect(screen.getByText("0:03")).toBeVisible();
}

function click(name: string) {
  act(() => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

it("keeps the playhead fixed while the selected caption is moved, resized or nudged", async () => {
  const { video } = await mountReady();
  click("Select second caption");
  expect(video.currentTime).toBe(2.6);
  playheadAt(video, 3);

  click("Move second caption");
  expect(video.currentTime).toBe(3);
  expect(screen.getByText("0:03")).toBeVisible();

  click("Resize second caption");
  expect(video.currentTime).toBe(3);
  expect(screen.getByText("0:03")).toBeVisible();

  click("Nudge second caption");
  expect(video.currentTime).toBe(3);
  expect(screen.getByText("0:03")).toBeVisible();
});

it("still seeks to a caption start on a plain selection", async () => {
  const { video } = await mountReady();
  click("Select second caption");
  expect(video.currentTime).toBe(2.6);
  expect(screen.getByText("0:02")).toBeVisible();
});

it("keeps structural split selection behavior intact", async () => {
  const { video } = await mountReady();
  click("Select second caption");
  playheadAt(video, 3);

  click("Split second caption");
  expect(video.currentTime).toBe(3);
  expect(screen.getByText("0:03")).toBeVisible();
});
