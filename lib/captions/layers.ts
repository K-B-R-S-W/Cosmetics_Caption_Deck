import type { CaptionCue, ProjectDocument } from "./document";
import { toRenderCaptions } from "./document";
import { restylesCaptions } from "./design";
import { emphasisFor, keyWordFor, resolveSmartStyle } from "./smartStyle";
import type { RenderCaption } from "@/lib/renderer/canvasRenderer";

/**
 * Caption layers. The base layer is the document's own `cues`, so every existing
 * command, alignment run and subtitle download keeps working on it unchanged.
 * Extra layers keep their own cue list, which never has to avoid the other layers'
 * cues in time, only its own. The list is the drawing order: first is at the back.
 */
export const BASE_LAYER_ID = "base";
export const MAX_LAYERS = 5;
export const MAX_LAYER_NAME_LENGTH = 40;
export const DEFAULT_BASE_LAYER_NAME = "Captions";

export type CaptionLayer = Readonly<{
  id: string;
  name: string;
  hidden: boolean;
  /** Empty and ignored for the base layer, which uses the document's own cues. */
  cues: readonly CaptionCue[];
}>;

const BASE: CaptionLayer = Object.freeze({ id: BASE_LAYER_ID, name: DEFAULT_BASE_LAYER_NAME, hidden: false, cues: [] });

export function cleanLayerName(name: string): string {
  return name.replace(/\s+/gu, " ").trim().slice(0, MAX_LAYER_NAME_LENGTH);
}

/** The full stack, always containing exactly one base layer. */
export function layersOf(document: Pick<ProjectDocument, "layers">): readonly CaptionLayer[] {
  const stored = (document.layers ?? []) as readonly Partial<CaptionLayer>[];
  const stack: CaptionLayer[] = [];
  let hasBase = false;
  for (const item of stored) {
    if (typeof item.id !== "string" || stack.some((layer) => layer.id === item.id)) continue;
    const isBase = item.id === BASE_LAYER_ID;
    if (isBase) hasBase = true;
    stack.push({
      id: item.id,
      name: cleanLayerName(item.name ?? "") || (isBase ? DEFAULT_BASE_LAYER_NAME : "Layer"),
      hidden: item.hidden === true,
      cues: isBase ? [] : (item.cues ?? []),
    });
  }
  // A base layer is always there. When missing it sits at the back.
  return hasBase ? stack.slice(0, MAX_LAYERS) : [BASE, ...stack].slice(0, MAX_LAYERS);
}

export function hasExtraLayers(document: Pick<ProjectDocument, "layers">): boolean {
  return layersOf(document).length > 1;
}

export function cuesOfLayer(document: ProjectDocument, layerId: string): readonly CaptionCue[] {
  if (layerId === BASE_LAYER_ID) return document.cues;
  return layersOf(document).find((layer) => layer.id === layerId)?.cues ?? [];
}

/** Which layer holds a caption. */
export function layerIdOfCue(document: ProjectDocument, cueId: string): string | null {
  if (document.cues.some((cue) => cue.id === cueId)) return BASE_LAYER_ID;
  return layersOf(document).find((layer) => layer.cues.some((cue) => cue.id === cueId))?.id ?? null;
}

/** Writes a stack back, leaving the key out when it is only the plain base layer. */
export function withLayers(document: ProjectDocument, stack: readonly CaptionLayer[]): ProjectDocument {
  const plain = stack.length === 1 && stack[0].id === BASE_LAYER_ID
    && !stack[0].hidden && stack[0].name === DEFAULT_BASE_LAYER_NAME;
  const next = { ...document };
  if (plain) delete next.layers;
  else {
    next.layers = stack.map((layer) => ({
      id: layer.id,
      name: layer.name,
      hidden: layer.hidden,
      cues: layer.id === BASE_LAYER_ID ? [] : layer.cues,
    }));
  }
  return next;
}

export function setLayerCues(document: ProjectDocument, layerId: string, cues: readonly CaptionCue[]): ProjectDocument {
  if (layerId === BASE_LAYER_ID) return { ...document, cues: [...cues] };
  return withLayers(document, layersOf(document).map((layer) => layer.id === layerId ? { ...layer, cues } : layer));
}

export function newLayerName(document: ProjectDocument): string {
  const used = new Set(layersOf(document).map((layer) => layer.name));
  for (let n = 2; n <= MAX_LAYERS + 1; n += 1) {
    if (!used.has(`Layer ${n}`)) return `Layer ${n}`;
  }
  return "Layer";
}

/** True when captions from different layers share any moment, which flattening cannot keep. */
export function layersOverlapInTime(document: ProjectDocument): boolean {
  const all = layersOf(document).flatMap((layer) => layer.id === BASE_LAYER_ID ? document.cues : layer.cues);
  const sorted = [...all].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  return sorted.some((cue, index) => index > 0 && cue.startMs < sorted[index - 1].endMs);
}

/**
 * What preview and export both draw: every visible layer, back to front. One function
 * for both, so a hidden layer can never show in one and not the other.
 */
function withEmphasis(document: ProjectDocument, captions: RenderCaption[]): RenderCaption[] {
  if (!document.smartStyle) return captions;
  const settings = resolveSmartStyle(document.smartStyle);
  return captions.map((caption) => {
    if (!caption.cueId) return caption;
    const emphasis = emphasisFor(settings, caption.cueId, caption.t);
    // Design layouts need one word to make big, whether or not highlighting is on.
    const keyWord = settings.design && restylesCaptions(settings.design) ? keyWordFor(settings, caption.cueId, caption.t) : null;
    if (!emphasis && keyWord === null) return caption;
    return { ...caption, ...(emphasis ? { emphasis } : {}), ...(keyWord === null ? {} : { keyWord }) };
  });
}

export function renderCaptionsOf(
  document: ProjectDocument,
  options: Readonly<{ forceUnicodeRendering?: boolean }> = {},
): RenderCaption[] {
  if (!hasExtraLayers(document)) return withEmphasis(document, toRenderCaptions(document, options));
  const out: RenderCaption[] = [];
  layersOf(document).forEach((layer, index) => {
    if (layer.hidden) return;
    const cues = layer.id === BASE_LAYER_ID ? document.cues : layer.cues;
    out.push(...withEmphasis(document, toRenderCaptions({ ...document, cues: [...cues] }, options)).map((caption) => ({ ...caption, layer: index })));
  });
  return out;
}
