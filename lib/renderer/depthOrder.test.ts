// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { withStep, titleKey, type Step } from "../captions/depth";
import { resolveDesign } from "../captions/design";
import { clearCaptionLayoutCacheForTests, paintFrame, type PaintFrameOptions, type RenderCaption, type RenderStyle } from "./canvasRenderer";

const style: RenderStyle = { lay: "over", fs: 0.06, fc: "white", sc: "black", sw: 0.1, bold: true, bar: 0.2, pill: false, fontFamily: "inter", fontSize: 0.06 };
const captions: RenderCaption[] = [{ cueId: "a", s: 0, e: 4, t: "h" }, { cueId: "b", s: 4, e: 8, t: "l" }];
const source = { name: "video" } as unknown as CanvasImageSource;
const mask = (name: string) => ({ mask: { name } as unknown as CanvasImageSource, coverage: 0.4, headTop: 0.3 });

/** Paints a frame and says in which order the video, the words and the cut-outs went on. */
function order(design: ReturnType<typeof resolveDesign>, options: PaintFrameOptions = {}, list = captions, time = 1) {
  const log: string[] = [];
  const layers = new Map<unknown, string>();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(function (this: HTMLCanvasElement) {
    return { clearRect: vi.fn(), drawImage: (image: { name?: string }) => { if (image.name) layers.set(this, image.name); } } as never;
  } as never);
  const ctx = new Proxy({ canvas: { width: 720, height: 1280 } } as Record<string, unknown>, {
    get: (target, key: string) => key in target ? target[key]
      : key === "measureText" ? (text: string) => ({ width: text.length * 20 })
      : key === "drawImage" ? (image: { name?: string }) => log.push(image.name ?? layers.get(image) ?? "canvas")
      : key === "fillText" ? (text: string) => { if (log.at(-1) !== `text:${text}`) log.push(`text:${text}`); }
      : key.startsWith("create") ? () => ({ addColorStop: () => undefined }) : () => undefined,
    set: (target, key: string, value) => { target[key] = value; return true; },
  }) as unknown as CanvasRenderingContext2D;
  const result = paintFrame(ctx, source, 720, 1280, time, list, style, 720, 1280, { design, person: () => mask("everyone"), presenter: () => mask("presenter"), ...options });
  return { log, result };
}
const at = (step: Step) => withStep(resolveDesign({}), ["a"], step);

beforeEach(() => { clearCaptionLayoutCacheForTests(); vi.restoreAllMocks(); });

describe("the order things are drawn in", () => {
  it("in front: over everyone, and no model runs", () => {
    const person = vi.fn(() => mask("everyone"));
    expect(order(at("front"), { person }).log).toEqual(["video", "text:h"]);
    expect(person).not.toHaveBeenCalled();
  });
  it("behind the presenter: over the added picture, under the presenter", () => {
    expect(order(at("middle")).log).toEqual(["video", "everyone", "text:h", "presenter"]);
  });
  it("behind everyone: under both, without running the presenter model", () => {
    const presenter = vi.fn(() => mask("presenter"));
    expect(order(at("behind"), { presenter }).log).toEqual(["video", "text:h", "everyone"]);
    expect(presenter).not.toHaveBeenCalled();
  });
  it("behind everyone and their clothes, but only on that step", () => {
    const covered = { ...at("behind"), covers: { a: [{ x: 0.1, y: 0.3 }] } };
    expect(order(covered, { cover: () => mask("clothes") }).log).toEqual(["video", "text:h", "everyone", "clothes"]);
    // A product that was pointed at, with nobody in the picture.
    expect(order(covered, { cover: () => mask("jar"), person: () => ({ ...mask("everyone"), coverage: 0 }) }).log).toEqual(["video", "text:h", "jar"]);
    const cover = vi.fn(() => mask("clothes"));
    expect(order(withStep(covered, ["a"], "middle"), { cover }).log).toEqual(["video", "everyone", "text:h", "presenter"]);
    expect(cover).not.toHaveBeenCalled();
    expect(order(covered, { cover: () => null }).log).toEqual(["video", "text:h", "everyone"]);
  });
  it("on the middle step a picture card is taken out of the presenter, so the caption stays over it", () => {
    const card = { x: 0.2, y: 0.3, box: [0.1, 0.2, 0.3, 0.4] as const };
    const cover = vi.fn(() => mask("card"));
    order({ ...at("middle"), covers: { a: [card, { x: 0.5, y: 0.5 }] } }, { cover });
    expect(cover).toHaveBeenCalledTimes(1);
    expect(cover).toHaveBeenCalledWith(source, expect.anything(), [card]);
  });
  it("goes behind everyone when the presenter cannot be told apart", () => {
    expect(order(at("middle"), { presenter: () => null }).log).toEqual(["video", "text:h", "everyone"]);
  });
  it("is never lost when nobody is there or there is no picture", () => {
    expect(order(at("behind"), { person: () => null }).log).toEqual(["video", "text:h"]);
    expect(order(at("behind"), { backdrop: { kind: "transparent" } }).log).toEqual(["text:h"]);
  });
  it("keeps its place on the frame on every step", () => {
    const place = (step: Step) => order(at(step)).result.captionPlacement;
    expect(place("front")).not.toBeNull();
    expect(place("middle")).toEqual(place("front"));
    expect(place("behind")).toEqual(place("front"));
  });
  it("brings one caption forward while the rest stay behind, and keeps its look", () => {
    const behind = resolveDesign({ rules: [{ id: "all", target: { kind: "all" }, style: { depth: "behind", y: 0.2 } }] });
    const moved = withStep(behind, ["a"], "front");
    expect(order(moved).log).toEqual(["video", "text:h"]);
    expect(order(moved, {}, captions, 5).log).toEqual(["video", "text:l", "everyone"]);
  });
  it("sinks only the chosen caption when two layers overlap", () => {
    const two: RenderCaption[] = [{ ...captions[0], layer: 0 }, { cueId: "c", s: 0, e: 4, t: "v", layer: 1 }];
    expect(order(at("middle"), {}, two).log).toEqual(["video", "everyone", "text:h", "presenter", "text:v"]);
  });
  it("moves a title on its own", () => {
    const titled = resolveDesign({ behind: [{ cueId: "a", text: "B", y: 0.2 }] });
    expect(order(titled).log.filter((item) => item !== "canvas")).toEqual(["video", "text:B", "everyone", "text:h"]);
    expect(order(withStep(titled, [titleKey("a")], "middle")).log).toEqual(["video", "everyone", "text:B", "presenter", "text:h"]);
    expect(order(withStep(titled, [titleKey("a")], "front")).log).toEqual(["video", "everyone", "text:B", "text:h"]);
  });
});
