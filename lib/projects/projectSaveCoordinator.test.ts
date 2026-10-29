import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createProjectDocument,
  fromTranscriptionResult,
} from "@/lib/captions/document";
import {
  ProjectSaveCoordinator,
  type EditableProject,
  type SaveDraft,
  type SaveDependencies,
} from "./projectSaveCoordinator";
const metadata = {};
const initial: EditableProject = {
  id: "11111111-1111-4111-8111-000000000001",
  title: "Title",
  revision: 1,
  updatedAt: "2026-10-28T00:00:00Z",
  status: "draft",
  sourceMetadata: metadata,
  kind: "empty",
  document: createProjectDocument(),
};
const draft = (text: string): SaveDraft => ({
  document: createProjectDocument({
    cues: fromTranscriptionResult([{ s: 0, e: 2, t: text }]),
  }),
  title: "Title",
  sourceMetadata: metadata,
});
const baseline = {
  document: initial.document,
  title: initial.title,
  sourceMetadata: metadata,
};
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
function setup() {
  const save = vi.fn<SaveDependencies["save"]>(async (_id, input) => ({
    kind: "saved",
    changed: true,
    revision: input.expectedRevision + 1,
    updatedAt: initial.updatedAt,
  }));
  const load = vi
    .fn<SaveDependencies["load"]>()
    .mockResolvedValue({ kind: "loaded", snapshot: initial });
  const prepare = vi.fn((value: SaveDraft) =>
    JSON.parse(
      JSON.stringify({
        ...value,
        document: { ...value.document, selectedCueId: null, timelineZoom: 1 },
      }),
    ),
  );
  const coordinator = new ProjectSaveCoordinator(initial, {
    save,
    load,
    prepare,
  });
  return { coordinator, save, load, prepare };
}
const tick = (time = 800) => vi.advanceTimersByTimeAsync(time);
beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe("autosave coordinator", () => {
  it("unavailable is terminal across retry, online, more edits and failed sign-out recovery", async () => {
    const { coordinator:c,save }=setup();save.mockResolvedValue({kind:"not-found"});
    c.observe(draft("retained"));await tick();expect(c.getSnapshot().status).toBe("unavailable");
    c.retry();c.setOnline(false);c.setOnline(true);c.observe(draft("still local"));
    c.haltForSignOut();c.resumeAfterFailedSignOut();c.flush();
    expect(await c.flushAndWait()).toBe("failed");await tick(20000);
    expect(save).toHaveBeenCalledOnce();expect(c.getSnapshot()).toEqual({status:"unavailable",unsaved:true});
  });
  it("not-found during conflict reconciliation becomes unavailable rather than retrying", async () => {
    const {coordinator:c,save,load}=setup();save.mockResolvedValue({kind:"conflict"});load.mockResolvedValue({kind:"not-found"});
    c.observe(draft("keep"));await tick(20000);expect(c.getSnapshot().status).toBe("unavailable");expect(save).toHaveBeenCalledOnce();
  });
  it("a late save cannot acknowledge a project after a deletion fence",async()=>{
    const {coordinator:c,save}=setup();const pending=deferred<Awaited<ReturnType<SaveDependencies["save"]>>>();save.mockReturnValue(pending.promise);
    c.observe(draft("draft"));await tick();c.markUnavailable();pending.resolve({kind:"saved",revision:2,updatedAt:initial.updatedAt,changed:true});await tick();expect(c.getSnapshot().status).toBe("unavailable");
  });
  it("does not bind browser timer globals to the coordinator instance", async () => {
    const schedule = globalThis.setTimeout,
      cancel = globalThis.clearTimeout;
    vi.stubGlobal(
      "setTimeout",
      function (this: unknown, work: () => void, delay: number) {
        expect(this).toBeUndefined();
        return schedule(work, delay);
      },
    );
    vi.stubGlobal(
      "clearTimeout",
      function (this: unknown, timer: ReturnType<typeof setTimeout>) {
        expect(this).toBeUndefined();
        cancel(timer);
      },
    );
    const { coordinator: c, save } = setup();
    c.observe(draft("first"));
    c.observe(draft("second"));
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
  });
  it("never writes on sentinel/current hydration or view-only changes", async () => {
    const { coordinator: c, save, prepare } = setup();
    c.observe(baseline);
    c.observe({
      ...baseline,
      document: { ...initial.document, selectedCueId: null, timelineZoom: 8 },
    });
    await tick(5000);
    expect(c.getSnapshot()).toEqual({ status: "saved", unsaved: false });
    expect(save).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    const current = new ProjectSaveCoordinator(
      { ...initial, kind: "current" },
      { save, load: vi.fn() },
    );
    current.observe(baseline);
    await tick();
    expect(save).not.toHaveBeenCalled();
  });
  it("coalesces many edits and does not capture/serialize until the last debounce expires", async () => {
    const { coordinator: c, save, prepare } = setup();
    for (let index = 0; index < 100; index++) {
      c.observe(draft(`edit ${index}`));
      expect(prepare).not.toHaveBeenCalled();
      await tick(5);
    }
    await tick(794);
    expect(save).not.toHaveBeenCalled();
    await tick(1);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][1].document.cues[0].text).toBe("edit 99");
    expect(c.getSnapshot().status).toBe("saved");
  });
  it("holds one immutable in-flight snapshot plus only the newest pending generation", async () => {
    const { coordinator: c, save, prepare } = setup();
    const first = deferred<Awaited<ReturnType<SaveDependencies["save"]>>>();
    save.mockReturnValueOnce(first.promise);
    c.observe(draft("first"));
    await tick();
    const sent = save.mock.calls[0][1];
    expect(Object.isFrozen(sent)).toBe(true);
    expect(Object.isFrozen(sent.document.cues)).toBe(true);
    c.observe(draft("second"));
    await tick();
    c.observe(draft("newest"));
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
    expect(sent.document.cues[0].text).toBe("first");
    expect(prepare).toHaveBeenCalledTimes(3);
    first.resolve({
      kind: "saved",
      revision: 2,
      updatedAt: initial.updatedAt,
      changed: true,
    });
    await tick(0);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][1].expectedRevision).toBe(2);
    expect(save.mock.calls[1][1].document.cues[0].text).toBe("newest");
    expect(c.getSnapshot().status).toBe("saved");
  });
  it("an old ACK never marks a newer unprepared edit saved", async () => {
    const { coordinator: c, save } = setup();
    const first = deferred<Awaited<ReturnType<SaveDependencies["save"]>>>();
    save.mockReturnValueOnce(first.promise);
    c.observe(draft("first"));
    await tick();
    c.observe(draft("newest"));
    first.resolve({
      kind: "saved",
      revision: 2,
      updatedAt: initial.updatedAt,
      changed: true,
    });
    await tick(0);
    expect(c.getSnapshot().unsaved).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
    await tick();
    expect(save).toHaveBeenCalledTimes(2);
  });
  it("undo to acknowledged data is clean, including structurally equal/key-reordered objects", async () => {
    const { coordinator: c, save } = setup();
    const edited = draft("saved");
    c.observe(edited);
    await tick();
    c.observe(draft("temporary"));
    c.observe(edited);
    expect(c.getSnapshot().status).toBe("saved");
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
    c.observe({
      ...edited,
      document: Object.fromEntries(
        Object.entries(JSON.parse(JSON.stringify(edited.document))).reverse(),
      ) as SaveDraft["document"],
      sourceMetadata: {},
    });
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot().status).toBe("saved");
  });
  it("normalizes only view fields and validates title in the atomic snapshot", async () => {
    const { coordinator: c, save } = setup();
    const edit = draft("content");
    c.observe({
      ...edit,
      title: "  Renamed  ",
      document: {
        ...edit.document,
        selectedCueId: edit.document.cues[0].id,
        timelineZoom: 8,
      },
    });
    await tick();
    expect(save.mock.calls[0][1]).toMatchObject({
      title: "Renamed",
      document: { selectedCueId: null, timelineZoom: 1 },
    });
    expect(save.mock.calls[0][1].document.cues).toEqual(edit.document.cues);
  });
  it.each(["network", "failed", "uncertain"] as const)(
    "retries %s at 1s and 3s with the exact same input and generation",
    async (kind) => {
      const { coordinator: c, save } = setup();
      save.mockImplementation(async (_id, input, generation) =>
        kind === "uncertain"
          ? { kind, expectedRevision: input.expectedRevision, generation }
          : { kind },
      );
      c.observe(draft("first"));
      await tick();
      const input = save.mock.calls[0][1],
        generation = save.mock.calls[0][2];
      c.observe(draft("coalesced"));
      await tick(999);
      expect(save).toHaveBeenCalledTimes(1);
      await tick(1);
      expect(save).toHaveBeenCalledTimes(2);
      await tick(2999);
      expect(save).toHaveBeenCalledTimes(2);
      await tick(1);
      expect(save).toHaveBeenCalledTimes(3);
      for (const call of save.mock.calls) {
        expect(call[1]).toBe(input);
        expect(call[2]).toBe(generation);
        expect(call[1].expectedRevision).toBe(1);
      }
      await tick(20000);
      expect(save).toHaveBeenCalledTimes(3);
      expect(c.getSnapshot().status).toBe("failed");
      save.mockImplementation(async (_id, value) => ({
        kind: "saved",
        revision: value.expectedRevision + 1,
        updatedAt: initial.updatedAt,
        changed: true,
      }));
      c.retry();
      await tick(0);
      expect(c.getSnapshot().unsaved).toBe(false);
    },
  );
  it("pauses offline, resumes the same flight and saves pending edits afterward", async () => {
    const { coordinator: c, save } = setup();
    save.mockResolvedValueOnce({ kind: "offline" });
    c.observe(draft("first"));
    await tick();
    c.observe(draft("pending"));
    await tick(10000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot().status).toBe("offline");
    c.setOnline(true);
    await tick(1000);
    expect(save.mock.calls[1][1]).toBe(save.mock.calls[0][1]);
    await tick();
    expect(save).toHaveBeenCalledTimes(3);
    expect(c.getSnapshot().status).toBe("saved");
  });
  it("does not create a snapshot while offline before the first send", async () => {
    const { coordinator: c, save, prepare } = setup();
    c.setOnline(false);
    c.observe(draft("offline"));
    await tick(10000);
    expect(prepare).not.toHaveBeenCalled();
    c.setOnline(true);
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
  });
  it.each([
    "signed-out",
    "not-found",
    "too-large",
    "invalid",
    "unsupported",
    "overflow",
  ] as const)(
    "halts %s without discarding the draft or retrying automatically",
    async (kind) => {
      const { coordinator: c, save } = setup();
      save.mockResolvedValue({ kind });
      c.observe(draft("retained"));
      await tick(20000);
      expect(save).toHaveBeenCalledTimes(1);
      expect(c.getSnapshot()).toEqual({
        status: kind === "signed-out" ? "signed-out" : kind === "not-found" ? "unavailable" : "failed",
        unsaved: true,
      });
    },
  );
  it("reconciles a committed-but-unacknowledged write and drains pending work at the adopted revision", async () => {
    const { coordinator: c, save, load } = setup();
    const edit = draft("committed"),
      first = deferred<Awaited<ReturnType<SaveDependencies["save"]>>>();
    save.mockReturnValueOnce(first.promise);
    c.observe(edit);
    await tick();
    c.observe(draft("newer"));
    await tick();
    load.mockResolvedValue({
      kind: "loaded",
      snapshot: {
        ...initial,
        kind: "current",
        document: edit.document,
        revision: 2,
      },
    });
    first.resolve({ kind: "conflict" });
    await tick(0);
    expect(load).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[1][1].expectedRevision).toBe(2);
    expect(c.getSnapshot().status).toBe("saved");
  });
  it("manual Retry captures a corrected draft after a definite size/validation rejection", async () => {
    const { coordinator: c, save } = setup();
    save.mockResolvedValueOnce({ kind: "too-large" });
    c.observe(draft("rejected"));
    await tick();
    c.observe(draft("corrected"));
    await tick(5000);
    expect(save).toHaveBeenCalledTimes(1);
    c.retry();
    await tick();
    expect(save.mock.calls[1][1].document.cues[0].text).toBe("corrected");
    expect(save.mock.calls[1][1].expectedRevision).toBe(1);
    expect(c.getSnapshot().status).toBe("saved");
  });
  it("retains a true conflict, including after an invalid title is corrected", async () => {
    const { coordinator: c, save, load } = setup();
    save.mockResolvedValue({ kind: "conflict" });
    load.mockResolvedValue({
      kind: "loaded",
      snapshot: {
        ...initial,
        kind: "current",
        document: draft("foreign edit").document,
        revision: 2,
      },
    });
    const edit = draft("my edit");
    c.observe(edit);
    await tick();
    expect(c.getSnapshot().status).toBe("conflict");
    c.observe({ ...edit, title: "" });
    c.observe({ ...edit, title: "valid" });
    c.retry();
    await tick(20000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(c.getSnapshot().status).toBe("conflict");
  });
  it("waits out a pointer hold longer than debounce and cancelled previews enqueue nothing", async () => {
    const { coordinator: c, save, prepare } = setup();
    c.beginPointer(1);
    c.observe(draft("slider"));
    await tick(10000);
    expect(prepare).not.toHaveBeenCalled();
    c.endPointer(1);
    await tick(799);
    expect(save).not.toHaveBeenCalled();
    await tick(1);
    expect(save).toHaveBeenCalledTimes(1);
    c.beginPointer(2);
    c.endPointer(2);
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
  });
  it("invalid title retains changes, blocks requests and resumes after correction", async () => {
    const { coordinator: c, save } = setup();
    const edit = draft("still editable");
    c.observe({ ...edit, title: "" });
    await tick(10000);
    expect(c.getSnapshot().status).toBe("invalid-title");
    expect(save).not.toHaveBeenCalled();
    c.observe({ ...edit, title: "Fixed" });
    await tick();
    expect(save.mock.calls[0][1].title).toBe("Fixed");
  });
  it("best-effort flush cannot serialize an active drag or invalid title", async () => {
    const { coordinator: c, save } = setup();
    c.beginPointer(1);
    c.observe(draft("drag"));
    c.flush();
    expect(save).not.toHaveBeenCalled();
    c.endPointer(1);
    c.flush();
    await tick(0);
    expect(save).toHaveBeenCalledTimes(1);
  });
  it("disposal aborts and fences late callbacks across account/project instances", async () => {
    const { coordinator: c, save, load } = setup();
    const first = deferred<Awaited<ReturnType<SaveDependencies["save"]>>>();
    save.mockReturnValueOnce(first.promise);
    c.observe(draft("old account"));
    await tick();
    const signal = save.mock.calls[0][3];
    c.dispose();
    expect(signal.aborted).toBe(true);
    const next = new ProjectSaveCoordinator(
      { ...initial, id: "22222222-2222-4222-8222-000000000001" },
      { save, load },
    );
    first.resolve({ kind: "conflict" });
    await tick(10000);
    expect(load).not.toHaveBeenCalled();
    expect(next.getSnapshot().status).toBe("saved");
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe("controlled recovery and exit", () => {
  it("clears all pointer holds after a release outside the editor", async () => {
    const { coordinator, save } = setup();
    coordinator.beginPointer(1);
    coordinator.beginPointer(2);
    coordinator.observe(draft("Edit"));
    await tick(3000);
    expect(save).not.toHaveBeenCalled();
    coordinator.releasePointers();
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
  });
  it("reconnect resets an exhausted flight and sends exactly once immediately", async () => {
    const { coordinator, save } = setup();
    save.mockResolvedValue({ kind: "failed" });
    coordinator.observe(draft("Edit"));
    await tick();
    await tick(1000);
    await tick(3000);
    expect(save).toHaveBeenCalledTimes(3);
    coordinator.setOnline(false);
    coordinator.setOnline(true);
    expect(save).toHaveBeenCalledTimes(4);
    coordinator.setOnline(true);
    expect(save).toHaveBeenCalledTimes(4);
    expect(save.mock.calls[3][1]).toBe(save.mock.calls[0][1]);
    coordinator.dispose();
  });
  it("a malformed server title during reconciliation becomes Conflict", async () => {
    const { coordinator, save, load } = setup();
    save.mockResolvedValue({ kind: "conflict" });
    load.mockResolvedValue({
      kind: "loaded",
      snapshot: { ...initial, title: "" },
    });
    coordinator.observe(draft("Edit"));
    await tick();
    expect(coordinator.getSnapshot().status).toBe("conflict");
    expect(await coordinator.flushAndWait()).toBe("conflict");
  });
  it("flush ignores pointer holds, waits through one flight and drains the newest pending edit", async () => {
    const { coordinator, save } = setup();
    const first = deferred<Awaited<ReturnType<SaveDependencies["save"]>>>();
    save.mockReturnValueOnce(first.promise);
    coordinator.observe(draft("First"));
    await tick();
    coordinator.beginPointer(1);
    coordinator.observe(draft("Newest"));
    const result = coordinator.flushAndWait();
    expect(save).toHaveBeenCalledTimes(1);
    first.resolve({
      kind: "saved",
      revision: 2,
      changed: true,
      updatedAt: initial.updatedAt,
    });
    await tick(0);
    expect(await result).toBe("saved");
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][1].expectedRevision).toBe(2);
    expect(save.mock.calls[1][1].document.cues[0].text).toBe("Newest");
  });
  it.each(["failed", "signed-out", "conflict"] as const)(
    "flush returns %s without navigating",
    async (kind) => {
      const { coordinator, save } = setup();
      save.mockResolvedValue({ kind });
      coordinator.observe(draft("Edit"));
      const result = coordinator.flushAndWait();
      if (kind === "failed") await tick(4000);
      expect(await result).toBe(kind);
    },
  );
  it("flush timeout does not start another concurrent request", async () => {
    const { coordinator, save } = setup();
    save.mockReturnValue(new Promise(() => {}));
    coordinator.observe(draft("Edit"));
    const result = coordinator.flushAndWait(80);
    await tick(80);
    expect(await result).toBe("timeout");
    expect(save).toHaveBeenCalledTimes(1);
    coordinator.dispose();
  });
  it("clean flush resolves saved; invalid/offline fail and composition is distinct", async () => {
    const { coordinator, save } = setup();
    expect(await coordinator.flushAndWait()).toBe("saved");
    coordinator.observe({ ...baseline, title: "" });
    expect(await coordinator.flushAndWait()).toBe("failed");
    coordinator.observe(draft("Edit"));
    coordinator.setOnline(false);
    expect(await coordinator.flushAndWait()).toBe("failed");
    coordinator.setOnline(true);
    coordinator.setComposing(true);
    expect(await coordinator.flushAndWait()).toBe("composing");
    expect(save).not.toHaveBeenCalled();
  });
  it("composition changes only a flag and never captures or saves until release", async () => {
    const { coordinator, save, prepare } = setup();
    coordinator.setComposing(true);
    coordinator.observe(draft("Edit"));
    for (let i = 0; i < 20; i++) coordinator.setComposing(true);
    await tick(5000);
    coordinator.flush();
    expect(prepare).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    coordinator.setComposing(false);
    await tick();
    expect(save).toHaveBeenCalledTimes(1);
  });
  it("sign-out halts queued and future PUTs, fences late ACKs and settles waiters", async () => {
    const { coordinator, save } = setup();
    const flight = deferred<Awaited<ReturnType<SaveDependencies["save"]>>>();
    save.mockReturnValue(flight.promise);
    coordinator.observe(draft("Edit"));
    const result = coordinator.flushAndWait();
    coordinator.haltForSignOut();
    expect(await result).toBe("signed-out");
    expect(save.mock.calls[0][3].aborted).toBe(true);
    coordinator.observe(draft("Later"));
    coordinator.retry();
    coordinator.setOnline(false);
    coordinator.setOnline(true);
    coordinator.flush();
    flight.resolve({
      kind: "saved",
      revision: 2,
      changed: true,
      updatedAt: initial.updatedAt,
    });
    await tick(20000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(coordinator.getSnapshot().status).toBe("signed-out");
    expect(await coordinator.flushAndWait()).toBe("signed-out");
  });
  it("disposal settles a pending flush without waiting for its timeout", async () => {
    const { coordinator, save } = setup();
    save.mockReturnValue(new Promise(() => {}));
    coordinator.observe(draft("Edit"));
    const result = coordinator.flushAndWait();
    coordinator.dispose();
    expect(await result).toBe("failed");
  });
});

describe("failed sign-out and save-wait follow-up", () => {
  it("failed sign-out uses a new controller, resends the exact flight and fences old ACKs", async () => {
    const { coordinator, save } = setup();
    const first = deferred<Awaited<ReturnType<SaveDependencies["save"]>>>(),
      second = deferred<Awaited<ReturnType<SaveDependencies["save"]>>>();
    save.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    coordinator.observe(draft("First"));
    await tick();
    const input = save.mock.calls[0][1],
      oldSignal = save.mock.calls[0][3];
    coordinator.haltForSignOut();
    expect(oldSignal.aborted).toBe(true);
    coordinator.resumeAfterFailedSignOut();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][1]).toBe(input);
    expect(save.mock.calls[1][3]).not.toBe(oldSignal);
    expect(save.mock.calls[1][3].aborted).toBe(false);
    expect(coordinator.getSnapshot()).toEqual({
      status: "saving",
      unsaved: true,
    });
    first.resolve({
      kind: "saved",
      revision: 99,
      changed: true,
      updatedAt: initial.updatedAt,
    });
    await tick(0);
    expect(coordinator.getSnapshot().status).toBe("saving");
    coordinator.flush();
    expect(save).toHaveBeenCalledTimes(2);
    second.resolve({
      kind: "saved",
      revision: 2,
      changed: true,
      updatedAt: initial.updatedAt,
    });
    await tick(0);
    expect(coordinator.getSnapshot()).toEqual({
      status: "saved",
      unsaved: false,
    });
    coordinator.observe(draft("Later"));
    await tick();
    expect(save).toHaveBeenCalledTimes(3);
    expect(save.mock.calls[2][1].expectedRevision).toBe(2);
  });
  it("resume reconciles an aborted PUT that committed and then saves later edits", async () => {
    const { coordinator, save, load } = setup();
    save
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce({ kind: "conflict" });
    coordinator.observe(draft("Committed before abort"));
    await tick();
    const input = save.mock.calls[0][1];
    load.mockResolvedValue({
      kind: "loaded",
      snapshot: {
        ...initial,
        kind: "current",
        title: input.title,
        document: input.document,
        sourceMetadata: input.sourceMetadata,
        revision: 2,
      },
    });
    coordinator.haltForSignOut();
    coordinator.resumeAfterFailedSignOut();
    await tick(0);
    expect(load).toHaveBeenCalledOnce();
    expect(save.mock.calls[1][1]).toBe(input);
    expect(coordinator.getSnapshot().status).toBe("saved");
    coordinator.observe(draft("Later"));
    await tick();
    expect(save.mock.calls[2][1].expectedRevision).toBe(2);
  });
  it.each(["saved", "unsaved", "offline"] as const)(
    "resume restores %s without an in-flight snapshot",
    async (status) => {
      const { coordinator, save } = setup();
      if (status !== "saved") coordinator.observe(draft("Queued"));
      if (status === "offline") coordinator.setOnline(false);
      coordinator.haltForSignOut();
      coordinator.resumeAfterFailedSignOut();
      expect(coordinator.getSnapshot()).toEqual({
        status,
        unsaved: status !== "saved",
      });
      if (status === "offline") {
        await tick(2000);
        expect(save).not.toHaveBeenCalled();
        coordinator.setOnline(true);
      }
      await tick();
      expect(save).toHaveBeenCalledTimes(status === "saved" ? 0 : 1);
    },
  );
  it("offline resume retains the flight until reconnect with its new controller", async () => {
    const { coordinator, save } = setup();
    save.mockReturnValueOnce(new Promise(() => {}));
    coordinator.observe(draft("Flight"));
    await tick();
    const input = save.mock.calls[0][1];
    coordinator.setOnline(false);
    coordinator.haltForSignOut();
    coordinator.resumeAfterFailedSignOut();
    expect(coordinator.getSnapshot()).toEqual({
      status: "offline",
      unsaved: true,
    });
    expect(save).toHaveBeenCalledTimes(1);
    coordinator.setOnline(true);
    await tick(0);
    expect(save.mock.calls[1][1]).toBe(input);
    expect(save.mock.calls[1][3].aborted).toBe(false);
  });
  it("resume is a no-op unless signing out and stays a no-op after disposal", async () => {
    const { coordinator, save, prepare } = setup();
    const state = coordinator.getSnapshot();
    coordinator.resumeAfterFailedSignOut();
    expect(coordinator.getSnapshot()).toBe(state);
    coordinator.haltForSignOut();
    coordinator.dispose();
    coordinator.resumeAfterFailedSignOut();
    coordinator.observe(draft("Ignored"));
    await tick(10000);
    expect(save).not.toHaveBeenCalled();
    expect(prepare).not.toHaveBeenCalled();
    expect(coordinator.getSnapshot().status).toBe("signed-out");
  });
  it("flush waits through a 503 retry label and resolves saved without a second concurrent flight", async () => {
    const { coordinator, save } = setup();
    save.mockResolvedValueOnce({ kind: "failed" });
    coordinator.observe(draft("Retry me"));
    let settled = false;
    const result = coordinator.flushAndWait().then((value) => {
      settled = true;
      return value;
    });
    await tick(0);
    expect(coordinator.getSnapshot().status).toBe("failed");
    expect(settled).toBe(false);
    await tick(999);
    expect(save).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
    await tick(1);
    expect(await result).toBe("saved");
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1][1]).toBe(save.mock.calls[0][1]);
  });
  it("flush fails only after both automatic retries are exhausted even with the same failed label", async () => {
    const { coordinator, save } = setup();
    save.mockResolvedValue({ kind: "failed" });
    coordinator.observe(draft("Retry me"));
    let settled = false;
    const result = coordinator.flushAndWait().then((value) => {
      settled = true;
      return value;
    });
    await tick(0);
    expect(settled).toBe(false);
    await tick(1000);
    expect(settled).toBe(false);
    await tick(3000);
    expect(await result).toBe("failed");
    expect(save).toHaveBeenCalledTimes(3);
    expect(await coordinator.flushAndWait()).toBe("failed");
  });
  it("observe and typing flags still perform no capture work per keystroke", async () => {
    const { coordinator, prepare, save } = setup();
    coordinator.setComposing(true);
    for (let i = 0; i < 100; i++) {
      coordinator.observe({ ...baseline, title: "Edit " + i });
      coordinator.setComposing(true);
    }
    expect(prepare).not.toHaveBeenCalled();
    await tick(5000);
    expect(save).not.toHaveBeenCalled();
    expect(await coordinator.flushAndWait()).toBe("composing");
    coordinator.setComposing(false);
    await tick();
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

const binding = { version: "v1" as const, size:100, lastModified:1, duration:10, width:1920, height:1080, rotation:0 as const, videoCodec:"avc",audioCodec:"aac",sampleSha256:"a".repeat(64) };
describe("identity-aware autosave", () => {
  function bound() {
    const project={...initial,sourceFingerprint:binding};
    const save=vi.fn<SaveDependencies["save"]>(async(_id,input)=>({kind:"saved",changed:true,revision:input.expectedRevision+1,updatedAt:initial.updatedAt}));
    const load=vi.fn<SaveDependencies["load"]>();
    const coordinator=new ProjectSaveCoordinator(project,{save,load});
    return {project,save,load,coordinator};
  }
  it("does not dirty hydration when the existing editor omits the binding",async()=>{
    const {coordinator:c,save}=bound();c.observe(baseline);await tick(5000);
    expect(save).not.toHaveBeenCalled();expect(c.getSnapshot().status).toBe("saved");
  });
  it("preserves a loaded binding for caption edits and clears it for legacy summary changes",async()=>{
    const {coordinator:c,save}=bound();c.observe(draft("edit"));await tick();
    expect(save.mock.calls[0][1].sourceFingerprint).toEqual(binding);
    c.observe({...draft("edit"),sourceMetadata:{fileName:"new.mp4"}});await tick();
    expect(save.mock.calls[1][1].sourceFingerprint).toBeNull();
    expect(save.mock.calls[1][1].expectedRevision).toBe(2);
  });
  it("treats identity-only changes as dirty and captures immutable retry data",async()=>{
    const {coordinator:c,save}=bound();const sourceFingerprint={...binding,sampleSha256:"b".repeat(64)};
    save.mockResolvedValueOnce({kind:"uncertain",expectedRevision:1,generation:{value:1}});
    c.observe({...baseline,sourceFingerprint});await tick();
    const sent=save.mock.calls[0][1];expect(sent.sourceFingerprint).toEqual(sourceFingerprint);
    expect(Object.isFrozen(sent.sourceFingerprint)).toBe(true);
    await tick(1000);expect(save.mock.calls[1][1]).toBe(sent);
    expect(JSON.stringify(sent.document)).not.toContain("sampleSha256");
  });
  it.each([true,false])("409 reconciliation includes binding equality, matches=%s",async matches=>{
    const {coordinator:c,save,load,project}=bound();const edited=draft("edited");
    save.mockResolvedValueOnce({kind:"conflict"});
    load.mockResolvedValue({kind:"loaded",snapshot:{...project,...edited,revision:2,sourceFingerprint:matches?{...binding}:{...binding,sampleSha256:"b".repeat(64)}}});
    c.observe(edited);await tick();
    expect(c.getSnapshot().status).toBe(matches?"saved":"conflict");
    await tick(10000);expect(save).toHaveBeenCalledTimes(1);
  });
  it("explicit null is a persisted change rather than a missing legacy field",async()=>{
    const {coordinator:c,save}=bound();c.observe({...baseline,sourceFingerprint:null});await tick();
    expect(save.mock.calls[0][1].sourceFingerprint).toBeNull();expect(c.getSnapshot().status).toBe("saved");
  });
});
