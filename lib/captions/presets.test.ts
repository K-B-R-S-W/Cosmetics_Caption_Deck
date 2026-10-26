import { describe, expect, it } from "vitest";

import {
  captionEditorReducer,
  createCaptionEditorState,
} from "./commands";
import {
  DEFAULT_GLOBAL_STYLE,
  DEFAULT_HIGHLIGHT_SETTINGS,
  createProjectDocument,
  fromTranscriptionResult,
} from "./document";
import {
  applyStyleConfiguration,
  configurationFromPreset,
  createProjectStylePreset,
  parseProjectStylePreset,
} from "./presets";
import {
  BUILTIN_CAPTION_TEMPLATES,
  configurationFromTemplate,
  getBuiltinCaptionTemplate,
  recolorConfiguration,
} from "./templates";

function editedDocumentFixture(kind: "edited" | "merged" | "split" | "imported" | "boundary") {
  let idSequence = 0;
  const baseCues = fromTranscriptionResult(
    [{ s: 0, e: 0.3, t: "one two" }, { s: 0.3, e: 1, t: "three four" }],
    () => `${kind}-${idSequence += 1}`,
  );
  const cues = kind === "merged"
    ? [{
      ...baseCues[0],
      endMs: 1_000,
      text: "one two three four edited",
      words: [...baseCues[0].words, ...baseCues[1].words],
      styleOverride: { fillColor: "#123456" },
      highlightOverride: { ...DEFAULT_HIGHLIGHT_SETTINGS, mode: "sweep" as const },
    }]
    : kind === "split"
      ? [
        { ...baseCues[0], text: "one edited" },
        { ...baseCues[1], text: "three four" },
      ]
      : kind === "imported"
        ? baseCues.map((cue, index) => ({
          ...cue,
          id: `srt-${index}`,
          text: index === 0 ? "Imported text changed" : cue.text,
          words: cue.words.map((word) => ({ ...word, id: `srt-word-${index}-${word.id}` })),
        }))
        : kind === "boundary"
          ? [{
            ...baseCues[0],
            startMs: 700,
            endMs: 1_000,
            text: "boundary edited",
            styleOverride: { fillColor: "#123456" },
          }]
          : [{ ...baseCues[0], text: "manually edited text" }, baseCues[1]];
  return createProjectDocument({ cues, selectedCueId: cues[0].id });
}

function validPreset() {
  const result = createProjectStylePreset("Studio clean", createProjectDocument());
  if (!result.ok) throw new Error(result.error.message);
  return result.preset;
}

function asLegacyHighlight(highlight: ReturnType<typeof validPreset>["highlight"]) {
  return {
    enabled: highlight.mode === "active-word",
    activeWordTextColor: highlight.activeWordTextColor,
    activeWordBox: highlight.activeWordBox,
  };
}

