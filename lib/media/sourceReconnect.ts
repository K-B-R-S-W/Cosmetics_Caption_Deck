import { compareSourceIdentity, type SourceComparison, type SourceIdentity } from "./sourceIdentity";
import { probeSource, type SourceProbeMetadata } from "./sourceProbe";
import { createSourceFingerprint } from "./sourceFingerprint";
import { browserSourceHandleStore, recoverSourceFile, sourceHandleKey, type SourceFileHandle, type SourceHandleStore } from "./sourceHandleStore";
import { parseSourceMetadata } from "@/lib/projects/projectDocument";
import type { SourceSummary } from "@/lib/projects/projectState";
import type { CaptionCue } from "@/lib/captions/document";

export type SourceCandidate = Readonly<{ file: File; handle?: SourceFileHandle; metadata: SourceProbeMetadata; identity: SourceIdentity; summary: SourceSummary }>;
export type ReconnectState = Readonly<{
  phase: "unavailable" | "checking" | "permission-needed" | "comparison" | "timing-review" | "attached" | "session-ended" | "error";
  candidate?: SourceCandidate;
  comparison?: SourceComparison;
  message?: string;
  legacyHandle?: boolean;
  legacyFeedback?: Readonly<{ kind: "status" | "error"; message: string }>;
}>;
export function sourceOutliers(cues: readonly CaptionCue[], durationMs: number): readonly CaptionCue[] {
  return cues.filter(cue => cue.startMs >= durationMs || cue.endMs > durationMs || cue.words.some(word => word.endMs > durationMs || word.startMs >= durationMs));
}
export function captionExtent(cues: readonly CaptionCue[]): number {
  return cues.reduce((end,cue) => Math.max(end,cue.endMs,...cue.words.map(word => word.endMs)),0);
}
function hasMeaningfulSummary(summary: SourceSummary): boolean {
  return Boolean(summary.fileName || summary.duration || summary.width || summary.height || summary.container);
}
export function sourceSummary(file: File, metadata: SourceProbeMetadata, identity: SourceIdentity): SourceSummary {
  // A safe display name replaces an unrepresentable name; never reuse old metadata.
  let fileName = file.name;
  if ([...fileName].length > 255 || !fileName || /[\u0000-\u001f\u007f-\u009f\u2028\u2029\\/:]/u.test(fileName)) fileName = "Local video.mp4";
  return parseSourceMetadata({ fileName, duration:identity.duration, width:metadata.width, height:metadata.height, container:metadata.container });
}
type Context = { accountId: string; projectId: string; editable: boolean; identity?: SourceIdentity | null; summary: SourceSummary };
export type ReconnectDependencies = {
  authorize: () => Promise<boolean>;
  cues: () => readonly CaptionCue[];
  attach: (candidate: SourceCandidate, bind: boolean) => void;
  release: () => void;
  store?: SourceHandleStore;
  probe?: typeof probeSource;
  fingerprint?: typeof createSourceFingerprint;
};
/** Owns pending local files only. Accepted media is retained until successful sign-out. */
export class SourceReconnectCoordinator {
  private state: ReconnectState = { phase:"unavailable" };
  private listeners = new Set<() => void>();
  private generation = 0;
  private controller?: AbortController;
  private permissionHandle?: SourceFileHandle;
  private accepted?: SourceCandidate;
  private suspended = false;
  private confirmedSignOut = false;
  private confirmedDeletion = false;
  private disposed = false;
  private store: SourceHandleStore;
  constructor(readonly context: Context, private dependencies: ReconnectDependencies) { this.store = dependencies.store ?? browserSourceHandleStore; }
  setCallbacks(callbacks: Pick<ReconnectDependencies,"cues"|"attach"|"release">) { Object.assign(this.dependencies,callbacks); }
  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  private publish(state: ReconnectState) { if (this.disposed) return; this.state = { legacyHandle: this.state.legacyHandle ?? false, legacyFeedback: this.state.legacyFeedback, ...state }; this.listeners.forEach(listener => listener()); }
  private fence() { ++this.generation; this.controller?.abort(); this.controller=undefined; this.permissionHandle=undefined; }
  private valid(generation: number) { return !this.disposed && !this.suspended && generation === this.generation; }
  private async eligible(generation: number) {
    if (!this.context.editable || !this.context.accountId || !this.context.projectId || !this.valid(generation)) return false;
    let authorized = false;
    try { authorized = await this.dependencies.authorize(); } catch { /* Uncertain sessions cannot access handles. */ }
    if (!this.valid(generation)) return false;
    if (!authorized) { this.publish({phase:"session-ended",message:"Sign in again before reconnecting a local video."}); return false; }
    return true;
  }
  recover = async () => {
    this.fence(); const generation=this.generation;
    if (!(await this.eligible(generation))) return;
    this.publish({phase:"checking"});
    const result=await recoverSourceFile(sourceHandleKey(this.context.accountId,this.context.projectId),this.store);
    if (!this.valid(generation)) return;
    void this.detectLegacy(generation);
    if (result.status === "permission-needed") { this.permissionHandle=result.handle; this.publish({phase:"permission-needed"}); }
    else if (result.status === "recovered") await this.inspect(result.file,result.handle,true,generation);
    else this.publish({phase:this.accepted?"attached":"unavailable"});
  };
  // Invoke requestPermission BEFORE awaiting authorization so transient user activation is retained.
  retryAccess = async () => {
    const handle=this.permissionHandle;
    if (!handle || this.suspended || this.disposed) return;
    const generation=this.generation;
    let request: Promise<PermissionState>;
    try { request=handle.requestPermission?.({mode:"read"}) ?? Promise.resolve("denied"); } catch { request=Promise.resolve("denied"); }
    const permission=await request.catch(()=>"denied");
    if (!(await this.eligible(generation))) return;
    if (permission !== "granted") { this.publish({phase:"unavailable",message:"Access was not granted. Choose your local video instead."}); return; }
    try { const file=await handle.getFile(); if (this.valid(generation)) await this.inspect(file,handle,true,generation); }
    catch { if (this.valid(generation)) this.publish({phase:"error",message:"The local video could not be read. Choose it again."}); }
  };
  /** `saved`: the file is this project's own online copy, so a likely match needs no question. */
  pick = async (file: File, handle?: SourceFileHandle, options?: { saved?: boolean }) => {
    this.fence(); const generation=this.generation;
    if (await this.eligible(generation)) await this.inspect(file,handle,false,generation,options?.saved===true);
  };
  private async inspect(file: File, handle: SourceFileHandle | undefined, passive: boolean, generation: number, saved = false) {
    this.publish({phase:"checking"}); const controller=new AbortController(); this.controller=controller;
    try {
      const outcome=await (this.dependencies.probe ?? probeSource)(file,{signal:controller.signal});
      if (!this.valid(generation)) return;
      if (!outcome.ok) { this.publish({phase:"error",message:outcome.message}); return; }
      const identity=await (this.dependencies.fingerprint ?? createSourceFingerprint)(file,outcome.metadata);
      if (!this.valid(generation)) return;
      const summary=sourceSummary(file,outcome.metadata,identity);
      const candidate={file,handle,metadata:outcome.metadata,identity,summary};
      const comparison=compareSourceIdentity(this.context.identity,identity,this.context.summary,summary);
      if (comparison === "unusable") { this.publish({phase:"error",message:"This file cannot be used. Choose another local video."}); return; }
      const neverHadSource = this.context.identity == null && !hasMeaningfulSummary(this.context.summary);
      if (!passive && comparison === "unknown" && neverHadSource) {
        if (sourceOutliers(this.dependencies.cues(),identity.duration*1000).length) { this.publish({phase:"timing-review",candidate,comparison}); return; }
        this.accept(candidate,true,generation);
        return;
      }
      if (comparison === "exact" && !sourceOutliers(this.dependencies.cues(),identity.duration*1000).length) { this.accept(candidate,false,generation); return; }
      // The project's own saved copy (for example in a duplicate, which starts without a
      // fingerprint): accept a likely match and remember it. A real difference still asks.
      if (saved && (comparison === "probable" || comparison === "unknown") && !sourceOutliers(this.dependencies.cues(),identity.duration*1000).length) { this.accept(candidate,true,generation); return; }
      // Even a recovered handle needs explicit confirmation if it cannot match saved checks.
      this.publish({phase:"comparison",candidate,comparison,message:passive?"The stored handle does not establish a saved-source match.":undefined});
    } catch {
      if (this.valid(generation)) this.publish({phase:"error",message:"This file could not be inspected. Choose it again or convert it to H.264/AAC MP4."});
    }
  }
  confirm = () => {
    const candidate=this.state.candidate;
    if (!candidate || this.suspended) return;
    if (sourceOutliers(this.dependencies.cues(),candidate.identity.duration*1000).length) { this.publish({...this.state,phase:"timing-review"}); return; }
    this.accept(candidate,true,this.generation);
  };
  keepAll = () => { if (this.state.phase === "timing-review" && this.state.candidate) this.accept(this.state.candidate,true,this.generation); };
  private accept(candidate: SourceCandidate, bind: boolean, generation: number) {
    if (!this.valid(generation)) return;
    this.accepted=candidate;
    if (bind) { this.context.identity=candidate.identity; this.context.summary=candidate.summary; }
    this.dependencies.attach(candidate,bind);
    this.publish({phase:"attached"});
    if (bind && candidate.handle) void this.store.save(sourceHandleKey(this.context.accountId,this.context.projectId),candidate.handle).then(async()=>{
      // Only confirmed success may erase a write that finished after the account cleanup.
      if (this.confirmedSignOut || this.confirmedDeletion) await this.store.clear(sourceHandleKey(this.context.accountId,this.context.projectId));
    }).catch(()=>{});
  }
  cancel = () => { this.fence(); this.publish({phase:this.accepted?"attached":"unavailable"}); };
  disconnect = async () => { this.cancel(); this.accepted=undefined; this.dependencies.release(); this.publish({phase:"unavailable"}); await this.store.clear(sourceHandleKey(this.context.accountId,this.context.projectId)).catch(()=>{}); };
  private async detectLegacy(generation: number) {
    try {
      const handle = await this.store.load(this.context.projectId);
      if (this.valid(generation)) this.publish({ ...this.state, legacyHandle: handle !== null, legacyFeedback: undefined });
    } catch { /* An uncertain legacy lookup must not advertise removable access. */ }
  }
  forgetLegacy = async () => {
    const generation = this.generation;
    if (!(await this.eligible(generation))) return;
    try {
      const handle = await this.store.load(this.context.projectId);
      if (!this.valid(generation)) return;
      if (handle === null) { this.publish({ ...this.state, legacyHandle: false, legacyFeedback: undefined }); return; }
      await this.store.clear(this.context.projectId);
      if (this.valid(generation)) this.publish({ ...this.state, legacyHandle: false, legacyFeedback: { kind: "status", message: "Old saved access removed" } });
    } catch {
      if (this.valid(generation)) this.publish({ ...this.state, legacyFeedback: { kind: "error", message: "Old saved access could not be removed. Try again." } });
    }
  };
  signOutStart = () => { this.fence(); this.suspended=true; this.publish({phase:this.accepted?"attached":"unavailable"}); };
  projectDeleted = async () => {
    if (this.disposed) return;
    if (!this.confirmedDeletion) {
      this.fence(); this.suspended=true; this.confirmedDeletion=true;
      this.accepted=undefined; this.dependencies.release(); this.publish({phase:"session-ended"});
    }
    await this.store.clear(sourceHandleKey(this.context.accountId,this.context.projectId));
  };
  sessionInvalidated = () => { this.fence(); this.suspended=true; this.publish({phase:"session-ended"}); };
  signOutSuccess = async () => {
    this.fence(); this.suspended=true; this.confirmedSignOut=true; this.accepted=undefined; this.dependencies.release(); this.publish({phase:"session-ended"});
    await this.store.clearAccount?.(this.context.accountId);
  };
  signOutFailed = async () => {
    if (this.confirmedDeletion) return;
    // Stay never calls signOutStart; failures keep handles and accepted media.
    const generation=this.generation;
    let valid=false; try { valid=await this.dependencies.authorize(); } catch { /* Remain fenced. */ }
    if (this.disposed || generation !== this.generation) return;
    this.suspended=!valid;
    this.publish({phase:valid?(this.accepted?"attached":"unavailable"):"session-ended"});
  };
  dispose = () => { this.fence(); if(this.accepted)this.dependencies.release(); this.disposed=true; this.accepted=undefined; this.listeners.clear(); };
}
