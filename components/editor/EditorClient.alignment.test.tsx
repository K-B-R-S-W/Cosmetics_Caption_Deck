// @vitest-environment jsdom
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: "owner" } }, error: null })),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe() {} } },
      }),
    },
  }),
}));

import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import type { EditableProject } from "@/lib/projects/projectSaveCoordinator";
import {
  createProjectDocument,
  DEFAULT_GLOBAL_STYLE,
  fromTranscriptionResult,
} from "@/lib/captions/document";
import { ExportError } from "@/lib/export/exportErrors";
import type { ExportOptions, ExportResult } from "@/lib/export/mediabunnyExporter";
import { exportCaptionedMp4 } from "@/lib/export/mediabunnyExporter";

import { EditorClient } from "./EditorClient";

const alignment = vi.hoisted(() => ({
  state: null as
    | "none"
    | "queued"
    | "aligning"
    | "completed"
    | "failed"
    | "expired"
    | "cancelled"
    | null,
  inProgress: false,
}));
const reconnectMock = vi.hoisted(() => ({
  attach: null as
    | null
    | ((
      candidate: import("@/lib/media/sourceReconnect").SourceCandidate,
      bind: boolean,
    ) => void),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("@/components/editor/useAlignmentProgress", () => ({
  useAlignmentProgress: () => ({
    state: alignment.state,
    dismissed: false,
    start: vi.fn(),
    dismiss: vi.fn(),
    abortPolling: vi.fn(),
    inProgress: alignment.inProgress,
    completionSignal: 0,
  }),
}));
vi.mock("@/components/editor/useReadyTitle", () => ({ useReadyTitle: vi.fn() }));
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
vi.mock("@/components/editor/useSourceReconnect", () => ({
  useSourceReconnect: (
    _project: unknown,
    _account: unknown,
    callbacks: {
      attach: (
        candidate: import("@/lib/media/sourceReconnect").SourceCandidate,
        bind: boolean,
      ) => void;
    },
  ) => {
    reconnectMock.attach = callbacks.attach;
    return {
      coordinator: {
        beginPointer: vi.fn(),
        endPointer: vi.fn(),
        sessionInvalidated: vi.fn(),
        pick: vi.fn(),
        disconnect: vi.fn(),
        cancel: vi.fn(),
        retryAccess: vi.fn(),
        confirm: vi.fn(),
        keepAll: vi.fn(),
        forgetLegacy: vi.fn(),
      },
      state: { phase: "unavailable" },
      signOutStart: vi.fn(),
      signOutFailed: vi.fn(async () => {}),
      signOutSuccess: vi.fn(async () => {}),
    };
  },
}));
vi.mock("@/components/editor/VideoStage", () => ({
  VideoStage: ({ onFileSelect }: { onFileSelect: (file: File) => void }) => (
    <button
      onClick={() =>
        onFileSelect(new File(["fixture"], "local.mp4", { type: "video/mp4" }))
      }
    >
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
      container: "video/mp4",
      duration: 20,
      width: 1080,
      height: 1920,
      rotation: 0,
      videoCodec: "avc",
      audioCodec: "aac",
      videoDecodable: true,
      audioDecodable: true,
    },
  })),
}));
vi.mock("@/lib/media/sourceFingerprint", () => ({
  createSourceFingerprint: vi.fn(async () => ({
    version: "v1",
    size: 7,
    lastModified: 0,
    duration: 20,
    width: 1080,
    height: 1920,
    rotation: 0,
    videoCodec: "avc",
    audioCodec: "aac",
    sampleSha256: "a".repeat(64),
  })),
}));
vi.mock("@/lib/media/waveformClient", () => ({
  loadWaveformPeaks: vi.fn(() => new Promise(() => {})),
}));
vi.mock("@/lib/media/sourceHandleStore", async (original) => ({
  ...(await original<typeof import("@/lib/media/sourceHandleStore")>()),
  recoverSourceFile: vi.fn(async () => ({ status: "fallback" })),
  chooseSourceFile: vi.fn(),
  saveSourceHandle: vi.fn(async () => {}),
  clearSourceHandle: vi.fn(async () => {}),
}));
vi.mock("@/lib/transcription/client", async (original) => ({
  ...(await original<typeof import("@/lib/transcription/client")>()),
  resumeLatestTranscription: vi.fn(() => new Promise<never>(() => {})),
  transcribeVideo: vi.fn(),
  cancelTranscription: vi.fn(async () => "cancelled"),
  retryTranscription: vi.fn(),
}));
vi.mock("@/lib/export/mediabunnyExporter", () => ({
  exportCaptionedMp4: vi.fn(),
}));

