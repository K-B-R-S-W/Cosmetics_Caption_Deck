import { describe, expect, it } from "vitest";

import {
  captionEditorReducer,
  createCaptionEditorState,
} from "./commands";
import {
  DEFAULT_GLOBAL_STYLE,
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
  getBuiltinCaptionTemplate,
} from "./templates";

function validPreset() {
  const result = createProjectStylePreset("Studio clean", createProjectDocument());
  if (!result.ok) throw new Error(result.error.message);
  return result.preset;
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
    const legacy = {
      ...preset,
      version: 0,
      position: { x: 0.25, y: 0.8 },
    };
    const parsed = parseProjectStylePreset(legacy);
    expect(parsed).toMatchObject({
      ok: true,
      preset: {
        version: 1,
        position: {
          x: 0.25,
          y: 0.8,
          clampToFrame: true,
          snapToSafeZone: false,
        },
      },
    });
  });

  it.each([
    [{ ...validPreset(), version: 2 }, "PRESET_VERSION_UNSUPPORTED"],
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
      transitionOverride: { effect: "fade" as const, entranceDurationMs: 300, speed: 1 },
    };
    const document = createProjectDocument({ cues: [cue] });
    const configuration = getBuiltinCaptionTemplate("gold-block");

    expect(applyStyleConfiguration(document, configuration).cues[0]).toMatchObject({
      styleOverride: cue.styleOverride,
      transitionOverride: cue.transitionOverride,
    });
    expect(applyStyleConfiguration(document, configuration, true).cues[0])
      .not.toHaveProperty("styleOverride");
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
});

describe("built-in CaptionDeck templates", () => {
  it("contains only the six immutable, proposed-color Unicode templates", () => {
    expect(BUILTIN_CAPTION_TEMPLATES.map((template) => template.id)).toEqual([
      "default",
      "clean-white",
      "green-spoken",
      "orange-red",
      "cyan-boxed",
      "gold-block",
    ]);
    for (const template of BUILTIN_CAPTION_TEMPLATES) {
      expect(template.colorApproval).toBe("proposed");
      expect(["inter", "noto-sans-sinhala"]).toContain(template.style.fontFamily);
      expect(Object.isFrozen(template)).toBe(true);
      expect(Object.isFrozen(template.style.background)).toBe(true);
      expect(parseProjectStylePreset({
        version: 1,
        name: template.name,
        style: template.style,
        highlight: template.highlight,
        position: template.position,
        grouping: template.grouping,
        transition: template.transition,
      }).ok).toBe(true);
    }
  });

  it("cannot be modified by applying a cloned configuration", () => {
    const template = getBuiltinCaptionTemplate("cyan-boxed");
    const before = structuredClone(template);
    const result = applyStyleConfiguration(createProjectDocument(), template);
    (result.globalStyle.background as { opacity: number }).opacity = 0.1;
    expect(template).toEqual(before);
  });
});
