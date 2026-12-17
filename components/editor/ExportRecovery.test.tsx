// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorClient } from "./EditorClient";
import { exportCaptionedMp4, type ExportOptions, type ExportResult } from "@/lib/export/mediabunnyExporter";
import { ExportError } from "@/lib/export/exportErrors";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: {
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
} }) }));
vi.mock("@/components/editor/VideoStage", () => ({ VideoStage: ({ onFileSelect, videoFile, stageState }: {
  onFileSelect: (file: File) => void; videoFile: File | null; stageState: string;
}) => (
  <>
    <button onClick={() => onFileSelect(new File(["fixture"], "local.mp4", { type: "video/mp4" }))}>Attach local fixture</button>
    <output data-testid="committed-source-stage" data-file={videoFile?.name ?? ""}>{stageState}</output>
  </>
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

const flights: Array<{ options: ExportOptions; resolve: (result: ExportResult) => void; reject: (error: unknown) => void }> = [];
const result = (content = "verified export output"): ExportResult => ({
  verified: true,
  blob: new Blob([content], { type: "video/mp4" }), audioPacketsCopied: 1, audioTrackFound: true, audioCodec: "aac", audioConverted: false,
  durationSec: 20, frameCount: 480, elapsedSec: 2, verifyMs: 12, speedMultiplier: 10, outputWidth: 1080,
  outputHeight: 1920, bitrate: 12_000_000, rotation: 0,
});

beforeEach(() => {
  flights.length = 0;
  localStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: vi.fn((blob: Blob) => blob instanceof File ? "blob:local-fixture" : "blob:verified-export") });
  Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: vi.fn() });
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value() { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value() { this.open = false; } });
  vi.mocked(exportCaptionedMp4).mockImplementation(options => new Promise((resolve, reject) => { flights.push({ options, resolve, reject }); }));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.clearAllMocks(); });

async function mountReady() {
  const view = render(<EditorClient />);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Attach local fixture" })); });
  const video = view.container.querySelector("video")!;
  // src is assigned imperatively before React commits sourceProbe/videoFile.
  // Synthetic metadata must follow that commit, just as a ready source requires.
  await waitFor(() => expect(screen.getByTestId("committed-source-stage")).toHaveAttribute("data-file", "local.mp4"));
  await waitFor(() => expect(video).toHaveAttribute("src", "blob:local-fixture"));
  fireEvent.loadedMetadata(video);
  await waitFor(() => expect(screen.getByTestId("committed-source-stage")).toHaveTextContent("ready"));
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

it("Download again reuses a verified artifact without rerendering, and discard revokes its URL once", async () => {
  const view = await mountReady(); startExport(); const output = result();
  await act(async () => { flights[0].resolve(output); });
  expect(screen.getByText(/Reloading discards this download/)).toBeVisible();
  expect(vi.mocked(URL.createObjectURL).mock.calls.some(([blob]) => blob === output.blob)).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Download again" }));
  fireEvent.click(screen.getByRole("button", { name: "Download again" }));
  expect(exportCaptionedMp4).toHaveBeenCalledTimes(1);
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(3);
  expect(vi.mocked(URL.createObjectURL).mock.calls.filter(([blob]) => blob === output.blob)).toHaveLength(1);
  expect(URL.revokeObjectURL).not.toHaveBeenCalledWith("blob:verified-export");
  fireEvent.click(screen.getByRole("button", { name: "Discard download" }));
  expect(screen.queryByRole("button", { name: "Download again" })).not.toBeInTheDocument();
  view.unmount();
  expect(vi.mocked(URL.revokeObjectURL).mock.calls.filter(([url]) => url === "blob:verified-export")).toHaveLength(1);
});

it("starting a new export releases the old artifact and cancellation cannot restore it", async () => {
  await mountReady(); startExport();
  await act(async () => { flights[0].resolve(result()); });
  startExport();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:verified-export");
  expect(vi.mocked(URL.revokeObjectURL).mock.calls.filter(([url]) => url === "blob:verified-export")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Download again" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Cancel export" }));
  expect(flights[1].options.signal?.aborted).toBe(true);
  const cancelledOutput = result("cancelled output must never replace the previous verified artifact");
  await act(async () => { flights[1].resolve(cancelledOutput); });
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  expect(vi.mocked(URL.createObjectURL).mock.calls.some(([blob]) => blob === cancelledOutput.blob)).toBe(false);
  expect(vi.mocked(URL.revokeObjectURL).mock.calls.filter(([url]) => url === "blob:verified-export")).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "Download again" })).not.toBeInTheDocument();
});

