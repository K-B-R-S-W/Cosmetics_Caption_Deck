import type { ProjectDocument } from "./document";
import { resolveGrade, type GradeSettings } from "./grade";
import { resolveExit, resolveLoop, type ExitSettings, type LoopSettings } from "./motion";

export type RenderEffects = Readonly<{
  motion: Readonly<{ exit: ExitSettings; loop: LoopSettings }>;
  grade: GradeSettings;
}>;

/** What the renderer needs from a project to draw its grade, exit and loop. Same for preview and export. */
export function renderEffectsOf(
  document: Pick<ProjectDocument, "grade" | "loopAnimation" | "exitAnimation">,
): RenderEffects {
  return {
    motion: { exit: resolveExit(document.exitAnimation), loop: resolveLoop(document.loopAnimation) },
    grade: resolveGrade(document.grade),
  };
}
