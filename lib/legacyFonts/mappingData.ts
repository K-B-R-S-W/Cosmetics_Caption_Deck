export const LEGACY_MAPPING_VERSION = 8 as const;

// Version history:
// - v2 resolved the two previously pending FMAbhaya independent vowels.
// - v3 corrected owner-confirmed consonant and independent-vowel keys.
// - v4 normalizes the ZWJ spelling of ක්‍ෂ to the confirmed plain ක්ෂ drawing.
// - v5 uses seven owner-confirmed FMAbhaya pre-joined consonant/sign glyphs.
// - v6 adds seven more owner-confirmed pre-joined glyphs and confirms the
//   FMAbhaya kombuva-halant and backslash decoding rules.
// - v7 adds only the owner-confirmed 2026-10-22/23 keys recorded in the v7
//   owner check sheet: one new halant, consonant-specific signs, and ඕ/ඖ.
// - v8 resolves the five remaining rare letters and approves the ඞ්/ඩ්
//   pre-joined halants, all owner-confirmed in Word on 2026-10-23.
// Owner-confirmed in Microsoft Word using these references and decisions:
// Test/evidence/phase3a-word-references/FMAbhaya-B-and-Ts.png
export const LEGACY_MAPPING_REVIEW = Object.freeze({
  status: "owner-confirmed in Word",
  date: "2026-10-23",
  evidencePath: "Test/evidence/phase3a-word-references/FMAbhaya-B-and-Ts.png",
  changes: Object.freeze([
    Object.freeze({ date: "2026-10-21", character: "ඊ", key: "B", note: "owner-confirmed in Word 2026-10-21" }),
    Object.freeze({ date: "2026-10-21", character: "ඕ", key: "Ts", note: "owner-confirmed in Word 2026-10-21" }),
    Object.freeze({ date: "2026-10-21", character: "ඳ", key: "|", note: "owner-confirmed in Word 2026-10-21; J is only a front part" }),
    Object.freeze({ date: "2026-10-21", character: "C/J", key: "front parts", note: "owner-confirmed in Word 2026-10-21: C and J are not full letters" }),
    Object.freeze({ date: "2026-10-22", character: "ෆ", key: "*", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ඬ", key: "~", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ඍ", key: "R", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ඟ", key: "Õ", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ඤ", key: "[", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ඤ", key: "Ø", note: "owner-confirmed alternate in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ඣ", key: "®", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ඣ", key: "CO", note: "owner-confirmed alternate in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ක්ෂ", key: "laI", note: "owner-confirmed spelling in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ක්‍ෂ", key: "laI", note: "owner decision 2026-10-22: normalize ZWJ spelling to the plain ක්ෂ drawing" }),
    Object.freeze({ date: "2026-10-22", character: "ම්", key: "ï", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ව්", key: "õ", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ට්", key: "Ü", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "වි", key: "ú", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "මි", key: "ñ", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "රී", key: "Í", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "ථි", key: "Ó", note: "owner-confirmed in Word 2026-10-22" }),
    Object.freeze({ date: "2026-10-22", character: "දු", key: "ÿ", note: "owner-confirmed in Word 2026-10-22", evidencePath: "Test/evidence/phase3a-word-references/FMAbhaya-prejoined-v6-da-cha.png" }),
    Object.freeze({ date: "2026-10-22", character: "දූ", key: "¥", note: "owner-confirmed in Word 2026-10-22", evidencePath: "Test/evidence/phase3a-word-references/FMAbhaya-prejoined-v6-da-cha.png" }),
    Object.freeze({ date: "2026-10-22", character: "ච්", key: "É", note: "owner-confirmed in Word 2026-10-22", evidencePath: "Test/evidence/phase3a-word-references/FMAbhaya-prejoined-v6-da-cha.png" }),
    Object.freeze({ date: "2026-10-22", character: "චි", key: "Ñ", note: "owner-confirmed in Word 2026-10-22", evidencePath: "Test/evidence/phase3a-word-references/FMAbhaya-prejoined-v6-da-cha.png" }),
    Object.freeze({ date: "2026-10-22", character: "චී", key: "Ö", note: "owner-confirmed in Word 2026-10-22", evidencePath: "Test/evidence/phase3a-word-references/FMAbhaya-prejoined-v6-da-cha.png" }),
    Object.freeze({ date: "2026-10-22", character: "ඳු", key: "ª", note: "owner-confirmed in Word 2026-10-22", evidencePath: "Test/evidence/phase3a-word-references/FMAbhaya-prejoined-v6-nda-backslash.png" }),
    Object.freeze({ date: "2026-10-22", character: "ඳූ", key: "÷", note: "owner-confirmed in Word 2026-10-22", evidencePath: "Test/evidence/phase3a-word-references/FMAbhaya-prejoined-v6-nda-backslash.png" }),
    Object.freeze({ date: "2026-10-22", character: "ඳා", key: "\\", note: "owner-confirmed fm2uni alias in Word 2026-10-22; uni2fm remains |d", evidencePath: "Test/evidence/phase3a-word-references/FMAbhaya-prejoined-v6-nda-backslash.png" }),
    Object.freeze({ date: "2026-10-23", character: "ච්, ඹ්", key: "É, ò", note: "owner-confirmed halant forms in Word 2026-10-22/23; source fmabhaya-v7-keys.ts" }),
    Object.freeze({ date: "2026-10-23", character: "consonant + sign table", key: "approvedConsonantSigns", note: "all entries owner-confirmed in Word 2026-10-22/23; source fmabhaya-v7-keys.ts" }),
    Object.freeze({ date: "2026-10-23", character: "ඟු, ඟූ", key: "Õ=, Õ+", note: "owner-confirmed in Word 2026-10-23" }),
    Object.freeze({ date: "2026-10-23", character: "ඕ, ඖ", key: "´, T!", note: "owner-confirmed independent vowels in Word 2026-10-22/23; source fmabhaya-v7-keys.ts" }),
    Object.freeze({ date: "2026-10-23", character: "ඞ, ඦ", key: "X, `P", note: "owner-confirmed in Word 2026-10-23" }),
    Object.freeze({ date: "2026-10-23", character: "ඎ, ඏ, ඐ", key: "RD, Ì, Ï", note: "owner-confirmed in Word 2026-10-23" }),
    Object.freeze({ date: "2026-10-23", character: "ඞ්, ඩ්", key: "Ù, â", note: "owner-confirmed pre-joined halants in Word 2026-10-23" }),
  ]),
});

