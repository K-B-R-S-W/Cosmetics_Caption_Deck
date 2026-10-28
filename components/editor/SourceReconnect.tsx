"use client";
import { useRef } from "react";
import { Button } from "../ui/Button";
import { chooseSourceFile } from "@/lib/media/sourceHandleStore";
import { sourceOutliers, type SourceReconnectCoordinator, type ReconnectState } from "@/lib/media/sourceReconnect";
import type { CaptionCue } from "@/lib/captions/document";
import type { SourceIdentity } from "@/lib/media/sourceIdentity";
import type { SourceSummary } from "@/lib/projects/projectState";
import { SourceComparison } from "./SourceComparison";
import { SourceTimingReview } from "./SourceTimingReview";
export function SourceReconnect({coordinator,state,saved,savedIdentity,cues,attached,unsaved,outliers,jump}:{coordinator:SourceReconnectCoordinator;state:ReconnectState;saved:SourceSummary;savedIdentity?:SourceIdentity|null;cues:readonly CaptionCue[];attached:boolean;unsaved:boolean;outliers:readonly CaptionCue[];jump:(id:string)=>void}) {
  const input=useRef<HTMLInputElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const cancel=()=>{coordinator.cancel();setTimeout(()=>trigger.current?.focus(),0);};
  const pick=async()=>{
    const result=await chooseSourceFile();
    if(result.status==="unsupported")input.current?.click();
    else if(result.status==="selected")await coordinator.pick(result.file,result.handle);
  };
  return <section className="cd-source-reconnect" aria-label="Local video source">
    <p role="status">{state.phase==="session-ended"?"Sign in again before reconnecting a local video.":state.phase==="checking"?"Checking local video…":attached?"Local video attached. Source video stays on this device.":unsaved?"Your captions are retained in this editor. Reconnect a local video to preview, play or export.":"Your captions are saved. Reconnect a local video to preview, play or export."}</p>
    {cues.length===0&&<p>New captions use an explicit 2-second edit range. This is not a video duration.</p>}
    {state.message&&state.phase!=="session-ended"&&<p>{state.message}</p>}
    <div className="cd-source-actions">
      {state.phase==="permission-needed"&&<Button onClick={()=>void coordinator.retryAccess()}>Retry access</Button>}
      <Button ref={trigger} variant="secondary" disabled={state.phase==="checking"||state.phase==="session-ended"} onClick={()=>void pick()}>{attached?"Replace video":"Reconnect video"}</Button>
      {state.phase==="checking"&&<Button variant="ghost" onClick={cancel}>Cancel inspection</Button>}
      <Button variant="ghost" onClick={()=>void coordinator.forgetLegacy()}>Forget legacy local access</Button>
    </div>
    <input ref={input} type="file" accept="video/mp4,video/quicktime,.mp4,.m4v,.mov" className="cd-source-picker" hidden aria-label="Reconnect local video" onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void coordinator.pick(file);}} />
    {outliers.length>0&&<div className="cd-source-timing-warning" role="status"><p>Caption timing needs review. MP4 export is disabled until all captions and words fit the video.</p><ul>{outliers.map(cue=><li key={cue.id}><Button variant="ghost" onClick={()=>jump(cue.id)}>Review caption: {cue.text}</Button></li>)}</ul></div>}
    <SourceComparison candidate={state.phase==="comparison"?state.candidate:undefined} comparison={state.comparison} saved={saved} savedIdentity={savedIdentity} cancel={cancel} confirm={coordinator.confirm} pick={()=>void pick()} />
    <SourceTimingReview open={state.phase==="timing-review"} cues={state.candidate?sourceOutliers(cues,state.candidate.identity.duration*1000):[]} duration={state.candidate?.identity.duration??0} cancel={cancel} pick={()=>void pick()} keep={coordinator.keepAll} />
  </section>;
}
