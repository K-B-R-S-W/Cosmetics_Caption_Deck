import { decodeSourceIdentity, type SourceIdentity } from "@/lib/media/sourceIdentity";
import {
  createProjectDocument,
  validateDocument,
  type ProjectDocument,
} from "@/lib/captions/document";
import { parseRevision, parseTitle, type SourceSummary } from "./projectState";

export const DOCUMENT_BYTES = 2_097_152;
export const DOCUMENT_BODY_BYTES = DOCUMENT_BYTES + 16_384;
export const METADATA_BYTES = 4096;
// Current documents reach at most seven containers including the HTTP envelope.
export const JSON_DEPTH = 12;
export type DocumentCode =
  | "VALIDATION"
  | "PROJECT_NOT_FOUND"
  | "REVISION_CONFLICT"
  | "REVISION_OVERFLOW"
  | "DOCUMENT_TOO_LARGE"
  | "DOCUMENT_INVALID"
  | "DOCUMENT_UNSUPPORTED"
  | "BACKEND_FAILURE";
export class DocumentError extends Error {
  constructor(readonly code: DocumentCode) {
    super(code);
  }
}
function invalid(): never {
  throw new DocumentError("DOCUMENT_INVALID");
}
export const jsonBytes = (value: unknown) =>
  new TextEncoder().encode(JSON.stringify(value)).byteLength;
export function validUnicode(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0)!;
    if (code === 0 || (code >= 0xd800 && code <= 0xdfff)) return false;
  }
  return true;
}
export function jsonObject(value: unknown): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}
// Also bounds already-parsed database/client input before recursive decoding.
export function safeJson(value: unknown, depth = 0): void {
  if (depth > JSON_DEPTH) invalid();
  if (value === null || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
      invalid();
    return;
  }
  if (typeof value === "string") {
    if (!validUnicode(value)) invalid();
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) safeJson(item, depth + 1);
    return;
  }
  if (!jsonObject(value)) invalid();
  for (const [key, item] of Object.entries(value)) {
    if (!validUnicode(key)) invalid();
    // Reducer reset commands explicitly set optional properties to undefined.
    // JSON serialization omits those object members; required fields are still
    // enforced by shape(), and undefined array members remain invalid.
    if (item !== undefined) safeJson(item, depth + 1);
  }
}
// Check container depth and decoded member spellings before JSON.parse erases
// duplicates. JSON.parse remains responsible for the complete JSON grammar.
export function parseBoundedJson(text: string): unknown {
  const stack: Array<Set<string> | null> = [];
  let index = 0;
  while (index < text.length) {
    const token = text[index];
    if (token === '"') {
      const start = index++;
      let closed = false;
      while (index < text.length) {
        const c = text[index++];
        if (c === "\\") {
          index++;
          continue;
        }
        if (c === '"') {
          closed = true;
          break;
        }
      }
      if (!closed) invalid();
      const string = JSON.parse(text.slice(start, index)) as string;
      if (!validUnicode(string)) invalid();
      let next = index;
      while (/\s/.test(text[next] ?? "") && next < text.length) next++;
      if (text[next] === ":") {
        const keys = stack.at(-1);
        if (!keys || keys.has(string)) invalid();
        keys.add(string);
      }
      continue;
    }
    if (token === "{" || token === "[") {
      stack.push(token === "{" ? new Set() : null);
      if (stack.length > JSON_DEPTH) invalid();
    } else if (token === "}" || token === "]") stack.pop();
    index++;
  }
  const value: unknown = JSON.parse(text);
  safeJson(value);
  return value;
}
type Check = (value: unknown) => boolean;
const number: Check = (v) =>
  typeof v === "number" &&
  Number.isFinite(v) &&
  Math.abs(v) <= Number.MAX_SAFE_INTEGER;
const string: Check = (v) => typeof v === "string" && validUnicode(v);
const boolean: Check = (v) => typeof v === "boolean";
const nullableString: Check = (v) => v === null || string(v);
const oneOf =
  (...values: unknown[]): Check =>
  (v) =>
    values.includes(v);
const id: Check = (v) =>
  string(v) &&
  (v as string).length > 0 &&
  [...(v as string)].length <= 255 &&
  !/[\s\u0000-\u001f\u007f-\u009f]/u.test(v as string);