const flights: Array<{
  options: ExportOptions;
  resolve: (result: ExportResult) => void;
  reject: (error: unknown) => void;
}> = [];

const result = (): ExportResult => ({
  verified: true,
  blob: new Blob(["export"], { type: "video/mp4" }),
  audioPacketsCopied: 1,
  audioTrackFound: true,
  audioCodec: "aac",
  audioConverted: false,
  durationSec: 20,
  frameCount: 480,
  elapsedSec: 2,
  verifyMs: 12,
  speedMultiplier: 10,
  outputWidth: 1080,
  outputHeight: 1920,
  bitrate: 12_000_000,
  rotation: 0,
});

beforeEach(() => {
  alignment.state = null;
  alignment.inProgress = false;
  flights.length = 0;
  localStorage.clear();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  Object.defineProperty(URL, "createObjectURL", {
    configurable: true,
    value: vi.fn((blob: Blob) =>
      blob instanceof File ? "blob:local-fixture" : "blob:export"
    ),
  });
  Object.defineProperty(URL, "revokeObjectURL", {
    configurable: true,
    value: vi.fn(),
  });
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value() {
      this.open = true;
    },
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value() {
      this.open = false;
    },
  });
  vi.mocked(exportCaptionedMp4).mockImplementation(
    (options) =>
      new Promise((resolve, reject) => {
        flights.push({ options, resolve, reject });
      }),
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function mountReady(
  element = <EditorClient />,
  useReconnect = false,
) {
  const view = render(element);
  if (useReconnect) {
    await waitFor(() => expect(reconnectMock.attach).not.toBeNull());
    act(() => {
      reconnectMock.attach!({
        file: new File(["fixture"], "local.mp4", { type: "video/mp4" }),
        metadata: {
          container: "video/mp4",
          duration: 20,
          width: 1080,
          height: 1920,
          rotation: 0,
          videoCodec: "avc",
          audioCodec: "aac",
          videoDecodable: true,
          audioDecodable: true,
        },
        identity: {
          version: "v1",
          size: 7,
          lastModified: 0,
          duration: 20,
          width: 1080,
          height: 1920,
          rotation: 0,
          videoCodec: "avc",
          audioCodec: "aac",
          sampleSha256: "a".repeat(64),
        },
        summary: {},
      }, false);
    });
  } else {
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Attach local fixture" }),
      );
    });
  }
  const video = view.container.querySelector("video")!;
  await waitFor(() =>
    expect(video).toHaveAttribute("src", "blob:local-fixture")
  );
  fireEvent.loadedMetadata(video);
  await waitFor(() =>
    expect(screen.getByLabelText("Video scrubber")).toBeEnabled()
  );
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Export MP4" })).toBeEnabled()
  );
  return view;
}

function setAlignment(
  state: typeof alignment.state,
  inProgress: boolean,
) {
  alignment.state = state;
  alignment.inProgress = inProgress;
}

it.each(["queued", "aligning"] as const)(
  "disables Export with a visible reason while %s",
  async (state) => {
    const view = await mountReady();
    setAlignment(state, true);
    view.rerender(<EditorClient />);

    const button = screen.getByRole("button", { name: "Export MP4" });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("title", "Waiting for word timing");
    expect(
      screen.getByText("Waiting for word timing", { selector: "span" }),
    ).toBeVisible();
    expect(screen.getByTestId("alignment-banner")).toBeVisible();
  },
);

it.each(["completed", "failed", "expired", "cancelled", null] as const)(
  "releases the export gate for %s",
  async (state) => {
    const view = await mountReady();
    setAlignment(state, false);
    view.rerender(<EditorClient />);

    expect(screen.getByRole("button", { name: "Export MP4" })).toBeEnabled();
    expect(screen.queryByText("Waiting for word timing")).not.toBeInTheDocument();
  },
);

