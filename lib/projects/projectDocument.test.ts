import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  createProjectDocument,
  fromTranscriptionResult,
  type ProjectDocument,
} from "@/lib/captions/document";
import {
  captionEditorReducer as reduce,
  createCaptionEditorState,
  createAutoSplitLongCueCommand,
  type CaptionCommand,
} from "@/lib/captions/commands";
import { proposeLongCaptionSplit } from "@/lib/captions/textLimits";
import {
  parseUnicodeSrt,
  parseLegacyFmSrt,
  srtCuesToCaptionCues,
} from "@/lib/captions/srt";
import { SRT_FIXTURES } from "@/tests/fixtures/srtFixtures";
import {
  DOCUMENT_BYTES,
  DOCUMENT_KEYS,
  STYLE_KEYS,
  JSON_DEPTH,
  canonicalEqual,
  classifyDocument,
  decodeDocument,
  decodeSaveInput,
  jsonBytes,
  parseBoundedJson,
  parseSourceMetadata,
  persistedProjection,
} from "./projectDocument";

const migration = fs.readFileSync(
  path.join(
    "supabase/migrations",
    fs
      .readdirSync("supabase/migrations")
      .find((n) => n.endsWith("_phase5_stage_d_project_save.sql"))!,
  ),
  "utf8",
);
const sqlKeys = [
  ...migration
    .match(/document_keys text\[\] := ARRAY\[([^\]]+)\]/)![1]
    .matchAll(/'([^']+)'/g),
].map((m) => m[1]);
// SQL-text expectation mirror, NOT SQL execution. Checks all root/container
// types and cue.words that the actual coarse SQL predicate checks.
function coarseSqlShape(doc: ProjectDocument) {
  expect(Object.keys(doc).sort()).toEqual([...sqlKeys].sort());
  expect(doc.version).toBe(17);
  expect(Array.isArray(doc.cues)).toBe(true);
  for (const key of [
    "globalStyle",
    "position",
    "highlight",
    "wordTiming",
    "transition",
  ] as const)
    expect(doc[key]).toBeTypeOf("object");
  expect(doc.safeZone).toBeTypeOf("boolean");
  expect(doc.timelineZoom).toBeTypeOf("number");
  expect(
    doc.selectedCueId === null || typeof doc.selectedCueId === "string",
  ).toBe(true);
  expect(
    doc.wordGrouping === null ||
      ["string", "number"].includes(typeof doc.wordGrouping),
  ).toBe(true);
  for (const cue of doc.cues) {
    expect(cue).toBeTypeOf("object");
    expect(Array.isArray(cue.words)).toBe(true);
  }
}
function survives(doc: ProjectDocument) {
  expect(decodeDocument(doc, 17)).toBe(doc);
  const wire = JSON.parse(JSON.stringify(doc));
  expect(decodeDocument(wire, 17)).toEqual(doc);
  expect(canonicalEqual(doc, wire)).toBe(true);
  const projected = persistedProjection(doc);
  expect(decodeDocument(JSON.parse(JSON.stringify(projected)), 17)).toEqual(
    projected,
  );
  expect(projected).toEqual({ ...doc, selectedCueId: null, timelineZoom: 1 });
  coarseSqlShape(doc);
  coarseSqlShape(projected);
}
function base() {
  let sequence = 0;
  const cues = fromTranscriptionResult(
    [
      { s: 1, e: 3, t: "one two" },
      { s: 5, e: 7, t: "three four" },
    ],
    () => `id-${++sequence}`,
  );
  return reduce(
    {
      ...createCaptionEditorState(createProjectDocument()),
      videoDurationMs: 20000,
    },
    { type: "loadTranscription", cues },
  );
}
const source = base(),
  cueId = source.present.cues[0].id,
  wordId = source.present.cues[0].words[0].id;
