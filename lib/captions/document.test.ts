import { describe, expect, it } from "vitest";

import {
  DEFAULT_GLOBAL_STYLE,
  DEFAULT_CAPTION_POSITION,
  DEFAULT_HIGHLIGHT_SETTINGS,
  PROJECT_DOCUMENT_VERSION,
  createProjectDocument,
  fromTranscriptionResult,
  hasApproximateTiming,
  migrateProjectDocument,
  recalculateApproximateWords,
  updateCueTextPreservingManualTiming,
  resolveCaptionHighlight,
  resolveWordTiming,
  resolveCaptionStyle,
  resolveCaptionPosition,
  toRenderCaptions,
  validateDocument,
  type CaptionCue,
  type CaptionHighlightSettings,
  type DocumentValidationErrorCode,
} from "./document";
import { DEFAULT_CAPTION_TRANSITION } from "./transitions";

function sequentialIds(): () => string {
  let sequence = 0;
  return () => `stable-${++sequence}`;
}

function cue(overrides: Partial<CaptionCue> = {}): CaptionCue {
  return {
    id: "cue-1",
    startMs: 1_000,
    endMs: 2_000,
    text: "hello world",
    words: [
      {
        id: "word-1",
        text: "hello",
        startMs: 1_000,
        endMs: 1_500,
        timingSource: "approximate",
      },
      {
        id: "word-2",
        text: "world",
        startMs: 1_500,
        endMs: 2_000,
        timingSource: "approximate",
      },
    ],
    ...overrides,
  };
}

function errorCodes(overrides: Partial<CaptionCue>, duration = 3_000) {
  const result = validateDocument(
    createProjectDocument({ cues: [cue(overrides)] }),
    duration,
  );
  return result.errors.map((error) => error.code);
}

function legacyHighlight(highlight: CaptionHighlightSettings) {
  return {
    enabled: highlight.mode === "active-word",
    activeWordTextColor: highlight.activeWordTextColor,
    activeWordBox: highlight.activeWordBox,
  };
}

