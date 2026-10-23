import { describe, expect, it } from "vitest";
import { fm2uni, uni2fm, type PreparedLegacyRun } from "./converter";
import referenceMapping from "../../Test/evidence/reference/fm_abhaya_reference_mapping.json";
import {
  approvedConsonantSigns,
  approvedPrejoined,
  CONS,
  HAL,
  IND,
  LEGACY_MAPPING_REVIEW,
  LEGACY_MAPPING_VERSION,
  pendingKeys,
  RA,
  YA,
  ZWJ,
} from "./mappingData";

const PROTOTYPE_SAMPLES = [
  ["Line 1", "විශේෂ පුවත්: ශ්‍රී ලංකාවේ නව ආර්ථික සැලැස්ම එළිදක්වයි", "úfYaI mqj;a⟦: ⟧Y%S ,xldfõ kj wd¾Ól ie,eiau t<solajhs"],
  ["Line 2", "ක්‍රීඩා පුවත්: Sri Lanka ක්‍රිකට් පිල ප්‍රබල ජයක් ලබයි", "l%Svd mqj;a⟦: Sri Lanka ⟧l%slÜ ms, m%n, chla ,nhs"],
  ["Line 3", "පාර්ලිමේන්තුව හෙට රැස්වෙයි - Budget 2026 සාකච්ඡා", "md¾,sfïka;=j fyg /iafjhs ⟦- Budget 2026 ⟧idlÉPd"],
  ["Line 4", "නව Digital තාක්ෂණය භාවිතයෙන් අධ්‍යාපනය සබල කිරීම", "kj ⟦Digital ⟧;dlaIKh Ndú;fhka wOHdmkh in, lsÍu"],
  ["Line 5", "සෞඛ්‍ය ක්ෂේත්‍රයේ නව උන්නතිය සඳහා COVID-19 පාඩම්", "fi!LH lafIa;%fha kj Wkak;sh i|yd ⟦COVID-19 ⟧mdvï"],
  ["Line 6", "පරිසර සංරක්ෂණය: Rainforest සුරැකීමේ වැඩසටහන", "mßir ixrlaIKh⟦: Rainforest ⟧iq/lSfï jevigyk"],
  ["Line 7", "විද්‍යා සහ Math ප්‍රදර්ශනය 2026: සිසුන්ගේ නිර්මාණ", "úoHd iy ⟦Math ⟧m%o¾Ykh ⟦2026: ⟧isiqkaf.a ks¾udK"],
  ["Line 8", "ඓතිහාසික ඥාන පද්ධතිය සහ ශ්‍රී ලාංකීය සංස්කෘතිය", "ft;sydisl {dk moaO;sh iy Y%S ,dxlSh ixialD;sh"],
  ["Line 9", "කොළඹ Stock Exchange හි ඡන්ද විමසීම සහ නව කොටස්", "fld<U ⟦Stock Exchange ⟧ys Pkao úuiSu iy kj fldgia"],
  ["Line 10", "කෘෂිකාර්මික AI තාක්ෂණයෙන් ග්‍රාමීය ජනතාවට සහන", "lDIsld¾ñl ⟦AI ⟧;dlaIKfhka .%dóh ck;djg iyk"],
  ["ALL consonants", "ක ඛ ග ඝ ච ඡ ජ ඣ ට ඨ ඩ ඪ ණ ත ථ ද ධ න ඳ ප ඵ බ භ ම ඹ ය ර ල ව ශ ෂ ස හ ළ ෆ ඥ ඤ ඬ ඟ", "l L . > p P c ® g G v V K ; : o O k | m M n N u U h r , j Y I i y < * { [ ~ Õ"],
  ["ALL vowels", "අ ආ ඇ ඈ ඉ උ එ ඒ ඓ ඔ ඍ", "w wd we wE b W t ta ft T R"],
  ["ALL vowel signs", "කා කැ කෑ කි කී කු කූ කෘ කෙ කේ කො කෝ කෛ කෞ ක් කං කඃ", "ld le lE ls lS l= l+ lD fl fla fld flda ffl fl! la lx l#"],
  ["Conjuncts", "ක්‍ර ක්‍ය ශ්‍රී ප්‍ර ත්‍ර ද්‍ය ර්ම ර්ථ ක්ෂ ඥා ත්ත ද්ධ ම්භ", "l% lH Y%S m% ;% oH ¾u ¾: laI {d ;a; oaO ïN"],
  ["Hard cases", "රු රූ තු තූ ගු ඩි ඩී ඨි ණි ළු ඹු", "re rE ;= ;+ .= ä ã À ‚ ¿ Uq"],
] as const;