const doc = source.present;
const highlight = { ...doc.highlight, mode: "off" as const };
const transition = { ...doc.transition, effect: "fade" as const };
const position = { ...doc.position, x: 0.4 };
const config = {
  style: { ...doc.globalStyle, fillColor: "#112233" },
  highlight,
  transition,
  position,
  grouping: 2 as const,
};
type ProducerCase = [string, CaptionCommand[], CaptionCommand];
const cases: ProducerCase[] = [
  [
    "addCue",
    [],
    { type: "addCue", playheadMs: 9000, cueId: "added", wordId: "added-word" },
  ],
  [
    "updateCueText",
    [],
    { type: "updateCueText", cueId, text: "new words", at: 1 },
  ],
  ["deleteCue", [], { type: "deleteCue", cueId }],
  ["moveCue", [], { type: "moveCue", cueId, deltaMs: 100 }],
  ["resizeCue", [], { type: "resizeCue", cueId, edge: "end", timeMs: 3200 }],
  ["nudgeCue", [], { type: "nudgeCue", cueId, deltaMs: 100 }],
  [
    "setCueTiming",
    [],
    { type: "setCueTiming", cueId, startMs: 1100, endMs: 3200 },
  ],
  [
    "resetCueTiming",
    [{ type: "setCueTiming", cueId, startMs: 1100, endMs: 3200 }],
    { type: "resetCueTiming", cueId },
  ],
  ["shiftCues", [], { type: "shiftCues", cueIds: [cueId], deltaMs: 100 }],
  [
    "stretchCues",
    [],
    {
      type: "stretchCues",
      firstCueId: cueId,
      lastCueId: source.present.cues[1].id,
      newStartMs: 1000,
      newEndMs: 8000,
    },
  ],
  [
    "resetCuesTiming",
    [{ type: "shiftCues", cueIds: [cueId], deltaMs: 100 }],
    { type: "resetCuesTiming", cueIds: [cueId] },
  ],
  [
    "splitCue",
    [],
    {
      type: "splitCue",
      cueId,
      playheadMs: 2000,
      newCueId: "split",
      newWordIdPrefix: "split-word",
    },
  ],
  ["mergeWithNext", [], { type: "mergeWithNext", cueId }],
  [
    "duplicateCue",
    [],
    {
      type: "duplicateCue",
      cueId,
      newCueId: "copy",
      newWordIdPrefix: "copy-word",
    },
  ],
  [
    "pasteCues",
    [],
    {
      type: "pasteCues",
      cues: [base().present.cues[0]],
      targetMs: 0,
      cueIds: ["pasted"],
      newWordIdPrefix: "pasted-word",
    },
  ],
  [
    "applyTextEdits",
    [],
    { type: "applyTextEdits", edits: [{ cueId, text: "Edited" }], deleteCueIds: [] },
  ],
  ["removeAllCues", [], { type: "removeAllCues" }],
  ["regroupCues", [], { type: "regroupCues", mode: 3 }],
  ["setStyle", [], { type: "setStyle", style: config.style }],
  [
    "setGlobalStyleProperty",
    [],
    { type: "setGlobalStyleProperty", property: "italic", value: true },
  ],
  [
    "setCueStyleProperty",
    [],
    { type: "setCueStyleProperty", cueId, property: "italic", value: true },
  ],
  [
    "resetCueStyleProperty",
    [{ type: "setCueStyleProperty", cueId, property: "italic", value: true }],
    { type: "resetCueStyleProperty", cueId, property: "italic" },
  ],
  [
    "resetCueStyle",
    [{ type: "setCueStyleProperty", cueId, property: "italic", value: true }],
    { type: "resetCueStyle", cueId },
  ],
  ["setHighlight", [], { type: "setHighlight", highlight }],
  [
    "resetHighlight",
    [{ type: "setHighlight", highlight }],
    { type: "resetHighlight" },
  ],
  ["setCueHighlight", [], { type: "setCueHighlight", cueId, highlight }],
  [
    "resetCueHighlight",
    [{ type: "setCueHighlight", cueId, highlight }],
    { type: "resetCueHighlight", cueId },
  ],
  [
    "setGlobalWordTiming",
    [],
    { type: "setGlobalWordTiming", wordTiming: { offsetMs: 10, speed: 1 } },
  ],
  [
    "resetGlobalWordTiming",
    [{ type: "setGlobalWordTiming", wordTiming: { offsetMs: 10, speed: 1 } }],
    { type: "resetGlobalWordTiming" },
  ],
  [
    "setCueWordTiming",
    [],
    { type: "setCueWordTiming", cueId, wordTiming: { offsetMs: 10, speed: 1 } },
  ],
  [
    "resetCueWordTiming",
    [
      {
        type: "setCueWordTiming",
        cueId,
        wordTiming: { offsetMs: 10, speed: 1 },
      },
    ],
    { type: "resetCueWordTiming", cueId },
  ],
  [
    "setWordTiming",
    [],
    {
      type: "setWordTiming",
      cueId,
      wordId,
      edit: { type: "resize-end", timeMs: 1900 },
    },
  ],
  [
    "resetCueWordTimes",
    [
      {
        type: "setWordTiming",
        cueId,
        wordId,
        edit: { type: "resize-end", timeMs: 1900 },
      },
    ],
    { type: "resetCueWordTimes", cueId },
  ],
  ["setGlobalTransition", [], { type: "setGlobalTransition", transition }],
  [
    "resetGlobalTransition",
    [{ type: "setGlobalTransition", transition }],
    { type: "resetGlobalTransition" },
  ],
  ["setCueTransition", [], { type: "setCueTransition", cueId, transition }],
  [
    "resetCueTransition",
    [{ type: "setCueTransition", cueId, transition }],
    { type: "resetCueTransition", cueId },
  ],
  [
    "applyStyleConfiguration",
    [],
    { type: "applyStyleConfiguration", configuration: config },
  ],
  [
    "setGlobalStylePatch",
    [],
    { type: "setGlobalStylePatch", patch: { italic: true } },
  ],
  [
    "setCueStylePatch",
    [],
    { type: "setCueStylePatch", cueId, patch: { italic: true } },
  ],
  [
    "applyTemplateColors",
    [],
    {
      type: "applyTemplateColors",
      style: { ...doc.globalStyle, fillColor: "#112233" },
      highlight,
    },
  ],
  [
    "applyCueStyleConfiguration",
    [],
    { type: "applyCueStyleConfiguration", cueId, configuration: config },
  ],
  ["setPosition", [], { type: "setPosition", position }],
  ["setCuePosition", [], { type: "setCuePosition", cueId, position }],
  [
    "resetCuePosition",
    [{ type: "setCuePosition", cueId, position }],
    { type: "resetCuePosition", cueId },
  ],
  [
    "batch",
    [],
    { type: "batch", commands: [{ type: "setCuePosition", cueId, position }] },
  ],
  ["setSafeZone", [], { type: "setSafeZone", safeZone: true }],
  ["selectCue", [], { type: "selectCue", cueId }],
  ["setTimelineZoom", [], { type: "setTimelineZoom", timelineZoom: 2 }],
  ["undo", [{ type: "setSafeZone", safeZone: true }], { type: "undo" }],
  [
    "redo",
    [{ type: "setSafeZone", safeZone: true }, { type: "undo" }],
    { type: "redo" },
  ],
];
describe("real producer compatibility (coarse SQL assertions are text expectations only)", () => {
  it("covers every document-changing command in the real command union", () => {
    const commands = fs
      .readFileSync("lib/captions/commands.ts", "utf8")
      .split("export type CaptionCommand =")[1]
      .split("let commandIdSequence")[0];
    const names = [...commands.matchAll(/type: "([^"]+)"/g)]
      .map((m) => m[1])
      .filter((name) => !["setVideoDuration", "clearNotice"].includes(name));
    expect(
      [
        ...cases.map(([name]) => name),
        "loadTranscription",
        "importSrt",
        "autoSplitLongCue",
        "applyAlignment",
        // Writes v18 containers; round trip is covered in projectEffects.test.ts.
        "setProjectEffect",
        // Layer commands write v18 containers; round trip is covered in layers.test.ts.
        "addLayer", "renameLayer", "setLayerHidden", "moveLayer", "deleteLayer", "flattenLayers", "moveCueToLayer", "onLayer",
      ].sort(),
    ).toEqual(names.sort());
  });
  it("guards decoder/factory/SQL root keys and complete global style keys", () => {
    expect(Object.keys(createProjectDocument()).sort()).toEqual(
      [...DOCUMENT_KEYS].sort(),
    );
    expect([...DOCUMENT_KEYS].sort()).toEqual([...sqlKeys].sort());
    expect(Object.keys(createProjectDocument().globalStyle).sort()).toEqual(
      [...STYLE_KEYS].sort(),
    );
    survives(createProjectDocument());
  });
  it.each(cases)(
    "round trips an actual changed document from %s",
    (_name, setup, command) => {
      const before = setup.reduce(reduce, base());
      const after = reduce(before, command);
      expect(after.present).not.toBe(before.present);
      survives(after.present);
    },
  );
  it("covers transcription producer and the loadTranscription command", () =>
    survives(base().present));
  it("round trips a document with aligned word timing", () => {
    const source = [
      { s: 0, e: 2, t: "Hello world", timingSource: "estimated" as const },
    ];
    const cues = fromTranscriptionResult(source);
    const before = reduce(
      { ...createCaptionEditorState(createProjectDocument()), videoDurationMs: 5000 },
      { type: "loadTranscription", cues },
    );
    const after = reduce(before, {
      type: "applyAlignment",
      source,
      words: [
        { id: "c1w1", start: 0.1, end: 0.5 },
        { id: "c1w2", start: 0.5, end: 1.1 },
      ],
    });
    expect(after.present.cues[0].words.map((word) => word.timingSource)).toEqual([
      "aligned",
      "aligned",
    ]);
    survives(after.present);
  });
  it.each(["sinhalaWithJoiners", "mixedSinhalaEnglishEmojiBomCrlf"] as const)(
    "uses existing canonical Unicode SRT fixture %s",
    (name) => {
      const parsed = parseUnicodeSrt(SRT_FIXTURES[name]);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      const cues = srtCuesToCaptionCues(parsed.cues);
      const state = reduce(base(), { type: "importSrt", cues });
      expect(state.present.cues.map((c) => c.text)).toEqual(
        parsed.cues.map((c) => c.text),
      );
      survives(state.present);
    },
  );
  it("accepts existing legacy import producer's canonical Unicode and provenance", () => {
    const parsed = parseLegacyFmSrt(
      new TextEncoder().encode("1\n00:00:00,000 --> 00:00:02,000\nwms\n"),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const state = reduce(base(), {
      type: "importSrt",
      cues: srtCuesToCaptionCues(parsed.cues, undefined, parsed.source),
    });
    expect(state.present.cues[0].legacyImportSource).toEqual(parsed.source);
    expect(state.present.cues[0].text).not.toBe("wms");
    survives(state.present);
  });
  it("accepts a real autoSplitLongCue command and the intentionally emptied document", () => {
    const cues = fromTranscriptionResult([
      { s: 0, e: 20, t: "word ".repeat(60).trim() },
    ]);
    const before = reduce(
      {
        ...createCaptionEditorState(createProjectDocument()),
        videoDurationMs: 20000,
      },
      { type: "loadTranscription", cues },
    );
    const proposal = proposeLongCaptionSplit(cues[0]);
    expect(proposal.ok).toBe(true);
    if (!proposal.ok) return;
    const after = reduce(
      before,
      createAutoSplitLongCueCommand(cues[0].id, proposal.pieces.length),
    );
    expect(after.present.cues.length).toBeGreaterThan(1);
    survives(after.present);
    const empty = reduce(after, { type: "removeAllCues" });
    expect(empty.present.cues).toEqual([]);
    survives(empty.present);
  });
});

describe("untrusted document and snapshot boundaries", () => {
  it.each(Array.from({ length: 16 }, (_, i) => i + 1).concat([19, 999]))(
    "does not decode or migrate format %s",
    (version) => {
      const result = classifyDocument({ ...doc, version }, version);
      expect(result).toEqual({
        kind: "unsupported",
        reason: "FORMAT_UNSUPPORTED",
      });
      expect(result).not.toHaveProperty("document");
    },
  );
  it("classifies only exact {} / NULL as clean empty", () => {
    expect(classifyDocument({}, null)).toMatchObject({
      kind: "empty",
      document: createProjectDocument(),
    });
    for (const [value, schema] of [
      [{}, 17],
      [{ version: 17 }, null],
      [doc, 16],
      [null, null],
      [[], null],
    ])
      expect(classifyDocument(value, schema)).not.toHaveProperty("document");
  });
  it.each([
    null,
    [],
    "text",
    { ...doc, extra: true },
    { ...doc, cues: {} },
    { ...doc, cues: [{}] },
    { ...doc, globalStyle: {} },
    { ...doc, position: { ...doc.position, x: 2 } },
    { ...doc, cues: [{ ...doc.cues[0], words: undefined }] },
    { ...doc, selectedCueId: "foreign-id" },
    { ...doc, timelineZoom: Number.MAX_SAFE_INTEGER + 1 },
    { ...doc, timelineZoom: Infinity },
    { ...doc, safeZone: "yes" },
    { ...doc, cues: [{ ...doc.cues[0], id: "" }] },
    { ...doc, cues: [{ ...doc.cues[0], endMs: 1 }] },
    { ...doc, cues: [{ ...doc.cues[0], extra: true }] },
  ])("rejects malformed shape %# without throwing raw content", (value) => {
    expect(() => decodeDocument(value, 17)).toThrow();
    expect(classifyDocument(value, 17)).not.toHaveProperty("document");
  });
  it.each(["\u0000", "\ud800", "\udfff"])(
    "rejects unsafe Unicode %#",
    (text) => {
      const value = createProjectDocument({
        cues: fromTranscriptionResult([{ s: 0, e: 2, t: text }]),
      });
      expect(() => decodeDocument(value, 17)).toThrow("DOCUMENT_INVALID");
    },
  );
  it("preserves combining sequences, Sinhala, English and emoji without normalization", () => {
    const text = "\u0dc3\u0dd2\u0d82\u0dc4\u0dbd English \ud83d\ude00 e\u0301";
    const value = createProjectDocument({
      cues: fromTranscriptionResult([{ s: 0, e: 2, t: text }]),
    });
    survives(value);
    expect(decodeDocument(value, 17).cues[0].text).toBe(text);
  });
  it.each([
    '{"x":1,"x":2}',
    '{"x":{"key":1,"k\\u0065y":2}}',
    '{"x":[{"a":1,"a":2}]}',
    '"\\ud800"',
    '{"n":1e999}',
    '{"n":9007199254740993}',
    "[".repeat(JSON_DEPTH + 1) + "0" + "]".repeat(JSON_DEPTH + 1),
  ])("rejects ambiguous/unsafe JSON %#", (text) =>
    expect(() => parseBoundedJson(text)).toThrow(),
  );
  it("does not treat repeated values/keys in different objects as duplicates", () =>
    expect(parseBoundedJson('{"a":{"k":1},"b":{"k":1},"x":["k","k"]}')).toEqual(
      { a: { k: 1 }, b: { k: 1 }, x: ["k", "k"] },
    ));
  it("checks exact UTF-8 document limit and retains no oversized load body", () => {
    const value = createProjectDocument({
      cues: fromTranscriptionResult([{ s: 0, e: 2, t: "x" }]),
    });
    const extra = DOCUMENT_BYTES - jsonBytes(value);
    value.cues[0].text += "x".repeat(extra);
    expect(jsonBytes(value)).toBe(DOCUMENT_BYTES);
    expect(decodeDocument(value, 17)).toBe(value);
    value.cues[0].text += "x";
    expect(() => decodeDocument(value, 17)).toThrow("DOCUMENT_TOO_LARGE");
    expect(classifyDocument(value, 17)).toEqual({
      kind: "invalid",
      reason: "DOCUMENT_TOO_LARGE",
    });
  });
  it("projection changes only two fields; equality ignores key order, not content", () => {
    const value = { ...doc, selectedCueId: cueId, timelineZoom: 4 };
    const projected = persistedProjection(value);
    expect(projected).toEqual({
      ...value,
      selectedCueId: null,
      timelineZoom: 1,
    });
    expect(projected.cues).toBe(value.cues);
    expect(value.timelineZoom).toBe(4);
    expect(
      canonicalEqual({ a: 1, b: { c: 2, d: 3 } }, { b: { d: 3, c: 2 }, a: 1 }),
    ).toBe(true);
    expect(canonicalEqual({ a: [1, 2] }, { a: [2, 1] })).toBe(false);
  });
  it.each([
    { fileName: "" },
    { fileName: "a/b" },
    { fileName: "C:\\file" },
    { fileName: "https:thing" },
    { fileName: "x\n" },
    { fileName: "x".repeat(256) },
    { width: 0 },
    { width: 1.1 },
    { height: 100001 },
    { duration: 86401 },
    { duration: NaN },
    { container: "other" },
    { blob: "x" },
    [],
  ])("rejects unsafe source metadata %#", (value) =>
    expect(() => parseSourceMetadata(value)).toThrow(),
  );
  it("accepts bounded metadata, empty unknown summary, and shared title rules", () => {
    expect(parseSourceMetadata({})).toEqual({});
    expect(
      parseSourceMetadata({
        fileName: "local video.mp4",
        duration: 86400,
        width: 100000,
        height: 1,
        container: "video/mp4",
      }),
    ).toHaveProperty("width", 100000);
    const input = decodeSaveInput({
      expectedRevision: 1,
      document: doc,
      documentSchemaVersion: 17,
      title: "\u00a0Title ",
      sourceMetadata: {},
    });
    expect(input.title).toBe("Title");
    for (const title of ["", "x\n", "x".repeat(121), "\ud800"])
      expect(() => decodeSaveInput({ ...input, title })).toThrow("VALIDATION");
    for (const expectedRevision of [0, 1.1, 2147483648])
      expect(() => decodeSaveInput({ ...input, expectedRevision })).toThrow(
        "VALIDATION",
      );
  });
});

const sourceIdentityFixture = { version: "v1" as const, size: 100, lastModified: 1, duration: 10, width: 1920, height: 1080, rotation: 0 as const, videoCodec: "avc", audioCodec: "aac", sampleSha256: "a".repeat(64) };

describe("source identity save decoding", () => {
  const snapshot = () => ({ expectedRevision: 1, document: createProjectDocument(), documentSchemaVersion: 17, title: "Title", sourceMetadata: {} });
  it("preserves omission for old tabs and distinguishes explicit null from a binding", () => {
    expect(decodeSaveInput(snapshot())).not.toHaveProperty("sourceFingerprint");
    expect(decodeSaveInput({ ...snapshot(), sourceFingerprint: null }).sourceFingerprint).toBeNull();
    expect(decodeSaveInput({ ...snapshot(), sourceFingerprint: sourceIdentityFixture }).sourceFingerprint).toEqual(sourceIdentityFixture);
    expect(JSON.stringify(persistedProjection(createProjectDocument()))).not.toContain("sampleSha256");
  });
  it.each([{}, [], "url", undefined, {...sourceIdentityFixture, extra: "path"}, {...sourceIdentityFixture, version:"v2"}, {...sourceIdentityFixture, sampleSha256:"A".repeat(64)}, {...sourceIdentityFixture, duration:Infinity}, {...sourceIdentityFixture, videoCodec:"x".repeat(4097)}])("rejects malformed identity %#", sourceFingerprint => {
    expect(()=>decodeSaveInput({...snapshot(),sourceFingerprint})).toThrow();
  });
});