// Reviewed source: Test/fm_font_test.html. Do not add a key without review.
export const CONS = Object.freeze({
  "ක": "l", "ඛ": "L", "ග": ".", "ඝ": ">", "ඞ": "X", "ඟ": "Õ", "ච": "p", "ඡ": "P", "ජ": "c", "ඣ": "®", "ඤ": "[", "ඦ": "`P",
  "ට": "g", "ඨ": "G", "ඩ": "v", "ඪ": "V", "ණ": "K", "ඬ": "~", "ත": ";", "ථ": ":", "ද": "o",
  "ධ": "O", "න": "k", "ඳ": "|", "ප": "m", "ඵ": "M", "බ": "n", "භ": "N", "ම": "u",
  "ඹ": "U", "ය": "h", "ර": "r", "ල": ",", "ව": "j", "ශ": "Y", "ෂ": "I", "ස": "i",
  "හ": "y", "ළ": "<", "ෆ": "*", "ඥ": "{",
} satisfies Record<string, string>);

export const IND = Object.freeze({
  "අ": "w", "ආ": "wd", "ඇ": "we", "ඈ": "wE", "ඉ": "b", "ඊ": "B", "උ": "W", "ඍ": "R", "ඎ": "RD", "ඏ": "Ì", "ඐ": "Ï", "එ": "t",
  "ඒ": "ta", "ඓ": "ft", "ඔ": "T", "ඕ": "´", "ඖ": "T!",
} satisfies Record<string, string>);

