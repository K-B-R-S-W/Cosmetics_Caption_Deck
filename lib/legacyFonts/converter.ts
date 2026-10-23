import inventory from "../../data/fonts/legacy-font-inventory.json";
import {
  approvedConsonantSigns,
  approvedPrejoined,
  CONS,
  HAL,
  IND,
  LEGACY_MAPPING_VERSION,
  PRE,
  PROTOTYPE_DECODE_ALIASES,
  PROTOTYPE_DECODE_BASES,
  RA,
  SIGN,
  YA,
  ZWJ,
  ZWNJ,
} from "./mappingData";

export type LegacyWarning =
  | { code: "UNMAPPED_UNICODE"; character: string; position: number }
  | { code: "MISSING_FONT_KEY"; key: string; position: number }
  | { code: "UNSUPPORTED_SEQUENCE"; sequence: string; position: number }
  | { code: "FRONT_PART_OF_LETTER"; key: "C" | "J" | "F"; position: number }
  | { code: "ZWJ_NORMALIZED"; sequence: string; position: number };

export interface PreparedLegacyRun {
  unicodeSpan: { start: number; end: number; unit: "grapheme" };
  script: "sinhala" | "latin";
  encoding: "fm" | "unicode";
  drawingText: string;
  fontId?: string;
  fontHash?: string;
  warnings: LegacyWarning[];
}

export interface Uni2FmResult {
  version: typeof LEGACY_MAPPING_VERSION;
  normalizedText: string;
  runs: PreparedLegacyRun[];
  warnings: LegacyWarning[];
}

export interface Fm2UniResult {
  version: typeof LEGACY_MAPPING_VERSION;
  unicodeText: string;
  warnings: LegacyWarning[];
}

export interface LegacyConversionOptions {
  availableFontKeys?: ReadonlySet<string>;
}

interface InputToken {
  character: string;
  graphemeIndex: number;
}

const SINHALA = /[\u0d80-\u0dff]/u;
const WHITESPACE = /\s/u;

function canonicalFmAbhayaKeys(): readonly string[] {
  const font = inventory.fonts.find((entry) =>
    entry.path.endsWith("Test/Fonts/FM-Fonts/FM-Abhaya.TTF"),
  ) as (typeof inventory.fonts[number] & { cmapPrintableKeys?: string[] }) | undefined;
  if (font?.cmapPrintableKeys) {
    // The generated inventory's printable subset stops at Latin-1, while the
    // canonical font cmap also contains the owner-confirmed U+201A and U+0152.
    return Object.freeze([...font.cmapPrintableKeys, "‚", "Œ"]);
  }
  return Object.freeze(
    font
      ? Object.values(font.coverage).flatMap((category) =>
          category.keys.filter((key) => key.present).map((key) => key.key),
        )
      : [],
  );
}

const FM_ABHAYA_INVENTORY_KEYS = canonicalFmAbhayaKeys();
const OWNER_CONFIRMED_EXTENDED_CMAP_KEYS = new Set(["‚", "Œ"]);

function segmentAndNormalize(input: string) {
  const segmenter = new Intl.Segmenter("si", { granularity: "grapheme" });
  const graphemes = [...segmenter.segment(input)].map((entry) => entry.segment);
  const tokens = graphemes.flatMap((grapheme, graphemeIndex) =>
    [...grapheme.normalize("NFC")].map((character) => ({ character, graphemeIndex })),
  );
  return { graphemes, tokens, normalizedText: graphemes.map((value) => value.normalize("NFC")).join("") };
}

function asRecord<T extends Record<string, string>>(record: T, key: string): string | undefined {
  return record[key as keyof T];
}

function asPre(key: string): readonly [string, string] | undefined {
  return PRE[key as keyof typeof PRE];
}