it("reproduces premature synthetic metadata as video-unsupported, then enables only after committed source metadata", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, "src")!;
  vi.spyOn(HTMLMediaElement.prototype, "src", "set").mockImplementation(function (this: HTMLMediaElement, value: string) {
    descriptor.set!.call(this, value);
    // Force the old helper's event ordering before queued source state commits.
    fireEvent.loadedMetadata(this);
  });
  const view = render(<EditorClient />);
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Attach local fixture" })); });
  const video = view.container.querySelector("video")!;
  await waitFor(() => expect(screen.getByTestId("committed-source-stage")).toHaveAttribute("data-file", "local.mp4"));
  await waitFor(() => expect(screen.getByTestId("committed-source-stage")).toHaveTextContent("video-unsupported"));
  expect(view.container.querySelector(".cd-editor-root")).toHaveAttribute("data-font-status", "loaded");
  expect(Number.isNaN(video.duration)).toBe(true);
  expect(screen.getByRole("button", { name: "Export MP4" })).toBeDisabled();
  expect(exportCaptionedMp4).not.toHaveBeenCalled();
  console.info("EXPORT_SETUP_DISABLED_REASON", {
    stage: screen.getByTestId("committed-source-stage").textContent,
    sourceFileCommitted: true, browserDuration: "NaN", fonts: "loaded",
    exportStarted: false, buttonReasonAttribute: screen.getByRole("button", { name: "Export MP4" }).getAttribute("title"),
  });
  fireEvent.loadedMetadata(video);
  await waitFor(() => expect(screen.getByTestId("committed-source-stage")).toHaveTextContent("ready"));
  expect(screen.getByRole("button", { name: "Export MP4" })).toBeEnabled();
});

it("unmount releases the retained download URL exactly once", async () => {
  const view = await mountReady(); startExport();
  await act(async () => { flights[0].resolve(result()); });
  view.unmount();
  expect(vi.mocked(URL.revokeObjectURL).mock.calls.filter(([url]) => url === "blob:verified-export")).toHaveLength(1);
});

it("resource retry requires confirmation, then uses 720p/Medium without changing the default", async () => {
  await mountReady(); startExport();
  expect(flights[0].options).toMatchObject({ resolution: "original", quality: "high" });
  await act(async () => { flights[0].reject(new ExportError("OUT_OF_MEMORY")); });
  expect(exportCaptionedMp4).toHaveBeenCalledTimes(1);
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry at 720p/Medium" }));
  expect(screen.getByRole("dialog", { name: "Retry export at 720p/Medium" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(exportCaptionedMp4).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Retry at 720p/Medium" }));
  fireEvent.click(screen.getByRole("button", { name: "Retry export" }));
  expect(flights[1].options).toMatchObject({ resolution: "720p", quality: "medium" });
  await act(async () => { flights[1].resolve(result()); });
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem("captiondeck-export-settings-v1")).toContain('"resolution":"original"');
});

it("verification failure cannot retain output or request a download", async () => {
  await mountReady(); startExport();
  await act(async () => { flights[0].reject(new ExportError("VERIFICATION_FAILED")); });
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Download again" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Retry at 720p/Medium" })).not.toBeInTheDocument();
});

it("unsupported encoder offers a confirmed 720p/Medium retry without automatically re-encoding", async () => {
  await mountReady(); startExport();
  await act(async () => { flights[0].reject(new ExportError("UNSUPPORTED_ENCODER")); });
  expect(exportCaptionedMp4).toHaveBeenCalledTimes(1);
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Retry at 720p/Medium" }));
  expect(screen.getByRole("dialog", { name: "Retry export at 720p/Medium" })).toBeVisible();
  expect(exportCaptionedMp4).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Retry export" }));
  expect(flights[1].options).toMatchObject({ resolution: "720p", quality: "medium" });
  await act(async () => { flights[1].resolve(result()); });
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);
});

it.each(["VERIFICATION_TIMEOUT", "CANCELLED"] as const)("%s never downloads, retains an artifact or offers the resource retry action", async code => {
  await mountReady(); startExport();
  await act(async () => { flights[0].reject(new ExportError(code)); });
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Download again" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Retry at 720p/Medium" })).not.toBeInTheDocument();
});

it.each(["finish", "cancel", "failure", "unmount"] as const)("export beforeunload guard is idle-safe and removed on %s", async terminal => {
  const view = await mountReady();
  const before = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(before); expect(before.defaultPrevented).toBe(false);
  const add = vi.spyOn(window, "addEventListener");
  const remove = vi.spyOn(window, "removeEventListener");
  startExport();
  const active = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(active); expect(active.defaultPrevented).toBe(true);
  const addCalls = add.mock.calls as unknown as Array<[string, unknown, ...unknown[]]>;
  const listener = addCalls.find(([type]) => type === "beforeunload")?.[1];
  expect(listener).toBeDefined();
  if (terminal === "finish") await act(async () => { flights[0].resolve(result()); });
  if (terminal === "cancel") fireEvent.click(screen.getByRole("button", { name: "Cancel export" }));
  if (terminal === "failure") await act(async () => { flights[0].reject(new ExportError("EXPORT_FAILED")); });
  if (terminal === "unmount") view.unmount();
  const removeCalls = remove.mock.calls as unknown as Array<[string, unknown, ...unknown[]]>;
  expect(removeCalls.some(([type, callback]) => type === "beforeunload" && callback === listener)).toBe(true);
  const after = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(after); expect(after.defaultPrevented).toBe(false);
});