const PREJOINED_WORD_CASES = [
  ["ම්", "කම්", "lï"],
  ["ව්", "ඔව්", "Tõ"],
  ["ට්", "කට්ටිය", "lÜáh"],
  ["වි", "විශේෂ", "úfYaI"],
  ["මි", "මිල", "ñ,"],
  ["රී", "රීති", "Í;s"],
  ["ථි", "ථිර", "Ór"],
  ["දු", "සුදු", "iqÿ"],
  ["දූ", "සුදූ", "iq¥"],
  ["ච්/චි", "පාවිච්චි", "mdúÉÑ"],
  ["ඳු", "ඳු", "ª"],
  ["ඳූ", "ඳූ", "÷"],
] as const;

function prototypeDisplay(runs: PreparedLegacyRun[]) {
  return runs.map((run) => run.encoding === "fm" ? run.drawingText : `⟦${run.drawingText}⟧`).join("");
}

function roundTripPrepared(input: string) {
  return uni2fm(input).runs
    .map((run) => run.encoding === "fm" ? fm2uni(run.drawingText).unicodeText : run.drawingText)
    .join("");
}

describe("legacy mapping data", () => {
  it("records the owner-confirmed version-eight correction set", () => {
    expect(LEGACY_MAPPING_VERSION).toBe(8);
    expect(LEGACY_MAPPING_REVIEW).toMatchObject({
      status: "owner-confirmed in Word",
      date: "2026-10-23",
    });
    expect(LEGACY_MAPPING_REVIEW.changes).toEqual(expect.arrayContaining([
      expect.objectContaining({ date: "2026-10-21", character: "ඳ", key: "|" }),
      expect.objectContaining({ date: "2026-10-22", character: "ෆ", key: "*" }),
      expect.objectContaining({ date: "2026-10-22", character: "ක්ෂ", key: "laI" }),
      expect.objectContaining({ date: "2026-10-22", character: "ක්‍ෂ", key: "laI" }),
      expect.objectContaining({ date: "2026-10-23", character: "ච්, ඹ්", key: "É, ò" }),
      expect.objectContaining({ date: "2026-10-23", character: "ඟු, ඟූ", key: "Õ=, Õ+" }),
      expect.objectContaining({ date: "2026-10-23", character: "ඕ, ඖ", key: "´, T!" }),
      expect.objectContaining({ date: "2026-10-23", character: "ඞ, ඦ", key: "X, `P" }),
      expect.objectContaining({ date: "2026-10-23", character: "ඎ, ඏ, ඐ", key: "RD, Ì, Ï" }),
      expect.objectContaining({ date: "2026-10-23", character: "ඞ්, ඩ්", key: "Ù, â" }),
    ]));
    expect(pendingKeys).toEqual({});
    expect(approvedPrejoined).toEqual({
      "ම්": "ï",
      "ව්": "õ",
      "ට්": "Ü",
      "වි": "ú",
      "මි": "ñ",
      "රී": "Í",
      "ථි": "Ó",
      "දු": "ÿ",
      "දූ": "¥",
      "ච්": "É",
      "චි": "Ñ",
      "චී": "Ö",
      "ඳු": "ª",
      "ඳූ": "÷",
      "ඹ්": "ò",
      "ඞ්": "Ù",
      "ඩ්": "â",
    });
    expect(approvedConsonantSigns).toEqual({
      "කු": "l=", "කූ": "l+", "ඛි": "Å", "ඛී": "Ç", "ගු": ".=", "ගූ": ".+", "ඟු": "Õ=", "ඟූ": "Õ+",
      "චි": "Ñ", "චී": "Ö", "ජී": "Ô", "ඣි": "¯", "ඣී": "°", "ඤු": "û", "ඤූ": "ü",
      "ටි": "á", "ටී": "à", "ඨි": "À", "ඨී": "Á", "ඩි": "ä", "ඩී": "ã", "ඪි": "Î", "ඪී": "Ð",
      "ණි": "‚", "ණී": "Œ", "ඬි": "ç", "ඬී": "é", "තු": ";=", "තූ": ";+", "ථි": "Ó", "ථී": "Ò",
      "දි": "È", "දී": "§", "දු": "ÿ", "දූ": "¥", "ධි": "ê", "ධී": "ë", "ඳි": "¢", "ඳී": "£",
      "ඳු": "ª", "ඳූ": "÷", "ඵි": "Ý", "ඵී": "Ú", "බි": "ì", "බී": "î", "භු": "N=", "භූ": "N+",
      "මි": "ñ", "මී": "ó", "ඹි": "ô", "ඹී": "ö", "රැ": "/", "රෑ": "?", "රි": "ß", "රී": "Í",
      "රු": "re", "රූ": "rE", "ලු": "¨", "ලූ": "Æ", "වි": "ú", "වී": "ù", "ශු": "Y=", "ශූ": "Y+",
      "ළු": "¿", "ළූ": "¿E",
    });
    expect(CONS).toMatchObject({ "ඞ": "X", "ඦ": "`P" });
    expect(IND).toMatchObject({ "ඎ": "RD", "ඏ": "Ì", "ඐ": "Ï", "ඕ": "´", "ඖ": "T!" });
  });

  it("agrees with the community reference tables except reviewed discrepancies", () => {
    const exceptions: Readonly<Record<string, string>> = {
      ඕ: "Owner-confirmed ´ in Word 2026-10-23; the community tables do not contain this v7 key.",
      ඖ: "Owner-confirmed T! in Word 2026-10-23; the community tables do not contain this v7 sequence.",
      ඡ: "Pandukabhaya lists P; the UCSC-derived table has a malformed rule artifact.",
      ඦ: "Owner-confirmed `P in Word 2026-10-23; only the Pandukabhaya-derived table contains it.",
      ඎ: "Owner-confirmed RD in Word 2026-10-23; only the Pandukabhaya-derived table contains it.",
    };
    const letters = referenceMapping.letters as Array<{
      unicode: string;
      pandukabhaya_keys: string[];
      ucsc_keys: string[];
    }>;

    for (const [unicode, primaryKey] of [...Object.entries(CONS), ...Object.entries(IND)]) {
      const reference = letters.find((entry) => entry.unicode === unicode);
      expect(reference, `missing reference row for ${unicode}`).toBeDefined();
      if (exceptions[unicode]) {
        expect(exceptions[unicode].length).toBeGreaterThan(0);
        continue;
      }
      expect(reference?.pandukabhaya_keys, `${unicode} Pandukabhaya disagreement`)
        .toContain(primaryKey);
      expect(reference?.ucsc_keys, `${unicode} UCSC disagreement`).toContain(primaryKey);
    }
    expect(Object.keys(exceptions)).toEqual(["ඕ", "ඖ", "ඡ", "ඦ", "ඎ"]);
  });

  it("agrees with both reference tables for every approved pre-joined key", () => {
    const exceptions: Readonly<Record<string, string>> = {
      "දූ": "The community reference has no row for ¥; owner-confirmed in Word 2026-10-22.",
      "ඳු": "The community reference assigns ª to ඳූ; owner-confirmed in Word 2026-10-22.",
      "ඳූ": "The community reference assigns ÷ to ඳු; owner-confirmed in Word 2026-10-22.",
      "ඞ්": "The community tables conflict on Ù; owner-confirmed in Word 2026-10-23.",
      "ඩ්": "The community tables conflict on â; owner-confirmed in Word 2026-10-23.",
    };
    const rows = referenceMapping.single_keys_all as Array<{
      key: string;
      pandukabhaya: string;
      ucsc: string[];
    }>;

    for (const [unicode, key] of Object.entries(approvedPrejoined)) {
      const reference = rows.find((entry) => entry.key === key);
      if (exceptions[unicode]) continue;
      expect(reference, `missing reference row for ${unicode} / ${key}`).toBeDefined();
      expect(reference?.pandukabhaya, `${unicode} Pandukabhaya disagreement`).toBe(unicode);
      expect(reference?.ucsc, `${unicode} UCSC disagreement`).toContain(unicode);
    }
    expect(Object.keys(exceptions)).toEqual(["දූ", "ඳු", "ඳූ", "ඞ්", "ඩ්"]);
  });

  it("assigns no FM key to two different approved Unicode sequences", () => {
    const assignments = [
      ...Object.entries(CONS),
      ...Object.entries(IND),
      ...Object.entries(approvedPrejoined),
      ...Object.entries(approvedConsonantSigns),
    ];
    const owners = new Map<string, string>();

    for (const [unicode, key] of assignments) {
      const existing = owners.get(key);
      expect(existing === undefined || existing === unicode, `${key}: ${existing} vs ${unicode}`)
        .toBe(true);
      owners.set(key, unicode);
    }
  });
});

