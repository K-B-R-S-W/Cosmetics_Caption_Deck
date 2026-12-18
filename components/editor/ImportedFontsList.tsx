"use client";
import {Button} from "../ui/Button";
import {FontCoverageWarnings} from "./FontCoverageWarnings";
import {fontCoverageFlags} from "@/lib/userFonts/coverage";
import {FONT_LIMITS,type UserFont} from "@/lib/userFonts/types";
import styles from "./ImportedFontsList.module.css";

const scriptLabels = {sinhala:"Sinhala",english:"English",both:"Sinhala + English"} as const;
export function ImportedFontsList({fonts,busy,onImport,onDelete}: {fonts:readonly UserFont[];busy:boolean;onImport:()=>void;onDelete:(font:UserFont)=>void}) {
 return <section className={styles.section} aria-label="Imported fonts">
  <div className={styles.header}>
   <div className={styles.heading}><h3>Imported fonts</h3><span className={styles.count}>{fonts.length} of {FONT_LIMITS.perAccount}</span></div>
   <Button size="sm" variant="primary" className={styles.importButton} onClick={onImport} icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M12 16V3m-5 5 5-5 5 5M4 15v6h16v-6"/></svg>}>Import font</Button>
  </div>
  {fonts.length===0?<p className={`${styles.empty} cd-font-hint`}>Add your own Sinhala or English fonts. They stay private to your account.</p>:<ul className={styles.list} aria-label="Imported font cards">{fonts.map(font=>{
   const {sinhalaPartial,latinPartial}=fontCoverageFlags(font);
   const partial=sinhalaPartial||latinPartial;
   return <li className={styles.card} key={font.sha256}>
    <div className={styles.row}><span className={styles.name} title={font.displayName}>{font.displayName}</span><Button size="sm" variant="ghost" className={styles.deleteButton} aria-label={"Delete "+font.displayName} disabled={busy} onClick={()=>onDelete(font)} icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/></svg>}>Delete</Button></div>
    <div className={styles.chips}><span className={styles.chip}>{scriptLabels[font.script]}</span><span className={styles.chip}>{font.kind==="legacy_fm"?"Legacy FM/4u":"Unicode"}</span><span className={[styles.chip,partial?styles.partial:styles.full].join(" ")}><span className={styles.dot} aria-hidden="true"/>{partial?"Partial coverage":"Full coverage"}</span></div>
    <FontCoverageWarnings font={font} className={styles.coverage}/>
   </li>;
  })}</ul>}
 </section>;
}
