import type { ProjectDocument } from "./document";
import { DEFAULT_DESIGN, type DesignSettings } from "./design";
import { resolveGrade, type GradeSettings } from "./grade";
import { BASE_LAYER_ID, layersOf } from "./layers";
import { resolveExit, resolveLoop, type ExitSettings, type LoopSettings } from "./motion";
import { locateRule, wordsOf } from "./scene";
import { SMART_LIMITS, activeMarks, resolveSmartStyle } from "./smartStyle";

/** A stretch of the video worth stressing: a zoom or a sound starts at `s` (seconds). */
export type Moment = Readonly<{ s: number; e: number }>;

export type RenderEffects = Readonly<{
  motion: Readonly<{ exit: ExitSettings; loop: LoopSettings }>;
  grade: GradeSettings;
  design: DesignSettings;
  /** Key lines, where the punch-in zoom happens. */
  zooms: readonly Moment[];
  /** Key words and titles, where the sound effects play. */
  sounds: readonly Readonly<{ at: number; kind: "pop" | "swoosh" }>[];
}>;

/** What the renderer needs from a project. Same for preview and export. */
export function renderEffectsOf(
  document: Pick<ProjectDocument, "grade" | "loopAnimation" | "exitAnimation"> & Partial<Pick<ProjectDocument, "smartStyle" | "cues" | "layers">>,
): RenderEffects {
  const smart = resolveSmartStyle(document.smartStyle);
  const design = smart.design ?? DEFAULT_DESIGN;
  const zooms: Moment[] = [];
  const sounds: Array<{ at: number; kind: "pop" | "swoosh" }> = [];
  if ((design.zoom || design.sound) && document.cues) {
    const full = document as ProjectDocument;
    const cues = layersOf(full).flatMap((layer) => layer.hidden ? [] : layer.id === BASE_LAYER_ID ? full.cues : layer.cues);
    const marks = activeMarks(smart, cues);
    const threshold = SMART_LIMITS.lineThreshold[smart.level];
    for (const cue of cues) {
      const s = cue.startMs / 1000;
      const keyLine = smart.marks.some((mark) => mark.cueId === cue.id && mark.line >= threshold) && !smart.off.includes(`${cue.id}:L`);
      const titled = design.behind.some((title) => title.cueId === cue.id);
      if (design.zoom && keyLine) zooms.push({ s, e: cue.endMs / 1000 });
      if (!design.sound) continue;
      if (titled || (design.zoom && keyLine)) sounds.push({ at: s, kind: "swoosh" });
      else if (marks.some((mark) => mark.cueId === cue.id && mark.kind === "word")) {
        const mark = marks.find((item) => item.cueId === cue.id && item.kind === "word")!;
        const index = Number(mark.key.split(":")[1]);
        const count = cue.text.trim().split(/\s+/u).filter(Boolean).length || 1;
        const at = cue.words?.length === count ? cue.words[index].startMs / 1000 : s + (index / count) * (cue.endMs - cue.startMs) / 1000;
        sounds.push({ at: Number.isFinite(at) ? at : s, kind: "pop" });
      }
    }
    // Words that fly in swoosh as they arrive.
    const known = cues.map((cue) => ({ cueId: cue.id, text: cue.text, startMs: cue.startMs }));
    for (const rule of design.sound ? design.rules : []) {
      if (!rule.style.from || rule.style.from === "none") continue;
      const found = locateRule(rule, known)?.[0];
      const cue = found && cues.find((item) => item.id === found.cueId);
      if (!found || !cue) continue;
      const { from } = found;
      const words = wordsOf(cue.text);
      const at = cue.words?.length === words.length ? cue.words[from].startMs / 1000 : (cue.startMs + (from / words.length) * (cue.endMs - cue.startMs)) / 1000;
      sounds.push({ at: Number.isFinite(at) ? at : cue.startMs / 1000, kind: "swoosh" });
    }
    zooms.sort((a, b) => a.s - b.s);
    sounds.sort((a, b) => a.at - b.at);
  }
  return {
    motion: { exit: resolveExit(document.exitAnimation), loop: resolveLoop(document.loopAnimation) },
    grade: resolveGrade(document.grade),
    design,
    zooms,
    sounds,
  };
}
