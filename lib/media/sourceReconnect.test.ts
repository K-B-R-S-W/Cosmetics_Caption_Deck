import { describe, expect, it, vi } from "vitest";
import { SourceReconnectCoordinator, captionExtent, sourceOutliers, sourceSummary } from "./sourceReconnect";
import { createProjectDocument, fromTranscriptionResult } from "@/lib/captions/document";
import type { SourceIdentity } from "./sourceIdentity";
import type { SourceProbeMetadata, SourceProbeOutcome } from "./sourceProbe";
const metadata: SourceProbeMetadata={container:"video/mp4",duration:2,width:1920,height:1080,rotation:0,videoCodec:"avc",audioCodec:"aac",videoDecodable:true,audioDecodable:true};
const identity: SourceIdentity={version:"v1",size:5,lastModified:0,duration:2,width:1920,height:1080,rotation:0,videoCodec:"avc",audioCodec:"aac",sampleSha256:"a".repeat(64)};
function fixture(saved: SourceIdentity | null=identity) {
  const file=new File(["local"],"source.mp4",{lastModified:0});
  const handle={kind:"file" as const,name:file.name,getFile:vi.fn(async()=>file),queryPermission:vi.fn(async()=>"granted" as PermissionState),requestPermission:vi.fn(async()=>"granted" as PermissionState)};
  const store={load:vi.fn(async(_key: string):Promise<typeof handle|null>=>handle),save:vi.fn(async()=>{}),clear:vi.fn(async()=>{}),clearAccount:vi.fn(async()=>{})};
  const authorize=vi.fn(async()=>true),attach=vi.fn(),release=vi.fn(),cues=vi.fn(()=>createProjectDocument().cues);
  const probe=vi.fn<() => Promise<SourceProbeOutcome>>(async()=>({ok:true,metadata})),fingerprint=vi.fn(async()=>identity);
  const context={accountId:"A",projectId:"P",editable:true,identity:saved,summary:{}};
  const coordinator=new SourceReconnectCoordinator(context,{authorize,attach,release,cues,store,probe,fingerprint});
  return {file,handle,store,authorize,attach,release,cues,probe,fingerprint,context,coordinator};
}
describe("local reconnect lifecycle",()=>{
  it("confirmed deletion clears only its scoped handle, releases accepted media and stays fenced",async()=>{
    const f=fixture();await f.coordinator.recover();await f.coordinator.projectDeleted();await f.coordinator.projectDeleted();
    expect(f.release).toHaveBeenCalledOnce();expect(f.store.clear).toHaveBeenCalledWith("v2:A:P");expect(f.store.clearAccount).not.toHaveBeenCalled();
    await f.coordinator.signOutFailed();await f.coordinator.recover();expect(f.attach).toHaveBeenCalledOnce();
  });
  it("deletion fences a delayed probe and clears a delayed accepted-handle write again",async()=>{
    const f=fixture(null);let complete!:()=>void;f.store.save.mockImplementationOnce(()=>new Promise<void>(done=>{complete=done;}));
    await f.coordinator.pick(f.file,f.handle);f.coordinator.confirm();await f.coordinator.projectDeleted();complete();await Promise.resolve();await Promise.resolve();
    expect(f.store.clear).toHaveBeenCalledTimes(2);expect(f.store.clearAccount).not.toHaveBeenCalled();
    let probeDone!:(v:{ok:true;metadata:SourceProbeMetadata})=>void;
    const g=fixture();g.probe.mockImplementationOnce(()=>new Promise(done=>{probeDone=done;}));const pending=g.coordinator.pick(g.file);
    await Promise.resolve();await Promise.resolve();await g.coordinator.projectDeleted();probeDone({ok:true,metadata});await pending;expect(g.attach).not.toHaveBeenCalled();
  });
  it("authorizes before the account-keyed lookup and attaches passive exact without a binding",async()=>{
    const f=fixture();await f.coordinator.recover();
    expect(f.authorize.mock.invocationCallOrder[0]).toBeLessThan(f.store.load.mock.invocationCallOrder[0]);
    expect(f.store.load.mock.calls.map(call=>call[0])).toEqual(["v2:A:P","P"]);
    expect(f.attach.mock.calls[0][1]).toBe(false);expect(f.store.save).not.toHaveBeenCalled();
  });
  it.each([false,true])("ineligible/rejected session never reads handles (%s)",async editable=>{
    const f=fixture();f.context.editable=editable;f.authorize.mockResolvedValue(false);await f.coordinator.recover();
    expect(f.store.load).not.toHaveBeenCalled();expect(f.probe).not.toHaveBeenCalled();
  });
  it.each(["legacy","probable","mismatch"])("%s needs confirmation",async kind=>{
    const f=fixture(kind==="mismatch"?{...identity,sampleSha256:"b".repeat(64)}:null);
    if(kind==="probable")f.context.summary={duration:2,width:1920,height:1080} as typeof f.context.summary;
    if(kind==="legacy")f.context.summary={fileName:"legacy.mp4"} as typeof f.context.summary;
    await f.coordinator.pick(f.file,f.handle);expect(f.coordinator.getSnapshot().comparison).toBe(kind==="legacy"?"unknown":kind);expect(f.attach).not.toHaveBeenCalled();
    f.coordinator.confirm();expect(f.attach.mock.calls[0][1]).toBe(true);
    f.coordinator.confirm();expect(f.attach).toHaveBeenCalledOnce();
  });
  it("the project's own saved copy attaches on a likely match, but a real difference still asks",async()=>{
    const f=fixture(null);f.context.summary={duration:2,width:1920,height:1080} as typeof f.context.summary;
    await f.coordinator.pick(f.file,undefined,{saved:true});
    expect(f.coordinator.getSnapshot().phase).toBe("attached");expect(f.attach.mock.calls[0][1]).toBe(true);expect(f.context.identity).toEqual(identity);
    const g=fixture({...identity,sampleSha256:"b".repeat(64)});
    await g.coordinator.pick(g.file,undefined,{saved:true});
    expect(g.coordinator.getSnapshot()).toMatchObject({phase:"comparison",comparison:"mismatch"});expect(g.attach).not.toHaveBeenCalled();
  });
  it("first pick on a never-sourced project attaches, binds identity and saves the handle",async()=>{
    const f=fixture(null);await f.coordinator.pick(f.file,f.handle);
    expect(f.coordinator.getSnapshot()).toMatchObject({phase:"attached"});expect(f.coordinator.getSnapshot().comparison).toBeUndefined();expect(f.attach).toHaveBeenCalledOnce();expect(f.attach.mock.calls[0][1]).toBe(true);
    expect(f.store.save).toHaveBeenCalledExactlyOnceWith("v2:A:P",f.handle);expect(f.context.identity).toEqual(identity);
    expect(f.context.summary).toEqual({fileName:"source.mp4",duration:2,width:1920,height:1080,container:"video/mp4"});
  });
  it("first pick with timing outliers goes straight to timing-review",async()=>{
    const f=fixture(null);f.cues.mockReturnValue(fromTranscriptionResult([{s:0,e:4,t:"Too long"}]));await f.coordinator.pick(f.file,f.handle);
    expect(f.coordinator.getSnapshot()).toMatchObject({phase:"timing-review",comparison:"unknown",candidate:{file:f.file}});expect(f.attach).not.toHaveBeenCalled();
    f.coordinator.keepAll();expect(f.attach).toHaveBeenCalledOnce();expect(f.attach.mock.calls[0][1]).toBe(true);expect(f.store.save).toHaveBeenCalledOnce();
  });
  it("a failed first pick shows its error and does not attach",async()=>{
    const f=fixture(null);f.probe.mockResolvedValue({ok:false,code:"SOURCE_UNREADABLE",message:"Unreadable video."});await f.coordinator.pick(f.file,f.handle);
    expect(f.coordinator.getSnapshot()).toMatchObject({phase:"error",message:"Unreadable video."});expect(f.attach).not.toHaveBeenCalled();expect(f.store.save).not.toHaveBeenCalled();
  });
  it("passive recovery of a never-sourced project still asks for confirmation",async()=>{
    const f=fixture(null);await f.coordinator.recover();
    expect(f.coordinator.getSnapshot()).toMatchObject({phase:"comparison",comparison:"unknown"});expect(f.attach).not.toHaveBeenCalled();
  });
  it("Cancel releases the candidate and never writes or changes accepted media",async()=>{
    const f=fixture(null);f.context.summary={fileName:"legacy.mp4"};await f.coordinator.pick(f.file);f.coordinator.cancel();
    expect(f.coordinator.getSnapshot().candidate).toBeUndefined();expect(f.attach).not.toHaveBeenCalled();expect(f.store.save).not.toHaveBeenCalled();expect(f.release).not.toHaveBeenCalled();
  });
  it("requestPermission starts in the retry call before any awaited authorization",async()=>{
    const f=fixture();f.handle.queryPermission.mockResolvedValue("prompt");await f.coordinator.recover();
    expect(f.handle.requestPermission).not.toHaveBeenCalled();const pending=f.coordinator.retryAccess();
    expect(f.handle.requestPermission).toHaveBeenCalledOnce();await pending;expect(f.attach).toHaveBeenCalledOnce();
  });
  it("denied retry offers the picker without reading a file",async()=>{
    const f=fixture();f.handle.queryPermission.mockResolvedValue("prompt");f.handle.requestPermission.mockResolvedValue("denied");await f.coordinator.recover();await f.coordinator.retryAccess();
    expect(f.handle.getFile).not.toHaveBeenCalled();expect(f.coordinator.getSnapshot().message).toContain("Choose");
  });
  it.each(["signout","dispose","pick"])("fences delayed probes after %s",async action=>{
    const f=fixture();let resolve!:(value:{ok:true;metadata:SourceProbeMetadata})=>void;
    f.probe.mockImplementationOnce(()=>new Promise(done=>{resolve=done;}));const pending=f.coordinator.pick(f.file);
    await Promise.resolve();await Promise.resolve();
    if(action==="dispose")f.coordinator.dispose();else if(action==="signout")f.coordinator.signOutStart();else f.coordinator.cancel();
    resolve({ok:true,metadata});await pending;expect(f.attach).not.toHaveBeenCalled();expect(f.store.save).not.toHaveBeenCalled();
  });
  it("reviews every cue and word extent and preserves all data on keep-all",async()=>{
    const f=fixture(null);const cues=fromTranscriptionResult([{s:0,e:4,t:"Retain these words"}]);f.cues.mockReturnValue(cues);
    const original=JSON.stringify(cues);await f.coordinator.pick(f.file);
    expect(f.coordinator.getSnapshot().phase).toBe("timing-review");expect(f.attach).not.toHaveBeenCalled();
    f.coordinator.keepAll();expect(f.attach).toHaveBeenCalledOnce();expect(JSON.stringify(cues)).toBe(original);
    expect(sourceOutliers(cues,2000)).toHaveLength(1);expect(captionExtent(cues)).toBe(4000);
  });
  it("uses a safe picked name rather than combining a new identity with old metadata",()=>{
    expect(sourceSummary(new File(["x"],"C:/unsafe.mp4"),metadata,identity).fileName).toBe("Local video.mp4");
  });
  it("sign-out start discards pending work while retaining accepted media and handles",async()=>{
    const f=fixture();await f.coordinator.recover();await f.coordinator.pick(new File(["x"],"new.mp4"));f.coordinator.signOutStart();
    expect(f.release).not.toHaveBeenCalled();expect(f.store.clearAccount).not.toHaveBeenCalled();expect(f.coordinator.getSnapshot().candidate).toBeUndefined();
  });
  it("successful sign-out releases accepted media and erases only its account",async()=>{
    const f=fixture();await f.coordinator.recover();f.coordinator.signOutStart();await f.coordinator.signOutSuccess();
    expect(f.release).toHaveBeenCalledOnce();expect(f.store.clearAccount).toHaveBeenCalledExactlyOnceWith("A");expect(f.coordinator.getSnapshot().phase).toBe("session-ended");
  });
  it.each([true,false])("failed sign-out never erases handles and resumes only if session valid=%s",async valid=>{
    const f=fixture();await f.coordinator.recover();f.coordinator.signOutStart();f.authorize.mockResolvedValue(valid);await f.coordinator.signOutFailed();
    expect(f.release).not.toHaveBeenCalled();expect(f.store.clearAccount).not.toHaveBeenCalled();expect(f.store.clear).not.toHaveBeenCalled();
    expect(f.coordinator.getSnapshot().phase).toBe(valid?"attached":"session-ended");
    if(!valid){await f.coordinator.recover();expect(f.store.load.mock.calls.map(call=>call[0])).toEqual(["v2:A:P","P"]);}
  });
  it("Stay/cancel retains accepted media without running sign-out lifecycle",async()=>{
    const f=fixture();await f.coordinator.recover();f.coordinator.cancel();expect(f.coordinator.getSnapshot().phase).toBe("attached");
    expect(f.release).not.toHaveBeenCalled();expect(f.store.clearAccount).not.toHaveBeenCalled();
  });
});