function shape(
  fields: Record<string, Check>,
  optional: Record<string, Check> = {},
): Check {
  return (value) =>
    jsonObject(value) &&
    Object.entries(fields).every(
      ([key, check]) => Object.hasOwn(value, key) && check(value[key]),
    ) &&
    Object.entries(value).every(
      ([key, item]) =>
        Object.hasOwn(fields, key) ||
        (Object.hasOwn(optional, key) &&
          (item === undefined || optional[key](item))),
    );
}
const position = shape({
  x: number,
  y: number,
  clampToFrame: boolean,
  snapToSafeZone: boolean,
});
const wordTiming = shape({ offsetMs: number, speed: number });
// Enum and numeric semantics are checked by the existing validateDocument too.
const transition = shape({
  effect: string,
  entranceDurationMs: number,
  speed: number,
});
const highlight = shape({
  mode: string,
  activeWordTextColor: string,
  activeWordBox: shape({
    enabled: boolean,
    fillColor: string,
    textColor: string,
    opacity: number,
    paddingEm: number,
    radiusEm: number,
  }),
  sweptColor: string,
  baseColor: nullableString,
  direction: string,
  keepFilled: boolean,
  featherEm: number,
});
const styleFields: Record<string, Check> = {
  lay: oneOf("over", "bar", "above"),
  fs: number,
  fc: string,
  sc: string,
  sw: number,
  bold: boolean,
  bar: number,
  pill: boolean,
  fontFamily: string,
  sinhalaFontFamily: string,
  sinhalaRendering: string,
  fontSize: number,
  fontWeight: oneOf(400, 700),
  italic: boolean,
  letterSpacingEm: number,
  lineHeight: number,
  alignment: oneOf("left", "center", "right"),
  fillColor: string,
  textFill: shape({
    mode: string,
    stops: (v) =>
      Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every(string),
    angleDeg: number,
  }),
  sinhalaFillColor: nullableString,
  englishFillColor: nullableString,
  firstWordAccentColor: nullableString,
  outlineColor: string,
  outlineWidthEm: number,
  shadowColor: string,
  shadowBlurEm: number,
  shadowOffsetXEm: number,
  shadowOffsetYEm: number,
  shadowPreset: string,
  glow: shape({ color: string, blurEm: number, strength: number }),
  background: shape({
    mode: oneOf("none", "box", "pill"),
    color: string,
    opacity: number,
    paddingEm: number,
    radiusEm: number,
  }),
  maxLineWidth: number,
};
const sizeScale: Check = (v) =>
  number(v) && (v as number) >= 0.6 && (v as number) <= 1.6;
