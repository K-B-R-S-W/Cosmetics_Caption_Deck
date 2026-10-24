import { createHash } from "node:crypto";
import { access, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";

export const INVENTORY_SCHEMA_VERSION = 1;
export const LICENSE_RECORD =
  "team permission confirmed 2026-10-03, covering FM fonts, the 4u fonts pack, and Legacy-other (owner-stated)";
export const LICENSE_CONFIRMATION_PATH =
  "Test/evidence/font-licensing/2026-10-03-team-permission.md";

const PLAN_COUNTS = Object.freeze({
  files: 57,
  distinctHashes: 49,
  proposedDesignFamilies: 38,
  testPickerEntries: 29,
});

const EXCLUSIONS = Object.freeze([
  ["Araliya Spot", /araliya[. _-]*spot/i, "decorative design excluded by §8A.3"],
  ["Warp", /warp/i, "decorative design excluded by §8A.3"],
  ["Shatter", /shatter/i, "decorative design excluded by §8A.3"],
  ["Madu Cactus", /madu[. _-]*cactus/i, "decorative design excluded by §8A.3"],
  ["ice", /(?:^|[/\\._ -])ice(?:[._ -]|$)/i, "decorative design excluded by §8A.3"],
  ["Anurada", /anurada/i, "known incomplete binary excluded by §8A.3"],
  ["Gayani", /gayani/i, "known incomplete binary excluded by §8A.3"],
  ["MANEL", /manel/i, "known incomplete binary excluded by §8A.3"],
  ["Nadeesha", /nadeesha/i, "known incomplete binary excluded by §8A.3"],
  ["Ananda UltraBold", /ananda[. _-]*ultrabold/i, "known incomplete binary excluded by §8A.3"],
]);

const DESIGN_ALIASES = new Map([
  ["abbaya", "Abhaya"],
  ["abhaya", "Abhaya"],
  ["abhaya x", "Abhaya"],
  ["aba bold", "Aba Bold"],
  ["ababld", "Aba Bold"],
  ["arjunn", "Arjun"],
  ["bindu x", "Bindumathi"],
  ["bindumathi", "Bindumathi"],
  ["derana x", "Derana"],
  ["deranax", "Derana"],
  ["gangani", "Ganganee"],
  ["gemun", "Gemunu"],
  ["malithi x", "Malithi"],
  ["malith", "Malithi"],
  ["saman", "Samantha"],
]);

function normalizeSlashes(value) {
  return value.replaceAll("\\", "/");
}

export function normalizeInventoryPath(rootDirectory, filePath) {
  return normalizeSlashes(path.relative(rootDirectory, filePath)).normalize("NFC");
}

function normalizeDesignToken(value) {
  return value
    .normalize("NFC")
    .replace(/\.ttf$/i, "")
    .replace(/^(?:4u|fm)[- ]*/i, "")
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function proposeDesignFamily(filePath) {
  const token = normalizeDesignToken(path.basename(filePath));
  const alias = DESIGN_ALIASES.get(token.toLocaleLowerCase("en-US"));
  if (alias) return alias;
  return token.replace(/\b\p{L}/gu, (letter) => letter.toLocaleUpperCase("en-US"));
}

export function guessEncoding(filePath) {
  const basename = path.basename(filePath).trim();
  if (/^fm(?:-|[A-Z])/i.test(basename)) return { value: "fm", confidence: "guess" };
  if (/^4u-/i.test(basename)) return { value: "4u", confidence: "guess" };
  if (/^npw-/i.test(basename)) return { value: "npw", confidence: "guess" };
  if (/(?:inter|latin)/i.test(basename)) return { value: "latin", confidence: "guess" };
  return { value: "unknown", confidence: "guess" };
}

function tableRecords(buffer) {
  if (buffer.length < 12) throw new Error("FONT_INVALID_SFNT");
  const numberOfTables = buffer.readUInt16BE(4);
  const records = new Map();
  for (let index = 0; index < numberOfTables; index += 1) {
    const recordOffset = 12 + index * 16;
    if (recordOffset + 16 > buffer.length) throw new Error("FONT_INVALID_TABLE_DIRECTORY");
    const tag = buffer.toString("ascii", recordOffset, recordOffset + 4);
    const offset = buffer.readUInt32BE(recordOffset + 8);
    const length = buffer.readUInt32BE(recordOffset + 12);
    if (offset + length > buffer.length) throw new Error("FONT_INVALID_TABLE_BOUNDS");
    records.set(tag, { offset, length });
  }
  return records;
}

function decodeNameString(bytes, platformId) {
  if (platformId === 0 || platformId === 3) {
    let value = "";
    for (let index = 0; index + 1 < bytes.length; index += 2) {
      value += String.fromCharCode(bytes.readUInt16BE(index));
    }
    return value.replaceAll("\u0000", "").trim().normalize("NFC");
  }
  return bytes.toString("latin1").replaceAll("\u0000", "").trim().normalize("NFC");
}

function namePriority(record) {
  const platform = record.platformId === 3 ? 40 : record.platformId === 0 ? 30 : 10;
  const language = record.languageId === 0x0409 ? 5 : 0;
  const preferred = record.nameId === 16 || record.nameId === 17 ? 2 : 0;
  return platform + language + preferred;
}

export function readFontNames(buffer) {
  const table = tableRecords(buffer).get("name");
  if (!table || table.length < 6) return { family: null, style: null };
  const count = buffer.readUInt16BE(table.offset + 2);
  const stringsOffset = table.offset + buffer.readUInt16BE(table.offset + 4);
  const candidates = [];
  for (let index = 0; index < count; index += 1) {
    const offset = table.offset + 6 + index * 12;
    if (offset + 12 > table.offset + table.length) continue;
    const record = {
      platformId: buffer.readUInt16BE(offset),
      encodingId: buffer.readUInt16BE(offset + 2),
      languageId: buffer.readUInt16BE(offset + 4),
      nameId: buffer.readUInt16BE(offset + 6),
      length: buffer.readUInt16BE(offset + 8),
      stringOffset: buffer.readUInt16BE(offset + 10),
    };
    if (![1, 2, 16, 17].includes(record.nameId)) continue;
    const start = stringsOffset + record.stringOffset;
    const end = start + record.length;
    if (start < table.offset || end > table.offset + table.length) continue;
    const value = decodeNameString(buffer.subarray(start, end), record.platformId);
    if (value) candidates.push({ ...record, value });
  }
  const choose = (ids) =>
    candidates
      .filter((candidate) => ids.includes(candidate.nameId))
      .sort((a, b) => namePriority(b) - namePriority(a) || a.value.localeCompare(b.value))[0]
      ?.value ?? null;
  return { family: choose([16, 1]), style: choose([17, 2]) };
}

function addFormat0(buffer, offset, codePoints) {
  if (offset + 262 > buffer.length) return;
  for (let codePoint = 0; codePoint < 256; codePoint += 1) {
    if (buffer[offset + 6 + codePoint] !== 0) codePoints.add(codePoint);
  }
}

function addFormat4(buffer, offset, codePoints) {
  if (offset + 16 > buffer.length) return;
  const length = buffer.readUInt16BE(offset + 2);
  const limit = Math.min(buffer.length, offset + length);
  const segmentCount = buffer.readUInt16BE(offset + 6) / 2;
  const endCodes = offset + 14;
  const startCodes = endCodes + segmentCount * 2 + 2;
  const deltas = startCodes + segmentCount * 2;
  const rangeOffsets = deltas + segmentCount * 2;
  if (rangeOffsets + segmentCount * 2 > limit) return;
  for (let segment = 0; segment < segmentCount; segment += 1) {
    const start = buffer.readUInt16BE(startCodes + segment * 2);
    const end = buffer.readUInt16BE(endCodes + segment * 2);
    const delta = buffer.readInt16BE(deltas + segment * 2);
    const rangeOffset = buffer.readUInt16BE(rangeOffsets + segment * 2);
    if (start === 0xffff && end === 0xffff) continue;
    for (let codePoint = start; codePoint <= end; codePoint += 1) {
      let glyphId;
      if (rangeOffset === 0) {
        glyphId = (codePoint + delta) & 0xffff;
      } else {
        const glyphOffset = rangeOffsets + segment * 2 + rangeOffset + (codePoint - start) * 2;
        if (glyphOffset + 2 > limit) continue;
        glyphId = buffer.readUInt16BE(glyphOffset);
        if (glyphId !== 0) glyphId = (glyphId + delta) & 0xffff;
      }
      if (glyphId !== 0) codePoints.add(codePoint);
    }
  }
}

function addFormat6(buffer, offset, codePoints) {
  if (offset + 10 > buffer.length) return;
  const first = buffer.readUInt16BE(offset + 6);
  const count = buffer.readUInt16BE(offset + 8);
  for (let index = 0; index < count && offset + 10 + index * 2 + 2 <= buffer.length; index += 1) {
    if (buffer.readUInt16BE(offset + 10 + index * 2) !== 0) codePoints.add(first + index);
  }
}

function addFormat12(buffer, offset, codePoints) {
  if (offset + 16 > buffer.length) return;
  const groups = buffer.readUInt32BE(offset + 12);
  for (let index = 0; index < groups; index += 1) {
    const groupOffset = offset + 16 + index * 12;
    if (groupOffset + 12 > buffer.length) break;
    const start = buffer.readUInt32BE(groupOffset);
    const end = buffer.readUInt32BE(groupOffset + 4);
    const firstGlyph = buffer.readUInt32BE(groupOffset + 8);
    for (let codePoint = start; codePoint <= end; codePoint += 1) {
      if (firstGlyph + codePoint - start !== 0) codePoints.add(codePoint);
    }
  }
}

export function readCmapCodePoints(buffer) {
  const table = tableRecords(buffer).get("cmap");
  const codePoints = new Set();
  if (!table || table.length < 4) return codePoints;
  const count = buffer.readUInt16BE(table.offset + 2);
  const visited = new Set();
  for (let index = 0; index < count; index += 1) {
    const recordOffset = table.offset + 4 + index * 8;
    if (recordOffset + 8 > table.offset + table.length) continue;
    const subtableOffset = table.offset + buffer.readUInt32BE(recordOffset + 4);
    if (visited.has(subtableOffset) || subtableOffset + 2 > buffer.length) continue;
    visited.add(subtableOffset);
    const format = buffer.readUInt16BE(subtableOffset);
    if (format === 0) addFormat0(buffer, subtableOffset, codePoints);
    if (format === 4) addFormat4(buffer, subtableOffset, codePoints);
    if (format === 6) addFormat6(buffer, subtableOffset, codePoints);
    if (format === 12) addFormat12(buffer, subtableOffset, codePoints);
  }
  return codePoints;
}

function parseSimpleMap(source, constantName) {
  const match = source.match(new RegExp(`const\\s+${constantName}\\s*=\\s*\\{([\\s\\S]*?)\\};`));
  if (!match) throw new Error(`MAPPING_${constantName}_NOT_FOUND`);
  return [...match[1].matchAll(/'([^']+)'\s*:\s*'([^']*)'/gu)].map((entry) => ({
    source: entry[1],
    keys: [...entry[2]],
  }));
}

function parsePreMap(source) {
  const match = source.match(/const\s+PRE\s*=\s*\{([\s\S]*?)\};/u);
  if (!match) throw new Error("MAPPING_PRE_NOT_FOUND");
  return [...match[1].matchAll(/'([^']+)'\s*:\s*\['([^']*)','([^']*)'\]/gu)].map((entry) => ({
    source: entry[1],
    keys: [...entry[2], ...entry[3]],
  }));
}

