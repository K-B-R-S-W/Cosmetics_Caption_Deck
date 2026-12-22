import { describe, expect, it } from "vitest";
import { DEFAULT_DESIGN, captionsReady, needsPersonCutout, resolveDesign, restoreVersion, snapshotOf, withCheckpoint, type DesignSettings } from "./design";
import { applyPlanRules, findWords, staleRules, validatePlan, type PromptCue } from "./designPrompt";
import { resolveRuleStyle, resolveRules, SCENE_LIMITS, type Rule } from "./scene";
import { activePieces, pieceDepth, splitScene } from "../renderer/sceneSplit";
import { entryAt, lookPaints, mergePaints } from "../renderer/designRenderer";

const cues: PromptCue[] = [
  { id: "a", text: "අද serums වලට 50% off, එකක්", startMs: 0, endMs: 3000 },
  { id: "b", text: "Our brand is good for skin.", startMs: 11_000, endMs: 14_000 },
];
const captions = cues.map((cue) => ({ cueId: cue.id, t: cue.text, s: cue.startMs / 1000, e: cue.endMs / 1000 }));
const offer: Rule = { id: "o", target: { kind: "words", cueId: "a", from: 3, to: 4, text: "50% off," }, style: { depth: "behind-to-front", from: "top", size: 2.5 } };
const behindAll: Rule = { id: "all", target: { kind: "all" }, style: { depth: "behind", y: 0.18 } };

describe("captionsReady", () => {
  it("needs at least one caption with text and time", () => {
    expect(captionsReady([])).toBe(false);
    expect(captionsReady([{ text: "  ", startMs: 0, endMs: 100 }, { text: "x", startMs: 100, endMs: 100 }])).toBe(false);
    expect(captionsReady(cues)).toBe(true);
  });
});

describe("rule checking", () => {
  it("keeps valid fields and clamps numbers", () => {
    expect(resolveRuleStyle({ depth: "behind", from: "<x>", size: 99, x: -1, color: "#FF00aa", outlineColor: "red", boxColor: "none", font: "a b" }))
      .toEqual({ depth: "behind", size: 4, x: 0.05, color: "#ff00aa", boxColor: "none" });
  });
  it("drops damaged rules and repeated ids", () => {
    expect(resolveRules([offer, offer, { id: "z", target: { kind: "words", cueId: "a", from: 2, to: 1, text: "" } }, null])).toEqual([offer]);
    expect(resolveRules(Array.from({ length: 90 }, (_, i) => ({ ...behindAll, id: `r${i}` })))).toHaveLength(SCENE_LIMITS.maxRules);
  });
});

describe("findWords", () => {
  it("finds words whatever the punctuation and capitals, and Sinhala words", () => {
    expect(findWords(cues[0].text, "50% OFF")).toEqual({ from: 3, to: 4, text: "50% off," });
    expect(findWords(cues[1].text, "good for skin")).toEqual({ from: 3, to: 5, text: "good for skin." });
    expect(findWords(cues[0].text, "වලට")).toMatchObject({ from: 2 });
    expect(findWords(cues[0].text, "50")).toBeNull();
    expect(findWords(cues[0].text, "free delivery")).toBeNull();
  });
});

