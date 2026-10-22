export type GoldenSentenceRun = Readonly<{
  family: "FMAbhaya" | "Inter";
  drawingText: string;
}>;

export type LegacyGoldenSentence = Readonly<{
  id: number;
  unicode: string;
  expectedRuns: readonly GoldenSentenceRun[];
}>;

const fm = (drawingText: string): GoldenSentenceRun => ({
  family: "FMAbhaya",
  drawingText,
});

const inter = (drawingText: string): GoldenSentenceRun => ({
  family: "Inter",
  drawingText,
});

/**
 * Owner-approved Unicode sentences and FMAbhaya drawing runs confirmed in
 * Microsoft Word on 2026-10-21. Mapping version 6 applies fourteen approved
 * pre-joined keys. Sentences 2, 4, 6, 8 and 10 require a new Word re-check
 * because their drawing text changed under the 2026-10-22 approvals.
 */
export const LEGACY_GOLDEN_SENTENCES: readonly LegacyGoldenSentence[] = [
  {
    id: 1,
    unicode: "අද අපි ඔබට අලුත් ක්‍රීම් එකක් පෙන්වන්නම්",
    expectedRuns: [fm("wo wms Tng w,q;a l%Sï tlla fmkajkakï")],
  },
  {
    id: 2,
    unicode: "මේක ස්ත්‍රී සම්බන්ධ ප්‍රශ්නයක් නෙමෙයි",
    expectedRuns: [fm("fïl ia;%S iïnkaO m%Yakhla fkfuhs")],
  },
  {
    id: 3,
    unicode: "ඊයේ රාත්‍රියේ මම කතා කළා",
    expectedRuns: [fm("Bfha rd;%sfha uu l;d l<d")],
  },
  {
    id: 4,
    unicode: "ඕනෑම කෙනෙකුට මේක පාවිච්චි කරන්න පුළුවන්",
    expectedRuns: [fm("TskEu flfklqg fïl mdúÉÑ lrkak mq<qjka")],
  },
  {
    id: 5,
    unicode: "ව්‍යායාම කරලා කෘතිම සුවඳක් නැති ක්‍රමයක් බලන්න",
    expectedRuns: [fm("jHdhdu lr,d lD;su iqj|la ke;s l%uhla n,kak")],
  },
  {
    id: 6,
    unicode: "ශ්‍රී ලංකාවේ ධර්ම සුන්දර දේවල් ගැන කියමු",
    expectedRuns: [fm("Y%S ,xldfõ O¾u iqkaor foaj,a .ek lshuq")],
  },
  {
    id: 7,
    unicode: "දෛනික ජීවිතේදී ඝන සහ ඛණ්ඩ ඥාන ලැබෙනවා",
    expectedRuns: [fm("ffoksl cSúf;aoS >k iy LKav {dk ,efnkjd")],
  },
  {
    id: 8,
    unicode: "මේ සීරම් එක දවසට දෙපාරක් ගාන්න, ඊට පස්සේ සෝදන්න",
    expectedRuns: [
      fm("fï iSrï tl ojig fomdrla .dkak"),
      inter(", "),
      fm("Bg miafia fidaokak"),
    ],
  },
  {
    id: 9,
    unicode: "Vitamin C 20% ක් තියෙනවා, ඒ නිසා skin එකට හොඳයි!",
    expectedRuns: [
      inter("Vitamin C 20% "),
      fm("la ;sfhkjd"),
      inter(", "),
      fm("ta ksid "),
      inter("skin "),
      fm("tlg fyd|hs"),
      inter("!"),
    ],
  },
  {
    id: 10,
    unicode: "මේ product එක 2026 අවුරුද්දේ ඕන වෙයි, ඔයාට වැදගත්!",
    expectedRuns: [
      fm("fï "),
      inter("product "),
      fm("tl "),
      inter("2026 "),
      fm("wjqrqoafoa Tsk fjhs"),
      inter(", "),
      fm("Thdg jeo.;a"),
      inter("!"),
    ],
  },
] as const;