function missingKeyWarnings(
  drawingText: string,
  position: number,
  availableKeys: ReadonlySet<string>,
): LegacyWarning[] {
  return [...drawingText]
    .filter((key) =>
      !availableKeys.has(key) && !OWNER_CONFIRMED_EXTENDED_CMAP_KEYS.has(key)
    )
    .map((key) => ({ code: "MISSING_FONT_KEY" as const, key, position }));
}

function pushRun(
  runs: PreparedLegacyRun[],
  run: Omit<PreparedLegacyRun, "unicodeSpan"> & { start: number; end: number },
) {
  if (!run.drawingText) return;
  const previous = runs.at(-1);
  const previousWarningsAreInformational = previous?.warnings.every(
    (warning) => warning.code === "ZWJ_NORMALIZED",
  );
  const runWarningsAreInformational = run.warnings.every(
    (warning) => warning.code === "ZWJ_NORMALIZED",
  );
  if (
    previous &&
    previous.script === run.script &&
    previous.encoding === run.encoding &&
    previousWarningsAreInformational &&
    runWarningsAreInformational &&
    previous.unicodeSpan.end === run.start
  ) {
    previous.drawingText += run.drawingText;
    previous.unicodeSpan.end = run.end;
    previous.warnings.push(...run.warnings);
    return;
  }
  runs.push({
    unicodeSpan: { start: run.start, end: run.end, unit: "grapheme" },
    script: run.script,
    encoding: run.encoding,
    drawingText: run.drawingText,
    warnings: [...run.warnings],
  });
}

