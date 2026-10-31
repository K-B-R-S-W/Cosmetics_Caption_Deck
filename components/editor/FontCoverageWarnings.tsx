"use client";
import {fontCoverageFlags} from "@/lib/userFonts/coverage";
import type {UserFont,FontKind} from "@/lib/userFonts/types";

export function FontCoverageWarnings({font,kind=font.kind,className}: {font:Pick<UserFont,"coverage"|"script"|"kind">;kind?:FontKind;className?:string}){
 const {sinhalaPartial,latinPartial}=fontCoverageFlags({...font,kind});
 if(!sinhalaPartial&&!latinPartial)return null;
 return <div className={className} role="status">
  <p>Partial coverage</p>
  {sinhalaPartial&&<p><span>Some Sinhala characters are missing</span><br/>Missing characters use browser fallback fonts.</p>}
  {latinPartial&&<p><span>Some English characters are missing</span><br/>Missing characters use browser fallback fonts.</p>}
 </div>;
}