describe("ProjectStylePreset", () => {
  it("round-trips a strict versioned preset", () => {
    const preset = validPreset();
    expect(parseProjectStylePreset(preset)).toEqual({
      ok: true,
      preset,
      notices: [],
    });
  });

  it("migrates the supported version-zero position shape", () => {
    const preset = validPreset();
    const {
      sinhalaRendering: _sinhalaRendering,
      textFill: _textFill,
      sinhalaFillColor: _sinhalaFillColor,
      englishFillColor: _englishFillColor,
      firstWordAccentColor: _firstWordAccentColor,
      shadowPreset: _shadowPreset,
      glow: _glow,
      ...legacyStyle
    } = preset.style;
    const legacy = {
      ...preset,
      version: 0,
      highlight: asLegacyHighlight(preset.highlight),
      style: legacyStyle,
      position: { x: 0.25, y: 0.8 },
    };
    const parsed = parseProjectStylePreset(legacy);
    expect(parsed).toMatchObject({
      ok: true,
      preset: {
        version: 5,
        position: {
          x: 0.25,
          y: 0.8,
          clampToFrame: true,
          snapToSafeZone: false,
        },
      },
    });
  });

  it("migrates version-one presets to Unicode Sinhala rendering", () => {
    const preset = validPreset();
    const {
      sinhalaRendering: _sinhalaRendering,
      textFill: _textFill,
      sinhalaFillColor: _sinhalaFillColor,
      englishFillColor: _englishFillColor,
      firstWordAccentColor: _firstWordAccentColor,
      shadowPreset: _shadowPreset,
      glow: _glow,
      ...legacyStyle
    } = preset.style;
    const parsed = parseProjectStylePreset({ ...preset, version: 1, style: legacyStyle,
      highlight: asLegacyHighlight(preset.highlight) });

    expect(parsed).toMatchObject({
      ok: true,
      preset: { version: 5, style: { sinhalaRendering: "unicode" } },
    });
  });

  it("migrates version-two presets to the style engine", () => {
    const preset = validPreset();
    const {
      textFill: _textFill,
      sinhalaFillColor: _sinhalaFillColor,
      englishFillColor: _englishFillColor,
      firstWordAccentColor: _firstWordAccentColor,
      shadowPreset: _shadowPreset,
      glow: _glow,
      ...legacyStyle
    } = preset.style;
    const parsed = parseProjectStylePreset({ ...preset, version: 2, style: legacyStyle,
      highlight: asLegacyHighlight(preset.highlight) });

    expect(parsed).toMatchObject({
      ok: true,
      preset: {
        version: 5,
        style: {
          textFill: {
            mode: "solid",
            stops: [legacyStyle.fillColor, legacyStyle.fillColor],
            angleDeg: 0,
          },
          shadowPreset: "default",
          glow: { blurEm: 0, strength: 0 },
        },
      },
    });
  });

  it("migrates version-three presets to separate Sinhala font selection", () => {
    const preset = validPreset();
    const { sinhalaFontFamily: _sinhalaFontFamily, ...legacyStyle } = preset.style;
    const parsed = parseProjectStylePreset({ ...preset, version: 3, style: legacyStyle,
      highlight: asLegacyHighlight(preset.highlight) });

    expect(parsed).toMatchObject({
      ok: true,
      preset: {
        version: 5,
        style: { sinhalaFontFamily: "noto-sans-sinhala" },
      },
    });
  });

  it.each([
    [true, "active-word"],
    [false, "off"],
  ] as const)("migrates version-four enabled=%s highlight to %s", (enabled, mode) => {
    const preset = validPreset();
    const parsed = parseProjectStylePreset({
      ...preset,
      version: 4,
      highlight: {
        enabled,
        activeWordTextColor: preset.highlight.activeWordTextColor,
        activeWordBox: preset.highlight.activeWordBox,
      },
    });
    expect(parsed).toMatchObject({
      ok: true,
      preset: {
        version: 5,
        highlight: { mode },
      },
    });
  });

  it.each([
    [{ ...validPreset(), version: 6 }, "PRESET_VERSION_UNSUPPORTED"],
    [{ ...validPreset(), version: -1 }, "PRESET_VERSION_UNSUPPORTED"],
    [{ ...validPreset(), name: "   " }, "PRESET_NAME_INVALID"],
    [{ ...validPreset(), name: "x".repeat(61) }, "PRESET_NAME_INVALID"],
    [{ ...validPreset(), extra: true }, "PRESET_DOCUMENT_INVALID"],
  ])("rejects an invalid or unknown document", (input, code) => {
    const parsed = parseProjectStylePreset(input);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.error.code).toBe(code);
  });

  it("applies documented font and unavailable-setting fallbacks with visible notices", () => {
    const preset = validPreset();
    const parsed = parseProjectStylePreset({
      ...preset,
      style: {
        ...preset.style,
        fontFamily: "missing-remote-font",
        fontWeight: 900,
        italic: true,
        alignment: "justify",
        background: { ...preset.style.background, mode: "gradient" },
      },
      grouping: 8,
      transition: { ...preset.transition, effect: "spin" },
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.preset.style).toMatchObject({
      fontFamily: "inter",
      fontWeight: 400,
      italic: false,
      alignment: "center",
      background: { mode: "none" },
    });
    expect(parsed.preset.grouping).toBe("auto");
    expect(parsed.preset.transition.effect).toBe("none");
    expect(parsed.notices.map((notice) => notice.message).join(" ")).toContain(
      "Noto Sans Sinhala",
    );
    expect(parsed.notices.length).toBeGreaterThan(1);
  });

  it("keeps per-cue overrides unless explicit clearing is requested", () => {
    const cues = fromTranscriptionResult([{ s: 0, e: 1, t: "Hello world" }], () => "stable");
    const cue = {
      ...cues[0],
      styleOverride: { fillColor: "#123456" },
      highlightOverride: { ...DEFAULT_HIGHLIGHT_SETTINGS, mode: "sweep" as const },
      transitionOverride: { effect: "fade" as const, entranceDurationMs: 300, speed: 1 },
      positionOverride: { x: 0.25, y: 0.4, clampToFrame: true, snapToSafeZone: false },
    };
    const document = createProjectDocument({ cues: [cue] });
    const configuration = getBuiltinCaptionTemplate("gold-block");

    expect(applyStyleConfiguration(document, configuration).cues[0]).toMatchObject({
      styleOverride: cue.styleOverride,
      highlightOverride: cue.highlightOverride,
      transitionOverride: cue.transitionOverride,
      positionOverride: cue.positionOverride,
    });
    expect(applyStyleConfiguration(document, configuration, true).cues[0])
      .not.toHaveProperty("styleOverride");
    expect(applyStyleConfiguration(document, configuration, true).cues[0])
      .not.toHaveProperty("positionOverride");
    expect(applyStyleConfiguration(document, configuration, true).cues[0])
      .not.toHaveProperty("highlightOverride");
  });

  it("applies a template or preset as one exact undo step", () => {
    const cues = fromTranscriptionResult(
      [{ s: 0, e: 2, t: "one two three four" }],
      () => "stable-template-cue",
    );
    const original = createProjectDocument({
      cues,
      globalStyle: { ...DEFAULT_GLOBAL_STYLE, fillColor: "#123456" },
    });
    const configuration = { ...configurationFromPreset(validPreset()), grouping: 2 as const };
    const applied = captionEditorReducer(createCaptionEditorState(original), {
      type: "applyStyleConfiguration",
      configuration,
    });
    expect(applied.past).toHaveLength(1);
    expect(applied.present.globalStyle).toEqual(configuration.style);
    expect(applied.present.wordGrouping).toBe(configuration.grouping);
    expect(applied.present.cues.map((cue) => cue.text)).toEqual(["one two", "three four"]);

    const undone = captionEditorReducer(applied, { type: "undo" });
    expect(undone.present).toEqual(original);
  });

  it.each(["edited", "merged", "split", "imported", "boundary"] as const)(
    "partially applies configuration to a realistic %s document when regrouping is unsafe",
    (kind) => {
      const original = editedDocumentFixture(kind);
      const configuration = configurationFromTemplate(getBuiltinCaptionTemplate("gold-block"));
      const applied = captionEditorReducer(createCaptionEditorState(original), {
        type: "applyStyleConfiguration",
        configuration,
        clearPerCueOverrides: true,
        requestId: `apply-${kind}`,
        source: kind === "imported" ? "preset" : "template",
      });

      expect(applied.past).toHaveLength(1);
      expect(applied.present.cues).toEqual(original.cues);
      expect(applied.present.globalStyle).toEqual(configuration.style);
      expect(applied.present.highlight).toEqual(configuration.highlight);
      expect(applied.present.position).toEqual(configuration.position);
      expect(applied.present.transition).toEqual(configuration.transition);
      expect(applied.present.wordGrouping).toBe(original.wordGrouping);
      expect(applied.notice?.message).toBe(
        `${kind === "imported" ? "Preset" : "Template"} applied. Word grouping was not applied because the caption text is out of sync.`,
      );
      expect(applied.styleConfigurationOutcome).toEqual({
        requestId: `apply-${kind}`,
        committed: true,
        notice: applied.notice,
      });

      const undone = captionEditorReducer(applied, { type: "undo" });
      expect(undone.present).toEqual(original);
    },
  );

  it("rejects only an invalid configuration and records the real outcome", () => {
    const original = editedDocumentFixture("edited");
    const state = createCaptionEditorState(original);
    const rejected = captionEditorReducer(state, {
      type: "applyStyleConfiguration",
      configuration: { ...getBuiltinCaptionTemplate("default"), grouping: 8 } as never,
      requestId: "invalid-template",
      source: "template",
    });
    expect(rejected.present).toBe(original);
    expect(rejected.past).toEqual([]);
    expect(rejected.styleConfigurationOutcome).toEqual({
      requestId: "invalid-template",
      committed: false,
      notice: {
        code: "STYLE_CONFIGURATION_INVALID",
        message: "That template or preset contains invalid settings and was not applied.",
      },
    });
  });

  it("applies only template style, highlight and transition to one selected cue as one undo step", () => {
    let idSequence = 0;
    const cues = fromTranscriptionResult(
      [{ s: 0, e: 1, t: "one two" }, { s: 1, e: 2, t: "three four" }],
      () => `selected-template-${idSequence += 1}`,
    );
    const original = createProjectDocument({
      cues: [
        { ...cues[0], styleOverride: { fillColor: "#123456" } },
        { ...cues[1], transitionOverride: { effect: "fade", entranceDurationMs: 300, speed: 1 } },
      ],
      selectedCueId: cues[0].id,
    });
    const configuration = configurationFromTemplate(getBuiltinCaptionTemplate("gold-block"));
    const applied = captionEditorReducer(createCaptionEditorState(original), {
      type: "applyCueStyleConfiguration",
      cueId: cues[0].id,
      configuration,
      requestId: "selected-template",
    });

    expect(applied.past).toEqual([original]);
    expect(applied.present.globalStyle).toEqual(original.globalStyle);
    expect(applied.present.highlight).toEqual(original.highlight);
    expect(applied.present.position).toEqual(original.position);
    expect(applied.present.wordGrouping).toEqual(original.wordGrouping);
    expect(applied.present.transition).toEqual(original.transition);
    expect(applied.present.cues[0]).toMatchObject({
      styleOverride: configuration.style,
      highlightOverride: configuration.highlight,
      transitionOverride: configuration.transition,
    });
    expect(applied.present.cues[1]).toEqual(original.cues[1]);
    expect(captionEditorReducer(applied, { type: "undo" }).present).toEqual(original);
  });
});