export function uni2fm(input: string, options: LegacyConversionOptions = {}): Uni2FmResult {
  const { tokens, normalizedText } = segmentAndNormalize(input);
  const availableKeys = options.availableFontKeys ?? new Set(FM_ABHAYA_INVENTORY_KEYS);
  const runs: PreparedLegacyRun[] = [];
  const warnings: LegacyWarning[] = [];
  let index = 0;

  const emitFm = (
    drawingText: string,
    start: number,
    end: number,
    informationalWarnings: LegacyWarning[] = [],
  ) => {
    const runWarnings = [
      ...informationalWarnings,
      ...missingKeyWarnings(drawingText, start, availableKeys),
    ];
    warnings.push(...runWarnings);
    pushRun(runs, {
      start,
      end,
      script: "sinhala",
      encoding: "fm",
      drawingText,
      warnings: runWarnings,
    });
  };

  while (index < tokens.length) {
    const token = tokens[index];
    const character = token.character;
    const consonant = asRecord(CONS, character);
    if (consonant !== undefined) {
      const start = token.graphemeIndex;
      const hasNormalizedZwjKsha =
        tokens[index + 1]?.character === HAL &&
        tokens[index + 2]?.character === ZWJ &&
        tokens[index + 3]?.character === "ෂ";
      const normalizedWarning: LegacyWarning | undefined = hasNormalizedZwjKsha
        ? {
            code: "ZWJ_NORMALIZED",
            sequence: `${character}${HAL}${ZWJ}ෂ`,
            position: tokens[index + 2].graphemeIndex,
          }
        : undefined;
      if (
        character === RA &&
        tokens[index + 1]?.character === HAL &&
        (asRecord(CONS, tokens[index + 2]?.character) !== undefined || hasNormalizedZwjKsha)
      ) {
        const consumedThrough = hasNormalizedZwjKsha ? index + 2 : index + 1;
        emitFm(
          "¾",
          start,
          tokens[consumedThrough].graphemeIndex + 1,
          normalizedWarning ? [normalizedWarning] : [],
        );
        index += hasNormalizedZwjKsha ? 3 : 2;
        continue;
      }
      let body = consonant;
      index += 1;
      const halKey = asRecord(SIGN, HAL);
      if (hasNormalizedZwjKsha && halKey !== undefined && normalizedWarning) {
        emitFm(
          body + halKey,
          start,
          tokens[index + 1].graphemeIndex + 1,
          [normalizedWarning],
        );
        index += 2;
        continue;
      }
      while (
        tokens[index]?.character === HAL &&
        tokens[index + 1]?.character === ZWJ &&
        (tokens[index + 2]?.character === RA || tokens[index + 2]?.character === YA)
      ) {
        body += tokens[index + 2].character === RA ? "%" : "H";
        index += 3;
      }
      let before = "";
      let after = "";
      const nextCharacter = tokens[index]?.character;
      const consonantSign = nextCharacter === undefined
        ? undefined
        : asRecord(approvedConsonantSigns, `${character}${nextCharacter}`);
      const prejoined = nextCharacter === undefined
        ? undefined
        : asRecord(approvedPrejoined, `${character}${nextCharacter}`);
      const approvedGlyph = consonantSign ?? prejoined;
      const canUsePrejoined = approvedGlyph !== undefined && body === consonant && !(
        nextCharacter === HAL && (
          tokens[index + 1]?.character === ZWJ || tokens[index + 1]?.character === "ෂ"
        )
      );
      if (canUsePrejoined) {
        body = approvedGlyph;
        index += 1;
      } else {
        const pre = asPre(nextCharacter);
        if (pre) {
          // ේ/ෝ put the halant mark on the consonant. When FMAbhaya has a
          // pre-joined consonant+halant glyph, that glyph is used instead of
          // the loose overlay key: මේ -> f + ï (not f + u + a).
          const joinedBase =
            (nextCharacter === "ේ" || nextCharacter === "ෝ") && body === consonant
              ? asRecord(approvedPrejoined, `${character}${HAL}`)
              : undefined;
          if (joinedBase !== undefined) {
            before = "f";
            body = joinedBase;
            after = nextCharacter === "ෝ" ? "d" : "";
          } else {
            [before, after] = pre;
          }
          index += 1;
        } else {
          const sign = asRecord(SIGN, nextCharacter);
          if (sign !== undefined) {
            after = sign;
            index += 1;
          }
        }
      }
      if (tokens[index]?.character === "ං") {
        after += "x";
        index += 1;
      } else if (tokens[index]?.character === "ඃ") {
        after += "#";
        index += 1;
      }
      const end = Math.max(start + 1, tokens[Math.max(0, index - 1)]?.graphemeIndex + 1);
      emitFm(before + body + after, start, end);
      continue;
    }

    const independent = asRecord(IND, character);
    if (independent !== undefined) {
      const start = token.graphemeIndex;
      let drawingText = independent;
      index += 1;
      // Preserve the caller's invalid ඔ + ි sequence as separate FM keys. The
      // owner-confirmed independent ඕ has its own v7 key (´).
      if (character === "ඔ" && tokens[index]?.character === "ි") {
        drawingText += "s";
        index += 1;
      } else if (tokens[index]?.character === "ං") {
        drawingText += "x";
        index += 1;
      } else if (tokens[index]?.character === "ඃ") {
        drawingText += "#";
        index += 1;
      }
      const end = Math.max(start + 1, tokens[Math.max(0, index - 1)]?.graphemeIndex + 1);
      emitFm(drawingText, start, end);
      continue;
    }

    if (character === "ං" || character === "ඃ") {
      emitFm(character === "ං" ? "x" : "#", token.graphemeIndex, token.graphemeIndex + 1);
      index += 1;
      continue;
    }

    if (character === ZWJ || character === ZWNJ) {
      const warning: LegacyWarning = {
        code: "UNSUPPORTED_SEQUENCE",
        sequence: character,
        position: token.graphemeIndex,
      };
      warnings.push(warning);
      pushRun(runs, {
        start: token.graphemeIndex,
        end: token.graphemeIndex + 1,
        script: "sinhala",
        encoding: "unicode",
        drawingText: character,
        warnings: [warning],
      });
      index += 1;
      continue;
    }

    if (SINHALA.test(character)) {
      const warning: LegacyWarning = {
        code: "UNMAPPED_UNICODE",
        character,
        position: token.graphemeIndex,
      };
      warnings.push(warning);
      pushRun(runs, {
        start: token.graphemeIndex,
        end: token.graphemeIndex + 1,
        script: "sinhala",
        encoding: "unicode",
        drawingText: character,
        warnings: [warning],
      });
      index += 1;
      continue;
    }

    if (WHITESPACE.test(character) && runs.length > 0) {
      const previous = runs.at(-1)!;
      previous.drawingText += character;
      previous.unicodeSpan.end = token.graphemeIndex + 1;
      index += 1;
      continue;
    }

    pushRun(runs, {
      start: token.graphemeIndex,
      end: token.graphemeIndex + 1,
      script: "latin",
      encoding: "unicode",
      drawingText: character,
      warnings: [],
    });
    index += 1;
  }

  return { version: LEGACY_MAPPING_VERSION, normalizedText, runs, warnings };
}