function parsePickerEntries(source) {
  const match = source.match(/const\s+FONTS\s*=\s*(\[[\s\S]*?\]);/u);
  if (!match) throw new Error("MAPPING_FONTS_NOT_FOUND");
  return JSON.parse(match[1]).map((entry) => entry.name);
}

function uniqueKeys(entries) {
  return [...new Set(entries.flatMap((entry) => entry.keys))].sort((a, b) =>
    a.codePointAt(0) - b.codePointAt(0),
  );
}

function keyRecord(key) {
  return { key, codePoint: `U+${key.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")}` };
}

export function parseCoverageRequirements(source) {
  const consonants = parseSimpleMap(source, "CONS");
  const independentVowels = parseSimpleMap(source, "IND");
  const signs = parseSimpleMap(source, "SIGN");
  const pre = parsePreMap(source);
  const hardText = source.match(/\['Hard cases','([^']+)'/u)?.[1] ?? "";
  const hardSources = new Set(hardText.split(/\s+/u).filter(Boolean).flatMap((word) => [...word]));
  const hardEntries = [...consonants, ...independentVowels, ...signs, ...pre].filter((entry) =>
    hardSources.has(entry.source),
  );
  const categories = {
    consonants: uniqueKeys(consonants),
    independentVowels: uniqueKeys(independentVowels),
    vowelSignsAndKombuva: uniqueKeys([...signs, ...pre, { keys: ["x", "#"] }]),
    rakaransayaYansayaReph: ["%", "H", "¾"],
    conjuncts: ["ï", "õ", "ú", "ñ", "Í", "Ó", "Ü"],
    hardCases: uniqueKeys(hardEntries),
    digits: [..."0123456789"],
    punctuation: [...".,!?;:()[]{}-–—/'\""],
  };
  return {
    pickerEntries: parsePickerEntries(source),
    categories: Object.fromEntries(
      Object.entries(categories).map(([name, keys]) => [name, [...new Set(keys)].map(keyRecord)]),
    ),
  };
}

