"use client";

import { useEffect, useMemo, useState } from "react";

import {
  ENGLISH_FONT_INVENTORY,
  SINHALA_FONT_INVENTORY,
  type FontInventoryEntry,
} from "@/lib/fonts/fontInventory";
import { loadCaptionFont } from "@/lib/fonts/fontLoader";

export const SINHALA_SHAPING_SAMPLES = [
  "ක්‍රියාත්මකව",
  "පාර්ලිමේන්තුව",
  "ප්‍රශ්නයක්",
  "ශ්‍රී ලංකා",
  "ඵලදායී",
  "ඥානය",
  "කෞතුකාගාරය",
  "අවුරුද්දේ",
] as const;

export const SINHALA_VISIBLE_INK_SIGNS = [
  "ි", "ී", "ු", "ූ", "ෘ", "ැ", "ෑ", "ේ", "ො", "ෝ", "ෞ", "්", "ං",
] as const;
export const SINHALA_VISIBLE_INK_CONSONANTS = [
  ..."කඛගඝඞඟචඡජඣඤඥටඨඩඪණඬතථදධනඳපඵබභමඹයරලවශෂසහළෆ",
] as const;
const OWNER_CONFIRMED_VISIBLE_INK_DEFECTS: Readonly<Record<string, readonly string[]>> = {
  "af-sigiri": ["යී"],
  afsandarenu: ["යී", "ඞ්", "ඞේ"],
};

type ReviewResult = Readonly<{
  id: string;
  loaded: boolean;
  missingInkCombinations: readonly string[];
}>;

function pixelsFor(context: CanvasRenderingContext2D, text: string): Uint8ClampedArray {
  context.clearRect(0, 0, 420, 100);
  context.fillText(text, 20, 70);
  return context.getImageData(0, 0, 420, 100).data;
}

function visibleInkCombinations(font: FontInventoryEntry): string[] {
  const canvas = document.createElement("canvas");
  canvas.width = 420;
  canvas.height = 100;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return SINHALA_VISIBLE_INK_CONSONANTS.flatMap((consonant) =>
    SINHALA_VISIBLE_INK_SIGNS.map((sign) => `${consonant}${sign}`));
  context.fillStyle = "black";
  context.font = `400 58px "${font.family}"`;
  const detected = SINHALA_VISIBLE_INK_CONSONANTS.flatMap((consonant) => {
    const base = pixelsFor(context, consonant);
    return SINHALA_VISIBLE_INK_SIGNS
      .filter((sign) => pixelsFor(context, `${consonant}${sign}`)
        .every((value, index) => value === base[index]))
      .map((sign) => `${consonant}${sign}`);
  });
  return [...new Set([
    ...detected,
    ...(OWNER_CONFIRMED_VISIBLE_INK_DEFECTS[font.id] ?? []),
  ])];
}

function largestFamily(fonts: readonly FontInventoryEntry[]): FontInventoryEntry {
  return [...fonts].sort((left, right) =>
    right.faces.reduce((sum, face) => sum + face.sizeBytes, 0) -
    left.faces.reduce((sum, face) => sum + face.sizeBytes, 0))[0];
}

export function FontReviewGallery() {
  const fonts = useMemo(() => SINHALA_FONT_INVENTORY, []);
  const [results, setResults] = useState<readonly ReviewResult[]>([]);
  const [coldLoadMs, setColdLoadMs] = useState<number | null>(null);
  const [status, setStatus] = useState<"loading" | "loaded" | "error">("loading");

  useEffect(() => {
    let active = true;
    const allStage2dFonts = [...ENGLISH_FONT_INVENTORY, ...fonts];
    const largest = largestFamily(allStage2dFonts);
    const started = performance.now();
    void loadCaptionFont(largest.id)
      .then(() => {
        if (active) setColdLoadMs(performance.now() - started);
        return Promise.all(allStage2dFonts.map((font) => loadCaptionFont(font.id)));
      })
      .then(async () => {
        await document.fonts.ready;
        if (!active) return;
        setResults(fonts.map((font) => ({
          id: font.id,
          loaded: document.fonts.check(`400 48px "${font.family}"`, SINHALA_SHAPING_SAMPLES.join(" ")),
          missingInkCombinations: visibleInkCombinations(font),
        })));
        setStatus("loaded");
      })
      .catch(() => {
        if (active) setStatus("error");
      });
    return () => { active = false; };
  }, [fonts]);

  return <main
    className="cd-font-review-page"
    data-font-status={status}
    data-english-fonts-checked={status === "loaded" ? ENGLISH_FONT_INVENTORY.length : "pending"}
    data-largest-cold-load-ms={coldLoadMs === null ? "pending" : coldLoadMs.toFixed(1)}
  >
    <header className="cd-template-review-header">
      <h1>CaptionDeck Unicode Sinhala font contact sheet</h1>
      <p>Browser shaping and visible-ink review. Cmap coverage is automated; final visual approval remains an owner action.</p>
    </header>
    {status === "error" && <p role="alert">One or more bundled review fonts could not load.</p>}
    <div className="cd-font-review-list">
      {fonts.map((font) => {
        const result = results.find((item) => item.id === font.id);
        return <section className="cd-font-review-row" key={font.id} data-font-id={font.id}>
          <div className="cd-font-review-meta">
            <strong>{font.name}</strong>
            <span>{font.weights.join(" / ")}</span>
            {font.decorative && <span>Decorative: swashes may overflow the line box.</span>}
            {font.knownIssue && <span>{font.knownIssue}</span>}
            <span>{result?.loaded ? "LOAD PASS" : status === "loaded" ? "LOAD FAIL" : "Checking…"}</span>
            <span>{result && result.missingInkCombinations.length === 0
              ? "VISIBLE-INK PASS"
              : result ? `VISIBLE-INK REVIEW: ${result.missingInkCombinations.join(" ")}` : "Checking signs…"}</span>
          </div>
          <FontReviewSamples font={font} />
        </section>;
      })}
    </div>
  </main>;
}

function FontReviewSamples({ font }: Readonly<{ font: FontInventoryEntry }>) {
  return <div
    className="cd-font-review-samples"
    ref={(element) => {
      if (element) element.style.fontFamily = `"${font.family}"`;
    }}
  >
    <p>{SINHALA_SHAPING_SAMPLES.join(" · ")}</p>
    <p>{SINHALA_VISIBLE_INK_SIGNS.map((sign) => `ක${sign}`).join("  ")}</p>
    <p>Hello Skincare 123 · අද skincare products බලමු</p>
  </div>;
}