const KEY_TO_CONSONANT = Object.freeze(
  Object.fromEntries(Object.entries(CONS).map(([unicode, key]) => [key, unicode])),
) as Readonly<Record<string, string>>;
const KEY_TO_INDEPENDENT = Object.freeze(
  Object.fromEntries(Object.entries(IND).map(([unicode, key]) => [key, unicode])),
) as Readonly<Record<string, string>>;
const KEY_TO_CONSONANT_SIGN = Object.freeze(
  Object.fromEntries(Object.entries(approvedConsonantSigns).map(([unicode, key]) => [key, unicode])),
) as Readonly<Record<string, string>>;
const KEY_TO_SIGN = Object.freeze({
  d: "ා", e: "ැ", E: "ෑ", s: "ි", S: "ී", q: "ු", "=": "ු", Q: "ූ", D: "ෘ",
  "!": "ෟ", a: HAL, x: "ං", "#": "ඃ",
} satisfies Record<string, string>);
const SPECIAL = Object.freeze({ "%": HAL + ZWJ + RA, H: HAL + ZWJ + YA, "¾": RA + HAL });

function isBase(key: string | undefined): boolean {
  return key !== undefined &&
    (KEY_TO_CONSONANT[key] !== undefined || PROTOTYPE_DECODE_BASES[key as keyof typeof PROTOTYPE_DECODE_BASES] !== undefined);
}

