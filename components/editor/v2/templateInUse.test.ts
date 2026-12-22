import { describe, expect, it } from "vitest";
import { captionEditorReducer, createCaptionEditorState } from "@/lib/captions/commands";
import { createProjectDocument, recalculateApproximateWords } from "@/lib/captions/document";
import { BUILTIN_CAPTION_TEMPLATES, configurationFromTemplate } from "@/lib/captions/templates";
import { templateInUse } from "./templateInUse";

const start = () => createCaptionEditorState(createProjectDocument({
  cues: [recalculateApproximateWords({ id: "c1", startMs: 0, endMs: 1_000, text: "one two", words: [] } as never)],
}));

describe("templateInUse", () => {
  it.each(BUILTIN_CAPTION_TEMPLATES.map((template) => [template.id, template] as const))("finds %s once it is applied", (id, template) => {
    const applied = captionEditorReducer(start(), {
      type: "applyStyleConfiguration", configuration: configurationFromTemplate(template), requestId: "r", source: "template",
    });
    expect(templateInUse(applied.present)).toBe(id);
  });

  it("is null after a change by hand", () => {
    const applied = captionEditorReducer(start(), {
      type: "applyStyleConfiguration", configuration: configurationFromTemplate(BUILTIN_CAPTION_TEMPLATES[1]), requestId: "r", source: "template",
    });
    const changed = { ...applied.present, globalStyle: { ...applied.present.globalStyle, fillColor: "#123456" } };
    expect(templateInUse(changed)).toBeNull();
  });
});
