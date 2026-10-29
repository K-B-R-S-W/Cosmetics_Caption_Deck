// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorClient } from "./EditorClient";
import { exportCaptionedMp4, type ExportOptions, type ExportResult } from "@/lib/export/mediabunnyExporter";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: {
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
} }) }));
vi.mock("@/components/editor/VideoStage", () => ({ VideoStage: ({ onFileSelect }: { onFileSelect: (file: File) => void }) => (
  <button onClick={() => onFileSelect(new File(["fixture"], "local.mp4", { type: "video/mp4" }))}>Attach local fixture</button>
) }));
vi.mock("@/components/editor/Timeline", () => ({ Timeline: () => null }));
vi.mock("@/lib/fonts/fontLoader", () => ({ ensureFontsLoaded: vi.fn(async () => []), ensureRenderingFontsLoaded: vi.fn(async () => []) }));
vi.mock("@/lib/media/sourceProbe", () => ({ probeSource: vi.fn(async () => ({ ok: true, metadata: {
  container: "video/mp4", duration: 20, width: 1080, height: 1920, rotation: 0,
  videoCodec: "avc", audioCodec: "aac", videoDecodable: true, audioDecodable: true,
} })) }));
vi.mock("@/lib/media/sourceFingerprint", () => ({ createSourceFingerprint: vi.fn(async () => ({
  version: "v1", size: 7, lastModified: 0, duration: 20, width: 1080, height: 1920, rotation: 0,
  videoCodec: "avc", audioCodec: "aac", sampleSha256: "a".repeat(64),
})) }));
vi.mock("@/lib/media/waveformClient", () => ({ loadWaveformPeaks: vi.fn(() => new Promise(() => {})) }));
vi.mock("@/lib/export/mediabunnyExporter", () => ({ exportCaptionedMp4: vi.fn() }));

const flights: Array<{ options: ExportOptions; resolve: (result: ExportResult) => void }> = [];
const result = (): ExportResult => ({
  verified: true,
  blob: new Blob(["verified later"], { type: "video/mp4" }), audioPacketsCopied: 1, audioTrackFound: true,
  durationSec: 20, frameCount: 480, elapsedSec: 2, speedMultiplier: 10, outputWidth: 1080,
  outputHeight: 1920, bitrate: 12_000_000, rotation: 0,
});

beforeEach(() => {
  flights.length = 0;
  localStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn(() => "blob:local-fixture") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.open = false; } });
  vi.mocked(exportCaptionedMp4).mockImplementation(options => new Promise(resolve => { flights.push({ options, resolve }); }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

async function mountReady() {
  const view = render(<EditorClient />);
  fireEvent.click(screen.getByRole("button", { name: "Attach local fixture" }));
  const video = view.container.querySelector("video")!;
  await waitFor(() => expect(video).toHaveAttribute("src", "blob:local-fixture"));
  fireEvent.loadedMetadata(video);
  await waitFor(() => expect(screen.getByRole("button", { name: "Export MP4" })).toBeEnabled());
  return view;
}
function startExport() {
  fireEvent.click(screen.getByRole("button", { name: "Export MP4" }));
  fireEvent.click(screen.getByRole("button", { name: "Export" }));
}

it.each(["Preparing", "Encoding", "Finalizing", "Verifying"] as const)(
  "Cancel button aborts the active %s export; late completion never downloads and a second export can start",
  async stage => {
    await mountReady(); startExport();
    expect(flights).toHaveLength(1);
    act(() => flights[0].options.onProgress?.({ stage, percent: stage === "Encoding" ? 42 : 98, frame: 1 }));
    expect(screen.getByText(new RegExp(`${stage}.*Keep this tab open`))).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Cancel export" }));
    expect(flights[0].options.signal?.aborted).toBe(true);
    expect(screen.getByText("Export canceled.")).toBeVisible();
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    startExport();
    expect(flights).toHaveLength(2);
    expect(flights[1].options.signal?.aborted).toBe(false);
    await act(async () => {
      flights[0].options.onProgress?.({ stage: "Done", percent: 100, frame: 480 });
      flights[0].resolve(result());
    });
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Cancel export" })).toBeVisible();
    expect(screen.queryByText(/Done.*Keep this tab open/)).not.toBeInTheDocument();
    await act(async () => { flights[1].resolve(result()); });
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Export MP4" })).toBeEnabled();
  },
);

it("unmount aborts the export session and fences a late completion from downloading", async () => {
  const view = await mountReady(); startExport();
  view.unmount();
  expect(flights[0].options.signal?.aborted).toBe(true);
  await act(async () => { flights[0].resolve(result()); });
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
});
