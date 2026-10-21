export const LEGACY_MAPPING_VERSION = 2 as const;

// Version 2 resolves the two previously pending FMAbhaya independent vowels.
// Owner-confirmed in Microsoft Word on 2026-10-21 using this reference:
// Test/evidence/phase3a-word-references/FMAbhaya-B-and-Ts.png
export const LEGACY_MAPPING_REVIEW = Object.freeze({
  status: "owner-confirmed in Word",
  date: "2026-10-21",
  evidencePath: "Test/evidence/phase3a-word-references/FMAbhaya-B-and-Ts.png",
  changes: Object.freeze({ "ඊ": "B", "ඕ": "Ts" }),
});

// Reviewed source: Test/fm_font_test.html. Do not add a key without review.
export const CONS = Object.freeze({
  "ක": "l", "ඛ": "L", "ග": ".", "ඝ": ">", "ච": "p", "ඡ": "P", "ජ": "c", "ඣ": "C",
  "ට": "g", "ඨ": "G", "ඩ": "v", "ඪ": "V", "ණ": "K", "ත": ";", "ථ": ":", "ද": "o",
  "ධ": "O", "න": "k", "ඳ": "J", "ප": "m", "ඵ": "M", "බ": "n", "භ": "N", "ම": "u",
  "ඹ": "U", "ය": "h", "ර": "r", "ල": ",", "ව": "j", "ශ": "Y", "ෂ": "I", "ස": "i",
  "හ": "y", "ළ": "<", "ෆ": "F", "ඥ": "{",
} satisfies Record<string, string>);

export const IND = Object.freeze({
  "අ": "w", "ආ": "wd", "ඇ": "we", "ඈ": "wE", "ඉ": "b", "ඊ": "B", "උ": "W", "එ": "t",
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

export const pendingKeys = Object.freeze({} satisfies Record<string, { status: "unresolved" }>);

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