export function computeCoverage(codePoints, requirements) {
  return Object.fromEntries(
    Object.entries(requirements.categories).map(([category, keys]) => {
      const records = keys.map((record) => ({
        ...record,
        present: codePoints.has(record.key.codePointAt(0)),
      }));
      const present = records.filter((record) => record.present).length;
      return [category, { present, required: records.length, keys: records }];
    }),
  );
}

export function groupDuplicateHashes(fonts) {
  const grouped = new Map();
  for (const font of fonts) {
    const paths = grouped.get(font.sha256) ?? [];
    paths.push(font.path);
    grouped.set(font.sha256, paths);
  }
  return [...grouped.entries()]
    .filter(([, paths]) => paths.length > 1)
    .map(([sha256, paths]) => ({ sha256, paths: [...paths].sort() }))
    .sort((a, b) => a.sha256.localeCompare(b.sha256));
}

async function listFontFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const target = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...(await listFontFiles(target)));
    if (entry.isFile() && /\.ttf$/i.test(entry.name)) files.push(target);
  }
  return files.sort((a, b) => normalizeSlashes(a).localeCompare(normalizeSlashes(b)));
}

function releaseStatusFor(filePath, sha256, canonicalHashes) {
  if (EXCLUSIONS.some(([, pattern]) => pattern.test(normalizeSlashes(filePath)))) return "excluded";
  if (sha256 === canonicalHashes.fmAbhaya) return "production-candidate";
  if (/malithi/i.test(filePath)) return "qa-only";
  return "hidden-pending-qa";
}

