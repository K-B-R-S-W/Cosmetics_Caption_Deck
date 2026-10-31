"use client";
import styles from "./FontCoverageWarnings.module.css";
import {fontCoverageFlags} from "@/lib/userFonts/coverage";
import type {UserFont,FontKind} from "@/lib/userFonts/types";

export function FontCoverageWarnings({font,kind=font.kind,className,fontName}: {font:Pick<UserFont,"coverage"|"script"|"kind">;kind?:FontKind;className?:string;fontName?:string}){
 const {sinhalaPartial,latinPartial}=fontCoverageFlags({...font,kind});
 if(!sinhalaPartial&&!latinPartial)return null;
 return <div className={[styles.callout,className].filter(Boolean).join(" ")} role="status">
  <svg className={styles.icon} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 3 2 21h20L12 3Z"/><path d="M12 9v5m0 3v1"/></svg>
  <div className={styles.body}>
  {fontName&&<p className={styles.name}>{fontName}</p>}
  <p className={styles.heading}>Partial coverage</p>
  {sinhalaPartial&&<p><span>Some Sinhala characters are missing</span><br/>Missing characters use browser fallback fonts.</p>}
  {latinPartial&&<p><span>Some English characters are missing</span><br/>Missing characters use browser fallback fonts.</p>}
  </div>
 </div>;
}
