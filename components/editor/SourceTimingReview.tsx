"use client";
import { ModalDialog } from "../ui/ModalDialog";
import { Button } from "../ui/Button";
import type { CaptionCue } from "@/lib/captions/document";
export function SourceTimingReview({open,cues,duration,cancel,pick,keep}:{open:boolean;cues:readonly CaptionCue[];duration:number;cancel:()=>void;pick:()=>void;keep:()=>void}) {
  return <ModalDialog isOpen={open} onClose={cancel} title="Review caption timing">
    <p>This video ends at {duration.toFixed(3)} seconds. {cues.length} captions or their words extend beyond it. All captions will be retained.</p>
    <ul>{cues.map(cue=><li key={cue.id}>{cue.text} ({(cue.endMs/1000).toFixed(3)} seconds)</li>)}</ul>
    <div className="cd-dialog-actions"><Button onClick={keep}>Keep all captions and review timing</Button><Button variant="secondary" onClick={pick}>Pick another</Button><Button variant="ghost" onClick={cancel}>Cancel</Button></div>
  </ModalDialog>;
}
