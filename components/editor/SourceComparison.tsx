"use client";
import { ModalDialog } from "../ui/ModalDialog";
import { Button } from "../ui/Button";
import type { SourceCandidate } from "@/lib/media/sourceReconnect";
import type { SourceIdentity, SourceComparison as Comparison } from "@/lib/media/sourceIdentity";
import type { SourceSummary } from "@/lib/projects/projectState";

export function SourceComparison({candidate,comparison,saved,savedIdentity,cancel,confirm,pick}:{candidate?:SourceCandidate;comparison?:Comparison;saved:SourceSummary;savedIdentity?:SourceIdentity|null;cancel:()=>void;confirm:()=>void;pick:()=>void}) {
  if(!candidate)return null;
  const details=(summary:SourceSummary,identity?:SourceIdentity|null)=>[
    ["Filename",summary.fileName??"Unknown"],["Duration",summary.duration===undefined?"Unknown":`${summary.duration.toFixed(3)} seconds`],
    ["Display dimensions",summary.width&&summary.height?`${summary.width} × ${summary.height}`:"Unknown"],
    ["Container",summary.container??"Unknown"],["Rotation",identity?`${identity.rotation}°`:"Unknown"],
    ["Video codec",identity?.videoCodec??"Unknown"],["Audio codec",identity?.audioCodec??"Unknown"],
  ];
  return <ModalDialog isOpen={Boolean(candidate)} onClose={cancel} title="Reconnect this video?">
    <p>{comparison==="mismatch"?"This video differs from the saved source.":comparison==="probable"?"Video details look similar; its identity cannot be verified.":comparison==="exact"?"Matches the saved source checks. Review its timing before use.":"No saved source identity is available."}</p>
    <p>Captions and the project title will stay unchanged.</p>
    <div className="cd-source-comparison">{[["Saved",details(saved,savedIdentity)],["Picked",details(candidate?.summary??{},candidate?.identity)]] .map(([label,values])=><section key={label as string}><h3>{label as string}</h3><dl>{(values as string[][]).map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl></section>)}</div>
    <div className="cd-dialog-actions"><Button onClick={confirm}>Use this file anyway</Button><Button variant="secondary" onClick={pick}>Pick another</Button><Button variant="ghost" onClick={cancel}>Cancel</Button></div>
  </ModalDialog>;
}
