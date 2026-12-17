import type { SourceIdentity } from "@/lib/media/sourceIdentity";
import type { ProjectDocument } from "@/lib/captions/document";
import {
  DOCUMENT_KEYS,
  V18_DOCUMENT_KEYS,
  canonicalEqual,
  persistedProjection,
} from "./projectDocument";
import type { ProjectSnapshot, SaveInput } from "./projectDocument";
import { parseTitle, type SourceSummary } from "./projectState";
import type { SaveOutcome, TransportFailure } from "./projectPersistenceClient";

export type EditableProject = Extract<
  ProjectSnapshot,
  { document: ProjectDocument }
>;
export type SaveDraft = {
  document: ProjectDocument;
  title: string;
  sourceMetadata: SourceSummary;
  sourceFingerprint?: SourceIdentity | null;
};
export type SaveState = {
  status:
    | "saved"
    | "unsaved"
    | "saving"
    | "offline"
    | "failed"
    | "conflict"
    | "signed-out"
    | "unavailable"
    | "invalid-title";
  unsaved: boolean;
};
export type FlushResult =
  "saved" | "failed" | "conflict" | "signed-out" | "timeout" | "composing";
type Generation = Readonly<{ value: number }>;
type Prepared = {
  draft: SaveDraft;
  references: SaveDraft;
  generation: Generation;
};
type Flight = Prepared & { input: SaveInput; attempts: number };
type Loaded = { kind: "loaded"; snapshot: ProjectSnapshot } | TransportFailure;
export type SaveDependencies = {
  save: (
    id: string,
    input: SaveInput,
    generation: Generation,
    signal: AbortSignal,
  ) => Promise<SaveOutcome<Generation>>;
  load: (id: string, signal: AbortSignal) => Promise<Loaded>;
  setTimer?: (work: () => void, delay: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
  prepare?: (draft: SaveDraft) => SaveDraft;
};
const contentKeys = [...DOCUMENT_KEYS, ...V18_DOCUMENT_KEYS].filter(
  (key) => key !== "selectedCueId" && key !== "timelineZoom",
) as Array<keyof ProjectDocument>;
export function sameDraftReferences(a: SaveDraft, b: SaveDraft): boolean {
  return (
    a.title === b.title &&
    a.sourceMetadata === b.sourceMetadata &&
    (a.sourceFingerprint ?? null) === (b.sourceFingerprint ?? null) &&
    contentKeys.every((key) => a.document[key] === b.document[key])
  );
}
function equalDraft(a: SaveDraft, b: SaveDraft) {
  return (
    a.title === b.title &&
    canonicalEqual(a.sourceMetadata, b.sourceMetadata) &&
    canonicalEqual(a.sourceFingerprint ?? null, b.sourceFingerprint ?? null) &&
    canonicalEqual(
      persistedProjection(a.document),
      persistedProjection(b.document),
    )
  );
}
// Immutable JSON capture happens only on an eligible debounce/explicit flush,
// not in observe(), React rendering or pointer frames. Retries reuse this object.
const capture = (draft: SaveDraft): SaveDraft =>
  JSON.parse(
    JSON.stringify({ ...draft, document: persistedProjection(draft.document) }),
  );
function freezeSnapshot<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freezeSnapshot(child);
    Object.freeze(value);
  }
  return value;
}
export class ProjectSaveCoordinator {
  private listeners = new Set<() => void>();
  private state: SaveState = { status: "saved", unsaved: false };
  private baseline: SaveDraft;
  private baselineReferences: SaveDraft;
  private latest: SaveDraft;
  private generation = 0;
  private revision: number;
  private pending?: Prepared;
  private flight?: Flight;
  private debounce?: ReturnType<typeof setTimeout>;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private pointers = new Set<number>();
  private composing = false;
  private signingOut = false;
  private flushWaiters = new Set<(result?: FlushResult) => void>();
  private controller = new AbortController();
  private online = true;
  private disposed = false;
  private halted = false;
  private haltStatus: "failed" | "conflict" | "signed-out" | "unavailable" = "failed";
  private invalidTitle = false;
  private edited = false;
  private requesting = false;
  private setTimer: NonNullable<SaveDependencies["setTimer"]>;
  private clearTimer: NonNullable<SaveDependencies["clearTimer"]>;
  constructor(
    readonly project: EditableProject,
    private dependencies: SaveDependencies,
  ) {
    this.latest =
      this.baseline =
      this.baselineReferences =
        {
          document: project.document,
          title: parseTitle(project.title),
          sourceMetadata: project.sourceMetadata,
          ...(project.sourceFingerprint !== undefined ? { sourceFingerprint: project.sourceFingerprint } : {}),
        };
    this.revision = project.revision;
    // Browser timer globals must not receive this coordinator as their receiver.
    this.setTimer =
      dependencies.setTimer ?? ((work, delay) => setTimeout(work, delay));
    this.clearTimer =
      dependencies.clearTimer ?? ((timer) => clearTimeout(timer));
  }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  canResume = () =>
    !this.edited && !this.flight && !this.invalidTitle && !this.disposed;
  private publish(status: SaveState["status"], unsaved = status !== "saved") {
    if (
      this.disposed ||
      (this.state.status === status && this.state.unsaved === unsaved)
    )
      return;
    this.state = { status, unsaved };
    this.listeners.forEach((listener) => listener());
    this.flushWaiters.forEach((check) => check());
  }
  private cancelDebounce() {
    if (this.debounce !== undefined) this.clearTimer(this.debounce);
    this.debounce = undefined;
  }
  private cancelRetry() {
    if (this.retryTimer !== undefined) this.clearTimer(this.retryTimer);
    this.retryTimer = undefined;
  }
  observe(draft: SaveDraft) {
    if (this.disposed || this.signingOut) return;
    if (this.haltStatus === "unavailable") { this.latest = draft; return; }
    let title: string;
    try {
      title = parseTitle(draft.title);
    } catch {
      this.edited = true;
      this.invalidTitle = true;
      this.cancelDebounce();
      this.publish("invalid-title");
      return;
    }
    const wasInvalid = this.invalidTitle;
    this.invalidTitle = false;
    // Existing editor callers omit identity until 2B. Preserve the loaded binding
    // for caption/title changes; a legacy summary change intentionally clears it.
    const identity = Object.hasOwn(draft, "sourceFingerprint")
      ? { sourceFingerprint: draft.sourceFingerprint }
      : this.baseline.sourceFingerprint !== undefined
        ? { sourceFingerprint: canonicalEqual(draft.sourceMetadata, this.baseline.sourceMetadata) ? this.baseline.sourceFingerprint : null }
        : {};
    const next = { ...draft, ...identity, title };
    if (!wasInvalid && sameDraftReferences(next, this.latest)) return;
    this.latest = next;
    this.generation++;
    this.edited = true;
    this.pending = undefined;
    if (
      !this.flight &&
      sameDraftReferences(next, this.baselineReferences) &&
      !this.halted
    ) {
      this.cancelDebounce();
      this.publish("saved");
      return;
    }
    if (this.halted) {
      this.publish(this.haltStatus);
      return;
    }
    this.publish(
      !this.online
        ? "offline"
        : this.flight
          ? this.requesting
            ? "saving"
            : "failed"
          : "unsaved",
    );
    this.schedule();
    if (
      wasInvalid &&
      this.flight &&
      !this.requesting &&
      this.retryTimer === undefined
    )
      this.queueRetry(this.flight);
  }
  private schedule() {
    this.cancelDebounce();
    if (
      this.disposed ||
      this.halted ||
      this.invalidTitle ||
      this.composing ||
      this.pointers.size ||
      !this.online
    )
      return;
    this.debounce = this.setTimer(() => {
      this.debounce = undefined;
      this.prepareLatest();
    }, 800);
  }
  beginPointer(id: number) {
    if (!this.disposed) {
      this.pointers.add(id);
      this.cancelDebounce();
    }
  }
  endPointer(id: number) {
    this.pointers.delete(id);
    if (!this.pointers.size && this.state.unsaved) this.schedule();
  }
  releasePointers = () => {
    this.pointers.clear();
    if (this.state.unsaved) this.schedule();
  };
  setComposing = (active: boolean) => {
    if (this.composing === active) return;
    this.composing = active;
    if (active) {
      this.cancelDebounce();
      this.cancelRetry();
    } else if (this.flight && !this.requesting && !this.halted)
      this.queueRetry(this.flight);
    else if (this.state.unsaved) this.schedule();
  };
  private prepareLatest() {
    if (
      this.disposed ||
      this.halted ||
      this.invalidTitle ||
      this.composing ||
      (this.pointers.size && !this.flushWaiters.size) ||
      !this.online
    )
      return;
    if (this.flight?.generation.value === this.generation) return;
    if (this.pending?.generation.value === this.generation) {
      if (!this.flight) {
        const pending = this.pending;
        this.pending = undefined;
        this.start(pending);
      }
      return;
    }
    let prepared: SaveDraft;
    try {
      prepared = freezeSnapshot(
        (this.dependencies.prepare ?? capture)(this.latest),
      );
    } catch {
      this.halted = true;
      this.publish("failed");
      return;
    }
    if (!this.flight && equalDraft(prepared, this.baseline)) {
      this.pending = undefined;
      this.publish("saved");
      return;
    }
    const item = {
      draft: prepared,
      references: this.latest,
      generation: { value: this.generation },
    };
    if (this.flight) {
      this.pending = item;
      return;
    }
    this.start(item);
  }
  private start(item: Prepared) {
    this.flight = {
      ...item,
      attempts: 0,
      input: Object.freeze({
        ...item.draft,
        expectedRevision: this.revision,
        documentSchemaVersion: item.draft.document.version,
      }),
    };
    void this.send(this.flight);
  }
  private async send(flight: Flight) {
    if (
      this.disposed ||
      this.flight !== flight ||
      this.requesting ||
      this.composing ||
      this.invalidTitle ||
      this.halted
    )
      return;
    if (!this.online) {
      this.publish("offline");
      return;
    }
    this.requesting = true;
    this.publish("saving");
    const controller = this.controller;
    let outcome: SaveOutcome<Generation>;
    try {
      outcome = await this.dependencies.save(
        this.project.id,
        flight.input,
        flight.generation,
        controller.signal,
      );
    } catch {
      outcome = {
        kind: "uncertain",
        expectedRevision: flight.input.expectedRevision,
        generation: flight.generation,
      };
    }
    if (
      this.disposed ||
      this.signingOut ||
      this.controller !== controller ||
      this.flight !== flight
    )
      return;
    this.requesting = false;
    if (outcome.kind === "saved" || outcome.kind === "unchanged") {
      this.acknowledge(flight, outcome.revision);
      return;
    }
    if (outcome.kind === "conflict") {
      this.requesting = true;
      let loaded: Loaded;
      try {
        loaded = await this.dependencies.load(
          this.project.id,
          controller.signal,
        );
      } catch {
        loaded = { kind: "network" };
      }
      if (
        this.disposed ||
        this.signingOut ||
        this.controller !== controller ||
        this.flight !== flight
      )
        return;
      this.requesting = false;
      if (loaded.kind === "loaded") {
        const snapshot = loaded.snapshot;
        let matches = false;
        try {
          matches =
            (snapshot.kind === "current" || snapshot.kind === "empty") &&
            equalDraft(
              {
                document: snapshot.document,
                title: parseTitle(snapshot.title),
                sourceMetadata: snapshot.sourceMetadata,
                sourceFingerprint: snapshot.sourceFingerprint ?? null,
              },
              flight.draft,
            );
        } catch {
          /* Invalid server titles cannot become acknowledged data. */
        }
        if (matches) {
          this.acknowledge(flight, snapshot.revision);
          return;
        }
        this.halted = true;
        this.haltStatus = "conflict";
        this.publish(this.invalidTitle ? "invalid-title" : "conflict");
        return;
      }
      outcome = loaded;
    }
    if (outcome.kind === "not-found") {
      this.markUnavailable();
      return;
    }
    if (outcome.kind === "signed-out") {
      this.halted = true;
      this.haltStatus = "signed-out";
      this.publish(this.invalidTitle ? "invalid-title" : "signed-out");
      return;
    }
    if (
      ["too-large", "invalid", "unsupported", "overflow"].includes(
        outcome.kind,
      )
    ) {
      // These exact rejections did not accept this input. Manual Retry may
      // capture a corrected latest draft rather than resend an invalid body.
      this.flight = undefined;
      this.pending = undefined;
      this.halted = true;
      this.publish(this.invalidTitle ? "invalid-title" : "failed");
      this.flushWaiters.forEach((check) => check());
      return;
    }
    if (outcome.kind === "offline") this.online = false;
    if (!this.online) {
      this.publish(this.invalidTitle ? "invalid-title" : "offline");
      return;
    }
    this.queueRetry(flight);
  }
  private queueRetry(flight: Flight) {
    this.cancelRetry();
    if (flight.attempts >= 2) {
      this.halted = true;
      this.publish(this.invalidTitle ? "invalid-title" : "failed");
      this.flushWaiters.forEach((check) => check());
      return;
    }
    const delay = flight.attempts === 0 ? 1000 : 3000;
    this.publish(this.invalidTitle ? "invalid-title" : "failed");
    this.retryTimer = this.setTimer(() => {
      this.retryTimer = undefined;
      if (this.invalidTitle || !this.online || this.disposed) return;
      flight.attempts++;
      void this.send(flight);
    }, delay);
  }
  private acknowledge(flight: Flight, revision: number) {
    this.baseline = flight.draft;
    this.baselineReferences = flight.references;
    this.revision = revision;
    this.flight = undefined;
    this.cancelRetry();
    if (this.invalidTitle) {
      this.publish("invalid-title");
      return;
    }
    if (
      this.generation === flight.generation.value ||
      sameDraftReferences(this.latest, this.baselineReferences)
    ) {
      this.pending = undefined;
      this.publish("saved");
      return;
    }
    this.publish(this.online ? "unsaved" : "offline");
    if (this.flushWaiters.size) {
      this.cancelDebounce();
      this.prepareLatest();
      return;
    }
    if (
      this.pending?.generation.value === this.generation &&
      this.debounce === undefined &&
      !this.pointers.size &&
      this.online
    ) {
      const pending = this.pending;
      this.pending = undefined;
      this.start(pending);
    } else if (this.debounce === undefined) this.schedule();
  }
  setOnline(online: boolean) {
    if (this.disposed || this.signingOut || this.online === online) return;
    this.online = online;
    if (!online) {
      this.cancelDebounce();
      this.cancelRetry();
      if (this.state.unsaved && !this.halted && !this.invalidTitle)
        this.publish("offline");
      return;
    }
    if (this.flight && this.haltStatus === "failed") {
      this.flight.attempts = 0;
      this.halted = false;
      if (!this.invalidTitle && !this.requesting) void this.send(this.flight);
      return;
    }
    if (this.halted || this.invalidTitle || !this.state.unsaved) return;
    if (this.flight) {
      if (this.requesting) return;
      // Resume the same request; recovery is still within the two retry budget.
      this.queueRetry(this.flight);
    } else this.schedule();
  }
  retry = () => {
    if (
      this.disposed ||
      this.signingOut ||
      this.invalidTitle ||
      (this.halted && this.haltStatus !== "failed")
    )
      return;
    this.halted = false;
    this.cancelRetry();
    if (this.flight) {
      this.flight.attempts = 0;
      void this.send(this.flight);
    } else this.schedule();
  };
  flush = () => {
    if (
      this.disposed ||
      this.signingOut ||
      this.invalidTitle ||
      this.halted ||
      this.composing ||
      this.pointers.size
    )
      return;
    this.cancelDebounce();
    if (!this.flight && this.state.unsaved) this.prepareLatest();
  };
  flushAndWait = (timeoutMs = 8000): Promise<FlushResult> => {
    if (this.signingOut) return Promise.resolve("signed-out");
    if (this.disposed) return Promise.resolve("failed");
    if (this.composing) return Promise.resolve("composing");
    if (this.invalidTitle) return Promise.resolve("failed");
    if (!this.state.unsaved) return Promise.resolve("saved");
    if (this.halted || !this.online)
      return Promise.resolve(
        this.haltStatus === "conflict"
          ? "conflict"
          : this.haltStatus === "signed-out"
            ? "signed-out"
            : "failed",
      );
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const check = (forced?: FlushResult) => {
        const status = this.state.status;
        const result =
          forced ??
          (status === "saved"
            ? "saved"
            : status === "conflict" || status === "signed-out"
              ? status
              : this.halted || !this.online || this.invalidTitle
                ? "failed"
                : undefined);
        if (!result) return;
        this.flushWaiters.delete(check);
        if (timer !== undefined) this.clearTimer(timer);
        resolve(result);
      };
      this.flushWaiters.add(check);
      timer = this.setTimer(() => check("timeout"), timeoutMs);
      this.cancelDebounce();
      this.prepareLatest();
      check();
    });
  };
  haltForSignOut = () => {
    if (this.haltStatus === "unavailable") return;
    this.signingOut = true;
    this.halted = true;
    this.haltStatus = "signed-out";
    this.cancelDebounce();
    this.cancelRetry();
    this.controller.abort();
    this.publish("signed-out", false);
    this.flushWaiters.forEach((check) => check("signed-out"));
  };
  resumeAfterFailedSignOut = () => {
    if (this.disposed || !this.signingOut) return;
    if (this.state.status === "unavailable") return;
    this.signingOut = false;
    this.halted = false;
    this.haltStatus = "failed";
    this.controller = new AbortController();
    this.requesting = false;
    if (this.invalidTitle) {
      this.publish("invalid-title");
      return;
    }
    if (this.flight) {
      // An aborted write may have committed. Reuse its exact CAS input;
      // stale revisions follow the existing owned-GET reconciliation path.
      this.publish(this.online ? "unsaved" : "offline");
      void this.send(this.flight);
    } else if (
      sameDraftReferences(this.latest, this.baselineReferences) ||
      equalDraft(this.latest, this.baseline)
    ) {
      this.publish("saved");
    } else {
      this.publish(this.online ? "unsaved" : "offline");
    }
    if (this.state.unsaved) this.schedule();
  };
  markUnavailable = () => {
    if (this.disposed) return;
    this.halted = true;
    this.haltStatus = "unavailable";
    this.cancelDebounce();
    this.cancelRetry();
    this.controller.abort();
    this.flight = undefined;
    this.pending = undefined;
    this.requesting = false;
    this.publish("unavailable", true);
    this.flushWaiters.forEach(check => check("failed"));
  };
  dispose() {
    this.disposed = true;
    this.cancelDebounce();
    this.cancelRetry();
    this.controller.abort();
    this.flushWaiters.forEach((check) => check("failed"));
    this.listeners.clear();
  }
}
