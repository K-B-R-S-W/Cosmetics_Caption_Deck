// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorClient } from "./EditorClient";
import {
  createProjectDocument,
  fromTranscriptionResult,
} from "@/lib/captions/document";
import type { EditableProject } from "@/lib/projects/projectSaveCoordinator";
import { saveProjectDocument } from "@/lib/projects/projectPersistenceClient";
import {
  resumeLatestTranscription,
  type TranscriptionResult,
} from "@/lib/transcription/client";
import { recoverSourceFile } from "@/lib/media/sourceHandleStore";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/auth/AccountMenu", () => ({ AccountMenu: () => null }));
vi.mock("@/components/editor/VideoStage", () => ({
  VideoStage: ({ onFileSelect }: { onFileSelect: (file: File) => void }) => (
    <button
      onClick={() =>
        onFileSelect(new File(["local"], "attached.mp4", { type: "video/mp4" }))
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
vi.mock("@/lib/projects/projectPersistenceClient", () => ({
  saveProjectDocument: vi.fn(),
  getProjectSnapshot: vi.fn(),
}));
vi.mock("@/lib/transcription/client", async (original) => ({
  ...(await original<typeof import("@/lib/transcription/client")>()),
  resumeLatestTranscription: vi.fn(),
}));
vi.mock("@/lib/media/sourceHandleStore", () => ({
  recoverSourceFile: vi.fn(),
  chooseSourceFile: vi.fn(),
  saveSourceHandle: vi.fn(async () => {}),
  clearSourceHandle: vi.fn(async () => {}),
}));
vi.mock("@/lib/media/sourceProbe", () => ({
  probeSource: vi.fn(async () => ({
    ok: true,
    metadata: {
      container: "video/mp4",
      duration: 2,
      width: 1920,
      height: 1080,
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
    size: 5,
    lastModified: 0,
    duration: 2,
    width: 1920,
    height: 1080,
    rotation: 0,
    videoCodec: "avc",
    audioCodec: "aac",
    sampleSha256: "synthetic",
  })),
}));
vi.mock("@/lib/media/waveformClient", () => ({
  loadWaveformPeaks: vi.fn(() => new Promise(() => {})),
}));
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
Object.defineProperty(URL, "createObjectURL", {
  configurable: true,
  value: () => "blob:local-fixture",
});
Object.defineProperty(URL, "revokeObjectURL", {
  configurable: true,
  value: () => {},
});
const initial = (
  kind: "empty" | "current" = "empty",
  text?: string,
): EditableProject => ({
  id: "11111111-1111-4111-8111-000000000001",
  title: "Owned title",
  revision: 1,
  updatedAt: "2026-10-28T00:00:00Z",
  status: "draft",
  sourceMetadata: {},
  kind,
  document: createProjectDocument(
    text ? { cues: fromTranscriptionResult([{ s: 0, e: 2, t: text }]) } : {},
  ),
});
beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
  vi.mocked(saveProjectDocument).mockImplementation(async (_id, input) => ({
    kind: "saved",
    revision: input.expectedRevision + 1,
    changed: true,
    updatedAt: "2026-10-28T00:00:00Z",
  }));
  vi.mocked(resumeLatestTranscription).mockResolvedValue(null);
  vi.mocked(recoverSourceFile).mockResolvedValue({ status: "fallback" });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const settle = async (time = 0) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(time);
  });
function mount(project: EditableProject) {
  return render(
    <EditorClient
      key={project.id}
      loadedProject={project}
      projectId={project.id}
      accountId="owner"
    />,
  );
}
it.each(["empty", "current"] as const)(
  "hydrates %s with loaded title and empty history without PUT",
  async (kind) => {
    mount(initial(kind));
    await settle(5000);
    expect(screen.getByLabelText("Project title")).toHaveValue("Owned title");
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
    expect(screen.getByText("Saved", { exact: true })).toBeVisible();
    expect(saveProjectDocument).not.toHaveBeenCalled();
  },
);
it("hydrates real current captions, edits through the reducer and saves only committed Unicode", async () => {
  mount(initial("current", "Saved text"));
  await settle();
  expect(screen.getByLabelText("Caption 1 text")).toHaveValue("Saved text");
  fireEvent.change(screen.getByLabelText("Caption 1 text"), {
    target: { value: "Updated \u0dc3\u0dd2\u0d82\u0dc4\u0dbd" },
  });
  await settle(800);
  expect(saveProjectDocument).toHaveBeenCalledTimes(1);
  expect(
    vi.mocked(saveProjectDocument).mock.calls[0][1].document.cues[0].text,
  ).toBe("Updated \u0dc3\u0dd2\u0d82\u0dc4\u0dbd");
});
it("invalid title stays typed and linked to an error while captions remain editable", async () => {
  mount(initial("current", "Saved text"));
  await settle();
  fireEvent.change(screen.getByLabelText("Project title"), {
    target: { value: "" },
  });
  expect(screen.getByLabelText("Project title")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  expect(screen.getByLabelText("Project title")).toHaveAccessibleDescription(
    "Enter a title of 1 to 120 characters",
  );
  fireEvent.change(screen.getByLabelText("Caption 1 text"), {
    target: { value: "Still editable" },
  });
  await settle(5000);
  expect(saveProjectDocument).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Project title"), {
    target: { value: "Fixed" },
  });
  await settle(800);
  expect(vi.mocked(saveProjectDocument).mock.calls[0][1]).toMatchObject({
    title: "Fixed",
    document: { cues: [{ text: "Still editable" }] },
  });
});
it("the local editor retains prototype captions and has no save indicator or persistence", async () => {
  render(<EditorClient />);
  await settle();
  expect(screen.getByLabelText("Caption 1 text")).toHaveValue(
    "Welcome to Cosmetics.lk",
  );
  fireEvent.change(screen.getByLabelText("Project title"), {
    target: { value: "Local" },
  });
  await settle(5000);
  expect(document.querySelector(".cd-owned-save")).toBeNull();
  expect(saveProjectDocument).not.toHaveBeenCalled();
});
it.each(["current", "empty-edited", "empty-untouched"])(
  "gates resumed results at arrival for %s",
  async (mode) => {
    let finish!: (value: TranscriptionResult) => void;
    vi.mocked(resumeLatestTranscription).mockReturnValue(
      new Promise((done) => {
        finish = done;
      }),
    );
    mount(initial(mode === "current" ? "current" : "empty"));
    await settle();
    if (mode === "empty-edited")
      fireEvent.change(screen.getByLabelText("Project title"), {
        target: { value: "My committed edit" },
      });
    await act(async () =>
      finish({
        status: "completed",
        jobId: "22222222-2222-4222-8222-000000000001",
        captions: [{ s: 0, e: 2, t: "Job replay" }],
      }),
    );
    if (mode === "empty-untouched")
      expect(screen.getByLabelText("Caption 1 text")).toHaveValue("Job replay");
    else expect(screen.queryByLabelText("Caption 1 text")).toBeNull();
  },
);
it("explicit source selection saves only summary fields and never auto-renames an owned project", async () => {
  mount(initial());
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Attach local fixture" }));
  await settle();
  await settle(800);
  const input = vi.mocked(saveProjectDocument).mock.calls[0][1];
  expect(input.title).toBe("Owned title");
  expect(input.sourceMetadata).toEqual({
    fileName: "attached.mp4",
    duration: 2,
    width: 1920,
    height: 1080,
    container: "video/mp4",
  });
  expect(JSON.stringify(input)).not.toMatch(/sampleSha256|blob:|videoCodec/);
});
it("recovery does not change the loaded title/summary or enqueue a save", async () => {
  vi.mocked(recoverSourceFile).mockResolvedValue({
    status: "recovered",
    file: new File(["local"], "recovered.mp4"),
    handle: {},
  } as never);
  const project = { ...initial(), sourceMetadata: { fileName: "old.mp4" } };
  mount(project);
  await settle(5000);
  expect(screen.getByLabelText("Project title")).toHaveValue("Owned title");
  expect(saveProjectDocument).not.toHaveBeenCalled();
});

it("offers a completed saved-project job once; cancel/dismiss preserve captions and confirm is undoable", async () => {
  vi.mocked(resumeLatestTranscription).mockResolvedValue({
    status: "completed",
    jobId: "completed-job",
    captions: [{ s: 0, e: 2, t: "Replacement captions" }],
  });
  mount(initial("current", "Original captions"));
  await settle();
  expect(screen.getByText("A transcription is available.")).toBeVisible();
  expect(screen.getByLabelText("Caption 1 text")).toHaveValue(
    "Original captions",
  );
  const open = () =>
    fireEvent.click(
      screen.getByRole("button", {
        name: "Replace captions with transcription",
      }),
    );
  open();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(screen.getByLabelText("Caption 1 text")).toHaveValue(
    "Original captions",
  );
  open();
  fireEvent.click(screen.getByRole("button", { name: "Replace captions" }));
  await settle();
  expect(screen.getByLabelText("Caption 1 text")).toHaveValue(
    "Replacement captions",
  );
  expect(screen.queryByText("A transcription is available.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await settle();
  expect(screen.getByLabelText("Caption 1 text")).toHaveValue(
    "Original captions",
  );
  fireEvent.change(screen.getByLabelText("Project title"), {
    target: { value: "Another render" },
  });
  await settle(800);
  expect(screen.queryByText("A transcription is available.")).toBeNull();
  expect(resumeLatestTranscription).toHaveBeenCalledTimes(1);
});
it("IME composition prevents owned writes until the committed input releases its hold", async () => {
  mount(initial("current", "Original"));
  await settle();
  const input = screen.getByLabelText("Caption 1 text");
  fireEvent.compositionStart(input);
  fireEvent.change(input, { target: { value: "Composing" } });
  await settle(3000);
  expect(saveProjectDocument).not.toHaveBeenCalled();
  fireEvent.compositionEnd(input);
  await settle(800);
  expect(saveProjectDocument).toHaveBeenCalledOnce();
  expect(
    vi.mocked(saveProjectDocument).mock.calls[0][1].document.cues[0].text,
  ).toBe("Composing");
});
it("dismissed job offers remain dismissed across subsequent editor updates", async () => {
  vi.mocked(resumeLatestTranscription).mockResolvedValue({
    status: "completed",
    jobId: "completed-job",
    captions: [{ s: 0, e: 2, t: "Replacement" }],
  });
  mount(initial("current", "Original"));
  await settle();
  fireEvent.click(
    screen.getByRole("button", { name: "Dismiss transcription notice" }),
  );
  fireEvent.change(screen.getByLabelText("Project title"), {
    target: { value: "Edited" },
  });
  await settle(800);
  expect(screen.queryByText("A transcription is available.")).toBeNull();
  expect(screen.getByLabelText("Caption 1 text")).toHaveValue("Original");
});
