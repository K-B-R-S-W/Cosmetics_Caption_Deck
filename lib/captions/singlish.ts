/**
 * Singlish typing: Sinhala written with English letters ("mama gedara yanawa") becomes Sinhala
 * script when the word is finished. Longest match wins, and capital letters give the harder
 * sounds (T D N L S). Words it gets wrong can be fixed by typing the Sinhala directly or by
 * switching Singlish off for that stretch.
 */

const HAL = "\u0DCA";
const ZWJ = "\u200D";

const CONSONANTS: Readonly<Record<string, string>> = {
  k: "ක", kh: "ඛ", g: "ග", gh: "ඝ", ng: "ඟ", nG: "ඞ",
  c: "ච", ch: "ච", chh: "ඡ", j: "ජ", jh: "ඣ",
  t: "ට", T: "ට", Th: "ථ", d: "ද", D: "ඩ", dh: "ධ", Dh: "ඪ",
  th: "ත", N: "ණ", n: "න", nd: "ඳ", ND: "ඬ",
  p: "ප", ph: "ඵ", b: "බ", bh: "භ", m: "ම", mb: "ඹ",
  y: "ය", r: "ර", l: "ල", L: "ළ", v: "ව", w: "ව",
  sh: "ශ", S: "ෂ", s: "ස", h: "හ", f: "ෆ", M: "ං", H: "ඃ",
};

// Independent vowels and the sign each one takes after a consonant (a has no sign).
const VOWELS: Readonly<Record<string, readonly [string, string]>> = {
  aae: ["ඈ", "ෑ"], aa: ["ආ", "ා"], A: ["ආ", "ා"], ae: ["ඇ", "ැ"], au: ["ඖ", "ෞ"], ai: ["ඓ", "ෛ"],
  a: ["අ", ""], ii: ["ඊ", "ී"], ee: ["ඒ", "ේ"], i: ["ඉ", "ි"], uu: ["ඌ", "ූ"], oo: ["ඕ", "ෝ"],
  u: ["උ", "ු"], e: ["එ", "ෙ"], o: ["ඔ", "ො"],
};

// Common words that the sound rules alone would spell differently from how people write them.
const WORDS: Readonly<Record<string, string>> = {
  ayubowan: "ආයුබෝවන්",
  sthuthiyi: "ස්තූතියි",
  istuti: "ස්තූතියි",
  sthuthi: "ස්තූතියි",
};

const CONSONANT_KEYS = Object.keys(CONSONANTS).sort((a, b) => b.length - a.length);
const VOWEL_KEYS = Object.keys(VOWELS).sort((a, b) => b.length - a.length);

type Token =
  | { kind: "consonant"; key: string }
  | { kind: "vowel"; key: string }
  | { kind: "other"; text: string };

function tokenize(word: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < word.length) {
    const rest = word.slice(index);
    const consonant = CONSONANT_KEYS.find((key) => rest.startsWith(key));
    // "a" must win over nothing, but "ae" and "aa" are vowels even though "a" alone is one too.
    const vowel = VOWEL_KEYS.find((key) => rest.startsWith(key));
    if (consonant && (!vowel || consonant.length > vowel.length)) {
      tokens.push({ kind: "consonant", key: consonant });
      index += consonant.length;
    } else if (vowel) {
      tokens.push({ kind: "vowel", key: vowel });
      index += vowel.length;
    } else {
      tokens.push({ kind: "other", text: rest[0] });
      index += 1;
    }
  }
  return tokens;
}

export function singlishToSinhala(word: string): string {
  const known = WORDS[word.toLowerCase()];
  if (known) return known;
  const tokens = tokenize(word);
  let out = "";
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (token.kind === "other") {
      out += token.text;
    } else if (token.kind === "vowel") {
      out += VOWELS[token.key][0];
    } else {
      const letter = CONSONANTS[token.key];
      // ං and ඃ are signs that stand on their own.
      if (token.key === "M" || token.key === "H") { out += letter; continue; }
      const next = tokens[i + 1];
      const after = tokens[i + 2];
      if (next?.kind === "vowel") {
        out += letter + VOWELS[next.key][1];
        i += 1;
      } else if (
        next?.kind === "consonant" && (next.key === "r" || next.key === "y") && after?.kind === "vowel"
      ) {
        // kr + vowel and ky + vowel make the joined forms: ක්‍ර, ක්‍ය.
        out += letter + HAL + ZWJ + CONSONANTS[next.key] + VOWELS[after.key][1];
        i += 2;
      } else {
        out += letter + HAL;
      }
    }
  }
  return out;
}

const DELIMITER = /[\s.,!?;:)\]"'\-]/u;

/**
 * Called after each edit of a caption. When the edit was a single typed word-ender, the English
 * letters before it become Sinhala. Anything else (paste, delete, mid-word edit) is left alone.
 */
export function applySinglishTyping(
  previous: string,
  next: string,
  caret: number,
): { text: string; caret: number } | null {
  if (next.length !== previous.length + 1 || caret < 1 || caret > next.length) return null;
  if (!DELIMITER.test(next[caret - 1])) return null;
  const before = next.slice(0, caret - 1);
  const match = /[A-Za-z]+$/u.exec(before);
  if (!match) return null;
  const converted = singlishToSinhala(match[0]);
  const text = before.slice(0, match.index) + converted + next.slice(caret - 1);
  return { text, caret: match.index + converted.length + 1 };
}

/** The last word, when the caption is left without a closing space. */
export function convertTrailingSinglish(text: string): string {
  const match = /[A-Za-z]+$/u.exec(text);
  return match ? text.slice(0, match.index) + singlishToSinhala(match[0]) : text;
}