describe("validatePlan", () => {
  const raw = { changes: [
    { op: "set", scope: "all", depth: "behind", y: 0.18 },
    { op: "set", scope: "words", caption: 1, words: "50% off", depth: "behind-to-front", from: "top" },
    { op: "set", scope: "words", caption: 2, words: "nothing here" },
    { op: "set", scope: "words", caption: 9, words: "x" },
  ], look: "neon", layout: "<script>", cannotDo: "No fire yet." };
  it("turns the answer into rules on real captions and reports what it could not do", () => {
    const plan = validatePlan(raw, cues, [])!;
    expect(plan.set.map((change) => change.target)).toEqual([{ kind: "all" }, { ...offer.target, atMs: 0 }]);
    expect(plan.settings).toEqual({ look: "neon" });
    expect(plan.cannotDo).toContain("No fire yet.");
    expect(plan.cannotDo).toContain("nothing here");
  });
  it("accepts words that run into the next caption", () => {
    const split: PromptCue[] = [{ id: "x", text: "මේ තමයි Glutathione", startMs: 0, endMs: 1000 }, { id: "y", text: "Collagen එක.", startMs: 1000, endMs: 2000 }];
    const plan = validatePlan({ changes: [{ op: "set", scope: "words", caption: 1, words: "Glutathione Collagen", from: "top" }] }, split, [])!;
    expect(plan.set[0].target).toEqual({ kind: "words", cueId: "x", from: 2, to: 3, text: "Glutathione Collagen", atMs: 0 });
    const { pieces } = splitScene(applyPlanRules([], plan), split.map((cue) => ({ cueId: cue.id, t: cue.text, s: cue.startMs / 1000, e: cue.endMs / 1000 })));
    expect(pieces[0].caption.t).toBe("Glutathione Collagen");
  });
  it("refuses an answer with nothing usable", () => {
    expect(validatePlan(null, cues, [])).toBeNull();
    expect(validatePlan({ changes: [{ op: "remove", id: "unknown" }] }, cues, [])).toBeNull();
  });
  it("a follow-up changes only what it names", () => {
    const current = [behindAll, offer];
    const plan = validatePlan({ changes: [
      { op: "set", id: "o", color: "#ff0000" },
      { op: "set", scope: "words", caption: 2, words: "good for skin", y: 0.5 },
    ] }, cues, current)!;
    const after = applyPlanRules(current, plan);
    expect(after[0]).toEqual(behindAll);
    expect(after[1]).toEqual({ ...offer, style: { ...offer.style, color: "#ff0000" } });
    expect(after[2]).toMatchObject({ target: { cueId: "b" }, style: { y: 0.5 } });
    expect(applyPlanRules(after, validatePlan({ changes: [{ op: "remove", id: "o" }] }, cues, after)!)).toHaveLength(2);
  });
  it("naming the same words again updates that rule instead of adding one", () => {
    const plan = validatePlan({ changes: [{ op: "set", scope: "words", caption: 1, words: "50% off", size: 3 }] }, cues, [offer])!;
    expect(applyPlanRules([offer], plan)).toEqual([{ ...offer, target: { ...offer.target, atMs: 0 }, style: { ...offer.style, size: 3 } }]);
  });
});

describe("versions", () => {
  const prompt = (design: DesignSettings, rules: Rule[], label: string, stamp: number) =>
    withCheckpoint(design, { ...snapshotOf(design), rules }, label, stamp);
  it("keeps the start, each prompt and hand edits, and survives saving", () => {
    let design = prompt(DEFAULT_DESIGN, [behindAll], "behind", 1);
    expect(design.versions.map((v) => v.label)).toEqual(["Before prompts", "behind"]);
    design = prompt({ ...design, rules: [{ ...behindAll, style: { y: 0.3 } }] }, [behindAll, offer], "offer", 2);
    expect(design.versions.map((v) => v.label)).toEqual(["Before prompts", "behind", "Your edits", "offer"]);
    expect(resolveDesign(JSON.parse(JSON.stringify(design))).versions).toEqual(design.versions);
  });
  it("going back keeps hand edits as their own version", () => {
    const first = prompt(DEFAULT_DESIGN, [behindAll], "behind", 1);
    const edited = { ...first, rules: [offer] };
    const back = restoreVersion(edited, edited.versions[0], 2);
    expect(back.rules).toEqual([]);
    expect(back.versions.at(-1)).toMatchObject({ label: "Your edits", state: { rules: [offer] } });
    expect(restoreVersion(back, back.versions[1], 3).versions).toHaveLength(back.versions.length);
  });
  it("is limited, keeping the starting point", () => {
    let design: DesignSettings = DEFAULT_DESIGN;
    for (let i = 0; i < 30; i += 1) design = prompt(design, [{ ...behindAll, style: { y: 0.1 + i / 100 } }], `p${i}`, i);
    expect(design.versions).toHaveLength(SCENE_LIMITS.maxVersions);
    expect(design.versions[0].label).toBe("Before prompts");
    expect(design.versions.at(-1)!.label).toBe("p29");
  });
});

