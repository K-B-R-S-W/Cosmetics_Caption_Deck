import { BACKGROUNDS, LAYOUTS, LOOKS, MOTIONS, type Background, type Layout, type Look, type Motion } from "./design";

export const MAX_PROMPT_CHARS = 300;
export type DesignChoice = Readonly<{ layout: Layout; look: Look; motion: Motion; zoom: boolean; progress: boolean; background: Background; sound: boolean }>;

/** The model may only choose from our own parts. Anything else is refused. */
export function validateDesignChoice(raw: unknown): DesignChoice | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const layout = LAYOUTS.find((item) => item === c.layout);
  const look = LOOKS.find((item) => item === c.look);
  const motion = MOTIONS.find((item) => item === c.motion);
  if (!layout || !look || !motion) return null;
  return {
    layout, look, motion, zoom: c.zoom === true, progress: c.progress === true, sound: c.sound === true,
    background: BACKGROUNDS.find((item) => item === c.background) ?? "off",
  };
}
