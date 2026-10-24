// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ensureFontsLoaded,
  ensureRenderingFontsLoaded,
  loadCaptionFont,
  resetFontLoadCacheForTests,
} from "./fontLoader";
import { LEGACY_FONT_INVENTORY } from "./fontInventory";

const add = vi.fn();
let shouldFail = false;

class FakeFontFace {
  status: FontFaceLoadStatus = "unloaded";
  weight: string;
  constructor(
    public family: string,
    public source: string,
    descriptors?: FontFaceDescriptors,
  ) {
    this.weight = descriptors?.weight ?? "normal";
  }
  async load() {
    if (shouldFail) throw new Error("fixture failure");
    this.status = "loaded";
    return this;
  }
}

describe("bundled FontFace loading", () => {
  beforeEach(() => {
    shouldFail = false;
    add.mockClear();
    resetFontLoadCacheForTests();
    vi.stubGlobal("FontFace", FakeFontFace);
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { add, ready: Promise.resolve() },
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("loads from bundled asset URLs and caches by inventory id plus hash", async () => {
    const first = loadCaptionFont("inter");
    const second = loadCaptionFont("inter");
    expect(second).toBe(first);
    await expect(first).resolves.toMatchObject({ id: "inter", status: "loaded" });
    expect(add).toHaveBeenCalledOnce();
    expect((add.mock.calls[0][0] as FakeFontFace).source)
      .toBe('url("/fonts/Inter-Variable.ttf")');
  });

  it("waits for both verified fonts", async () => {
    await expect(ensureFontsLoaded()).resolves.toHaveLength(2);
    expect(add).toHaveBeenCalledTimes(2);
  });

  it("loads FMAbhaya only when legacy rendering is selected", async () => {
    await expect(ensureRenderingFontsLoaded("unicode")).resolves.toHaveLength(2);
    expect(add).toHaveBeenCalledTimes(2);
    const faces = await ensureRenderingFontsLoaded("fm-abhaya");
    expect(faces).toHaveLength(3);
    expect(add).toHaveBeenCalledTimes(3);
    const legacyFace = add.mock.calls.map(([face]) => face as FakeFontFace)
      .find((face) => face.family === "FMAbhaya");
    expect(legacyFace?.source).toBe('url("/fonts/FM-Abhaya.ttf")');
    expect(legacyFace?.weight).toBe("400");
  });

  it("loads only the selected on-demand English and Sinhala families", async () => {
    const faces = await ensureRenderingFontsLoaded("unicode", {
      englishFontFamily: "montserrat",
      sinhalaFontFamily: "gemunu-libre",
    });
    expect(faces.map((face) => face.id)).toEqual(["montserrat", "gemunu-libre"]);
    expect(add).toHaveBeenCalledTimes(2);
    expect(add.mock.calls.map(([face]) => (face as FakeFontFace).source)).toEqual([
      'url("/fonts/english/montserrat/montserrat-variable.woff2")',
      'url("/fonts/sinhala/gemunu-libre/gemunu-libre-variable.woff2")',
    ]);
  });

  it("loads only the selected legacy binary plus the two fallback families", async () => {
    const selected = LEGACY_FONT_INVENTORY.find((font) => font.category === "legacy-4u")!;
    const faces = await ensureRenderingFontsLoaded("fm-abhaya", {
      englishFontFamily: "inter",
      sinhalaFontFamily: selected.id,
    });
    expect(faces.map((face) => face.id)).toEqual([
      "inter",
      "noto-sans-sinhala",
      selected.id,
    ]);
    expect(add.mock.calls.map(([face]) => (face as FakeFontFace).source)).toEqual([
      'url("/fonts/Inter-Variable.ttf")',
      'url("/fonts/NotoSansSinhala-Variable.ttf")',
      `url("${selected.assetPath}")`,
    ]);
  });

  it("surfaces a load failure and permits a later retry", async () => {
    shouldFail = true;
    await expect(loadCaptionFont("noto-sans-sinhala")).rejects.toThrow(
      "fixture failure",
    );
    shouldFail = false;
    await expect(loadCaptionFont("noto-sans-sinhala")).resolves.toMatchObject({
      status: "loaded",
    });
  });
});