const optionalScaleFields: Record<string, Check> = {
  sinhalaSizeScale: sizeScale,
  latinSizeScale: sizeScale,
  rotationDeg: (v) => number(v) && (v as number) >= -180 && (v as number) <= 180,
  opacity: (v) => number(v) && (v as number) >= 0.1 && (v as number) <= 1,
};
export const STYLE_KEYS = Object.keys(styleFields);
export const OPTIONAL_STYLE_KEYS = Object.keys(optionalScaleFields);
const word = shape({
  id,
  text: string,
  startMs: number,
  endMs: number,
  timingSource: oneOf("approximate", "provider", "aligned", "manual"),
});
const cue = shape(
  {
    id,
    startMs: number,
    endMs: number,
    text: string,
    words: (v) => Array.isArray(v) && v.every(word),
  },
  {
    originalTiming: shape({ startMs: number, endMs: number }),
    sourceSentenceId: id,
    styleOverrideId: id,
    styleOverride: shape({}, { ...styleFields, ...optionalScaleFields }),
    highlightOverride: highlight,
    wordTimingOverride: wordTiming,
    transitionOverride: transition,
    positionOverride: position,
    legacyImportSource: shape({
      fontId: oneOf("fm-abhaya"),
      mappingVersion: (v) =>
        number(v) && Number.isInteger(v) && (v as number) > 0,
    }),
  },
);
const layer = shape({
  id,
  name: (v) => string(v) && (v as string).length >= 1 && (v as string).length <= 40,
  hidden: boolean,
  cues: (v) => Array.isArray(v) && v.length <= 2000 && v.every(cue),
});
const documentFields = {
  version: oneOf(17),
  cues: (v: unknown) => Array.isArray(v) && v.every(cue),
  globalStyle: shape(styleFields, optionalScaleFields),
  position,
  highlight,
  wordTiming,
  transition,
  wordGrouping: oneOf(null, "auto", 2, 3, 4, 5),
  safeZone: boolean,
  selectedCueId: (v: unknown) => v === null || id(v),
  timelineZoom: (v: unknown) => number(v) && (v as number) > 0,
};
export const DOCUMENT_KEYS = Object.keys(documentFields);
const documentShape = shape(documentFields);
// Must match v18_keys in the plan2_document_v18 migration.
const v18Fields: Record<string, Check> = {
  layers: (v) => Array.isArray(v) && v.length >= 1 && v.length <= 5 && v.every(layer) &&
    new Set((v as { id: string }[]).map((item) => item.id)).size === v.length &&
    (v as { id: string }[]).filter((item) => item.id === "base").length <= 1,
  grade: jsonObject,
  smartStyle: jsonObject,
  loopAnimation: jsonObject,
  exitAnimation: jsonObject,
};
export const V18_DOCUMENT_KEYS = Object.keys(v18Fields);
const v18DocumentShape = shape(
  { ...documentFields, version: oneOf(18) },
  v18Fields,
);
export function decodeDocument(
  value: unknown,
  schemaVersion: unknown,
): ProjectDocument {
  safeJson(value);
  if (!jsonObject(value)) invalid();
  if ((schemaVersion !== 17 && schemaVersion !== 18) || value.version !== schemaVersion)
    throw new DocumentError("DOCUMENT_UNSUPPORTED");
  if (jsonBytes(value) > DOCUMENT_BYTES)
    throw new DocumentError("DOCUMENT_TOO_LARGE");
  if (!(schemaVersion === 18 ? v18DocumentShape : documentShape)(value)) invalid();
  const doc = value as ProjectDocument;
  if (
    doc.selectedCueId !== null &&
    !doc.cues.some((c) => c.id === doc.selectedCueId)
  )
    invalid();
  const duration = doc.cues.reduce((end, c) => Math.max(end, c.endMs), 0);
  if (!validateDocument(doc, duration).valid) invalid();
  return doc;
}
function withoutDefaultSizeScales<T extends Partial<ProjectDocument["globalStyle"]>>(
  style: T,
): T {
  const { sinhalaSizeScale, latinSizeScale, rotationDeg, opacity, ...rest } = style;
  if (
    sinhalaSizeScale === undefined && latinSizeScale === undefined &&
    rotationDeg === undefined && opacity === undefined
  ) return style;
  return {
    ...rest,
    ...(sinhalaSizeScale !== undefined && sinhalaSizeScale !== 1
      ? { sinhalaSizeScale } : {}),
    ...(latinSizeScale !== undefined && latinSizeScale !== 1
      ? { latinSizeScale } : {}),
    ...(rotationDeg !== undefined && rotationDeg !== 0 ? { rotationDeg } : {}),
    ...(opacity !== undefined && opacity !== 1 ? { opacity } : {}),
  } as T;
}
export function persistedProjection(
  document: ProjectDocument,
): ProjectDocument {
  const cues = document.cues.some((cue) => cue.styleOverride !== undefined)
    ? document.cues.map((cue) => {
      if (!cue.styleOverride) return cue;
      const styleOverride = withoutDefaultSizeScales(cue.styleOverride);
      if (Object.keys(styleOverride).length > 0) {
        return { ...cue, styleOverride };
      }
      const { styleOverride: _styleOverride, ...withoutOverride } = cue;
      return withoutOverride;
    })
    : document.cues;
  // Stay on 17 until a v18 feature is actually used, so untouched projects
  // remain readable by older builds and a rollback stays possible.
  const usesV18 = V18_DOCUMENT_KEYS.some(
    (key) => document[key as keyof ProjectDocument] !== undefined,
  );
  return {
    ...document,
    version: usesV18 ? 18 : 17,
    globalStyle: withoutDefaultSizeScales(document.globalStyle),
    cues,
    selectedCueId: null,
    timelineZoom: 1,
  };
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (jsonObject(value))
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
export function canonicalEqual(left: unknown, right: unknown): boolean {
  safeJson(left);
  safeJson(right);
  return canonical(left) === canonical(right);
}
export function parseSourceMetadata(value: unknown): SourceSummary {
  safeJson(value);
  const fileName: Check = (v) =>
    typeof v === "string" &&
    [...v].length >= 1 &&
    [...v].length <= 255 &&
    !/[\u0000-\u001f\u007f-\u009f\u2028\u2029\\/:]/u.test(v);
  const dimension: Check = (v) =>
    number(v) &&
    Number.isInteger(v) &&
    (v as number) > 0 &&
    (v as number) <= 100000;
  if (
    !shape(
      {},
      {
        fileName,
        duration: (v) =>
          number(v) && (v as number) > 0 && (v as number) <= 86400,
        width: dimension,
        height: dimension,
        container: oneOf("video/mp4", "video/quicktime", "video/webm"),
      },
    )(value) ||
    jsonBytes(value) > METADATA_BYTES
  )
    throw new DocumentError("VALIDATION");
  return value as SourceSummary;
}
export type SaveInput = {
  expectedRevision: number;
  document: ProjectDocument;
  documentSchemaVersion: 17 | 18;
  title: string;
  sourceMetadata: SourceSummary;
  sourceFingerprint?: SourceIdentity | null;
};
export type SaveReceipt = {
  revision: number;
  updatedAt: string;
  changed: boolean;
};
export function decodeSaveInput(value: unknown): SaveInput {
  if (
    !jsonObject(value) ||
    Object.keys(value).filter(key => key !== "sourceFingerprint").sort().join() !==
      "document,documentSchemaVersion,expectedRevision,sourceMetadata,title"
  )
    throw new DocumentError("VALIDATION");
  let title: string, revision: number;
  try {
    safeJson(value.title);
    title = parseTitle(value.title);
    revision = parseRevision(value.expectedRevision);
  } catch {
    throw new DocumentError("VALIDATION");
  }
  const sourceMetadata = parseSourceMetadata(value.sourceMetadata);
  let identity: { sourceFingerprint?: SourceIdentity | null } = {};
  if (Object.hasOwn(value, "sourceFingerprint")) {
    try { identity = { sourceFingerprint: decodeSourceIdentity(value.sourceFingerprint) }; }
    catch { throw new DocumentError("VALIDATION"); }
  }
  const document = persistedProjection(
    decodeDocument(value.document, value.documentSchemaVersion),
  );
  if (jsonBytes(document) > DOCUMENT_BYTES)
    throw new DocumentError("DOCUMENT_TOO_LARGE");
  return {
    expectedRevision: revision,
    document,
    documentSchemaVersion: document.version,
    title,
    sourceMetadata,
    ...identity,
  };
}
export type LoadReason =
  | "FORMAT_UNSUPPORTED"
  | "SCHEMA_MISMATCH"
  | "DOCUMENT_INVALID"
  | "DOCUMENT_TOO_LARGE";
export type DocumentLoad =
  | { kind: "empty" | "current"; document: ProjectDocument }
  | { kind: "unsupported" | "invalid"; reason: LoadReason };
export function classifyDocument(
  value: unknown,
  schemaVersion: unknown,
): DocumentLoad {
  if (
    jsonObject(value) &&
    Object.keys(value).length === 0 &&
    schemaVersion === null
  )
    return { kind: "empty", document: createProjectDocument() };
  try {
    return { kind: "current", document: decodeDocument(value, schemaVersion) };
  } catch (error) {
    if (error instanceof DocumentError && error.code === "DOCUMENT_UNSUPPORTED")
      return {
        kind: "unsupported",
        reason:
          jsonObject(value) && value.version !== schemaVersion
            ? "SCHEMA_MISMATCH"
            : "FORMAT_UNSUPPORTED",
      };
    return {
      kind: "invalid",
      reason:
        error instanceof DocumentError && error.code === "DOCUMENT_TOO_LARGE"
          ? "DOCUMENT_TOO_LARGE"
          : "DOCUMENT_INVALID",
    };
  }
}
export type ProjectSnapshot = {
  id: string;
  title: string;
  revision: number;
  sourceMetadata: SourceSummary;
  sourceFingerprint?: SourceIdentity | null;
  updatedAt: string;
  status: "draft" | "ready";
} & DocumentLoad;
