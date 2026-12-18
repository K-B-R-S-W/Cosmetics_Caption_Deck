/**
 * Colour grade and vignette for the video picture (never the captions). Stored in the v18 document
 * container `grade`, drawn by the shared renderer, so the preview and the exported file match.
 */

export type GradeSettings = Readonly<{
  look: string;
  /** Each from -1 to 1. 0 leaves the picture alone. */
  exposure: number;
  contrast: number;
  saturation: number;
  warmth: number;
  /** 0 to 1. */
  vignette: number;
}>;

export const NEUTRAL_GRADE: GradeSettings = { look: "natural", exposure: 0, contrast: 0, saturation: 0, warmth: 0, vignette: 0 };

type Adjust = Omit<GradeSettings, "look">;

export const GRADE_LOOKS: ReadonlyArray<Readonly<{ id: string; label: string; adjust: Adjust }>> = [
  { id: "natural", label: "Natural", adjust: { exposure: 0, contrast: 0, saturation: 0, warmth: 0, vignette: 0 } },
  { id: "warm", label: "Warm", adjust: { exposure: 0.05, contrast: 0.05, saturation: 0.1, warmth: 0.5, vignette: 0.1 } },
  { id: "cool", label: "Cool", adjust: { exposure: 0, contrast: 0.05, saturation: -0.05, warmth: -0.5, vignette: 0.1 } },
  { id: "vivid", label: "Vivid", adjust: { exposure: 0.05, contrast: 0.2, saturation: 0.45, warmth: 0.05, vignette: 0 } },
  { id: "soft", label: "Soft", adjust: { exposure: 0.1, contrast: -0.2, saturation: -0.1, warmth: 0.15, vignette: 0.15 } },
  { id: "cinematic", label: "Cinematic", adjust: { exposure: -0.05, contrast: 0.3, saturation: -0.1, warmth: -0.15, vignette: 0.45 } },
  { id: "mono", label: "Black & white", adjust: { exposure: 0, contrast: 0.2, saturation: -1, warmth: 0, vignette: 0.2 } },
];

export const GRADE_FIELDS = ["exposure", "contrast", "saturation", "warmth", "vignette"] as const;
export type GradeField = typeof GRADE_FIELDS[number];

function num(value: unknown, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : 0;
}

/** Stored values may be missing, old or damaged, so each is clamped. */
export function resolveGrade(raw: Readonly<Record<string, unknown>> | undefined): GradeSettings {
  if (!raw) return NEUTRAL_GRADE;
  return {
    look: typeof raw.look === "string" && raw.look.length <= 24 ? raw.look : "custom",
    exposure: num(raw.exposure, -1, 1),
    contrast: num(raw.contrast, -1, 1),
    saturation: num(raw.saturation, -1, 1),
    warmth: num(raw.warmth, -1, 1),
    vignette: num(raw.vignette, 0, 1),
  };
}

export function isNeutralGrade(grade: GradeSettings): boolean {
  return GRADE_FIELDS.every((field) => grade[field] === 0);
}

export function gradeFromLook(id: string): GradeSettings {
  const look = GRADE_LOOKS.find((candidate) => candidate.id === id) ?? GRADE_LOOKS[0];
  return { look: look.id, ...look.adjust };
}

/** Which look the numbers match exactly, or "custom" once any slider is moved. */
export function lookOf(grade: GradeSettings): string {
  const match = GRADE_LOOKS.find((look) => GRADE_FIELDS.every((field) => look.adjust[field] === grade[field]));
  return match?.id ?? "custom";
}

/** The CSS filter the canvas applies to the video picture. Empty when nothing needs changing. */
export function gradeFilter(grade: GradeSettings): string {
  const parts: string[] = [];
  if (grade.exposure !== 0) parts.push(`brightness(${(1 + grade.exposure * 0.5).toFixed(3)})`);
  if (grade.contrast !== 0) parts.push(`contrast(${(1 + grade.contrast * 0.5).toFixed(3)})`);
  if (grade.saturation !== 0) parts.push(`saturate(${(1 + grade.saturation).toFixed(3)})`);
  return parts.join(" ");
}

/** Warmth is a gentle orange or blue wash over the picture. Colours here are export colours, not interface colours. */
export function gradeTint(grade: GradeSettings): { color: string; alpha: number } | null {
  if (grade.warmth === 0) return null;
  return { color: grade.warmth > 0 ? "#FF9A3C" : "#3C8CFF", alpha: Math.abs(grade.warmth) * 0.3 };
}