export async function buildInventory({ rootDirectory, fontsDirectory, mappingSourcePath }) {
  const mappingSource = await readFile(mappingSourcePath, "utf8");
  const requirements = parseCoverageRequirements(mappingSource);
  let writtenConfirmationPresent = false;
  try {
    await access(path.join(rootDirectory, LICENSE_CONFIRMATION_PATH));
    writtenConfirmationPresent = true;
  } catch {
    writtenConfirmationPresent = false;
  }
  const filePaths = await listFontFiles(fontsDirectory);
  const rawFonts = [];
  for (const filePath of filePaths) {
    const [buffer, fileStat] = await Promise.all([readFile(filePath), stat(filePath)]);
    const codePoints = readCmapCodePoints(buffer);
    rawFonts.push({
      path: normalizeInventoryPath(rootDirectory, filePath),
      sha256: createHash("sha256").update(buffer).digest("hex"),
      sizeBytes: fileStat.size,
      embeddedNames: readFontNames(buffer),
      proposedDesignFamily: proposeDesignFamily(filePath),
      encoding: guessEncoding(filePath),
      cmapPrintableKeys: [...codePoints]
        .filter((codePoint) =>
          codePoint >= 0x20 && codePoint <= 0xff && !(codePoint >= 0x7f && codePoint <= 0x9f),
        )
        .sort((a, b) => a - b)
        .map((codePoint) => String.fromCodePoint(codePoint)),
      coverage: computeCoverage(codePoints, requirements),
    });
  }
  const canonicalAbhaya = rawFonts.find((font) => /FM-Fonts\/FM-Abhaya\.TTF$/i.test(font.path));
  const canonicalHashes = { fmAbhaya: canonicalAbhaya?.sha256 ?? null };
  const fonts = rawFonts.map((font) => ({
    ...font,
    releaseStatus: releaseStatusFor(font.path, font.sha256, canonicalHashes),
    licensing: {
      record: LICENSE_RECORD,
      writtenConfirmationPath: LICENSE_CONFIRMATION_PATH,
    },
  }));
  const distinctHashes = new Set(fonts.map((font) => font.sha256));
  const proposedDesignFamilies = new Set(fonts.map((font) => font.proposedDesignFamily));
  const actualCounts = {
    files: fonts.length,
    distinctHashes: distinctHashes.size,
    proposedDesignFamilies: proposedDesignFamilies.size,
    testPickerEntries: requirements.pickerEntries.length,
  };
  const mismatches = Object.entries(PLAN_COUNTS)
    .filter(([key, expected]) => actualCounts[key] !== expected)
    .map(([key, expected]) => ({ metric: key, plan: expected, actual: actualCounts[key] }));
  const exclusions = EXCLUSIONS.map(([name, pattern, reason]) => {
    const matches = fonts.filter((font) => pattern.test(font.path));
    return {
      name,
      reason,
      matches: matches.map((font) => ({
        path: font.path,
        sha256: font.sha256,
        coverage: Object.fromEntries(
          Object.entries(font.coverage).map(([category, value]) => [
            category,
            `${value.present}/${value.required}`,
          ]),
        ),
      })),
    };
  });
  const calledOutKeys = ["ï", "õ", "ú", "ñ", "Í", "Ó", "Ü"];
  const abhayaCodePoints = canonicalAbhaya
    ? readCmapCodePoints(await readFile(path.join(rootDirectory, canonicalAbhaya.path)))
    : new Set();
  const findSourceKey = (sourceCharacter) => {
    const tables = [
      parseSimpleMap(mappingSource, "IND"),
      parseSimpleMap(mappingSource, "CONS"),
      parseSimpleMap(mappingSource, "SIGN"),
      parsePreMap(mappingSource),
    ];
    return uniqueKeys(tables.flat().filter((entry) => entry.source === sourceCharacter));
  };
  const abhayaChecks = [
    ...["ඊ", "ඕ"].map((character) => ({
      character,
      mappingKeys: findSourceKey(character).map(keyRecord),
      note: "No mapping key means the source mapping table has not resolved this character.",
    })),
    ...calledOutKeys.map((key) => ({ character: key, mappingKeys: [keyRecord(key)] })),
  ].map((item) => ({
    ...item,
    mappingKeys: item.mappingKeys.map((record) => ({
      ...record,
      presentInCmap: abhayaCodePoints.has(record.key.codePointAt(0)),
    })),
  }));
  return {
    schemaVersion: INVENTORY_SCHEMA_VERSION,
    generatedBy: "scripts/font-inventory/index.mjs",
    sourceRoot: normalizeInventoryPath(rootDirectory, fontsDirectory),
    mappingSource: normalizeInventoryPath(rootDirectory, mappingSourcePath),
    coverageMeaning: "Presence means that the key maps to a non-zero cmap glyph. It is not visual approval.",
    licensing: {
      record: LICENSE_RECORD,
      writtenConfirmationPath: LICENSE_CONFIRMATION_PATH,
      writtenConfirmationPresent,
    },
    counts: { plan: PLAN_COUNTS, actual: actualCounts, mismatches },
    pickerEntries: requirements.pickerEntries,
    duplicateHashes: groupDuplicateHashes(fonts),
    exclusions,
    fmAbhayaCalledOutKeys: abhayaChecks,
    fonts,
  };
}