it("invalidation and other-tab sign-out fence accepted media without successful cleanup",async()=>{
 const f=fixture();await f.coordinator.recover();f.coordinator.sessionInvalidated();await f.coordinator.recover();
 expect(f.coordinator.getSnapshot().phase).toBe("session-ended");expect(f.store.load.mock.calls.map(call=>call[0])).toEqual(["v2:A:P","P"]);expect(f.release).not.toHaveBeenCalled();expect(f.store.clearAccount).not.toHaveBeenCalled();
 f.authorize.mockResolvedValue(true);await f.coordinator.signOutFailed();expect(f.coordinator.getSnapshot().phase).toBe("attached");
});

it("an in-flight handle write is retained after invalidation and a failed sign-out",async()=>{
 const f=fixture(null);let finish!:()=>void;f.store.save.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
 await f.coordinator.pick(f.file,f.handle);f.coordinator.confirm();f.coordinator.sessionInvalidated();f.authorize.mockResolvedValue(false);await f.coordinator.signOutFailed();finish();await Promise.resolve();await Promise.resolve();
 expect(f.store.clear).not.toHaveBeenCalled();expect(f.store.clearAccount).not.toHaveBeenCalled();expect(f.release).not.toHaveBeenCalled();
});
it("a handle write finishing after confirmed success cannot recreate an account record",async()=>{
 const f=fixture(null);let finish!:()=>void;f.store.save.mockImplementationOnce(()=>new Promise<void>(resolve=>{finish=resolve;}));
 await f.coordinator.pick(f.file,f.handle);f.coordinator.confirm();await f.coordinator.signOutSuccess();finish();await Promise.resolve();await Promise.resolve();
 expect(f.store.clearAccount).toHaveBeenCalledExactlyOnceWith("A");expect(f.store.clear).toHaveBeenCalledExactlyOnceWith("v2:A:P");
});