describe("caption project document", () => {
  it("preserves manual intervals for same-token text changes and resets changed token counts", () => {
    const manualCue = cue({
      words: cue().words.map((word) => ({ ...word, timingSource: "manual" as const })),
    });
    const typo = updateCueTextPreservingManualTiming(manualCue, "hello edited");
    expect(typo.manualTimingReset).toBe(false);
    expect(typo.cue.words.map((word) => [word.text, word.startMs, word.endMs, word.timingSource]))
      .toEqual([
        ["hello", 1_000, 1_500, "manual"],
        ["edited", 1_500, 2_000, "manual"],
      ]);
    const changed = updateCueTextPreservingManualTiming(manualCue, "hello added world");
    expect(changed.manualTimingReset).toBe(true);
    expect(changed.cue.words.map((word) => word.timingSource))
      .toEqual(["approximate", "approximate", "approximate"]);
  });
  it("converts sentence-level transcription results without regrouping", () => {
    const cues = fromTranscriptionResult(
      [
        { s: 0.25, e: 1.25, t: "Hello brave world" },
        { s: 1.5, e: 2.1, t: "Second sentence" },
      ],
      sequentialIds(),
    );

    expect(cues).toHaveLength(2);
    expect(cues[0]).toMatchObject({
      id: "stable-1",
      startMs: 250,
      endMs: 1_250,
      text: "Hello brave world",
      sourceSentenceId: "sentence-1",
    });
    expect(cues[0].words.map((word) => word.timingSource)).toEqual([
      "approximate",
      "approximate",
      "approximate",
    ]);
    expect(cues[0].words.map((word) => [word.startMs, word.endMs])).toEqual([
      [250, 583],
      [583, 917],
      [917, 1_250],
    ]);
  });

  it("adapts millisecond cues to the unchanged renderer shape", () => {
    const source = [
      { s: 0.3, e: 1.6, t: "One sentence" },
      { s: 1.7, e: 2.5, t: "Two" },
    ];
    const cues = fromTranscriptionResult(source, sequentialIds());

    expect(toRenderCaptions(cues)).toEqual(source);
    const rendered = toRenderCaptions(createProjectDocument({ cues }));
    expect(rendered.map(({ s, e, t }) => ({ s, e, t }))).toEqual(source);
    expect(rendered[0].style).toEqual({
      ...DEFAULT_GLOBAL_STYLE,
      yPosition: DEFAULT_CAPTION_POSITION.y,
      placement: DEFAULT_CAPTION_POSITION,
    });
    expect(rendered[0].words).toEqual([
      { text: "One", start: 0.3, end: 0.95 },
      { text: "sentence", start: 0.95, end: 1.6 },
    ]);
    expect(rendered[0].highlight).toEqual(DEFAULT_HIGHLIGHT_SETTINGS);
    expect(rendered[0].transition).toEqual(DEFAULT_CAPTION_TRANSITION);
  });

  it("can force a render-only Unicode fallback without changing the document", () => {
    const document = createProjectDocument({
      globalStyle: { ...DEFAULT_GLOBAL_STYLE, sinhalaRendering: "fm-abhaya" },
      cues: [cue()],
    });
    const rendered = toRenderCaptions(document, { forceUnicodeRendering: true });

    expect(rendered[0].style?.sinhalaRendering).toBe("unicode");
    expect(document.globalStyle.sinhalaRendering).toBe("fm-abhaya");
    expect(document.cues[0].text).toBe("hello world");
  });

  it("resolves a per-cue position override for both preview and export", () => {
    const positionOverride = {
      x: 0.2,
      y: 0.3,
      clampToFrame: false,
      snapToSafeZone: true,
    };
    const overriddenCue = cue({ positionOverride });
    const document = createProjectDocument({ cues: [overriddenCue] });

    expect(resolveCaptionPosition(document, overriddenCue)).toEqual(positionOverride);
    expect(toRenderCaptions(document)[0].style?.placement).toEqual(positionOverride);
    expect(toRenderCaptions(document)[0].hasPositionOverride).toBe(true);
  });

  it("assigns unique stable cue and word IDs", () => {
    const cues = fromTranscriptionResult(
      [{ s: 0, e: 1, t: "one two three" }],
      sequentialIds(),
    );
    const ids = [cues[0].id, ...cues[0].words.map((word) => word.id)];

    expect(new Set(ids).size).toBe(ids.length);
    expect(recalculateApproximateWords(cues[0]).id).toBe(cues[0].id);
  });

  it("derives approximate timing rather than storing a document flag", () => {
    const document = createProjectDocument({ cues: [cue()] });

    expect(hasApproximateTiming(document)).toBe(true);
    expect(document).not.toHaveProperty("hasApproximateTiming");
  });

  it("recalculates approximate intervals after text and boundary edits", () => {
    const original = cue();
    const updated = recalculateApproximateWords(
      original,
      { text: "hello new wide world", startMs: 2_000, endMs: 3_000 },
      sequentialIds(),
    );

    expect(updated.words.map((word) => word.text)).toEqual([
      "hello",
      "new",
      "wide",
      "world",
    ]);
    expect(updated.words.map((word) => [word.startMs, word.endMs])).toEqual([
      [2_000, 2_250],
      [2_250, 2_500],
      [2_500, 2_750],
      [2_750, 3_000],
    ]);
    expect(updated.words[0].id).toBe("word-1");
  });

  it("does not recalculate a manually adjusted matching word", () => {
    const original = cue({
      words: [
        {
          id: "manual-1",
          text: "hello",
          startMs: 1_050,
          endMs: 1_420,
          timingSource: "manual",
        },
        cue().words[1],
      ],
    });
    const updated = recalculateApproximateWords(original, { endMs: 2_200 });

    expect(updated.words[0]).toEqual(original.words[0]);
    expect(updated.words[1]).toMatchObject({
      startMs: 1_600,
      endMs: 2_200,
      timingSource: "approximate",
    });
  });

  it.each([
    ["START_NEGATIVE", { startMs: -1 }],
    ["END_NOT_AFTER_START", { endMs: 1_000 }],
    ["CUE_TOO_SHORT", { endMs: 1_299 }],
    ["END_PAST_DURATION", { endMs: 3_001 }],
    [
      "WORD_OUTSIDE_CUE",
      {
        words: [
          {
            id: "outside",
            text: "outside",
            startMs: 999,
            endMs: 1_500,
            timingSource: "approximate" as const,
          },
        ],
      },
    ],
  ] satisfies ReadonlyArray<
    readonly [DocumentValidationErrorCode, Partial<CaptionCue>]
  >)("returns %s without throwing", (code, overrides) => {
    expect(errorCodes(overrides)).toContain(code);
  });

  it("rejects overlapping cues", () => {
    const result = validateDocument(
      createProjectDocument({
        cues: [cue(), cue({ id: "cue-2", startMs: 1_900, endMs: 2_500 })],
      }),
      3_000,
    );

    expect(result.errors.map((error) => error.code)).toContain("CUE_OVERLAP");
  });

  it("rejects duplicate stable cue and word IDs", () => {
    const result = validateDocument(
      createProjectDocument({
        cues: [
          cue(),
          cue({
            startMs: 2_100,
            endMs: 3_100,
            words: [
              {
                ...cue().words[0],
                startMs: 2_100,
                endMs: 2_500,
              },
            ],
          }),
        ],
      }),
      4_000,
    );

    expect(result.errors.map((error) => error.code)).toEqual(
      expect.arrayContaining(["DUPLICATE_CUE_ID", "DUPLICATE_WORD_ID"]),
    );
  });

  it("accepts a valid document unchanged", () => {
    const document = createProjectDocument({ cues: [cue()] });

    expect(validateDocument(document, 3_000)).toEqual({ valid: true, errors: [] });
    expect(document.cues[0]).toEqual(cue());
  });

  it.each([
    { mode: "unknown" },
    { sweptColor: "not-a-color" },
    { baseColor: "not-a-color" },
    { direction: "down" },
    { keepFilled: "yes" },
    { featherEm: -0.01 },
    { featherEm: 1.01 },
  ])("rejects invalid sweep highlight settings %#", (change) => {
    const document = createProjectDocument();
    const invalid = {
      ...document,
      highlight: { ...document.highlight, ...change },
    } as typeof document;
    expect(validateDocument(invalid, 3_000).errors.map((error) => error.code))
      .toContain("HIGHLIGHT_SETTING_INVALID");
  });

  it("migrates version 1 styles without changing caption content", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const legacy = {
      ...current,
      version: 1 as const,
      globalStyle: {
        lay: "over" as const,
        fs: 0.07,
        fc: "#eeeeee",
        sc: "#111111",
        sw: 0.2,
        bold: false,
        bar: 0.22,
        pill: true,
      },
    };
    const migrated = migrateProjectDocument(legacy);
    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.globalStyle.sinhalaRendering).toBe("unicode");
    expect(migrated.cues).toEqual(legacy.cues);
    expect(migrated.globalStyle).toMatchObject({
      fontSize: 0.07,
      fontWeight: 400,
      fillColor: "#eeeeee",
      outlineColor: "#111111",
      outlineWidthEm: 0.2,
      background: { mode: "pill" },
    });
    expect(migrated.position).toEqual(DEFAULT_CAPTION_POSITION);
    expect(migrated.highlight).toEqual(DEFAULT_HIGHLIGHT_SETTINGS);
  });

  it("migrates version 2 normalized coordinates to the placement policy", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const versionTwo = {
      ...current,
      version: 2 as const,
      position: { x: 0.25, y: 0.8 },
    };

    expect(migrateProjectDocument(versionTwo).position).toEqual({
      x: 0.25,
      y: 0.8,
      clampToFrame: true,
      snapToSafeZone: false,
    });
  });

  it("migrates version 3 documents with default highlight settings", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const { highlight: _highlight, ...withoutHighlight } = current;
    const versionThree = { ...withoutHighlight, version: 3 as const };

    const migrated = migrateProjectDocument(versionThree);
    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.highlight).toEqual(DEFAULT_HIGHLIGHT_SETTINGS);
    expect(validateDocument(migrated, 3_000).valid).toBe(true);
  });

  it("migrates version 4 documents with the default transition", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const { transition: _transition, ...withoutTransition } = current;
    const versionFour = {
      ...withoutTransition,
      version: 4 as const,
      highlight: legacyHighlight(current.highlight),
    };

    const migrated = migrateProjectDocument(versionFour);
    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.transition).toEqual(DEFAULT_CAPTION_TRANSITION);
    expect(validateDocument(migrated, 3_000).valid).toBe(true);
  });

  it("migrates version 5 documents with no selected word grouping", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const { wordGrouping: _wordGrouping, ...withoutGrouping } = current;
    const versionFive = {
      ...withoutGrouping,
      version: 5 as const,
      highlight: legacyHighlight(current.highlight),
    };

    const migrated = migrateProjectDocument(versionFive);
    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.wordGrouping).toBeNull();
    expect(validateDocument(migrated, 3_000).valid).toBe(true);
  });

  it("defaults new documents to the lower safe zone", () => {
    expect(createProjectDocument().position).toEqual(DEFAULT_CAPTION_POSITION);
    expect(DEFAULT_CAPTION_POSITION.y).toBeGreaterThan(0.5);
  });

  it("migrates version 6 documents to Unicode rendering", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const { sinhalaRendering: _sinhalaRendering, ...legacyStyle } = current.globalStyle;
    const legacy = {
      ...current,
      version: 6 as const,
      globalStyle: legacyStyle,
      highlight: legacyHighlight(current.highlight),
    };

    const migrated = migrateProjectDocument(legacy);
    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.globalStyle.sinhalaRendering).toBe("unicode");
    expect(validateDocument(migrated, 3_000).valid).toBe(true);
  });

  it("migrates version 7 documents with global position resolution unchanged", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const legacy = {
      ...current,
      version: 7 as const,
      highlight: legacyHighlight(current.highlight),
    };
    const migrated = migrateProjectDocument(legacy);

    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.cues[0].positionOverride).toBeUndefined();
    expect(resolveCaptionPosition(migrated, migrated.cues[0])).toEqual(migrated.position);
  });

  it("migrates version 8 documents to the style engine without losing grouping", () => {
    const current = createProjectDocument({ cues: [cue()], wordGrouping: 3 });
    const {
      textFill: _textFill,
      sinhalaFillColor: _sinhalaFillColor,
      englishFillColor: _englishFillColor,
      firstWordAccentColor: _firstWordAccentColor,
      shadowPreset: _shadowPreset,
      glow: _glow,
      ...legacyStyle
    } = current.globalStyle;
    const migrated = migrateProjectDocument({
      ...current,
      version: 8,
      globalStyle: legacyStyle,
      highlight: legacyHighlight(current.highlight),
    });

    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.wordGrouping).toBe(3);
    expect(migrated.globalStyle).toMatchObject({
      textFill: {
        mode: "solid",
        stops: [legacyStyle.fillColor, legacyStyle.fillColor],
        angleDeg: 0,
      },
      sinhalaFillColor: null,
      englishFillColor: null,
      firstWordAccentColor: null,
      shadowPreset: "default",
      glow: { blurEm: 0, strength: 0 },
    });
    expect(validateDocument(migrated, 3_000)).toEqual({ valid: true, errors: [] });
  });

  it("migrates version 9 documents to separate English and Sinhala fonts", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const { sinhalaFontFamily: _sinhalaFontFamily, ...legacyStyle } = current.globalStyle;
    const migrated = migrateProjectDocument({
      ...current,
      version: 9,
      globalStyle: legacyStyle,
      cues: current.cues,
      highlight: legacyHighlight(current.highlight),
    });

    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.globalStyle.fontFamily).toBe("inter");
    expect(migrated.globalStyle.sinhalaFontFamily).toBe("noto-sans-sinhala");
    expect(validateDocument(migrated, 3_000)).toEqual({ valid: true, errors: [] });
  });

  it("migrates version 10 without changing transition data", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const versionTen = {
      ...current,
      version: 10 as const,
      highlight: legacyHighlight(current.highlight),
      transition: { effect: "slide-up" as const, entranceDurationMs: 750, speed: 1.5 },
      cues: [{
        ...current.cues[0],
        transitionOverride: { effect: "fade" as const, entranceDurationMs: 400, speed: 0.5 },
      }],
    };
    const migrated = migrateProjectDocument(versionTen);
    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.transition).toEqual(versionTen.transition);
    expect(migrated.cues[0].transitionOverride).toEqual(versionTen.cues[0].transitionOverride);
    expect(validateDocument(migrated, 3_000)).toEqual({ valid: true, errors: [] });
  });

  it("migrates version 11 to 13 as an identity for existing transitions", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const versionEleven = {
      ...current,
      version: 11 as const,
      highlight: legacyHighlight(current.highlight),
      transition: { effect: "swing" as const, entranceDurationMs: 650, speed: 1.2 },
      cues: [{
        ...current.cues[0],
        transitionOverride: { effect: "flash" as const, entranceDurationMs: 350, speed: 0.8 },
      }],
    };
    const migrated = migrateProjectDocument(versionEleven);
    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.transition).toEqual(versionEleven.transition);
    expect(migrated.cues[0].transitionOverride).toEqual(versionEleven.cues[0].transitionOverride);
    expect(validateDocument(migrated, 3_000)).toEqual({ valid: true, errors: [] });
  });

  it("migrates version 12 to 13 without changing transition data", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const versionTwelve = {
      ...current,
      version: 12 as const,
      highlight: legacyHighlight(current.highlight),
      transition: { effect: "glitch" as const, entranceDurationMs: 700, speed: 1.4 },
      cues: [{
        ...current.cues[0],
        transitionOverride: { effect: "blur-in" as const, entranceDurationMs: 450, speed: 0.7 },
      }],
    };
    const migrated = migrateProjectDocument(versionTwelve);
    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.transition).toEqual(versionTwelve.transition);
    expect(migrated.cues[0].transitionOverride).toEqual(versionTwelve.cues[0].transitionOverride);
    expect(validateDocument(migrated, 3_000)).toEqual({ valid: true, errors: [] });
  });

  it.each([
    [true, "active-word"],
    [false, "off"],
  ] as const)("migrates version 13 highlight enabled=%s to %s", (enabled, mode) => {
    const current = createProjectDocument({ cues: [cue()] });
    const migrated = migrateProjectDocument({
      ...current,
      version: 13,
      highlight: {
        enabled,
        activeWordTextColor: "#123456",
        activeWordBox: { ...current.highlight.activeWordBox },
      },
    });

    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.highlight).toEqual({
      ...DEFAULT_HIGHLIGHT_SETTINGS,
      mode,
      activeWordTextColor: "#123456",
    });
    expect(validateDocument(migrated, 3_000)).toEqual({ valid: true, errors: [] });
  });

  it("resolves nested per-cue style-engine overrides without mutating global style", () => {
    const document = createProjectDocument({
      cues: [cue({
        styleOverride: {
          textFill: { mode: "linear-gradient", stops: ["#111111", "#eeeeee"], angleDeg: 90 },
          glow: { color: "#abcdef", blurEm: 0.4, strength: 0.7 },
          englishFillColor: "#123456",
        },
      })],
    });
    const resolved = resolveCaptionStyle(document, document.cues[0]);

    expect(resolved.textFill).toEqual({
      mode: "linear-gradient",
      stops: ["#111111", "#eeeeee"],
      angleDeg: 90,
    });
    expect(resolved.glow).toEqual({ color: "#abcdef", blurEm: 0.4, strength: 0.7 });
    expect(document.globalStyle).toEqual(DEFAULT_GLOBAL_STYLE);
  });

  it.each([
    { textFill: { ...DEFAULT_GLOBAL_STYLE.textFill, angleDeg: 361 } },
    { textFill: { ...DEFAULT_GLOBAL_STYLE.textFill, stops: ["bad", "#ffffff"] } },
    { glow: { ...DEFAULT_GLOBAL_STYLE.glow, strength: 1.01 } },
    { shadowPreset: "unknown" },
  ])("rejects invalid style-engine data", (patch) => {
    const document = createProjectDocument({
      globalStyle: { ...DEFAULT_GLOBAL_STYLE, ...patch } as typeof DEFAULT_GLOBAL_STYLE,
    });
    expect(validateDocument(document, 3_000).errors).toContainEqual({
      code: "STYLE_SETTING_INVALID",
    });
  });

  it("rejects unsupported global and per-cue Sinhala rendering modes", () => {
    const document = createProjectDocument({
      globalStyle: { ...DEFAULT_GLOBAL_STYLE, sinhalaRendering: "bad" as "unicode" },
      cues: [cue({ styleOverride: { sinhalaRendering: "bad" as "unicode" } })],
    });

    expect(validateDocument(document, 3_000).errors).toEqual(
      expect.arrayContaining([
        { code: "SINHALA_RENDERING_INVALID" },
        { code: "SINHALA_RENDERING_INVALID", cueId: "cue-1" },
      ]),
    );
  });

  it("rejects non-normalized positions", () => {
    const document = createProjectDocument({
      position: { ...DEFAULT_CAPTION_POSITION, x: 1.01 },
    });
    expect(validateDocument(document, 3_000).errors).toContainEqual({
      code: "POSITION_OUT_OF_RANGE",
    });
  });

  it("rejects a non-normalized per-cue position override", () => {
    const invalidCue = cue({
      positionOverride: { ...DEFAULT_CAPTION_POSITION, y: -0.01 },
    });
    expect(validateDocument(
      createProjectDocument({ cues: [invalidCue] }),
      3_000,
    ).errors).toContainEqual({
      code: "POSITION_OUT_OF_RANGE",
      cueId: invalidCue.id,
    });
  });

  it("rejects invalid highlight numeric settings", () => {
    const document = createProjectDocument({
      highlight: {
        ...DEFAULT_HIGHLIGHT_SETTINGS,
        activeWordBox: {
          ...DEFAULT_HIGHLIGHT_SETTINGS.activeWordBox,
          opacity: 1.01,
        },
      },
    });
    expect(validateDocument(document, 3_000).errors).toContainEqual({
      code: "HIGHLIGHT_SETTING_INVALID",
    });
  });

  it("resolves cue highlight overrides before global settings and renders the resolved value", () => {
    const override = {
      ...DEFAULT_HIGHLIGHT_SETTINGS,
      mode: "sweep" as const,
      sweptColor: "#123456",
      activeWordBox: { ...DEFAULT_HIGHLIGHT_SETTINGS.activeWordBox },
    };
    const overriddenCue = cue({ highlightOverride: override });
    const document = createProjectDocument({ cues: [overriddenCue] });
    expect(resolveCaptionHighlight(document, overriddenCue)).toBe(override);
    expect(resolveCaptionHighlight(document, cue({ id: "plain" }))).toBe(document.highlight);
    expect(toRenderCaptions(document)[0].highlight).toBe(override);
  });

  it("rejects an invalid per-cue highlight override", () => {
    const invalidCue = cue({
      highlightOverride: {
        ...DEFAULT_HIGHLIGHT_SETTINGS,
        featherEm: 1.01,
      },
    });
    expect(validateDocument(createProjectDocument({ cues: [invalidCue] }), 3_000).errors)
      .toContainEqual({ code: "HIGHLIGHT_SETTING_INVALID", cueId: invalidCue.id });
  });

  it("migrates v14 documents without adding cue overrides or changing render output", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const versionFourteen = { ...current, version: 14 as const };
    const before = toRenderCaptions(current);
    const migrated = migrateProjectDocument(versionFourteen);
    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.cues[0].highlightOverride).toBeUndefined();
    expect(toRenderCaptions(migrated)).toEqual(before);
  });

  it("migrates v15 through v17 without changing render output", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const { version: _version, ...documentFields } = current;
    const versionFifteen = { ...documentFields, version: 15 as const };
    const before = toRenderCaptions(current);
    const migrated = migrateProjectDocument(versionFifteen);
    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.cues[0].originalTiming).toBeUndefined();
    expect(toRenderCaptions(migrated)).toEqual(before);
  });

  it("migrates v16 to v17 with default word timing and identical render output", () => {
    const current = createProjectDocument({ cues: [cue()] });
    const { version: _version, wordTiming: _wordTiming, ...documentFields } = current;
    const versionSixteen = { ...documentFields, version: 16 as const };
    const before = toRenderCaptions(current);
    const migrated = migrateProjectDocument(versionSixteen);
    expect(migrated.version).toBe(PROJECT_DOCUMENT_VERSION);
    expect(migrated.wordTiming).toEqual({ offsetMs: 0, speed: 1 });
    expect(toRenderCaptions(migrated)).toEqual(before);
  });

  it("resolves cue word timing and maps only renderer words without rewriting stored words", () => {
    const source = cue({ wordTimingOverride: { offsetMs: 100, speed: 1 } });
    const originalWords = structuredClone(source.words);
    const document = createProjectDocument({
      cues: [source, cue({ id: "plain", wordTimingOverride: undefined })],
      wordTiming: { offsetMs: -100, speed: 1 },
    });
    expect(resolveWordTiming(document, source)).toEqual({ offsetMs: 100, speed: 1 });
    expect(resolveWordTiming(document, document.cues[1])).toEqual({ offsetMs: -100, speed: 1 });
    expect(toRenderCaptions(document)[0].words).toEqual([
      { text: "hello", start: 1.1, end: 1.6 },
      { text: "world", start: 1.6, end: 2 },
    ]);
    expect(source.words).toEqual(originalWords);
  });

  it("rejects invalid global and per-cue word timing", () => {
    const invalidGlobal = createProjectDocument({ wordTiming: { offsetMs: 501, speed: 1 } });
    expect(validateDocument(invalidGlobal, 3_000).errors).toContainEqual({
      code: "WORD_TIMING_INVALID",
    });
    const invalidCue = cue({ wordTimingOverride: { offsetMs: 0, speed: 0.79 } });
    expect(validateDocument(createProjectDocument({ cues: [invalidCue] }), 3_000).errors)
      .toContainEqual({ code: "WORD_TIMING_INVALID", cueId: invalidCue.id });
  });

  it("rejects invalid global and per-cue transition settings", () => {
    const invalidGlobal = createProjectDocument({
      transition: { effect: "fade", entranceDurationMs: 600, speed: 3 },
    });
    expect(validateDocument(invalidGlobal, 3_000).errors).toContainEqual({
      code: "TRANSITION_SETTING_INVALID",
    });

    const invalidCue = cue({
      transitionOverride: {
        effect: "soft-rise",
        entranceDurationMs: 50,
        speed: 1,
      },
    });
    expect(validateDocument(
      createProjectDocument({ cues: [invalidCue] }),
      3_000,
    ).errors).toContainEqual({
      code: "TRANSITION_SETTING_INVALID",
      cueId: invalidCue.id,
    });
  });

  it("resolves partial cue overrides over the global style", () => {
    const styledCue = cue({
      styleOverride: {
        fillColor: "#123456",
        fontWeight: 400,
        background: { ...DEFAULT_GLOBAL_STYLE.background, mode: "box" },
      },
    });
    const document = createProjectDocument({ cues: [styledCue] });
    expect(resolveCaptionStyle(document, styledCue)).toEqual({
      ...DEFAULT_GLOBAL_STYLE,
      fillColor: "#123456",
      fontWeight: 400,
      background: { ...DEFAULT_GLOBAL_STYLE.background, mode: "box" },
    });
    expect(validateDocument(document, 3_000).valid).toBe(true);
  });
});