export function fm2uni(input: string, options: LegacyConversionOptions = {}): Fm2UniResult {
  const characters = [...input];
  const availableKeys = options.availableFontKeys ?? new Set(FM_ABHAYA_INVENTORY_KEYS);
  const warnings: LegacyWarning[] = [];
  let unicodeText = "";

  const checkKeys = (start: number, endInclusive: number) => {
    for (let cursor = start; cursor <= endInclusive; cursor += 1) {
      const key = characters[cursor];
      if (!availableKeys.has(key) && !OWNER_CONFIRMED_EXTENDED_CMAP_KEYS.has(key)) {
        warnings.push({ code: "MISSING_FONT_KEY", key, position: cursor });
      }
    }
  };

  for (let index = 0; index < characters.length; index += 1) {
    const key = characters[index];
    const pair = key + (characters[index + 1] ?? "");
    const independentPair = KEY_TO_INDEPENDENT[pair];
    if (characters[index + 1] !== undefined && independentPair !== undefined) {
      checkKeys(index, index + 1);
      unicodeText += independentPair;
      index += 1;
      continue;
    }
    const consonantSignPair = KEY_TO_CONSONANT_SIGN[pair];
    if (characters[index + 1] !== undefined && consonantSignPair !== undefined) {
      checkKeys(index, index + 1);
      unicodeText += consonantSignPair;
      index += 1;
      continue;
    }
    const consonantPair = KEY_TO_CONSONANT[pair];
    if (characters[index + 1] !== undefined && consonantPair !== undefined) {
      checkKeys(index, index + 1);
      unicodeText += consonantPair;
      index += 1;
      continue;
    }
    if (pair === "CO") {
      checkKeys(index, index + 1);
      unicodeText += "ඣ";
      index += 1;
      continue;
    }
    if (key === "Ø") {
      checkKeys(index, index);
      unicodeText += "ඤ";
      continue;
    }
    if (["CI", "Cj", "JO", "F:"].includes(pair)) {
      checkKeys(index, index + 1);
      unicodeText += pair;
      warnings.push({ code: "UNSUPPORTED_SEQUENCE", sequence: pair, position: index });
      index += 1;
      continue;
    }
    if (key === "C" || key === "J" || key === "F") {
      checkKeys(index, index);
      warnings.push({ code: "FRONT_PART_OF_LETTER", key, position: index });
      continue;
    }
    if (key === "f" && characters[index + 1] === "t") {
      checkKeys(index, index + 1);
      unicodeText += "ඓ";
      index += 1;
      continue;
    }
    if (key === "f" && characters[index + 1] === "f" && isBase(characters[index + 2])) {
      checkKeys(index, index + 2);
      const baseKey = characters[index + 2];
      unicodeText += (KEY_TO_CONSONANT[baseKey] ?? PROTOTYPE_DECODE_BASES[baseKey as keyof typeof PROTOTYPE_DECODE_BASES]) + "ෛ";
      index += 2;
      continue;
    }
    if (key === "f" && isBase(characters[index + 1])) {
      const baseKey = characters[index + 1];
      const hasPrejoinedBase = PROTOTYPE_DECODE_BASES[baseKey as keyof typeof PROTOTYPE_DECODE_BASES] !== undefined;
      const base = hasPrejoinedBase
        ? PROTOTYPE_DECODE_BASES[baseKey as keyof typeof PROTOTYPE_DECODE_BASES]
        : KEY_TO_CONSONANT[baseKey];
      let cursor = index + 2;
      let conjunct = "";
      while (characters[cursor] === "%" || characters[cursor] === "H") {
        conjunct += SPECIAL[characters[cursor] as keyof typeof SPECIAL];
        cursor += 1;
      }
      let sign = "ෙ";
      if (hasPrejoinedBase && !conjunct) {
        sign = "ේ";
        if (characters[cursor] === "d") {
          sign = "ෝ";
          cursor += 1;
        }
      } else if (characters[cursor] === "d") {
        sign = "ො";
        cursor += 1;
        if (characters[cursor] === "a") {
          sign = "ෝ";
          cursor += 1;
        }
      } else if (characters[cursor] === "a") {
        sign = "ේ";
        cursor += 1;
      } else if (characters[cursor] === "!") {
        sign = "ෞ";
        cursor += 1;
      }
      checkKeys(index, cursor - 1);
      unicodeText += base + conjunct + sign;
      index = cursor - 1;
      continue;
    }

    // Owner-confirmed 2026-10-22: Sinhala typists also use "\\" for ඳා (the
    // canonical encoder output stays "|d").
    if (key === "\\") {
      checkKeys(index, index);
      unicodeText += "ඳා";
      continue;
    }

    const decoded =
      KEY_TO_CONSONANT_SIGN[key] ??
      PROTOTYPE_DECODE_ALIASES[key as keyof typeof PROTOTYPE_DECODE_ALIASES] ??
      SPECIAL[key as keyof typeof SPECIAL] ??
      KEY_TO_CONSONANT[key] ??
      KEY_TO_INDEPENDENT[key] ??
      KEY_TO_SIGN[key as keyof typeof KEY_TO_SIGN];
    if (decoded !== undefined) {
      checkKeys(index, index);
      unicodeText += decoded;
    } else if (/[0-9 \n\t-]/u.test(key)) {
      unicodeText += key;
    } else {
      unicodeText += key;
      warnings.push({ code: "UNSUPPORTED_SEQUENCE", sequence: key, position: index });
    }
  }

  return { version: LEGACY_MAPPING_VERSION, unicodeText, warnings };
}
