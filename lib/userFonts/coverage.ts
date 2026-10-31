import {LATIN_POINTS,type UserFont} from "./types";

// Unicode 16.0 assigned Sinhala-block characters. Verified offline against
// Node's Unicode 16.0 properties and Python unicodedata 15.1 (identical set).
// Pin the set so browser Unicode versions do not change warning behavior.
const assignedRanges=[
 [0x0d81,0x0d83],[0x0d85,0x0d96],[0x0d9a,0x0db1],[0x0db3,0x0dbb],
 [0x0dbd,0x0dbd],[0x0dc0,0x0dc6],[0x0dca,0x0dca],[0x0dcf,0x0dd4],
 [0x0dd6,0x0dd6],[0x0dd8,0x0ddf],[0x0de6,0x0def],[0x0df2,0x0df4],
] as const;
export const ASSIGNED_SINHALA_POINTS:readonly number[]=Object.freeze(assignedRanges.flatMap(([start,end])=>Array.from({length:end-start+1},(_,index)=>start+index)));

// These flags are derived, never stored. A wholly absent script is not partial.
export function fontCoverageFlags(font:Pick<UserFont,"coverage"|"script"|"kind">){
 if(font.kind==="legacy_fm")return {sinhalaPartial:false,latinPartial:false};
 const covered=new Set(font.coverage);
 const sinhalaCount=ASSIGNED_SINHALA_POINTS.filter(point=>covered.has(point)).length;
 const latinCount=LATIN_POINTS.filter(point=>covered.has(point)).length;
 return {
  sinhalaPartial:font.script!=="english"&&sinhalaCount>0&&sinhalaCount<ASSIGNED_SINHALA_POINTS.length,
  latinPartial:font.script!=="sinhala"&&latinCount>0&&latinCount<LATIN_POINTS.length,
 };
}
