"use client";
import { useEffect, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { getProjectSnapshot } from "@/lib/projects/projectPersistenceClient";
import { isAuthOutage } from "@/lib/auth/authOutage";
import { createClient } from "@/lib/supabase/client";
import { SourceReconnectCoordinator, type SourceCandidate } from "@/lib/media/sourceReconnect";
import type { EditableProject } from "@/lib/projects/projectSaveCoordinator";
import type { CaptionCue } from "@/lib/captions/document";
import { onProjectDeleted } from "@/lib/projects/projectLocalCleanup";

const AUTHORIZE_WAITS_MS=[500,2000,6000];
/**
 * Whether this account may still open this project. No answer (offline, a busy service) is asked for
 * again, so a hiccup while a project opens does not count as being signed out.
 */
export async function authorizeSource(id: string | undefined, accountId: string | undefined): Promise<boolean> {
  if(!id || !accountId)return false;
  for(let attempt=0;;attempt+=1){
    try{
      const {data,error}=await createClient().auth.getUser();
      if(!isAuthOutage(error)){
        if(error || data.user?.id!==accountId)return false;
        const owned=await getProjectSnapshot(id);
        if(owned.kind==="loaded")return owned.snapshot.kind==="empty" || owned.snapshot.kind==="current";
        if(owned.kind==="signed-out" || owned.kind==="not-found")return false;
      }
    }catch{ /* No answer. */ }
    if(attempt>=AUTHORIZE_WAITS_MS.length)return false;
    await new Promise(resolve=>setTimeout(resolve,AUTHORIZE_WAITS_MS[attempt]));
  }
}

const leases=new WeakMap<SourceReconnectCoordinator,number>();
export function useSourceReconnect(project: EditableProject | undefined, accountId: string | undefined, callbacks: {
  cues: () => readonly CaptionCue[];
  attach: (candidate: SourceCandidate, bind: boolean) => void;
  release: () => void;
}) {
  const channel=useRef<BroadcastChannel | null>(null);
  const id=project?.id;
  const coordinator=useMemo(()=>new SourceReconnectCoordinator({accountId:accountId??"",projectId:id??"",editable:Boolean(project && accountId),identity:project?.sourceFingerprint,summary:project?.sourceMetadata??{}},{
    authorize:()=>authorizeSource(id,accountId),
    cues:callbacks.cues,attach:callbacks.attach,release:callbacks.release,
    // Account/project remount owns a new coordinator; snapshots do not replace a local draft.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }),[id,accountId]);
  useLayoutEffect(()=>coordinator.setCallbacks(callbacks),[coordinator,callbacks]);
  const state=useSyncExternalStore(coordinator.subscribe,coordinator.getSnapshot,coordinator.getSnapshot);
  useEffect(()=>{
    const lease=(leases.get(coordinator)??0)+1;leases.set(coordinator,lease);
    if(project && accountId)void coordinator.recover();
    const unsubscribeDeletion = onProjectDeleted(notice => {
      if (notice.accountId === accountId && notice.projectId === id) void coordinator.projectDeleted().catch(() => {});
    });
    let broadcast:BroadcastChannel | undefined;
    try { if(typeof BroadcastChannel!=="undefined") {
      broadcast=new BroadcastChannel("captiondeck-source-session-v2");channel.current=broadcast;
      broadcast.onmessage=event=>{if(event.data?.type==="signed-out" && event.data.accountId===accountId){coordinator.sessionInvalidated();}};
    }} catch { /* Session events below still fence this tab when channels are unavailable. */ }
    let unsubscribe=()=>{};
    try { const {data}=createClient().auth.onAuthStateChange(event=>{
      if(event==="SIGNED_OUT"){coordinator.sessionInvalidated();}
    });unsubscribe=()=>data.subscription.unsubscribe(); }catch{ /* Reauthorization remains mandatory before access. */ }
    return ()=>{unsubscribeDeletion();broadcast?.close();if(channel.current===broadcast)channel.current=null;unsubscribe();queueMicrotask(()=>{if(leases.get(coordinator)===lease)coordinator.dispose();});};
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[coordinator]);
  return {coordinator,state,signOutStart:coordinator.signOutStart,signOutFailed:coordinator.signOutFailed,signOutSuccess:async()=>{
    try {await coordinator.signOutSuccess();}finally{channel.current?.postMessage({type:"signed-out",accountId});}
  }};
}
