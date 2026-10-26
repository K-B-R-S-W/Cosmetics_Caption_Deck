import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { BUILTIN_CAPTION_TEMPLATES, configurationFromTemplate, getBuiltinCaptionTemplate, recolorConfiguration } from "./templates";
import { DEFAULT_HIGHLIGHT_SETTINGS, createProjectDocument, fromTranscriptionResult, validateDocument } from "./document";
import { captionEditorReducer, createCaptionEditorState } from "./commands";
import { configurationFromPreset, createProjectStylePreset, parseProjectStylePreset } from "./presets";

function luminance(hex: string): number {
  const values = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return values.reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index], 0);
}
function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}
function worstBox(color: string, opacity: number): string {
  // Round toward the brighter channel for a conservative 8-bit white-backdrop bound.
  return "#" + [1, 3, 5].map((i) => Math.ceil(parseInt(color.slice(i, i + 2), 16) * opacity + 255 * (1 - opacity))
    .toString(16).padStart(2, "0")).join("");
}

describe("template color compatibility", () => {
  it("preserves byte-for-byte the original 30 configurations, roles and every recolored variant", () => {
    const existing = BUILTIN_CAPTION_TEMPLATES.filter((template) =>
      !["voice-sweep", "voice-sweep-box"].includes(template.id));
    expect(existing).toHaveLength(30);
    const serialized = JSON.stringify(existing.map((template) => ({
      template,
      recolored: template.colorVariants.map((variant) => recolorConfiguration(template, variant.roles)),
    })));
    // Captured from the unmodified Stage 4b-3c tree before adding the sweep templates.
    expect(createHash("sha256").update(serialized).digest("hex")).toBe("ca6155a4bf286f3e0f8ba6dc47deb244f197b8f07d67f6e02aa82d02b77f1494");
  });
});