export const SIGN = Object.freeze({
  "ා": "d", "ැ": "e", "ෑ": "E", "ි": "s", "ී": "S", "ු": "q", "ූ": "Q", "ෘ": "D",
  "ෟ": "!", "්": "a",
} satisfies Record<string, string>);

export const PRE = Object.freeze({
  "ෙ": ["f", ""],
  "ේ": ["f", "a"],
  "ො": ["f", "d"],
  "ෝ": ["f", "da"],
  "ෛ": ["ff", ""],
  "ෞ": ["f", "!"],
} satisfies Record<string, readonly [string, string]>);

export const pendingKeys = Object.freeze(
  {} satisfies Record<string, { status: "unresolved" }>,
);

export const ZWJ = "\u200d";
export const ZWNJ = "\u200c";
export const HAL = "\u0dca";
export const RA = "\u0dbb";
export const YA = "\u0dba";

// Owner-approved in Microsoft Word with FMAbhaya on 2026-10-22. This is the
// single source for both uni2fm emission and fm2uni decoding of these glyphs.
export const approvedPrejoined = Object.freeze({
  "ම්": "ï",
  "ව්": "õ",
  "ට්": "Ü",
  "වි": "ú",
  "මි": "ñ",
  "රී": "Í",
  "ථි": "Ó",
  // Owner-confirmed in Word 2026-10-22 (screenshots of each glyph).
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
} satisfies Record<string, string>);

// Owner-confirmed consonant-specific sign glyphs from fmabhaya-v7-keys.ts.
// These are checked before generic SIGN/PRE overlays in both directions.
export const approvedConsonantSigns = Object.freeze({
  "කු": "l=", "කූ": "l+", "ඛි": "Å", "ඛී": "Ç", "ගු": ".=", "ගූ": ".+", "ඟු": "Õ=", "ඟූ": "Õ+",
  "චි": "Ñ", "චී": "Ö", "ජී": "Ô", "ඣි": "¯", "ඣී": "°", "ඤු": "û", "ඤූ": "ü",
  "ටි": "á", "ටී": "à", "ඨි": "À", "ඨී": "Á", "ඩි": "ä", "ඩී": "ã", "ඪි": "Î", "ඪී": "Ð",
  "ණි": "‚", "ණී": "Œ", "ඬි": "ç", "ඬී": "é", "තු": ";=", "තූ": ";+", "ථි": "Ó", "ථී": "Ò",
  "දි": "È", "දී": "§", "දු": "ÿ", "දූ": "¥", "ධි": "ê", "ධී": "ë", "ඳි": "¢", "ඳී": "£",
  "ඳු": "ª", "ඳූ": "÷", "ඵි": "Ý", "ඵී": "Ú", "බි": "ì", "බී": "î", "භු": "N=", "භූ": "N+",
  "මි": "ñ", "මී": "ó", "ඹි": "ô", "ඹී": "ö", "රැ": "/", "රෑ": "?", "රි": "ß", "රී": "Í",
  "රු": "re", "රූ": "rE", "ලු": "¨", "ලූ": "Æ", "වි": "ú", "වී": "ù", "ශු": "Y=", "ශූ": "Y+",
  "ළු": "¿", "ළූ": "¿E",
} satisfies Record<string, string>);

// Retain the established decoder exports while deriving them from the approved
// table so the key-to-Unicode mapping cannot drift between two data sources.
export const PROTOTYPE_DECODE_ALIASES = Object.freeze(
  Object.fromEntries(
    Object.entries(approvedPrejoined).map(([unicode, key]) => [key, unicode]),
  ),
) as Readonly<Record<string, string>>;

export const PROTOTYPE_DECODE_BASES = Object.freeze(
  Object.fromEntries(
    Object.entries(approvedPrejoined)
      .filter(([unicode]) => unicode.endsWith(HAL))
      .map(([unicode, key]) => [key, unicode.slice(0, -HAL.length)]),
  ),
) as Readonly<Record<string, string>>;
