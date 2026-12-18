"use client";
import { useRef, useState } from "react";
import { Toast } from "../ui/Toast";
import { createPortal } from "react-dom";
import { SourceVideoMenu } from "./SourceVideoMenu";
import { Button } from "../ui/Button";
import { chooseSourceFile } from "@/lib/media/sourceHandleStore";
import { sourceOutliers, type SourceReconnectCoordinator, type ReconnectState } from "@/lib/media/sourceReconnect";
import type { CaptionCue } from "@/lib/captions/document";
import type { SourceIdentity } from "@/lib/media/sourceIdentity";
import type { SourceSummary } from "@/lib/projects/projectState";
import { SourceComparison } from "./SourceComparison";
import { SourceTimingReview } from "./SourceTimingReview";
export function SourceReconnect({coordinator,state,saved,savedIdentity,cues,attached,unsaved,outliers,jump,headerTarget,onRemove,hideStatusBar}:{hideStatusBar?:boolean;headerTarget?:HTMLElement|null;onRemove?:()=>void;coordinator:SourceReconnectCoordinator;state:ReconnectState;saved:SourceSummary;savedIdentity?:SourceIdentity|null;cues:readonly CaptionCue[];attached:boolean;unsaved:boolean;outliers:readonly CaptionCue[];jump:(id:string)=>void}) {
  const input=useRef<HTMLInputElement>(null);
  const [dismissedMessage,setDismissedMessage]=useState<string|null>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const cancel=()=>{coordinator.cancel();setTimeout(()=>(trigger.current??headerTarget?.querySelector<HTMLElement>('[aria-label="Video attached"]'))?.focus(),0);};
  const pick=async()=>{
    const result=await chooseSourceFile();
    if(result.status==="unsupported")input.current?.click();
    else if(result.status==="selected")await coordinator.pick(result.file,result.handle);
  };
  const checking=state.phase==="checking";
  const ended=state.phase==="session-ended";
  const label=checking?"Checking video?":attached&&!ended?"Video attached":"Video not connected";
  const detail=ended?"Sign in again before reconnecting a local video.":checking?undefined:attached?"Stays on this device":unsaved?"Your captions are retained in this editor. Reconnect to preview, play or export.":"Your captions are saved. Reconnect to preview, play or export.";
  const hasSavedSource=Boolean(savedIdentity)||Boolean(saved.fileName||saved.duration||saved.width||saved.height||saved.container);
  const showStatusBar=hasSavedSource||attached||state.phase!=="unavailable"||Boolean(state.message)||Boolean(state.legacyFeedback)||Boolean(state.legacyHandle);
  if(attached && state.phase === "attached" && outliers.length === 0) {
    const menu=<>{!hideStatusBar&&<SourceVideoMenu change={()=>void pick()} remove={onRemove??(()=>void coordinator.disconnect())} forgetLegacy={state.legacyHandle?()=>void coordinator.forgetLegacy():undefined}/>}
      <input ref={input} type="file" accept="video/mp4,video/quicktime,.mp4,.m4v,.mov" className="cd-source-picker" hidden aria-label="Reconnect local video" onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void coordinator.pick(file);}} />
      {state.legacyFeedback&&<span role={state.legacyFeedback.kind==="error"?"alert":"status"}>{state.legacyFeedback.message}</span>}</>;
    return headerTarget?createPortal(menu,headerTarget):menu;
  }
  return <section className="cd-source-reconnect" aria-label="Local video source">
    {attached && state.phase==="attached" && headerTarget && !hideStatusBar && createPortal(<SourceVideoMenu change={()=>void pick()} remove={onRemove??(()=>void coordinator.disconnect())} forgetLegacy={state.legacyHandle?()=>void coordinator.forgetLegacy():undefined}/>,headerTarget)}
    {showStatusBar && !hideStatusBar && <div className="cd-source-status-bar">
      <div className="cd-source-status" role="status">
        <span className={`cd-source-status-dot ${checking?"is-checking":attached&&!ended?"is-attached":"is-disconnected"}`} aria-hidden="true" />
        <span className="cd-source-status-label">{label}</span>
        {detail&&<span className="cd-source-status-detail" title={detail}>{detail}</span>}
      </div>
      <div className="cd-source-actions">
        {state.phase==="permission-needed"&&<Button size="sm" onClick={()=>void coordinator.retryAccess()}>Retry access</Button>}
        <Button ref={trigger} size="sm" variant="secondary" disabled={checking||ended} onClick={()=>void pick()}>{attached?"Change video":"Reconnect video"}</Button>
        {checking&&<Button size="sm" variant="ghost" onClick={cancel}>Cancel inspection</Button>}
        {state.legacyHandle&&!(attached&&state.phase==="attached")&&<Button size="sm" variant="ghost" className="cd-source-legacy-action" onClick={()=>void coordinator.forgetLegacy()}>Remove old saved access</Button>}
      </div>
    </div>}
    {state.legacyFeedback&&<p className={`cd-source-feedback ${state.legacyFeedback.kind==="error"?"is-error":"is-success"}`} role={state.legacyFeedback.kind==="error"?"alert":"status"}>{state.legacyFeedback.message}</p>}
    {state.message&&!ended&&(hideStatusBar
      ?dismissedMessage!==state.message&&<Toast key={state.message} tone="error" message={state.message} onDismiss={()=>setDismissedMessage(state.message??null)}/>
      :<p className="cd-source-detail-note">{state.message}</p>)}
    <input ref={input} type="file" accept="video/mp4,video/quicktime,.mp4,.m4v,.mov" className="cd-source-picker" hidden aria-label="Reconnect local video" onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void coordinator.pick(file);}} />
    {outliers.length>0&&<div className="cd-source-timing-warning" role="status"><p>Caption timing needs review. MP4 export is disabled until all captions and words fit the video.</p><ul>{outliers.map(cue=><li key={cue.id}><Button variant="ghost" onClick={()=>jump(cue.id)}>Review caption: {cue.text}</Button></li>)}</ul></div>}
    <SourceComparison candidate={state.phase==="comparison"?state.candidate:undefined} comparison={state.comparison} saved={saved} savedIdentity={savedIdentity} cancel={cancel} confirm={coordinator.confirm} pick={()=>void pick()} />
    <SourceTimingReview open={state.phase==="timing-review"} cues={state.candidate?sourceOutliers(cues,state.candidate.identity.duration*1000):[]} duration={state.candidate?.identity.duration??0} cancel={cancel} pick={()=>void pick()} keep={coordinator.keepAll} />
  </section>;
}
