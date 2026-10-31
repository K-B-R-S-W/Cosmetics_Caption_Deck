"use client";
import { useEffect, useRef, useState } from "react";
import { ModalDialog } from "../ui/ModalDialog";
import { Button } from "../ui/Button";
import { FontCoverageWarnings } from "./FontCoverageWarnings";
import { browserFont, fontRequest, fontMetadata } from "@/lib/userFonts/client";
import { FONT_MESSAGES, UserFontError, type UserFont, type FontKind } from "@/lib/userFonts/types";
import { LEGACY_GOLDEN_SENTENCES } from "@/lib/legacyFonts/goldenSentences";
import { uni2fm } from "@/lib/legacyFonts/converter";
import styles from "./FontImportDialog.module.css";
export function FontImportDialog({fonts,refresh,transport=fetch}: {fonts:readonly UserFont[];refresh:()=>void;transport?:typeof fetch}) {
 const [open,setOpen]=useState(false),[file,setFile]=useState<File|null>(null),[kind,setKind]=useState<FontKind>("unicode");
 const [license,setLicense]=useState(false),[approved,setApproved]=useState(false),[browserReady,setBrowserReady]=useState(false),[busy,setBusy]=useState(false);
 const [preview,setPreview]=useState<UserFont|null>(null),[error,setError]=useState("");
 const face=useRef<FontFace|null>(null),generation=useRef(0);
 const removeFace=()=>{if(face.current){document.fonts.delete(face.current);face.current=null;}};
 useEffect(()=>()=>{generation.current++;if(face.current)document.fonts.delete(face.current);},[]);
 const fail=(error:unknown)=>setError(error instanceof UserFontError?FONT_MESSAGES[error.code]:"This font could not load in your browser. Choose another TTF or OTF file.");
 async function choose(next:File|null){
  const at=++generation.current;removeFace();setFile(next);setPreview(null);setApproved(false);setKind("unicode");setBrowserReady(false);setError("");
  if(!next)return;
  try{const loaded=await browserFont(next,"ImportPreview");if(at!==generation.current){document.fonts.delete(loaded);return;}face.current=loaded;setBrowserReady(true);}
  catch(error){if(at===generation.current)fail(error);}
 }
 function close(){if(busy)return;generation.current++;removeFace();setOpen(false);setFile(null);setPreview(null);setBrowserReady(false);setLicense(false);setApproved(false);setError("");}
 async function send(inspect:boolean){
  if(!file||!browserReady||!license)return;
  setBusy(true);setError("");
  try{
   const body=await fontRequest("/api/user-fonts",{method:"POST",headers:{"Content-Type":"application/octet-stream","x-font-format":file.name.split(".").at(-1)!.toLowerCase(),"x-font-kind":inspect?"unicode":kind,"x-font-license":"true","x-font-action":inspect?"inspect":"save",...(approved&&preview?{"x-font-approved":preview.sha256}:{})},body:await file.arrayBuffer()},transport);
   const metadata=body&&typeof body==="object"&&"font"in body?fontMetadata(body.font):null;
   if(!metadata)throw new UserFontError("FONT_INVALID");
   if(inspect){if(!face.current)throw new UserFontError("FONT_INVALID");face.current.family=metadata.familyName;setPreview(metadata);setApproved(false);}else{refresh();setOpen(false);removeFace();setFile(null);setPreview(null);setLicense(false);setBrowserReady(false);}
  }catch(error){fail(error);}finally{setBusy(false);}
 }
 async function remove(font:UserFont){setBusy(true);setError("");try{await fontRequest("/api/user-fonts/"+font.sha256,{method:"DELETE"},transport);refresh();}catch(error){fail(error);}finally{setBusy(false);}}
 return <div>
  <Button size="sm" variant="secondary" onClick={()=>setOpen(true)}>Import font</Button>
  {fonts.length>0&&<ul className={styles.list} aria-label="Imported fonts">{fonts.map(font=><li key={font.sha256}><span>{font.displayName} - {font.script}{font.kind==="legacy_fm"?" - Legacy":""}</span><Button size="sm" variant="ghost" disabled={busy} onClick={()=>void remove(font)}>Delete {font.displayName}</Button></li>)}</ul>}
  {!open&&error&&<p role="alert">{error}</p>}
  <ModalDialog isOpen={open} onClose={close} title="Import font" className={styles.dialog} dismissDisabled={busy}>
   <div className={styles.content}>
    <p>Fonts stay private to your account. Choose a TTF or OTF up to 4 MiB. Caption text always stays Unicode.</p>
    <label>Font file<input type="file" accept=".ttf,.otf" disabled={busy} onChange={event=>void choose(event.target.files?.[0]??null)}/></label>
    <label className={styles.check}><input type="checkbox" checked={license} disabled={busy} onChange={event=>setLicense(event.target.checked)}/>I have permission to upload and use this font.</label>
    <Button size="sm" disabled={busy||!file||!browserReady||!license} onClick={()=>void send(true)}>Check font</Button>
    {preview&&<>
     <p role="status">Detected script: {preview.script}. {preview.displayName}</p>
     <FontCoverageWarnings font={preview} kind={kind} className={styles.warning}/>
     <label>Font type<select value={kind} disabled={busy} onChange={event=>{setKind(event.target.value==="legacy_fm"?"legacy_fm":"unicode");setApproved(false);}}><option value="unicode">Unicode</option>{preview.legacyEligible&&<option value="legacy_fm">Legacy FM/4u (Sinhala)</option>}</select></label>
     {!preview.legacyEligible&&<p>Legacy requires all existing FM mapping keys; it is unavailable for English-only fonts without these keys.</p>}
     {kind==="legacy_fm"&&<>
      <p>Compare the Sinhala shapes below before approving. Mapping keys alone cannot prove the glyphs form correct Sinhala.</p>
      <div className={styles.preview} aria-label="Legacy font preview">{LEGACY_GOLDEN_SENTENCES.map(sentence=><p key={sentence.id}>{uni2fm(sentence.unicode).runs.map((run,i)=><span key={i} ref={element=>{if(element)element.style.fontFamily=JSON.stringify(run.encoding==="fm"?preview.familyName:"Inter");}}>{run.drawingText}</span>)}</p>)}</div>
      <label className={styles.check}><input type="checkbox" checked={approved} disabled={busy} onChange={event=>setApproved(event.target.checked)}/>I reviewed and approve the Sinhala legacy preview.</label>
     </>}
    </>}
    {error&&<p role="alert" className={styles.warning}>{error}</p>}
    <div className={styles.actions}><Button variant="secondary" disabled={busy} onClick={close}>Cancel</Button><Button disabled={busy||!preview||!license||!browserReady||(kind==="legacy_fm"&&!approved)} onClick={()=>void send(false)}>Save font</Button></div>
   </div>
  </ModalDialog>
 </div>;
}