describe("uni2fm prototype characterization", () => {
  it.each(PROTOTYPE_SAMPLES)(
    "%s matches prototype behavior, not yet visually verified",
    (_label, unicode, expectedFm) => {
      const result = uni2fm(unicode);
      expect(prototypeDisplay(result.runs)).toBe(expectedFm);
      expect(result.warnings).toEqual([]);
    },
  );

  it.each(PROTOTYPE_SAMPLES.slice(10))(
    "%s round-trips the mapped set with documented run-aware asymmetry",
    (_label, unicode) => {
      // Latin/punctuation runs are intentionally not interpreted as FM keys.
      expect(roundTripPrepared(unicode)).toBe(unicode.normalize("NFC"));
    },
  );

  it("keeps Latin, digits, and punctuation in Unicode runs when touching Sinhala", () => {
    const result = uni2fm("කA1,ඛ");
    expect(result.runs).toMatchObject([
      { script: "sinhala", encoding: "fm", drawingText: "l" },
      { script: "latin", encoding: "unicode", drawingText: "A1," },
      { script: "sinhala", encoding: "fm", drawingText: "L" },
    ]);
  });

  it("maps every owner-confirmed independent vowel", () => {
    const result = uni2fm("ඊ ඕ ඖ");
    expect(result.runs.map((run) => run.drawingText).join("")).toBe("B ´ T!");
    expect(result.warnings).toEqual([]);
  });

  it("maps all version-eight rare letters without warnings", () => {
    const input = "ඞ ඦ ඎ ඏ ඐ";
    const result = uni2fm(input);
    expect(result.runs.map((run) => run.drawingText).join("")).toBe("X `P RD Ì Ï");
    expect(result.warnings).toEqual([]);
    expect(roundTripPrepared(input)).toBe(input);
  });

  it("uses the owner-confirmed ක්ෂ spelling in ආරක්ෂා", () => {
    const result = uni2fm("ආරක්ෂා");
    const drawingText = result.runs.map((run) => run.drawingText).join("");
    expect(drawingText).toBe("wdrlaId");
    expect(drawingText).not.toContain("CI");
    expect(drawingText).not.toContain("Ë");
  });

  it.each([
    ["ආරක්‍ෂා", "ආරක්ෂා", "wdrlaId"],
    ["පරීක්‍ෂා", "පරීක්ෂා", "mÍlaId"],
  ])("normalizes the owner-approved ZWJ spelling in %s", (withZwj, plain, expectedFm) => {
    const normalized = uni2fm(withZwj);
    const plainResult = uni2fm(plain);

    expect(normalized.runs.map((run) => run.drawingText).join("")).toBe(expectedFm);
    expect(normalized.runs.map((run) => run.drawingText).join(""))
      .toBe(plainResult.runs.map((run) => run.drawingText).join(""));
    expect(normalized.runs).toHaveLength(1);
    expect(normalized.runs[0]).toMatchObject({
      unicodeSpan: { start: 0, end: 4, unit: "grapheme" },
      encoding: "fm",
      warnings: [{ code: "ZWJ_NORMALIZED", position: 2 }],
    });
    expect(normalized.runs[0].drawingText).not.toContain(ZWJ);
    expect(normalized.warnings).toEqual(normalized.runs[0].warnings);
    expect(roundTripPrepared(withZwj)).toBe(plain);
  });

  const zwjKshaSigns = [
    "ා", "ැ", "ෑ", "ි", "ී", "ු", "ූ", "ෘ", "ෙ", "ේ", "ො", "ෝ", "ෛ", "ෞ", "ං", "ඃ", HAL,
  ] as const;
  const zwjKshaParityCases = ["ක", "ල", "ග", "ම"].flatMap((base) => [
    ...zwjKshaSigns.map((sign) => ({ base, suffix: sign })),
    { base, suffix: `${HAL}${ZWJ}ර` },
  ]);

  it.each(zwjKshaParityCases)(
    "matches the plain ksha path for $base plus suffix $suffix",
    ({ base, suffix }) => {
      const withZwj = `${base}${HAL}${ZWJ}ෂ${suffix}`;
      const plain = `${base}${HAL}ෂ${suffix}`;
      const normalized = uni2fm(withZwj);
      const plainResult = uni2fm(plain);
      const drawingText = normalized.runs.map((run) => run.drawingText).join("");
      const plainDrawingText = plainResult.runs.map((run) => run.drawingText).join("");

      expect(drawingText).toBe(plainDrawingText);
      expect(normalized.runs).toHaveLength(1);
      expect(normalized.runs[0].encoding).toBe("fm");
      expect(drawingText).not.toContain(ZWJ);
      expect(normalized.runs[0].unicodeSpan.start).toBeLessThanOrEqual(
        normalized.warnings[0].position,
      );
      expect(normalized.runs[0].unicodeSpan.end).toBeGreaterThan(
        normalized.warnings[0].position,
      );
      const sourceGraphemes = [...new Intl.Segmenter("si", { granularity: "grapheme" })
        .segment(withZwj)].map((entry) => entry.segment);
      expect(sourceGraphemes
        .slice(normalized.runs[0].unicodeSpan.start, normalized.runs[0].unicodeSpan.end)
        .join(""))
        .toContain(ZWJ);
      expect(normalized.warnings).toContainEqual(expect.objectContaining({
        code: "ZWJ_NORMALIZED",
        sequence: `${base}${HAL}${ZWJ}ෂ`,
      }));
    },
  );

  it.each([
    ["ක්‍ෂේත්‍රය", "lafIa;%h"],
    ["ක්‍ෂෙ", "lafI"],
    ["ක්‍ෂො", "lafId"],
  ])("places ksha kombuva keys correctly for %s", (input, expected) => {
    expect(uni2fm(input).runs.map((run) => run.drawingText).join("")).toBe(expected);
  });

  it("keeps the normalized reph-plus-sha case identical to its plain form", () => {
    const normalized = uni2fm("ර්‍ෂ");
    const plain = uni2fm("ර්ෂ");
    expect(normalized.runs.map((run) => run.drawingText).join("")).toBe("¾I");
    expect(normalized.runs.map((run) => run.drawingText).join(""))
      .toBe(plain.runs.map((run) => run.drawingText).join(""));
  });

  it("keeps established conjunct, rakaransaya, and yansaya output unchanged", () => {
    expect(uni2fm("ක්‍රීම් ස්ත්‍රී ශ්‍රී ව්‍යායාම").runs
      .map((run) => run.drawingText).join(""))
      .toBe("l%Sï ia;%S Y%S jHdhdu");
  });

  it.each([
    ["ම්‍රි", "u%s"],
    ["ම්‍රී", "u%S"],
    ["ව්‍යි", "jHs"],
    ["ථ්‍යි", ":Hs"],
    ["ම්‍රිං", "u%sx"],
    ["ම්‍රීං", "u%Sx"],
    ["ව්‍යිං", "jHsx"],
    ["ථ්‍යිං", ":Hsx"],
  ])("preserves the conjunct body and round-trips %s", (unicode, expectedFm) => {
    const prepared = uni2fm(unicode);
    expect(prepared.runs.map((run) => run.drawingText).join("")).toBe(expectedFm);
    expect(roundTripPrepared(unicode)).toBe(unicode);
  });

  it("never substitutes a pre-joined key after consuming a conjunct", () => {
    const bases = ["ම", "ව", "ට", "ථ", "ර"] as const;
    const conjuncts = [
      { unicode: RA, key: "%" },
      { unicode: YA, key: "H" },
    ] as const;
    const approvedSigns = [HAL, "ි", "ී"] as const;
    const prejoinedKeys = new Set(Object.values(approvedPrejoined));

    for (const base of bases) {
      for (const conjunct of conjuncts) {
        for (const sign of approvedSigns) {
          const result = uni2fm(`${base}${HAL}${ZWJ}${conjunct.unicode}${sign}`);
          const drawingText = result.runs.map((run) => run.drawingText).join("");
          expect(drawingText, `${base} with ${conjunct.unicode} and ${sign}`)
            .toContain(conjunct.key);
          expect([...drawingText].filter((key) => prejoinedKeys.has(key)))
            .toEqual([]);
        }
      }
    }
  });

  it.each(PREJOINED_WORD_CASES)(
    "uses the owner-approved pre-joined %s pair in its Word test word",
    (_pair, word, expectedFm) => {
      const result = uni2fm(word);
      expect(result.runs.map((run) => run.drawingText).join("")).toBe(expectedFm);
      expect(result.warnings).toEqual([]);
      expect(roundTripPrepared(word)).toBe(word);
    },
  );

  it.each(Object.entries(approvedConsonantSigns))(
    "round-trips the approved consonant-sign key %s → %s",
    (unicode, expectedFm) => {
      expect(uni2fm(unicode).runs.map((run) => run.drawingText).join("")).toBe(expectedFm);
      expect(fm2uni(expectedFm).unicodeText).toBe(unicode);
      expect(uni2fm(unicode).warnings).toEqual([]);
      expect(fm2uni(expectedFm).warnings).toEqual([]);
    },
  );

  it.each([
    "අලුත්", "ඕනෑම", "කෙනෙකුට", "පුළුවන්", "ජීවිතේදී", "අවුරුද්දේ", "ඕන",
    "පාර්ලිමේන්තුව", "රැස්වෙයි", "පරිසර", "සුරැකීමේ", "ග්‍රාමීය", "ඹ", "ඹු", "ඹේ",
    "ඳි", "ඳී", "ඣි", "ණි", "ණී",
  ])("round-trips the owner check-sheet word %s", (word) => {
    expect(roundTripPrepared(word)).toBe(word);
    expect(uni2fm(word).warnings).toEqual([]);
  });

  it.each(["කෙනෙකුට", "රැස්වෙයි", "අවුරුද්දේ", "ඉංග්‍රීසි"])(
    "keeps punctuation-shaped FM keys inside the Sinhala FM run for %s",
    (word) => {
      const result = uni2fm(word);
      expect(result.runs).toHaveLength(1);
      expect(result.runs[0]).toMatchObject({ script: "sinhala", encoding: "fm" });
      expect(roundTripPrepared(word)).toBe(word);
    },
  );

  it.each([
    ["ච්", "É"],
    ["ඹ්", "ò"],
    ["ඕ", "´"],
    ["ඖ", "T!"],
    ["ඟු", "Õ="],
    ["ඟූ", "Õ+"],
  ])("round-trips the version-seven mapping %s → %s", (unicode, expectedFm) => {
    expect(uni2fm(unicode).runs.map((run) => run.drawingText).join("")).toBe(expectedFm);
    expect(fm2uni(expectedFm).unicodeText).toBe(unicode);
  });

  it.each([
    ["ඞ", "X"],
    ["ඦ", "`P"],
    ["ඎ", "RD"],
    ["ඏ", "Ì"],
    ["ඐ", "Ï"],
    ["ඞ්", "Ù"],
    ["ඩ්", "â"],
    ["ඩේ", "fâ"],
    ["ඩෝ", "fâd"],
    ["ඞේ", "fÙ"],
    ["ඞෝ", "fÙd"],
  ])("round-trips the version-eight mapping %s → %s", (unicode, expectedFm) => {
    expect(uni2fm(unicode).runs.map((run) => run.drawingText).join("")).toBe(expectedFm);
    expect(fm2uni(expectedFm).unicodeText).toBe(unicode);
  });

  it("uses the approved ඩ් glyph inside words", () => {
    expect(uni2fm("ෆ්ලඩ්").runs.map((run) => run.drawingText).join(""))
      .toBe("*a,â");
    expect(roundTripPrepared("ෆ්ලඩ්")).toBe("ෆ්ලඩ්");
  });

  it("keeps standalone ඟ on its established consonant key", () => {
    expect(uni2fm("ඟ").runs.map((run) => run.drawingText).join("")).toBe("Õ");
    expect(fm2uni("Õ").unicodeText).toBe("ඟ");
  });

  it.each([
    ["ක්‍රීම්", "l%Sï"],
    ["ස්ත්‍රී", "ia;%S"],
    ["ශ්‍රී", "Y%S"],
    ["ව්‍යායාම", "jHdhdu"],
    ["මේ", "fï"],
    ["ර්ම", "¾u"],
    ["ක්ෂ", "laI"],
    ["ආරක්‍ෂා", "wdrlaId"],
  ])("keeps excluded conjunct or kombuva behavior for %s", (unicode, expectedFm) => {
    expect(uni2fm(unicode).runs.map((run) => run.drawingText).join(""))
      .toBe(expectedFm);
  });

  it("keeps mixed Latin, digits and punctuation outside FM runs", () => {
    expect(prototypeDisplay(uni2fm("වි Vitamin 20% මි!").runs))
      .toBe("ú ⟦Vitamin 20% ⟧ñ⟦!⟧");
  });

  it("appends anusvara and visarga after approved pre-joined keys", () => {
    expect(uni2fm("විං ම්ඃ").runs.map((run) => run.drawingText).join(""))
      .toBe("úx ï#");
  });

  it.each([
    ["මේ", "fï"],
    ["මෝ", "fïd"],
    ["වේ", "fõ"],
    ["ටේ", "fÜ"],
    ["චේ", "fÉ"],
    ["ඹේ", "fò"],
    ["සුදු", "iqÿ"],
    ["සුදූ", "iq¥"],
    ["පාවිච්චි", "mdúÉÑ"],
    ["ඳු", "ª"],
    ["ඳූ", "÷"],
    ["ඳා", "|d"],
    ["මේං", "fïx"],
    ["මෝං", "fïdx"],
    ["සුදුං", "iqÿx"],
    ["සුදූං", "iq¥x"],
    ["පාවිච්චිං", "mdúÉÑx"],
    ["ඳුං", "ªx"],
    ["ඳූං", "÷x"],
    ["ඳාං", "|dx"],
  ])("uses the reviewed pre-joined form and round-trips %s", (unicode, expectedFm) => {
    const prepared = uni2fm(unicode);
    expect(prepared.runs.map((run) => run.drawingText).join("")).toBe(expectedFm);
    expect(roundTripPrepared(unicode)).toBe(unicode);
  });

  it("keeps unapproved halants and ordinary overlay forms unchanged", () => {
    expect(uni2fm("ඳ් ඛැ කේ").runs.map((run) => run.drawingText).join(""))
      .toBe("|a Le fla");
  });

  it.each([
    ["ම්ෂ", "uaI"],
    ["ව්ෂ", "jaI"],
    ["ට්ෂ", "gaI"],
  ])("keeps the conservative overlay form for %s", (unicode, expectedFm) => {
    expect(uni2fm(unicode).runs.map((run) => run.drawingText).join(""))
      .toBe(expectedFm);
  });

  it("finds all approved keys in the canonical FMAbhaya cmap inventory", () => {
    const result = uni2fm(PREJOINED_WORD_CASES.map(([, word]) => word).join(" "));
    expect(result.warnings.filter((warning) => warning.code === "MISSING_FONT_KEY"))
      .toEqual([]);
  });

  it("keeps an unsupported HAL plus ZWJ plus other consonant visible", () => {
    const result = uni2fm("ක්‍ත");
    expect(result.warnings).toContainEqual({
      code: "UNSUPPORTED_SEQUENCE",
      sequence: ZWJ,
      position: 0,
    });
    expect(result.warnings.some((warning) => warning.code === "ZWJ_NORMALIZED")).toBe(false);
    expect(result.runs.map((run) => run.drawingText).join("")).toContain(ZWJ);
  });

  it.each([
    ["alone", "ඊ ඕ"],
    ["inside Sinhala words", "කඊම කඕම"],
    ["mixed text", "ඊ-Test 2026, ඕ!"],
  ])("round-trips ඊ and ඕ %s", (_label, input) => {
    expect(roundTripPrepared(input)).toBe(input);
    expect(uni2fm(input).warnings).toEqual([]);
  });

  it("finds the version-seven independent-vowel keys in the FMAbhaya cmap", () => {
    expect(uni2fm("ඊඕඖ").warnings).toEqual([]);
    expect(fm2uni("B´T!").warnings).toEqual([]);
    expect(uni2fm("ඊඕඖ", { availableFontKeys: new Set(["B", "´", "T", "!"]) }).warnings)
      .toEqual([]);
  });

  it("reports every emitted key absent from the selected font cmap", () => {
    const result = uni2fm("කෝ", { availableFontKeys: new Set(["f", "l"]) });
    expect(result.runs[0].drawingText).toBe("flda");
    expect(result.warnings).toEqual([
      { code: "MISSING_FONT_KEY", key: "d", position: 0 },
      { code: "MISSING_FONT_KEY", key: "a", position: 0 },
    ]);
  });

  it("normalizes per grapheme without changing original grapheme spans", () => {
    const input = `කොA`;
    const result = uni2fm(input);
    expect(input).toBe(`කොA`);
    expect(result.normalizedText).toBe("කොA");
    expect(result.runs).toMatchObject([
      { unicodeSpan: { start: 0, end: 1, unit: "grapheme" }, drawingText: "fld" },
      { unicodeSpan: { start: 1, end: 2, unit: "grapheme" }, drawingText: "A" },
    ]);
  });

  it("preserves unsupported standalone joiners instead of dropping them", () => {
    const result = uni2fm(`ක${"\u200d"}A`);
    expect(result.runs.map((run) => run.drawingText).join("")).toContain("\u200d");
    expect(result.warnings).toContainEqual({
      code: "UNSUPPORTED_SEQUENCE",
      sequence: "\u200d",
      position: 0,
    });
  });

  it("returns detached conversion data and never mutates caption input", () => {
    const input = "ක්‍රීඩා test";
    const first = uni2fm(input);
    first.runs[0].drawingText = "changed";
    const second = uni2fm(input);
    expect(input).toBe("ක්‍රීඩා test");
    expect(second.runs[0].drawingText).toBe("l%Svd ");
    expect(second).not.toHaveProperty("document");
  });
});

