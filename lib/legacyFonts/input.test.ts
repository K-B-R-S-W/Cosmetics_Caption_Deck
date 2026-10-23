// @vitest-environment jsdom

import { describe, expect, it } from "vitest";

import {
  appendLegacyComposition,
  backspaceLegacyComposition,
  createLegacyPasteProposal,
  firstRecognizedClipboardFamily,
  insertCommittedLegacyText,
  renderLegacyPasteProposal,
  togglePasteToken,
  updateLegacyComposition,
} from "./input";
import {
  captionEditorReducer,
  createCaptionEditorState,
} from "@/lib/captions/commands";
import {
  createProjectDocument,
  recalculateApproximateWords,
} from "@/lib/captions/document";
import { serializeCaptionCuesToUnicodeSrt } from "@/lib/captions/srt";

describe("legacy FM input", () => {
  it("reconverts the whole transient buffer so the converter can use longest matches", () => {
    const first = appendLegacyComposition(updateLegacyComposition(""), "r");
    const second = appendLegacyComposition(first, "e");
    expect(first.buffer).toBe("r");
    expect(second.buffer).toBe("re");
    expect(second.unicodePreview).toBe("රු");
  });

  it("backspaces only the uncommitted buffer and commits Unicode at the caret", () => {
    const composition = backspaceLegacyComposition(updateLegacyComposition("wmsx"));
    const result = insertCommittedLegacyText("before after", 7, 7, composition, " ");
    expect(composition.buffer).toBe("wms");
    expect(result).toEqual({ ok: true, text: "before අපි after", caret: 11 });
  });

  it("keeps unknown sequences visible and blocks their commit", () => {
    const composition = updateLegacyComposition("@");
    expect(composition.unicodePreview).toBe("@");
    expect(composition.warnings).not.toHaveLength(0);
    expect(insertCommittedLegacyText("", 0, 0, composition)).toMatchObject({ ok: false });
  });

  it("matches the first exact normalized catalog alias in a family list", () => {
    expect(firstRecognizedClipboardFamily("Arial, 'FM Abhaya', serif")).toBe("fm abhaya");
    expect(firstRecognizedClipboardFamily("FMAbhayaExtra, Arial")).toBeNull();
  });

  it("converts only clipboard HTML runs carrying a recognized alias", () => {
    const proposal = createLegacyPasteProposal(
      "wms the 20%",
      '<span style="font-family: Arial, FMAbhaya">wms</span> <span style="font-family: Inter">the 20%</span>',
    );
    expect(renderLegacyPasteProposal(proposal).unicodeText).toBe("අපි the 20%");
    expect(proposal.originalPlainText).toBe("wms the 20%");
  });

  it("makes every plain-ASCII guess reversible, including Pkao", () => {
    const proposal = createLegacyPasteProposal("Pkao wms 20%", "");
    const pkao = proposal.tokens.find((token) => token.text === "Pkao")!;
    expect(pkao.classification).toBe("english");
    const toggled = togglePasteToken(proposal, pkao.id);
    expect(toggled.tokens.find((token) => token.id === pkao.id)?.classification).toBe("fm");
    expect(toggled.originalPlainText).toBe(proposal.originalPlainText);
  });

  it("keeps mixed English, digits and punctuation literal unless explicitly classified FM", () => {
    const proposal = createLegacyPasteProposal("wms skin 2026!", "");
    const rendered = renderLegacyPasteProposal(proposal);
    expect(rendered.unicodeText).toContain("අපි");
    expect(rendered.unicodeText).toContain("2026!");
  });

  it("stores only the committed Unicode text in the document, history, and SRT", () => {
    const converted = updateLegacyComposition("wms");
    const committed = insertCommittedLegacyText("", 0, 0, converted);
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    const cue = recalculateApproximateWords({
      id: "cue-1",
      startMs: 0,
      endMs: 1_000,
      text: "",
      words: [],
    });
    const state = captionEditorReducer(
      createCaptionEditorState(createProjectDocument({ cues: [cue] })),
      { type: "updateCueText", cueId: cue.id, text: committed.text, at: 1 },
    );
    const serializedState = JSON.stringify({ present: state.present, history: state.past });
    expect(state.present.cues[0].text).toBe("අපි");
    expect(serializedState).not.toContain('"wms"');
    expect(serializeCaptionCuesToUnicodeSrt(state.present.cues)).toContain("අපි");
    expect(serializeCaptionCuesToUnicodeSrt(state.present.cues)).not.toContain("wms");
  });
});