describe("splitScene", () => {
  it("lifts the named words out and leaves the rest as normal captions", () => {
    const { base, pieces } = splitScene([offer], captions);
    expect(base.map((c) => c.t)).toEqual(["අද serums වලට එකක්", cues[1].text]);
    expect(pieces).toHaveLength(1);
    expect(pieces[0].caption.t).toBe("50% off,");
    // The fourth of six words in a three second caption.
    expect(pieces[0].start).toBeCloseTo(1.5);
    expect(activePieces(pieces, 1.4)).toHaveLength(0);
    expect(activePieces(pieces, 1.6)).toHaveLength(1);
  });
  it("uses the spoken time of the word when there is one", () => {
    const words = cues[0].text.split(" ").map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.3 }));
    expect(splitScene([offer], [{ ...captions[0], words }]).pieces[0].start).toBeCloseTo(1.2);
  });
  it("draws every caption by the rule for all, and word rules inherit from it", () => {
    const { base, pieces } = splitScene([behindAll, offer], captions);
    expect(base).toEqual([]);
    expect(pieces.map((p) => p.style.depth)).toEqual(["behind-to-front", "behind", "behind"]);
  });
  it("follows its words when captions are split and rebuilt", () => {
    const placed: Rule = { ...offer, target: { ...(offer.target as Extract<Rule["target"], { kind: "words" }>), atMs: 0 } };
    const split = [
      { cueId: "n1", t: "අද serums වලට", s: 0, e: 1.5 },
      { cueId: "n2", t: "50% off, එකක්", s: 1.5, e: 3 },
    ];
    const { pieces, base } = splitScene([placed], split);
    expect(pieces[0].caption).toMatchObject({ cueId: "n2", t: "50% off," });
    expect(base.map((c) => c.t)).toEqual(["අද serums වලට", "එකක්"]);
    // The same words much later in the video are a different moment.
    expect(splitScene([placed], [{ cueId: "z", t: "50% off, again", s: 40, e: 42 }]).pieces).toEqual([]);
  });
  it("gathers words that were split into two captions", () => {
    const placed: Rule = { ...offer, target: { ...(offer.target as Extract<Rule["target"], { kind: "words" }>), atMs: 0 } };
    const { pieces, base } = splitScene([placed], [
      { cueId: "n1", t: "serums වලට 50%", s: 0, e: 1.5 },
      { cueId: "n2", t: "off, එකක්", s: 1.5, e: 3 },
    ]);
    expect(pieces).toHaveLength(1);
    expect(pieces[0].caption).toMatchObject({ t: "50% off,", e: 3 });
    expect(pieces[0].start).toBeCloseTo(1);
    expect(base.map((c) => c.t)).toEqual(["serums වලට", "එකක්"]);
  });
  it("never puts lifted words on top of the captions they left", () => {
    const { pieces } = splitScene([behindAll, offer], captions);
    expect(pieces[0].style.y).not.toBe(pieces[1].style.y);
  });
  it("follows words that were only retyped a little", () => {
    const retyped = [{ ...captions[0], t: "අද serums වලට 40% off, එකක්" }];
    expect(splitScene([offer], retyped).pieces[0].caption.t).toBe("40% off,");
  });
  it("ignores a rule whose caption was rewritten, and reports it", () => {
    const edited = [{ ...captions[0], t: "අද serums වලට free delivery එකක්" }];
    expect(splitScene([offer], edited).pieces).toEqual([]);
    expect(staleRules([offer], [{ ...cues[0], text: edited[0].t }])).toEqual([offer]);
  });
  it("comes forward after the drop, and shows its final place when paused", () => {
    const [piece] = splitScene([offer], captions).pieces;
    expect(pieceDepth(piece, piece.start + 0.1, false)).toBe("behind");
    expect(pieceDepth(piece, piece.start + 1, false)).toBe("front");
    expect(pieceDepth(piece, piece.start, true)).toBe("front");
  });
});

describe("drawing values", () => {
  const off = { top: 500, bottom: 500, left: 300, right: 300 };
  it("enters from outside the frame and ends in place", () => {
    expect(entryAt({ from: "top" }, 0, off).dy).toBe(-500);
    expect(entryAt({ from: "left" }, 0, off).dx).toBe(-300);
    expect(entryAt({ from: "top" }, 5, off).dy).toBe(0);
    expect(entryAt({ from: "top" }, 0, off, true).dy).toBe(0);
  });
  it("changing one colour keeps the rest of the look", () => {
    const style = { fillColor: "#ffffff", outlineColor: "#000000", outlineWidthEm: 0.1 };
    const red = mergePaints(lookPaints("gold-3d", style), { color: "#ff0000" });
    expect(red).toMatchObject({ color: "#ff0000", color2: undefined, depthColor: "#7a3f10" });
    expect(mergePaints(lookPaints("neon", style), { glowColor: "none" }).glowColor).toBeUndefined();
  });
  it("the person model is loaded only when something goes behind", () => {
    expect(needsPersonCutout({ ...DEFAULT_DESIGN, rules: [{ ...behindAll, style: { color: "#ffffff" } }] })).toBe(false);
    expect(needsPersonCutout({ ...DEFAULT_DESIGN, rules: [offer] })).toBe(true);
  });
});
