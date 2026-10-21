import { describe, expect, it } from "vitest";
import { fm2uni, uni2fm, type PreparedLegacyRun } from "./converter";
import { approvedPrejoined, pendingKeys } from "./mappingData";

const PROTOTYPE_SAMPLES = [
  ["Line 1", "විශේෂ පුවත්: ශ්‍රී ලංකාවේ නව ආර්ථික සැලැස්ම එළිදක්වයි", "jsfYaI mqj;a⟦: ⟧Y%S ,xldfja kj wd¾:sl ie,eiau t<solajhs"],
  ["Line 2", "ක්‍රීඩා පුවත්: Sri Lanka ක්‍රිකට් පිල ප්‍රබල ජයක් ලබයි", "l%Svd mqj;a⟦: Sri Lanka ⟧l%slga ms, m%n, chla ,nhs"],
  ["Line 3", "පාර්ලිමේන්තුව හෙට රැස්වෙයි - Budget 2026 සාකච්ඡා", "md¾,sfuaka;qj fyg reiafjhs ⟦- Budget 2026 ⟧idlpaPd"],
  ["Line 4", "නව Digital තාක්ෂණය භාවිතයෙන් අධ්‍යාපනය සබල කිරීම", "kj ⟦Digital ⟧;dlaIKh Ndjs;fhka wOHdmkh in, lsrSu"],
  ["Line 5", "සෞඛ්‍ය ක්ෂේත්‍රයේ නව උන්නතිය සඳහා COVID-19 පාඩම්", "fi!LH lafIa;%fha kj Wkak;sh iJyd ⟦COVID-19 ⟧mdvua"],
  ["Line 6", "පරිසර සංරක්ෂණය: Rainforest සුරැකීමේ වැඩසටහන", "mrsir ixrlaIKh⟦: Rainforest ⟧iqrelSfua jevigyk"],
  ["Line 7", "විද්‍යා සහ Math ප්‍රදර්ශනය 2026: සිසුන්ගේ නිර්මාණ", "jsoHd iy ⟦Math ⟧m%o¾Ykh ⟦2026: ⟧isiqkaf.a ks¾udK"],
  ["Line 8", "ඓතිහාසික ඥාන පද්ධතිය සහ ශ්‍රී ලාංකීය සංස්කෘතිය", "ft;sydisl {dk moaO;sh iy Y%S ,dxlSh ixialD;sh"],
  ["Line 9", "කොළඹ Stock Exchange හි ඡන්ද විමසීම සහ නව කොටස්", "fld<U ⟦Stock Exchange ⟧ys Pkao jsuiSu iy kj fldgia"],
  ["Line 10", "කෘෂිකාර්මික AI තාක්ෂණයෙන් ග්‍රාමීය ජනතාවට සහන", "lDIsld¾usl ⟦AI ⟧;dlaIKfhka .%duSh ck;djg iyk"],
  ["ALL consonants", "ක ඛ ග ඝ ච ඡ ජ ඣ ට ඨ ඩ ඪ ණ ත ථ ද ධ න ඳ ප ඵ බ භ ම ඹ ය ර ල ව ශ ෂ ස හ ළ ෆ ඥ", "l L . > p P c C g G v V K ; : o O k J m M n N u U h r , j Y I i y < F {"],
  ["ALL vowels", "අ ආ ඇ ඈ ඉ උ එ ඒ ඓ ඔ", "w wd we wE b W t ta ft T"],
  ["ALL vowel signs", "කා කැ කෑ කි කී කු කූ කෘ කෙ කේ කො කෝ කෛ කෞ ක් කං කඃ", "ld le lE ls lS lq lQ lD fl fla fld flda ffl fl! la lx l#"],
  ["Conjuncts", "ක්‍ර ක්‍ය ශ්‍රී ප්‍ර ත්‍ර ද්‍ය ර්ම ර්ථ ක්ෂ ඥා ත්ත ද්ධ ම්භ", "l% lH Y%S m% ;% oH ¾u ¾: laI {d ;a; oaO uaN"],
  ["Hard cases", "රු රූ තු තූ ගු ඩි ඩී ඨි ණි ළු ඹු", "rq rQ ;q ;Q .q vs vS Gs Ks <q Uq"],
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
  it("keeps unresolved owner-fillable keys separate from approved prejoined exceptions", () => {
    expect(pendingKeys).toEqual({ ඊ: { status: "unresolved" }, ඕ: { status: "unresolved" } });
    expect(approvedPrejoined).toEqual({});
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

  it("leaves unmapped independent vowels visible with typed positions", () => {
    const result = uni2fm("ඊ ඕ ඖ");
    expect(result.runs.map((run) => run.drawingText).join("")).toBe("ඊ ඕ ඖ");
    expect(result.warnings).toEqual([
      { code: "UNMAPPED_UNICODE", character: "ඊ", position: 0 },
      { code: "UNMAPPED_UNICODE", character: "ඕ", position: 2 },
      { code: "UNMAPPED_UNICODE", character: "ඖ", position: 4 },
    ]);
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
    expect(fm2uni("wd we wE ta ft fld flda ffl fl!").unicodeText).toBe(
      "ආ ඇ ඈ ඒ ඓ කො කෝ කෛ කෞ",
    );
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
