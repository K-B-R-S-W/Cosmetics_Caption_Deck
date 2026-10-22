import type {
  PresetFallbackNotice,
  ProjectStylePreset,
} from "./presets";

export type CaptionPresetDto = Readonly<{
  id: string;
  preset: ProjectStylePreset;
  notices: readonly PresetFallbackNotice[];
  createdAt: string;
  updatedAt: string;
}>;

export const CAPTION_PRESET_ERROR_MESSAGES = Object.freeze({
  PRESET_NOT_FOUND: "Preset not found.",
  PRESET_INVALID: "The preset settings are invalid.",
  PRESET_NAME_INVALID: "Enter a preset name between 1 and 60 characters.",
  PRESET_NAME_EXISTS: "You already have a preset with that name.",
  PRESET_LIMIT_REACHED: "You can save up to 50 presets.",
  PRESET_READ_FAILED: "CaptionDeck could not load presets. Try again.",
  PRESET_WRITE_FAILED: "CaptionDeck could not save that preset. Try again.",
  PRESET_DELETE_FAILED: "CaptionDeck could not delete that preset. Try again.",
} as const);

export type CaptionPresetErrorCode = keyof typeof CAPTION_PRESET_ERROR_MESSAGES;

export function captionPresetError(
  errorCode: CaptionPresetErrorCode,
  status: number,
): Response {
  return Response.json(
    { error: CAPTION_PRESET_ERROR_MESSAGES[errorCode], errorCode },
    { status },
  );
}

export function nextDuplicatePresetName(
  sourceName: string,
  existingNames: readonly string[],
): string | null {
  const occupied = new Set(existingNames);
  for (let copy = 1; copy <= 50; copy += 1) {
    const suffix = copy === 1 ? " copy" : ` copy ${copy}`;
    const stem = sourceName.slice(0, 60 - suffix.length).trimEnd();
    const candidate = `${stem}${suffix}`;
    if (!occupied.has(candidate)) return candidate;
  }
  return null;
}
