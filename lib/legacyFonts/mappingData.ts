export const LEGACY_MAPPING_VERSION = 4 as const;

// Version history:
// - v2 resolved the two previously pending FMAbhaya independent vowels.
// - v3 corrected owner-confirmed consonant and independent-vowel keys.
// - v4 normalizes the ZWJ spelling of ක්‍ෂ to the confirmed plain ක්ෂ drawing.
// Owner-confirmed in Microsoft Word using these references and decisions:
// Test/evidence/phase3a-word-references/FMAbhaya-B-and-Ts.png
export const LEGACY_MAPPING_REVIEW = Object.freeze({
  status: "owner-confirmed in Word",
  date: "2026-10-22",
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
  ]),
});

// Reviewed source: Test/fm_font_test.html. Do not add a key without review.
export const CONS = Object.freeze({
  "ක": "l", "ඛ": "L", "ග": ".", "ඝ": ">", "ඟ": "Õ", "ච": "p", "ඡ": "P", "ජ": "c", "ඣ": "®", "ඤ": "[",
  "ට": "g", "ඨ": "G", "ඩ": "v", "ඪ": "V", "ණ": "K", "ඬ": "~", "ත": ";", "ථ": ":", "ද": "o",
  "ධ": "O", "න": "k", "ඳ": "|", "ප": "m", "ඵ": "M", "බ": "n", "භ": "N", "ම": "u",
  "ඹ": "U", "ය": "h", "ර": "r", "ල": ",", "ව": "j", "ශ": "Y", "ෂ": "I", "ස": "i",
  "හ": "y", "ළ": "<", "ෆ": "*", "ඥ": "{",
} satisfies Record<string, string>);

export const IND = Object.freeze({
  "අ": "w", "ආ": "wd", "ඇ": "we", "ඈ": "wE", "ඉ": "b", "ඊ": "B", "උ": "W", "ඍ": "R", "එ": "t",
  "ඒ": "ta", "ඓ": "ft", "ඔ": "T", "ඕ": "Ts",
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

export const pendingKeys = Object.freeze({
  "ඞ": { status: "unresolved" },
  "ඦ": { status: "unresolved" },
  "ඎ": { status: "unresolved" },
  "ඏ": { status: "unresolved" },
  "ඐ": { status: "unresolved" },
  "ඖ": { status: "unresolved" },
} satisfies Record<string, { status: "unresolved" }>);

// Approved exceptions remain empty until a Word/Unicode-reference comparison.
// Candidates under review only: ï=ම්, õ=ව්, ú=වි, ñ=මි, Í=රී, Ó=ථි, Ü=ට්.
export const approvedPrejoined = Object.freeze({} satisfies Record<string, string>);

export const ZWJ = "\u200d";
export const ZWNJ = "\u200c";
export const HAL = "\u0dca";
export const RA = "\u0dbb";
export const YA = "\u0dba";

// Prototype decode aliases are retained only for fm2uni characterization. They
// are not approved renderer exceptions and uni2fm never emits them.
export const PROTOTYPE_DECODE_ALIASES = Object.freeze({
  ï: "ම්", õ: "ව්", Ü: "ට්", ú: "වි", ñ: "මි", Í: "රී", Ó: "ථි",
} satisfies Record<string, string>);

export const PROTOTYPE_DECODE_BASES = Object.freeze({
  ï: "ම", õ: "ව", Ü: "ට",
} satisfies Record<string, string>);
