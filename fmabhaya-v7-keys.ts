// FMAbhaya mapping v7 additions. Every key below was confirmed by the owner in
// Word on 2026-10-22/23. Source: owner check sheets + screenshots.

// 1) Halant forms (consonant + ්). Existing v6 entries: ම් ව් ට් ථි... keep them.
//    New halant entries:
export const NEW_PREJOINED_HALANT = {
  "ච්": "É",
  "ඹ්": "ò",
} as const;

// 2) Consonant + vowel sign forms that have their own glyph or a consonant-specific
//    sign key. Values may be 1 or 2 characters. Two-character keys such as "l=",
//    "re", "rE", "¿E" MUST be matched as whole keys before the generic
//    base + sign rule when decoding (rE = රූ, but lE = කෑ).
export const NEW_CONSONANT_SIGN = {
  "කු": "l=",
  "කූ": "l+",
  "ඛි": "Å",
  "ඛී": "Ç",
  "ගු": ".=",
  "ගූ": ".+",
  "චි": "Ñ",
  "චී": "Ö",
  "ජී": "Ô",
  "ඣි": "¯",
  "ඣී": "°",
  "ඤු": "û",
  "ඤූ": "ü",
  "ටි": "á",
  "ටී": "à",
  "ඨි": "À",
  "ඨී": "Á",
  "ඩි": "ä",
  "ඩී": "ã",
  "ඪි": "Î",
  "ඪී": "Ð",
  "ණි": "‚",
  "ණී": "Œ",
  "ඬි": "ç",
  "ඬී": "é",
  "තු": ";=",
  "තූ": ";+",
  "ථි": "Ó",
  "ථී": "Ò",
  "දි": "È",
  "දී": "§",
  "දු": "ÿ",
  "දූ": "¥",
  "ධි": "ê",
  "ධී": "ë",
  "ඳි": "¢",
  "ඳී": "£",
  "ඳු": "ª",
  "ඳූ": "÷",
  "ඵි": "Ý",
  "ඵී": "Ú",
  "බි": "ì",
  "බී": "î",
  "භු": "N=",
  "භූ": "N+",
  "මි": "ñ",
  "මී": "ó",
  "ඹි": "ô",
  "ඹී": "ö",
  "රැ": "/",
  "රෑ": "?",
  "රි": "ß",
  "රී": "Í",
  "රු": "re",
  "රූ": "rE",
  "ලු": "¨",
  "ලූ": "Æ",
  "වි": "ú",
  "වී": "ù",
  "ශු": "Y=",
  "ශූ": "Y+",
  "ළු": "¿",
  "ළූ": "¿E",
} as const;

// 3) Independent vowels
export const NEW_INDEPENDENT = { "ඕ": "´", "ඖ": "T!" } as const;

// 4) Decode-only alias: "\\" -> ඳා (encoder keeps "|d")
// 5) Left on the generic overlay for now: all ඟ + sign forms (ඟ itself stays "Õ").
// 6) ඛැ stays "Le" (the "ne" in the check sheet was the බැ row).
