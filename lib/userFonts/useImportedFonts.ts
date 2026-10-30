"use client";
import { useEffect, useState, useCallback, useMemo } from "react";
import { listFonts } from "./client";
import { registerImportedFonts } from "../fonts/fontInventory";
import { type UserFont } from "./types";
const EMPTY_FONTS:readonly UserFont[]=Object.freeze([]);
export function useImportedFonts(active:boolean,allowed:boolean=false) {
 const [fonts,setFonts]=useState<UserFont[]>([]),[enabled,setEnabled]=useState(false),[epoch,setEpoch]=useState(0),[notice,setNotice]=useState("");
 useEffect(()=>{registerImportedFonts([]);return()=>registerImportedFonts([]);},[allowed]);
 const refresh=useCallback(()=>setEpoch(value=>value+1),[]);
 useEffect(()=>{
  if(!active||!allowed)return;
  let current=true;
  void listFonts().then(result=>{
   if(!current)return;
   registerImportedFonts(result.enabled?result.fonts:EMPTY_FONTS);setFonts(result.fonts);setEnabled(result.enabled);
   setNotice(result.enabled?"":"Imported fonts are unavailable here. Bundled fallback fonts are shown; saved font choices are preserved.");
  }).catch(()=>{if(current){registerImportedFonts([]);setNotice("Imported fonts could not be loaded. Bundled fallback fonts are shown; saved font choices are preserved.");}});
  return()=>{current=false;};
 },[active,epoch,allowed]);
 return useMemo(()=>({fonts:allowed&&enabled?fonts:EMPTY_FONTS,enabled:allowed&&enabled,notice:allowed?notice:"Imported fonts are disabled here. Bundled fallback fonts are shown; saved font choices are preserved.",refresh,epoch}),[allowed,enabled,fonts,notice,refresh,epoch]);
}
