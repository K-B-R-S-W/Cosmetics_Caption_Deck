import type { CaptionTextFill } from "./document";

/** One-tap metallic text fills. They use the same gradient the renderer already draws for preview and export. */
export const METALLIC_FILLS = [
  { id: "gold", label: "Gold", fill: { mode: "linear-gradient", stops: ["#FFEFA6", "#E3A91F", "#8F5F06"], angleDeg: 90 } },
  { id: "silver", label: "Silver", fill: { mode: "linear-gradient", stops: ["#FFFFFF", "#B7C0CC", "#79838F"], angleDeg: 90 } },
  // Light, dark, light: the bright horizon line that makes chrome read as chrome.
  { id: "chrome", label: "Chrome", fill: { mode: "linear-gradient", stops: ["#F4F7FA", "#5F6975", "#E9EEF4"], angleDeg: 90 } },
] as const satisfies ReadonlyArray<{ id: string; label: string; fill: CaptionTextFill }>;

export type MetallicFillId = (typeof METALLIC_FILLS)[number]["id"];

export function activeMetallicFill(fill: CaptionTextFill): MetallicFillId | null {
  const match = METALLIC_FILLS.find(
    (preset) =>
      fill.mode === "linear-gradient" &&
      preset.fill.angleDeg === fill.angleDeg &&
      preset.fill.stops.length === fill.stops.length &&
      preset.fill.stops.every((stop, index) => stop.toLowerCase() === fill.stops[index]?.toLowerCase()),
  );
  return match?.id ?? null;
}
