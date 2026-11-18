// @vitest-environment jsdom
vi.mock("@/lib/supabase/client",()=>({createClient:()=>({auth:{getUser:vi.fn(async()=>({data:{user:{id:"owner"}},error:null})),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})}})}));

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
import { saveProjectDocument, getProjectSnapshot } from "@/lib/projects/projectPersistenceClient";
import {
  GENERIC_TRANSCRIPTION_ERROR_MESSAGE,
  resumeLatestTranscription,
  transcribeVideo,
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
vi.mock("@/components/editor/Timeline", async () => {
 const {CaptionTimingEditor}=await import("./CaptionTimingEditor");
 return {Timeline:({cues,selectedCueId,onSetCueTiming}:{cues:import("@/lib/captions/document").CaptionCue[];selectedCueId:string|null;onSetCueTiming:(id:string,start:number,end:number)=>string|null})=>{
  const selected=cues.find(cue=>cue.id===selectedCueId);return selected?<CaptionTimingEditor cue={selected} onCommit={(start,end)=>onSetCueTiming(selected.id,start,end)} onReset={()=>null}/>:null;
 }};
});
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
  cancelTranscription: vi.fn(async () => "cancelled"),
  resumeLatestTranscription: vi.fn(),
  transcribeVideo: vi.fn(),
  retryTranscription: vi.fn(),
}));
vi.mock("@/lib/media/sourceHandleStore", async original => ({
  ...(await original<typeof import("@/lib/media/sourceHandleStore")>()),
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
    sampleSha256: "a".repeat(64),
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
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  vi.mocked(saveProjectDocument).mockImplementation(async (_id, input) => ({
    kind: "saved",
    revision: input.expectedRevision + 1,
    changed: true,
    updatedAt: "2026-10-28T00:00:00Z",
  }));
  vi.mocked(resumeLatestTranscription).mockResolvedValue(null);
  vi.mocked(getProjectSnapshot).mockResolvedValue({kind:"loaded",snapshot:initial()});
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
async function attachLocalVideo() {
  fireEvent.click(screen.getByRole("button", { name: "Attach local fixture" }));
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Use this file anyway" }));
  await settle(800);
  const video = document.querySelector("video");
  if (video) fireEvent.loadedMetadata(video);
  await settle();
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
it("confirmed source selection saves bounded summary and identity and never auto-renames an owned project", async () => {
  mount(initial());
  await settle();
  fireEvent.click(screen.getByRole("button", { name: "Attach local fixture" }));
  await settle();
  expect(saveProjectDocument).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Use this file anyway"}));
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
  expect(input.sourceFingerprint).toMatchObject({version:"v1",sampleSha256:"a".repeat(64)});
  expect(JSON.stringify(input.document)).not.toMatch(/sampleSha256|blob:|videoCodec/);
  expect(JSON.stringify(input)).not.toContain("blob:");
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

it("does not flash transcribing while the latest-job lookup is in flight and stays idle when no job exists", async () => {
  let finishLookup!: (value: TranscriptionResult | null) => void;
  vi.mocked(resumeLatestTranscription).mockReturnValue(
    new Promise((resolve) => {
      finishLookup = resolve;
    }),
  );
  mount(initial("current", "Original captions"));
  await settle();
  expect(screen.queryByText(/Transcribing\. You can keep this page open/)).toBeNull();
  expect(screen.queryByText("from previously submitted audio; source not verified")).toBeNull();
  await act(async () => finishLookup(null));
  await settle();
  expect(screen.queryByText(/Transcribing\. You can keep this page open/)).toBeNull();
  expect(screen.queryByText("Couldn't check transcription status.")).toBeNull();
  expect(screen.queryByText("from previously submitted audio; source not verified")).toBeNull();
});
it("a failed latest-job lookup shows a retry line instead of a failed-job banner or old-audio note", async () => {
  vi.mocked(resumeLatestTranscription).mockRejectedValue(new Error("HTTP_500"));
  const { container } = mount(initial("current", "Original captions"));
  await settle();
  await settle();
  expect(screen.getByText("Couldn't check transcription status.")).toBeVisible();
  expect(container.querySelector(".cd-editor-root")).toHaveAttribute("data-transcription-lookup", "failed");
  expect(screen.queryByText(GENERIC_TRANSCRIPTION_ERROR_MESSAGE)).toBeNull();
  expect(screen.queryByText("from previously submitted audio; source not verified")).toBeNull();
  const callsBeforeRetry = vi.mocked(resumeLatestTranscription).mock.calls.length;
  vi.mocked(resumeLatestTranscription).mockResolvedValue(null);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await settle();
  await settle();
  expect(vi.mocked(resumeLatestTranscription).mock.calls.length).toBe(callsBeforeRetry + 1);
  expect(container.querySelector(".cd-editor-root")).toHaveAttribute("data-transcription-lookup", "idle");
  expect(screen.queryByText("Couldn't check transcription status.")).toBeNull();
  expect(screen.queryByText(GENERIC_TRANSCRIPTION_ERROR_MESSAGE)).toBeNull();
});
it("starting a transcription supersedes a failed lookup and still applies the job", async () => {
  vi.mocked(resumeLatestTranscription).mockRejectedValue(new Error("HTTP_500"));
  let finishTranscription!: (value: TranscriptionResult) => void;
  vi.mocked(transcribeVideo).mockImplementation(async (input) => {
    input.onProgress?.("transcribing");
    return new Promise((resolve) => {
      finishTranscription = resolve;
    });
  });
  const { container } = mount(initial("empty"));
  await settle();
  await settle();
  expect(screen.getByText("Couldn't check transcription status.")).toBeVisible();
  await attachLocalVideo();
  fireEvent.click(screen.getByRole("button", { name: "Transcribe Video" }));
  await settle();
  expect(screen.queryByText("Couldn't check transcription status.")).toBeNull();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  expect(container.querySelector(".cd-editor-root")).toHaveAttribute("data-transcription-lookup", "idle");
  await act(async () =>
    finishTranscription({
      status: "completed",
      jobId: "user-job",
      captions: [{ s: 0, e: 2, t: "Applied job" }],
    }),
  );
  await settle();
  expect(screen.getByLabelText("Caption 1 text")).toHaveValue("Applied job");
});
it("a superseded lookup never leaves the lookup state checking", async () => {
  let finishLookup!: (value: TranscriptionResult | null) => void;
  vi.mocked(resumeLatestTranscription).mockReturnValue(
    new Promise((resolve) => {
      finishLookup = resolve;
    }),
  );
  vi.mocked(transcribeVideo).mockImplementation(async (input) => {
    input.onProgress?.("transcribing");
    return new Promise(() => {});
  });
  const { container } = mount(initial("empty"));
  await settle();
  const root = container.querySelector(".cd-editor-root");
  expect(root).toHaveAttribute("data-transcription-lookup", "checking");
  await attachLocalVideo();
  fireEvent.click(screen.getByRole("button", { name: "Transcribe Video" }));
  await settle();
  expect(root).toHaveAttribute("data-transcription-lookup", "idle");
  await act(async () =>
    finishLookup({
      status: "completed",
      jobId: "late-lookup",
      captions: [{ s: 0, e: 2, t: "Late lookup" }],
    }),
  );
  await settle();
  expect(root).toHaveAttribute("data-transcription-lookup", "idle");
  expect(screen.queryByLabelText("Caption 1 text")).toBeNull();
});
it("a timed-out job shows its existing failure message", async () => {
  vi.mocked(resumeLatestTranscription).mockResolvedValue({
    status: "timed_out",
    jobId: "timed-out-job",
    retryAvailable: true,
    errorCode: "JOB_TIMED_OUT",
  });
  mount(initial("current", "Original captions"));
  await settle();
  expect(screen.getByText(GENERIC_TRANSCRIPTION_ERROR_MESSAGE)).toBeVisible();
  expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
});
it("a cancelled job shows its existing cancelled message", async () => {
  vi.mocked(resumeLatestTranscription).mockResolvedValue({
    status: "cancelled",
    jobId: "cancelled-job",
    retryAvailable: false,
  });
  mount(initial("current", "Original captions"));
  await settle();
  expect(screen.getByText("Transcription cancelled. You can start a new job.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
});
it("cancelling a resumed job ignores a late progress callback", async () => {
  let lateProgress: (() => void) | undefined;
  vi.mocked(resumeLatestTranscription).mockImplementation(async (_projectId, deps) => {
    deps?.onJob?.("resumed-job");
    deps?.onProgress?.("transcribing");
    lateProgress = () => deps?.onProgress?.("transcribing");
    return new Promise<TranscriptionResult | null>(() => {});
  });
  const { container } = mount(initial("current", "Original captions"));
  await settle();
  expect(screen.getByText(/Transcribing\. You can keep this page open/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Cancel transcription" }));
  await settle();
  expect(screen.getByText("Transcription cancelled. You can start a new job.")).toBeVisible();
  expect(container.querySelector(".cd-editor-root")).toHaveAttribute("data-transcription-lookup", "idle");
  await act(async () => lateProgress?.());
  await settle();
  expect(screen.getByText("Transcription cancelled. You can start a new job.")).toBeVisible();
  expect(screen.queryByText(/Transcribing\. You can keep this page open/)).toBeNull();
});
it("a real failed job still shows its server message", async () => {
  vi.mocked(resumeLatestTranscription).mockResolvedValue({
    status: "failed",
    jobId: "failed-job",
    retryAvailable: true,
    errorCode: "PROVIDER_UNAVAILABLE",
  });
  mount(initial("current", "Original captions"));
  await settle();
  expect(screen.getByText("The transcription service is temporarily unavailable. Please try again.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Try again" })).toBeVisible();
  expect(screen.queryByText("from previously submitted audio; source not verified")).toBeNull();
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
  expect(screen.getByText("from previously submitted audio; source not verified",{exact:true})).toHaveClass("cd-source-audio-notice");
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
  expect(screen.getByRole("dialog")).toHaveTextContent("source not verified");
  fireEvent.click(screen.getByRole("button", { name: "Apply previously submitted audio" }));
  await settle();
  expect(screen.getByLabelText("Caption 1 text")).toHaveValue(
    "Replacement captions",
  );
  expect(screen.getByText("from previously submitted audio; source not verified",{exact:true})).toHaveClass("cd-source-audio-notice");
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

it("source-unavailable editing retains captions, enables owned SRT and gates keyboard playback",async()=>{
 const play=vi.spyOn(HTMLMediaElement.prototype,"play").mockResolvedValue();mount(initial("current","Retain me"));await settle();
 expect(screen.getByLabelText("Caption 1 text")).toHaveValue("Retain me");expect(screen.getByRole("button",{name:/^Play$/})).toBeDisabled();expect(screen.getByRole("button",{name:"Export MP4"})).toBeDisabled();
 expect(screen.getByRole("button",{name:"Import SRT"})).not.toBeDisabled();fireEvent.keyDown(document.body,{code:"Space",key:" "});expect(play).not.toHaveBeenCalled();
});
it("an empty source-less project has an explicit two-second new-cue edit range",async()=>{
 mount(initial());await settle();fireEvent.click(screen.getByRole("button",{name:"+ Add Caption"}));await settle(800);
 const doc=vi.mocked(saveProjectDocument).mock.calls[0][1].document;expect(doc.cues).toHaveLength(1);expect(doc.cues[0].endMs).toBe(2000);expect(screen.getByRole("button",{name:/^Play$/})).toBeDisabled();
});
it("shorter-source keep-all retains cue/word timing and manual retiming clears the warning",async()=>{
 const project=initial("current","Keep all words");project.document={...project.document,cues:fromTranscriptionResult([{s:0,e:4,t:"Keep all words"}])};const original=JSON.stringify(project.document.cues);
 const {container}=mount(project);await settle();fireEvent.click(screen.getByRole("button",{name:"Attach local fixture"}));await settle();fireEvent.click(screen.getByRole("button",{name:"Use this file anyway"}));
 expect(screen.getByRole("dialog")).toHaveTextContent("All captions will be retained");fireEvent.click(screen.getByRole("button",{name:"Keep all captions and review timing"}));await settle();
 fireEvent.loadedMetadata(container.querySelector("video")!);await settle(800);expect(screen.getByText(/MP4 export is disabled/)).toBeVisible();
 expect(JSON.stringify(vi.mocked(saveProjectDocument).mock.calls[0][1].document.cues)).toBe(original);
 fireEvent.click(screen.getByRole("button",{name:"Review caption: Keep all words"}));await settle();
 const end=screen.getByLabelText("Caption end time");fireEvent.change(end,{target:{value:"2.000"}});fireEvent.keyDown(end,{key:"Enter"});await settle(800);
 expect(screen.queryByText(/MP4 export is disabled/)).toBeNull();expect(vi.mocked(saveProjectDocument).mock.calls.at(-1)![1].document.cues[0].originalTiming).toEqual({startMs:0,endMs:4000});
});
it("a completed job arriving after a source binding is offered and never auto-applied",async()=>{
 let complete!:(result:TranscriptionResult)=>void;vi.mocked(resumeLatestTranscription).mockImplementationOnce(()=>new Promise(resolve=>{complete=resolve;}));
 mount(initial());await settle();fireEvent.click(screen.getByRole("button",{name:"Attach local fixture"}));await settle();fireEvent.click(screen.getByRole("button",{name:"Use this file anyway"}));await settle();
 complete({status:"completed",jobId:"old",captions:[{s:0,e:1,t:"Old audio"}]});await settle();
 expect(screen.queryByLabelText("Caption 1 text")).toBeNull();expect(screen.getByText("A transcription is available.")).toBeVisible();
});