it("account/project disposal releases accepted File and URL resources without erasing stored handles",async()=>{
 const f=fixture();await f.coordinator.recover();f.coordinator.dispose();expect(f.release).toHaveBeenCalledOnce();expect(f.store.clear).not.toHaveBeenCalled();expect(f.store.clearAccount).not.toHaveBeenCalled();
});

describe("old saved access visibility and removal",()=>{
 it.each([true,false])("detects an eligible project's legacy handle (exists=%s)",async exists=>{
  const f=fixture();f.store.load.mockImplementation(async key=>key==="P"&&!exists?null:f.handle);
  await f.coordinator.recover();expect(f.coordinator.getSnapshot().legacyHandle).toBe(exists);
  expect(f.store.load.mock.calls.map(call=>call[0])).toEqual(["v2:A:P","P"]);
 });
 it("clears only the project-only key and confirms removal without disturbing accepted media",async()=>{
  const f=fixture();await f.coordinator.recover();await f.coordinator.forgetLegacy();
  expect(f.store.clear).toHaveBeenCalledExactlyOnceWith("P");expect(f.store.clearAccount).not.toHaveBeenCalled();expect(f.release).not.toHaveBeenCalled();
  expect(f.coordinator.getSnapshot()).toMatchObject({phase:"attached",legacyHandle:false,legacyFeedback:{kind:"status",message:"Old saved access removed"}});
 });
 it("keeps the control and exposes an error when removal fails",async()=>{
  const f=fixture();await f.coordinator.recover();f.store.clear.mockRejectedValue(new Error("Injected IDB failure"));await f.coordinator.forgetLegacy();
  expect(f.coordinator.getSnapshot()).toMatchObject({legacyHandle:true,legacyFeedback:{kind:"error",message:"Old saved access could not be removed. Try again."}});expect(f.store.clear).toHaveBeenCalledExactlyOnceWith("P");
 });
 it("a missing legacy record produces no false success",async()=>{
  const f=fixture();await f.coordinator.recover();f.store.load.mockResolvedValue(null);await f.coordinator.forgetLegacy();
  expect(f.store.clear).not.toHaveBeenCalled();expect(f.coordinator.getSnapshot()).toMatchObject({legacyHandle:false,legacyFeedback:undefined});
 });
 it("ineligible removal never reads or clears handles and never confirms success",async()=>{
  const f=fixture();f.authorize.mockResolvedValue(false);await f.coordinator.forgetLegacy();
  expect(f.store.load).not.toHaveBeenCalled();expect(f.store.clear).not.toHaveBeenCalled();expect(f.coordinator.getSnapshot().legacyFeedback).toBeUndefined();
 });
 it("fences an old-handle detection completing after sign-out starts",async()=>{
  const f=fixture();let finish!:(value:typeof f.handle)=>void;f.store.load.mockImplementation(async key=>key==="P"?new Promise(resolve=>{finish=resolve;}):f.handle);
  await f.coordinator.recover();f.coordinator.signOutStart();finish(f.handle);await Promise.resolve();await Promise.resolve();expect(f.coordinator.getSnapshot().legacyHandle).toBe(false);
 });
 it("fences removal eligibility and refuses to clear after generation changes",async()=>{
  const f=fixture();await f.coordinator.recover();let finish!:(value:boolean)=>void;f.authorize.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
  const pending=f.coordinator.forgetLegacy();f.coordinator.signOutStart();finish(true);await pending;expect(f.store.clear).not.toHaveBeenCalled();expect(f.coordinator.getSnapshot().legacyFeedback).toBeUndefined();
 });
 it("fences feedback from an already-started clear when the session ends",async()=>{
  const f=fixture();await f.coordinator.recover();let finish!:()=>void;f.store.clear.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));const pending=f.coordinator.forgetLegacy();await Promise.resolve();await Promise.resolve();await Promise.resolve();f.coordinator.sessionInvalidated();finish();await pending;
  expect(f.coordinator.getSnapshot().legacyFeedback).toBeUndefined();expect(f.store.clear).toHaveBeenCalledExactlyOnceWith("P");
 });
});
