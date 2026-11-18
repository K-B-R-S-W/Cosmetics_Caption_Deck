// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorClient } from "./EditorClient";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("@/components/editor/VideoStage", () => ({
  VideoStage: ({ onFileSelect }: { onFileSelect: (file: File) => void }) => (
    <button onClick={() => onFileSelect(new File(["fixture"], "local.mp4", { type: "video/mp4" }))}>
      Attach local fixture
    </button>
  ),
}));
vi.mock("@/components/editor/Timeline", () => ({ Timeline: () => null }));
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
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn(() => "blob:local-fixture"),
  });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value() { this.open = true; },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value() { this.open = false; },
  });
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
  act(() => {
    fireEvent.loadedMetadata(video);
  });
  await waitFor(() => expect(screen.getByLabelText("Video scrubber")).toBeEnabled());
  return { view, video };
}

function chooseSpeed(rate: string) {
  act(() => {
    fireEvent.change(screen.getByLabelText("Playback speed"), { target: { value: rate } });
  });
}

it("applies the selected speed to the media element and keeps it through seeks and play/pause", async () => {
  const { video } = await mountReady();
  chooseSpeed("0.5");
  expect(video.playbackRate).toBe(0.5);
  expect(video.preservesPitch).toBe(true);

  act(() => {
    fireEvent.change(screen.getByLabelText("Video scrubber"), { target: { value: "4" } });
  });
  expect(video.currentTime).toBe(4);
  expect(video.playbackRate).toBe(0.5);

  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
  });
  expect(video.playbackRate).toBe(0.5);
  expect(screen.getByRole("button", { name: "Pause" })).toBeVisible();
});

it("re-applies the speed after media metadata reloads", async () => {
  const { video } = await mountReady();
  chooseSpeed("0.25");
  expect(video.playbackRate).toBe(0.25);

  video.playbackRate = 1;
  act(() => {
    fireEvent.loadedMetadata(video);
  });
  expect(video.playbackRate).toBe(0.25);
});

it("resets to 1x when a source attaches and when it detaches", async () => {
  await mountReady();
  chooseSpeed("0.75");
  expect(screen.getByLabelText("Playback speed")).toHaveValue("0.75");

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Attach local fixture" }));
  });
  await waitFor(() => expect(screen.getByLabelText("Playback speed")).toHaveValue("1"));

  const video = document.querySelector("video")!;
  act(() => {
    fireEvent.loadedMetadata(video);
  });
  chooseSpeed("0.5");
  expect(screen.getByLabelText("Playback speed")).toHaveValue("0.5");
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Video attached" }));
  });
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove video" }));
  });
  act(() => {
    fireEvent.click(screen.getAllByRole("button", { name: "Remove video" }).at(-1)!);
  });
  await waitFor(() => expect(screen.getByLabelText("Playback speed")).toHaveValue("1"));
});