describe("proposed Voice Sweep templates", () => {
  it("has unique ids and names across the complete 32-template catalog", () => {
    expect(BUILTIN_CAPTION_TEMPLATES).toHaveLength(32);
    expect(new Set(BUILTIN_CAPTION_TEMPLATES.map((v) => v.id)).size).toBe(32);
    expect(new Set(BUILTIN_CAPTION_TEMPLATES.map((v) => v.name)).size).toBe(32);
  });

  it.each(["voice-sweep", "voice-sweep-box"] as const)("validates the full %s configuration and every contrast-safe variant", (id) => {
    const template = getBuiltinCaptionTemplate(id);
    const boxed = id === "voice-sweep-box";
    expect(template).toMatchObject({ colorApproval: "proposed", grouping: boxed ? 4 : 3,
      style: { fontFamily: "noto-sans-sinhala", fillColor: "#FFFFFF", outlineColor: "#000000",
        outlineWidthEm: boxed ? 0.14 : 0.18, background: { mode: boxed ? "pill" : "none" } },
      highlight: { mode: "sweep", sweptColor: boxed ? "#FF8A3D" : "#F5C542", keepFilled: true,
        direction: "ltr", baseColor: null, featherEm: boxed ? 0.1 : 0.05 },
      transition: { effect: boxed ? "soft-rise" : "fade", entranceDurationMs: boxed ? 480 : 420, speed: 1 } });
    expect(template.colorRoles.highlight).toBe(template.highlight.sweptColor);
    expect(template.colorVariants.map((v) => v.name)).toEqual(["Amber", "Rose", "Mint", "Sky", "Coral", "Blush"]);
    const cases = [{ name: "Original", configuration: template }, ...template.colorVariants.map((v) => ({
      name: v.name, configuration: { ...template, ...recolorConfiguration(template, v.roles) },
    }))];
    const measurements = cases.map(({ name, configuration }) => {
      const { style, highlight } = configuration;
      const applied = createProjectDocument({ globalStyle: style, highlight });
      expect(validateDocument(applied, 4_000).errors).toEqual([]);
      expect(highlight.baseColor).toBeNull();
      const delta = contrast(style.fillColor, highlight.sweptColor);
      const textOutline = contrast(style.fillColor, style.outlineColor);
      const sweepOutline = contrast(highlight.sweptColor, style.outlineColor);
      expect(delta, `${id} ${name}: sweep/base`).toBeGreaterThanOrEqual(1.5);
      expect(textOutline).toBeGreaterThanOrEqual(4.5);
      expect(sweepOutline).toBeGreaterThanOrEqual(4.5);
      const backdrop = worstBox(style.background.color, style.background.opacity);
      if (boxed) {
        expect(contrast(style.fillColor, backdrop)).toBeGreaterThanOrEqual(4.5);
        expect(contrast(highlight.sweptColor, backdrop)).toBeGreaterThanOrEqual(4.5);
      }
      return { name, delta: +delta.toFixed(3), textOutline: +textOutline.toFixed(3),
        sweepOutline: +sweepOutline.toFixed(3), ...(boxed ? { textBox: +contrast(style.fillColor, backdrop).toFixed(3),
          sweepBox: +contrast(highlight.sweptColor, backdrop).toFixed(3) } : {}) };
    });
    console.info("VOICE_SWEEP_CONTRAST", id, JSON.stringify(measurements));
  });

  it.each(["voice-sweep", "voice-sweep-box"] as const)("carries all %s fields through global/selected apply, recolor, reset and preset v5", (id) => {
    const template = getBuiltinCaptionTemplate(id);
    let sequence = 0;
    const cues = fromTranscriptionResult([{ s: 0, e: 3, t: "අද අපි බලමු skincare" },
      { s: 3, e: 4, t: "next cue" }], () => `sweep-${++sequence}`);
    const original = createProjectDocument({ cues, selectedCueId: cues[0].id });
    const applied = captionEditorReducer(createCaptionEditorState(original), {
      type: "applyStyleConfiguration", configuration: configurationFromTemplate(template),
    });
    expect(applied.present.highlight).toEqual(template.highlight);
    expect(applied.past).toEqual([original]);
    expect(captionEditorReducer(applied, { type: "undo" }).present).toEqual({
      ...original, selectedCueId: null, // Selection is not undoable; regrouped ids no longer exist after undo.
    });
    const selected = captionEditorReducer(createCaptionEditorState(original), {
      type: "applyCueStyleConfiguration", cueId: cues[0].id, configuration: configurationFromTemplate(template),
    });
    expect(selected.present.cues[0].highlightOverride).toEqual(template.highlight);
    expect(selected.present.highlight).toEqual(original.highlight);
    expect(selected.present.cues[1]).toEqual(original.cues[1]);
    expect(captionEditorReducer(selected, { type: "undo" }).present).toEqual(original);
    const variant = template.colorVariants[2];
    const recolored = recolorConfiguration(template, variant.roles);
    const selectedVariant = captionEditorReducer(createCaptionEditorState(original), {
      type: "applyCueStyleConfiguration", cueId: cues[0].id,
      configuration: { ...configurationFromTemplate(template), ...recolored },
    });
    expect(selectedVariant.present.cues[0].highlightOverride).toEqual(recolored.highlight);
    expect(selectedVariant.present.cues[1]).toEqual(original.cues[1]);
    const colored = captionEditorReducer(applied, { type: "applyTemplateColors", ...recolored });
    expect(colored.present.highlight).toEqual({ ...template.highlight, activeWordTextColor: variant.roles.highlight,
      activeWordBox: { ...template.highlight.activeWordBox, fillColor: variant.roles.highlight }, sweptColor: variant.roles.highlight });
    const restoredColors = recolorConfiguration(recolored, template.colorRoles);
    expect(restoredColors.highlight.sweptColor).toBe(template.highlight.sweptColor);
    expect(restoredColors.highlight.baseColor).toBeNull();
    expect(recolorConfiguration({ ...template, highlight: { ...template.highlight, baseColor: "#ABCDEF" } }, variant.roles).highlight.baseColor).toBe("#ABCDEF");
    expect(captionEditorReducer(colored, { type: "resetHighlight" }).present.highlight).toEqual(DEFAULT_HIGHLIGHT_SETTINGS);
    expect(captionEditorReducer(selected, { type: "resetCueHighlight", cueId: cues[0].id }).present.cues[0].highlightOverride).toBeUndefined();
    const saved = createProjectStylePreset("Voice sweep", colored.present);
    expect(saved.ok).toBe(true);
    if (!saved.ok) throw new Error("Preset rejected");
    expect(saved.preset.version).toBe(5);
    const reloaded = parseProjectStylePreset(JSON.parse(JSON.stringify(saved.preset)));
    expect(reloaded.ok).toBe(true);
    if (!reloaded.ok) throw new Error("Preset reload rejected");
    expect(configurationFromPreset(reloaded.preset).highlight).toEqual(colored.present.highlight);
  });
});
