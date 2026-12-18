import { describe, expect, it } from "vitest";
import { planFillerRemoval, stripFillerText, type FillerKind } from "./fillerWords";
import { captionEditorReducer, createCaptionEditorState, createProjectDocument } from "@/lib/captions";
import type { CaptionCue } from "./document";

const ALL: FillerKind[] = ["sounds", "phrases", "sinhala"];
const strip = (text: string, kinds: FillerKind[] = ALL) => stripFillerText(text, kinds).text;

describe("strip filler words", () => {
  it("removes hesitation sounds, including stretched ones, with their commas", () => {
    expect(strip("So, um, this is great")).toBe("So, this is great");
    expect(strip("Ummm I think uh we should go")).toBe("I think we should go");
    expect(strip("It works, hmm, mostly")).toBe("It works, mostly");
    expect(strip("er... well")).toBe("well");
  });
  it("keeps a sentence end and the capital letter", () => {
    expect(strip("Um, so we start.")).toBe("So we start.");
    expect(strip("We finish um.")).toBe("We finish.");
  });
  it("never touches words that merely contain a filler", () => {
    for (const word of ["Summer humming", "umbrella", "her", "mum", "number", "ahead", "hummus", "Erma"]) expect(strip(word)).toBe(word);
    expect(strip("the mm")).toBe("the");
  });
  it("removes phrases only when asked", () => {
    expect(strip("It is, you know, fine", ["phrases"])).toBe("It is, fine");
    expect(strip("It is, you know, fine", ["sounds"])).toBe("It is, you know, fine");
    expect(strip("I mean it works", ["phrases"])).toBe("It works");
  });
  it("removes Sinhala fillers without cutting longer Sinhala words", () => {
    expect(strip("ඉතින් අපි යමු", ["sinhala"])).toBe("අපි යමු");
    expect(strip("අපි, හ්ම්, යමු", ["sinhala"])).toBe("අපි, යමු");
    expect(strip("ඉතිනුත් අපි යමු", ["sinhala"])).toBe("ඉතිනුත් අපි යමු");
  });
  it("does nothing with no kinds selected", () => {
    expect(stripFillerText("um hello", [])).toEqual({ text: "um hello", removed: [] });
  });
  it("keeps line breaks", () => {
    expect(strip("um one\ntwo uh")).toBe("one\ntwo");
  });
});

describe("plan", () => {
  const cue = (id: string, text: string): CaptionCue => ({ id, startMs: 0, endMs: 1000, text, words: [] });
  it("lists only captions that change and flags ones that would be emptied", () => {
    const plan = planFillerRemoval([cue("a", "Fine as is"), cue("b", "Um, so yes"), cue("c", "Umm...")], ALL);
    expect(plan.map((c) => c.cueId)).toEqual(["b", "c"]);
    expect(plan[0]).toMatchObject({ before: "Um, so yes", after: "So yes", removed: ["Um"], emptied: false });
    expect(plan[1].emptied).toBe(true);
  });
});

describe("apply", () => {
  it("edits and deletes in one undo step", () => {
    const cues: CaptionCue[] = [
      { id: "a", startMs: 0, endMs: 1000, text: "Um, so yes", words: [] },
      { id: "b", startMs: 1000, endMs: 2000, text: "Umm", words: [] },
      { id: "c", startMs: 2000, endMs: 3000, text: "Keep", words: [] },
    ];
    const state = createCaptionEditorState(createProjectDocument({ cues }));
    const next = captionEditorReducer(state, { type: "applyTextEdits", edits: [{ cueId: "a", text: "So yes" }], deleteCueIds: ["b"] });
    expect(next.present.cues.map((c) => [c.id, c.text])).toEqual([["a", "So yes"], ["c", "Keep"]]);
    expect(next.past).toHaveLength(1);
    expect(captionEditorReducer(next, { type: "undo" }).present.cues).toHaveLength(3);
  });
  it("refuses unknown captions and leaves the document alone", () => {
    const state = createCaptionEditorState(createProjectDocument({ cues: [] }));
    const next = captionEditorReducer(state, { type: "applyTextEdits", edits: [{ cueId: "zz", text: "x" }], deleteCueIds: [] });
    expect(next.present).toBe(state.present);
  });
});
