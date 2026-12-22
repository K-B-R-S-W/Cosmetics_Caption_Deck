import type { ProjectDocument } from "@/lib/captions/document";
import { canonicalStructuralEqual } from "@/lib/captions/structuralEqual";
import { BUILTIN_CAPTION_TEMPLATES, configurationFromTemplate } from "@/lib/captions/templates";

/**
 * The built-in style the whole video uses now, read from the document so it is right after
 * a reload, an undo or a change in Advanced. Null once anything has been changed by hand.
 * Word grouping is left out: a template keeps the old grouping when the words are out of sync.
 */
export function templateInUse(document: Pick<ProjectDocument, "globalStyle" | "highlight" | "position" | "transition">): string | null {
  const current = { style: document.globalStyle, highlight: document.highlight, position: document.position, transition: document.transition };
  for (const template of BUILTIN_CAPTION_TEMPLATES) {
    const { style, highlight, position, transition } = configurationFromTemplate(template);
    if (canonicalStructuralEqual(current, { style, highlight, position, transition })) return template.id;
  }
  return null;
}
