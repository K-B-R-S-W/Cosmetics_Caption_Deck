import { describe, expect, it } from "vitest";

import {
  DEFAULT_GLOBAL_STYLE,
  captionEditorReducer,
  configurationFromPreset,
  configurationFromTemplate,
  createCaptionEditorState,
  createProjectDocument,
  createProjectStylePreset,
  fromTranscriptionResult,
  getBuiltinCaptionTemplate,
  parseProjectStylePreset,
  recolorConfiguration,
} from "@/lib/captions";

function scaledDocument() {
  return createProjectDocument({
    globalStyle: {
      ...DEFAULT_GLOBAL_STYLE,
      sinhalaSizeScale: 1.2,
      latinSizeScale: 0.8,
    },
  });
}

describe("script scales in templates and presets", () => {
  it("keeps the current scales when a built-in template is applied globally", () => {
    const original = scaledDocument();
    const applied = captionEditorReducer(createCaptionEditorState(original), {
      type: "applyStyleConfiguration",
      configuration: configurationFromTemplate(getBuiltinCaptionTemplate("gold-block")),
      source: "template",
    });
    expect(applied.present.globalStyle.sinhalaSizeScale).toBe(1.2);
    expect(applied.present.globalStyle.latinSizeScale).toBe(0.8);
  });

  it("keeps the cue's explicit scale override when a template is applied to it", () => {
    const cues = fromTranscriptionResult(
      [{ s: 0, e: 2, t: "අද skincare" }, { s: 2, e: 4, t: "next" }],
      (() => { let id = 0; return () => `template-scale-${++id}`; })(),
    );
    cues[0].styleOverride = { sinhalaSizeScale: 1.4, latinSizeScale: 0.7 };
    const original = createProjectDocument({ cues, selectedCueId: cues[0].id });
    const applied = captionEditorReducer(createCaptionEditorState(original), {
      type: "applyCueStyleConfiguration",
      cueId: cues[0].id,
      configuration: configurationFromTemplate(getBuiltinCaptionTemplate("gold-block")),
      source: "template",
    });
    expect(applied.present.cues[0].styleOverride)
      .toMatchObject({ sinhalaSizeScale: 1.4, latinSizeScale: 0.7 });
    expect(applied.present.cues[1]).toEqual(original.cues[1]);
  });

  it("keeps scales when only template colors change", () => {
    const original = scaledDocument();
    const template = getBuiltinCaptionTemplate("gold-block");
    const recolored = recolorConfiguration(
      configurationFromTemplate(template),
      template.colorVariants[0].roles,
    );
    const applied = captionEditorReducer(createCaptionEditorState(original), {
      type: "applyTemplateColors",
      style: recolored.style,
      highlight: recolored.highlight,
    });
    expect(applied.present.globalStyle.sinhalaSizeScale).toBe(1.2);
    expect(applied.present.globalStyle.latinSizeScale).toBe(0.8);
    expect(applied.present.globalStyle.fillColor).toBe(recolored.style.fillColor);
  });

  it("stores and restores scales in a saved preset", () => {
    const created = createProjectStylePreset("Scaled", scaledDocument());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.preset.style.sinhalaSizeScale).toBe(1.2);
    expect(created.preset.style.latinSizeScale).toBe(0.8);

    const parsed = parseProjectStylePreset(
      JSON.parse(JSON.stringify(created.preset)),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    const applied = captionEditorReducer(
      createCaptionEditorState(createProjectDocument()),
      {
        type: "applyStyleConfiguration",
        configuration: configurationFromPreset(parsed.preset),
        source: "preset",
      },
    );
    expect(applied.present.globalStyle.sinhalaSizeScale).toBe(1.2);
    expect(applied.present.globalStyle.latinSizeScale).toBe(0.8);
  });

  it("restores a pre-feature preset without scales to the 100% default", () => {
    const legacy = createProjectStylePreset("Legacy", createProjectDocument());
    expect(legacy.ok).toBe(true);
    if (!legacy.ok) return;
    expect(legacy.preset.style.sinhalaSizeScale).toBeUndefined();
    expect(legacy.preset.style.latinSizeScale).toBeUndefined();

    const applied = captionEditorReducer(createCaptionEditorState(scaledDocument()), {
      type: "applyStyleConfiguration",
      configuration: configurationFromPreset(legacy.preset),
      source: "preset",
    });
    expect(applied.present.globalStyle.sinhalaSizeScale).toBeUndefined();
    expect(applied.present.globalStyle.latinSizeScale).toBeUndefined();
  });

  it.each([0.5, 1.7, "1.2", null, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects an invalid preset scale %#",
    (value) => {
      const created = createProjectStylePreset("Invalid", scaledDocument());
      expect(created.ok).toBe(true);
      if (!created.ok) return;
      const style = { ...created.preset.style, sinhalaSizeScale: value };
      expect(parseProjectStylePreset({ ...created.preset, style }).ok).toBe(false);
      const latin = { ...created.preset.style, latinSizeScale: value };
      expect(parseProjectStylePreset({ ...created.preset, style: latin }).ok)
        .toBe(false);
    },
  );
});