describe("built-in CaptionDeck templates", () => {
  it("contains exactly the 32 immutable, proposed-color Unicode templates", () => {
    expect(BUILTIN_CAPTION_TEMPLATES.map((template) => template.id)).toEqual([
      "default",
      "clean-white",
      "green-spoken",
      "orange-red",
      "cyan-boxed",
      "gold-block",
      "soft-shadow",
      "bold-impact",
      "classic-subtitle",
      "news-strip",
      "beauty-pastel",
      "highlighter",
      "karaoke-pop",
      "minimal-lower-third",
      "big-centered-emphasis",
      "mono-dark-box",
      "sunrise-gold",
      "spoken-teal",
      "radiant-gold",
      "silver-edge",
      "ember-word-block",
      "cyan-halo-box",
      "lime-pulse",
      "clean-bold",
      "soft-editorial",
      "mint-aura",
      "crimson-gold-pop",
      "midnight-neon",
      "cream-classic",
      "sunlit-marker",
      "voice-sweep",
      "voice-sweep-box",
    ]);
    for (const template of BUILTIN_CAPTION_TEMPLATES) {
      expect(template.colorApproval).toBe("proposed");
      expect(["inter", "noto-sans-sinhala"]).toContain(template.style.fontFamily);
      expect(Object.isFrozen(template)).toBe(true);
      expect(Object.isFrozen(template.style.background)).toBe(true);
      expect(parseProjectStylePreset({
        version: 5,
        name: template.name,
        style: template.style,
        highlight: template.highlight,
        position: template.position,
        grouping: template.grouping,
        transition: template.transition,
      }).ok).toBe(true);
    }
  });

  it("preserves every built-in template's pre-migration highlight appearance", () => {
    const activeWordTemplates = new Set([
      "default", "green-spoken", "orange-red", "gold-block", "highlighter",
      "karaoke-pop", "spoken-teal", "radiant-gold", "silver-edge",
      "ember-word-block", "cyan-halo-box", "lime-pulse", "clean-bold",
      "soft-editorial", "mint-aura", "crimson-gold-pop", "midnight-neon",
      "cream-classic", "sunlit-marker",
    ]);
    for (const template of BUILTIN_CAPTION_TEMPLATES.slice(0, 30)) {
      expect(template.highlight.mode).toBe(
        activeWordTemplates.has(template.id) ? "active-word" : "off",
      );
    }
    expect(BUILTIN_CAPTION_TEMPLATES.slice(0, 30).some((template) => template.highlight.mode === "sweep"))
      .toBe(false);
  });

  it("cannot be modified by applying a cloned configuration", () => {
    const template = getBuiltinCaptionTemplate("cyan-boxed");
    const before = structuredClone(template);
    const result = applyStyleConfiguration(createProjectDocument(), template);
    (result.globalStyle.background as { opacity: number }).opacity = 0.1;
    expect(template).toEqual(before);
  });

  it("exposes six immutable color variants per template", () => {
    for (const template of BUILTIN_CAPTION_TEMPLATES) {
      expect(template.colorVariants).toHaveLength(6);
      expect(Object.isFrozen(template.colorRoles)).toBe(true);
      expect(Object.isFrozen(template.colorVariants)).toBe(true);
      expect(new Set(template.colorVariants.map((variant) => variant.id)).size).toBe(6);
      for (const variant of template.colorVariants) {
        expect(Object.isFrozen(variant)).toBe(true);
        expect(Object.isFrozen(variant.roles)).toBe(true);
      }
    }
  });

  it("builds every Stage 2C template from gradient, glow, accent, and word-block settings", () => {
    const stage2cTemplates = BUILTIN_CAPTION_TEMPLATES.slice(18, 30);
    expect(stage2cTemplates).toHaveLength(12);
    for (const template of stage2cTemplates) {
      expect(template.style.textFill.mode, template.name).toBe("linear-gradient");
      expect(template.style.glow.strength, template.name).toBeGreaterThan(0);
      expect(template.style.firstWordAccentColor, template.name).not.toBeNull();
      expect(template.highlight.activeWordBox.enabled, template.name).toBe(true);
      expect(template.colorVariants, template.name).toHaveLength(6);
      expect(template.position, template.name).toBeDefined();
      expect(template.grouping, template.name).not.toBeNull();
      expect(template.transition, template.name).toBeDefined();
    }
  });

  it("keeps all six Soft Editorial variants on the approved readability outline", () => {
    const template = getBuiltinCaptionTemplate("soft-editorial");
    expect(template.style.outlineWidthEm).toBe(0.16);
    for (const variant of template.colorVariants) {
      const recolored = recolorConfiguration(template, variant.roles);
      expect(recolored.style.outlineWidthEm, variant.name).toBe(0.16);
      expect(recolored.style.textFill.mode, variant.name).toBe("linear-gradient");
      expect(recolored.style.glow.strength, variant.name).toBe(template.style.glow.strength);
    }
  });

  it("recolors only the defined roles and resets to the template originals", () => {
    const template = getBuiltinCaptionTemplate("gold-block");
    const variant = template.colorVariants[1];
    const recolored = recolorConfiguration(template, variant.roles);

    expect(recolored.style).toMatchObject({
      fillColor: variant.roles.text,
      firstWordAccentColor: variant.roles.accent,
      outlineColor: variant.roles.outline,
      glow: { color: variant.roles.glow },
      background: { color: variant.roles.box },
    });
    expect(recolored.highlight.activeWordTextColor).toBe(variant.roles.highlight);
    expect(recolored.style.fontFamily).toBe(template.style.fontFamily);
    expect(recolored.style.fontSize).toBe(template.style.fontSize);
    expect(recolored.style.background.mode).toBe(template.style.background.mode);

    const reset = recolorConfiguration(recolored, template.colorRoles);
    expect(reset.style.fillColor).toBe(template.colorRoles.text);
    expect(reset.style.textFill.stops.at(-1)).toBe(template.colorRoles.textSecond);
    expect(reset.highlight.activeWordTextColor).toBe(template.colorRoles.highlight);
  });
});