function escapeCell(value) {
  return String(value).replaceAll("|", "\\|").replaceAll("\n", " ");
}

export function serializeInventory(inventory) {
  return `${JSON.stringify(inventory, null, 2)}\n`;
}

export function renderEvidence(inventory) {
  const countRows = Object.keys(inventory.counts.plan).map((key) =>
    `| ${key} | ${inventory.counts.plan[key]} | ${inventory.counts.actual[key]} | ${inventory.counts.plan[key] === inventory.counts.actual[key] ? "MATCH" : "MISMATCH"} |`,
  );
  const duplicateRows = inventory.duplicateHashes.length
    ? inventory.duplicateHashes.map(
        (group) => `| \`${group.sha256}\` | ${group.paths.map((item) => `\`${escapeCell(item)}\``).join("<br>")} |`,
      )
    : ["| — | No duplicate hashes |"];
  const exclusionRows = inventory.exclusions.map((entry) => {
    const evidence = entry.matches.length
      ? entry.matches
          .map((match) => {
            const missing = Object.entries(match.coverage)
              .filter(([, value]) => !value.startsWith(value.split("/")[1] + "/"))
              .map(([name, value]) => `${name} ${value}`)
              .join(", ");
            return `\`${match.path}\` (${match.sha256.slice(0, 12)}; ${missing || "all key categories present in cmap"})`;
          })
          .join("<br>")
      : "No matching file found";
    return `| ${entry.name} | ${entry.reason} | ${evidence} |`;
  });
  const abhayaRows = inventory.fmAbhayaCalledOutKeys.map((entry) => {
    const keys = entry.mappingKeys.length
      ? entry.mappingKeys
          .map((key) => `\`${key.key}\` (${key.codePoint}) — ${key.presentInCmap ? "present" : "missing"}`)
          .join("<br>")
      : "No key in source mapping table";
    return `| ${entry.character} | ${keys} |`;
  });
  const coverageRows = inventory.fonts.map((font) => {
    const cells = Object.values(font.coverage).map((entry) => `${entry.present}/${entry.required}`);
    return `| \`${font.path}\` | ${font.releaseStatus} | ${cells.join(" | ")} |`;
  });
  const mismatchText = inventory.counts.mismatches.length
    ? inventory.counts.mismatches
        .map((item) => `- ${item.metric}: plan ${item.plan}, observed ${item.actual}.`)
        .join("\n")
    : "- None. All four independently counted metrics match the plan snapshot.";
  return `# Phase 3A font inventory and cmap coverage\n\n` +
    `Generated by \`${inventory.generatedBy}\` from \`${inventory.sourceRoot}/**\` and \`${inventory.mappingSource}\`. This is analysis data only: no listed font is bundled into \`public/\` or exposed by the application.\n\n` +
    `## Scope and evidence meaning\n\n` +
    `Coverage records only whether each required legacy key maps to a non-zero glyph in the font's cmap. **Cmap presence is not visual approval and says nothing about glyph correctness, shaping, placement, or licensing.** Embedded family/style names are metadata only; path plus SHA-256 identify a binary. Encoding is explicitly a filename-based guess.\n\n` +
    `The licensing record is \`${inventory.licensing.record}\`, as stated by the project owner. The complete owner-stated record is retained at \`${inventory.licensing.writtenConfirmationPath}\`.\n\n` +
    `## Independent counts\n\n| Metric | Plan snapshot | Observed | Result |\n|---|---:|---:|---|\n${countRows.join("\n")}\n\n${mismatchText}\n\n` +
    `These counts are deliberately not interchangeable: files are paths, distinct hashes are binaries, proposed design families are filename-derived groupings pending team approval, and picker entries come from the test page.\n\n` +
    `## Release classification\n\n- FMAbhaya is the only production candidate, and only the exact canonical binary hash plus its exact duplicate aliases receive that label. It is not production-approved until visual gates and the missing-key decisions pass.\n- FMMalithi is QA-only.\n- Every other non-excluded file is hidden pending QA.\n- Excluded designs/binaries remain excluded even if their cmap appears complete.\n\n` +
    `## Exact duplicate hashes\n\n| SHA-256 | Paths |\n|---|---|\n${duplicateRows.join("\n")}\n\n` +
    `## Plan exclusions and observed evidence\n\n| Plan name | Reason | Files, hash prefix, cmap summary |\n|---|---|---|\n${exclusionRows.join("\n")}\n\n` +
    `## FMAbhaya called-out keys\n\n| Character/key | Mapping and canonical FMAbhaya cmap result |\n|---|---|\n${abhayaRows.join("\n")}\n\n` +
    `The seven pre-joined candidates are inventory probes only; their presence is not approval to use them. The two Sinhala characters remain unresolved when the mapping source provides no FM key.\n\n` +
    `## Per-file cmap coverage\n\n| File | Status | Consonants | Independent vowels | Vowel signs / kombuva | Rakaransaya / yansaya / reph | Conjunct candidates | Hard cases | Digits | Punctuation |\n|---|---|---:|---:|---:|---:|---:|---:|---:|---:|\n${coverageRows.join("\n")}\n\n` +
    `Full key-by-key records, embedded metadata, guesses, hashes, sizes, picker names, duplicate groups and exclusion evidence are in \`data/fonts/legacy-font-inventory.json\`.\n`;
}
