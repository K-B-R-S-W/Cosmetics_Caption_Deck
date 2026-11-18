import { describe, expect, it } from "vitest";

import {
  DEFAULT_GLOBAL_STYLE,
  createProjectDocument,
  fromTranscriptionResult,
  toRenderCaptions,
  type CaptionGlobalStyle,
} from "@/lib/captions";
import {
  classifyDocument,
  decodeDocument,
  decodeSaveInput,
  persistedProjection,
} from "./projectDocument";

function documentWithScales(scales: Record<string, unknown>) {
  return createProjectDocument({
    globalStyle: {
      ...DEFAULT_GLOBAL_STYLE,
      ...scales,
    } as unknown as CaptionGlobalStyle,
  });
}

function documentWithCueScales(scales: Record<string, unknown>) {
  const cues = fromTranscriptionResult([{ s: 0, e: 2, t: "hello" }]);
  cues[0].styleOverride = scales as Partial<CaptionGlobalStyle>;
  return createProjectDocument({ cues });
}

describe("script size scale document validation", () => {
  it("loads a pre-feature v17 document with no new keys and keeps scales at 1", () => {
    const legacy = JSON.parse(JSON.stringify(createProjectDocument())) as unknown;
    expect(JSON.stringify(legacy)).not.toContain("sinhalaSizeScale");
    expect(JSON.stringify(legacy)).not.toContain("latinSizeScale");
    const decoded = decodeDocument(legacy, 17);
    expect(decoded.globalStyle.sinhalaSizeScale).toBeUndefined();
    expect(decoded.globalStyle.latinSizeScale).toBeUndefined();
    expect(classifyDocument(legacy, 17).kind).toBe("current");
  });

  it("accepts in-range global and per-cue scales", () => {
    const global = documentWithScales({
      sinhalaSizeScale: 0.6,
      latinSizeScale: 1.6,
    });
    expect(decodeDocument(JSON.parse(JSON.stringify(global)), 17).globalStyle)
      .toMatchObject({ sinhalaSizeScale: 0.6, latinSizeScale: 1.6 });

    const cue = documentWithCueScales({
      sinhalaSizeScale: 1.2,
      latinSizeScale: 0.8,
    });
    expect(decodeDocument(JSON.parse(JSON.stringify(cue)), 17).cues[0].styleOverride)
      .toMatchObject({ sinhalaSizeScale: 1.2, latinSizeScale: 0.8 });
  });

  it.each([0.59, 1.61, "1", null, true, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid global scale %#",
    (value) => {
      expect(() => decodeDocument(JSON.parse(JSON.stringify(documentWithScales({
        sinhalaSizeScale: value,
      }))), 17)).toThrow();
      expect(() => decodeDocument(JSON.parse(JSON.stringify(documentWithScales({
        latinSizeScale: value,
      }))), 17)).toThrow();
    },
  );

  it.each([0.59, 1.61, "1", null, true, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid per-cue scale %#",
    (value) => {
      expect(() => decodeDocument(JSON.parse(JSON.stringify(documentWithCueScales({
        sinhalaSizeScale: value,
      }))), 17)).toThrow();
      expect(() => decodeDocument(JSON.parse(JSON.stringify(documentWithCueScales({
        latinSizeScale: value,
      }))), 17)).toThrow();
    },
  );

  it("omits scales that are absent or exactly 1 from the saved document", () => {
    const legacy = createProjectDocument();
    expect(JSON.stringify(persistedProjection(legacy))).not.toContain("SizeScale");

    const explicitDefaults = documentWithScales({
      sinhalaSizeScale: 1,
      latinSizeScale: 1,
    });
    expect(JSON.stringify(persistedProjection(explicitDefaults)))
      .not.toContain("SizeScale");

    const saved = JSON.parse(JSON.stringify(persistedProjection(
      documentWithScales({ sinhalaSizeScale: 1.2, latinSizeScale: 0.8 }),
    )));
    expect(saved.globalStyle.sinhalaSizeScale).toBe(1.2);
    expect(saved.globalStyle.latinSizeScale).toBe(0.8);
  });

  it("omits default per-cue scales but keeps real overrides", () => {
    const defaults = documentWithCueScales({
      sinhalaSizeScale: 1,
      latinSizeScale: 1,
    });
    expect(JSON.stringify(persistedProjection(defaults)))
      .not.toContain("SizeScale");
    expect(persistedProjection(defaults).cues[0].styleOverride).toBeUndefined();

    const overridden = documentWithCueScales({
      sinhalaSizeScale: 1.2,
      latinSizeScale: 0.8,
    });
    const projected = persistedProjection(overridden);
    expect(projected.cues[0].styleOverride).toMatchObject({
      sinhalaSizeScale: 1.2,
      latinSizeScale: 0.8,
    });
  });

  it("strips default scales in the save-input projection", () => {
    const input = {
      expectedRevision: 1,
      document: documentWithScales({ sinhalaSizeScale: 1, latinSizeScale: 1 }),
      documentSchemaVersion: 17,
      title: "Scaled",
      sourceMetadata: {},
    };
    expect(JSON.stringify(decodeSaveInput(input).document))
      .not.toContain("SizeScale");
  });

  it("keeps the resolved style key-free for a pre-feature document", () => {
    const [caption] = toRenderCaptions(createProjectDocument({
      cues: fromTranscriptionResult([{ s: 0, e: 2, t: "hello" }]),
    }));
    expect(caption.style).not.toHaveProperty("sinhalaSizeScale");
    expect(caption.style).not.toHaveProperty("latinSizeScale");
  });
});