describe("fm2uni", () => {
  it("retains prototype ZWJ conjunct, rakaransaya, yansaya, and reph behavior", () => {
    expect(fm2uni("l% lH ¾u").unicodeText).toBe("ක්‍ර ක්‍ය ර්ම");
  });

  it("uses longest matches for independent vowels and kombuva sequences", () => {
    expect(fm2uni("wd we wE B ta ft T ´ T! fld flda ffl fl!").unicodeText).toBe(
      "ආ ඇ ඈ ඊ ඒ ඓ ඔ ඕ ඖ කො කෝ කෛ කෞ",
    );
  });

  it("matches approved two-character signs before generic base-plus-sign decoding", () => {
    expect(fm2uni("rE re / ? ¿E l= ;= lE <E").unicodeText)
      .toBe("රූ රු රැ රෑ ළූ කු තු කෑ ළෑ");
  });

  it("decodes corrected primary keys and owner-confirmed alternates", () => {
    expect(fm2uni("| * ~ R Õ [ Ø ® CO").unicodeText)
      .toBe("ඳ ෆ ඬ ඍ ඟ ඤ ඤ ඣ ඣ");
  });

  it("decodes the owner-confirmed backslash alias for ඳා", () => {
    expect(fm2uni("\\").unicodeText).toBe("ඳා");
    expect(fm2uni("\\").warnings).toEqual([]);
  });

  it("does not decode front-part keys as complete letters", () => {
    const result = fm2uni("CJF");
    expect(result.unicodeText).toBe("");
    expect(result.warnings).toEqual([
      { code: "FRONT_PART_OF_LETTER", key: "C", position: 0 },
      { code: "FRONT_PART_OF_LETTER", key: "J", position: 1 },
      { code: "FRONT_PART_OF_LETTER", key: "F", position: 2 },
    ]);
  });

  it.each(["CI", "Cj", "JO", "F:"])(
    "leaves unverified prefix sequence %s visible with an unsupported warning",
    (sequence) => {
      const result = fm2uni(sequence);
      expect(result.unicodeText).toBe(sequence);
      expect(result.warnings).toContainEqual({
        code: "UNSUPPORTED_SEQUENCE",
        sequence,
        position: 0,
      });
    },
  );

  it("keeps shorter keys unchanged beside the new multi-key mappings", () => {
    expect(fm2uni("P")).toMatchObject({ unicodeText: "ඡ", warnings: [] });
    expect(fm2uni("R")).toMatchObject({ unicodeText: "ඍ", warnings: [] });
    expect(fm2uni("D")).toMatchObject({ unicodeText: "ෘ", warnings: [] });
    expect(fm2uni("`")).toMatchObject({
      unicodeText: "`",
      warnings: [{ code: "UNSUPPORTED_SEQUENCE", sequence: "`", position: 0 }],
    });
  });

  it("preserves the invalid Unicode ඔ + ි sequence without conflating it with ඕ", () => {
    const invalidSpelling = "ඔි";
    const prepared = uni2fm(invalidSpelling);
    expect(prepared.runs.map((run) => run.drawingText).join("")).toBe("Ts");
    expect(roundTripPrepared(invalidSpelling)).toBe(invalidSpelling);
  });

  it("keeps unknown keys visible with a typed warning", () => {
    const result = fm2uni("l@");
    expect(result.unicodeText).toBe("ක@");
    expect(result.warnings).toContainEqual({ code: "UNSUPPORTED_SEQUENCE", sequence: "@", position: 1 });
  });

  it("reports a known mapping key missing from the selected font cmap", () => {
    const result = fm2uni("l%", { availableFontKeys: new Set(["l"]) });
    expect(result.unicodeText).toBe("ක්‍ර");
    expect(result.warnings).toContainEqual({ code: "MISSING_FONT_KEY", key: "%", position: 1 });
  });
});