it("exports while alignment is still running after choosing not to wait", async () => {
  const view = await mountReady();
  setAlignment("aligning", true);
  view.rerender(<EditorClient />);
  expect(screen.getByRole("button", { name: "Export MP4" })).toBeDisabled();

  fireEvent.click(screen.getByRole("button", { name: "Export without word timing" }));
  expect(screen.getByRole("dialog", { name: "Export MP4" })).toBeVisible();
  expect(screen.getByTestId("alignment-banner")).toHaveTextContent(
    "You can export now. Word timing will still be applied if it finishes.",
  );
  fireEvent.click(screen.getByRole("button", { name: /^Export$/ }));
  expect(flights).toHaveLength(1);
  await act(async () => {
    flights[0].resolve(result());
  });
  expect(screen.getByRole("button", { name: "Export MP4" })).toBeEnabled();
});

it("blocks the ExportOptionsDialog confirm path when alignment starts", async () => {
  const view = await mountReady();
  fireEvent.click(screen.getByRole("button", { name: "Export MP4" }));
  const dialog = screen.getByRole("dialog", { name: "Export MP4" });

  setAlignment("aligning", true);
  view.rerender(<EditorClient />);
  fireEvent.click(
    screen.getByRole("button", { name: /^Export$/ }),
  );

  expect(exportCaptionedMp4).not.toHaveBeenCalled();
  expect(dialog).not.toBeInTheDocument();
  expect(
    screen.getByText("Waiting for word timing", { selector: ".cd-notice-text" }),
  ).toBeVisible();
});

it("blocks the legacy fallback confirmation path when alignment starts", async () => {
  const legacyProject: EditableProject = {
    id: "11111111-1111-4111-8111-000000000001",
    title: "Legacy project",
    revision: 1,
    updatedAt: "2026-11-18T00:00:00Z",
    status: "draft",
    sourceMetadata: {},
    kind: "current",
    document: createProjectDocument({
      cues: fromTranscriptionResult([{ s: 0, e: 2, t: "ඌ" }], () => "legacy-1"),
      globalStyle: {
        ...DEFAULT_GLOBAL_STYLE,
        sinhalaRendering: "fm-abhaya",
      },
    }),
  };
  const view = await mountReady(
    <EditorClient
      loadedProject={legacyProject}
      projectId={legacyProject.id}
      accountId="owner"
    />,
    true,
  );
  fireEvent.click(screen.getByRole("button", { name: "Export MP4" }));
  expect(
    screen.getByRole("dialog", { name: "Export with Unicode fallback?" }),
  ).toBeVisible();

  setAlignment("queued", true);
  view.rerender(
    <EditorClient
      loadedProject={legacyProject}
      projectId={legacyProject.id}
      accountId="owner"
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Export with Unicode fallback" }),
  );

  expect(exportCaptionedMp4).not.toHaveBeenCalled();
  expect(
    screen.getByText("Waiting for word timing", { selector: ".cd-notice-text" }),
  ).toBeVisible();
});

it("disables export recovery retry while alignment is in progress and re-enables it after", async () => {
  const view = await mountReady();
  fireEvent.click(screen.getByRole("button", { name: "Export MP4" }));
  fireEvent.click(screen.getByRole("button", { name: /^Export$/ }));
  expect(flights).toHaveLength(1);

  await act(async () => {
    flights[0].reject(new ExportError("OUT_OF_MEMORY"));
  });
  expect(
    screen.getByRole("button", { name: "Retry at 720p/Medium" }),
  ).toBeEnabled();

  setAlignment("aligning", true);
  view.rerender(<EditorClient />);
  expect(
    screen.getByRole("button", { name: "Retry at 720p/Medium" }),
  ).toBeDisabled();
  expect(exportCaptionedMp4).toHaveBeenCalledTimes(1);

  setAlignment("completed", false);
  view.rerender(<EditorClient />);
  expect(
    screen.getByRole("button", { name: "Retry at 720p/Medium" }),
  ).toBeEnabled();
  fireEvent.click(
    screen.getByRole("button", { name: "Retry at 720p/Medium" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Retry export" }));
  expect(flights).toHaveLength(2);
  await act(async () => {
    flights[1].resolve(result());
  });
});
