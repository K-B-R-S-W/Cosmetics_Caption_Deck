import { describe, expect, it } from "vitest";
import { addedCards, edgesOf, findCards, followCard, glanceOf, sidesOf, type CardBox } from "./pictureCards";

const W = 360; const H = 640;
type Paint = readonly [box: CardBox, value: number];
const card: CardBox = { left: 50, top: 140, right: 146, bottom: 236 };
const shelf: CardBox = { left: 245, top: 170, right: 300, bottom: 244 };
const picture = (base: number, ...paints: Paint[]) => {
  const out = new Uint8ClampedArray(W * H * 4).fill(base);
  for (const [box, value] of paints) for (let y = box.top; y <= box.bottom; y += 1) for (let x = box.left; x <= box.right; x += 1) out.fill(value, (y * W + x) * 4, (y * W + x) * 4 + 3);
  return out;
};
const glance = (base: number, ...paints: Paint[]) => { const pixels = picture(base, ...paints); return glanceOf(pixels, edgesOf(pixels, W, H)); };
const near = (box: CardBox, to: CardBox) => (Object.keys(to) as (keyof CardBox)[]).every((side) => Math.abs(box[side] - to[side]) <= 2);

describe("picture cards", () => {
  it("finds upright rectangles, the outer one where they nest", () => {
    const inner = { left: 60, top: 150, right: 136, bottom: 226 };
    const found = findCards(edgesOf(picture(90, [card, 230], [inner, 120], [shelf, 30]), W, H));
    expect(found).toHaveLength(2);
    expect(found.some((box) => near(box, card))).toBe(true);
    expect(findCards(edgesOf(picture(90), W, H))).toEqual([]);
  });
  it("does not take three sides for a card", () => {
    const open = picture(90, [card, 230], [{ left: 50, top: 200, right: 146, bottom: 420 }, 90]);
    for (let y = 200; y < 420; y += 1) for (const x of [50, 146]) open.fill(230, (y * W + x) * 4, (y * W + x) * 4 + 3);
    for (const box of findCards(edgesOf(open, W, H))) expect(near(box, card)).toBe(false);
  });
  it("tells a card from a box that is always on the shelf", () => {
    const now = glance(90, [card, 230], [shelf, 30]);
    const without = glance(90, [shelf, 30]);
    const found = addedCards(now, [without, without, now, without]);
    expect(found).toHaveLength(1);
    expect(near(found[0], card)).toBe(true);
  });
  it("does not take a shelf box for a card because the picture was blurred before", () => {
    // Blurred: the same colours, without an edge.
    const blurred = picture(90);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) {
      const out = Math.max(shelf.left - x, x - shelf.right, shelf.top - y, y - shelf.bottom, -20);
      blurred.fill(90 - 60 * Math.max(0, Math.min(1, (8 - out) / 20)), (y * W + x) * 4, (y * W + x) * 4 + 3);
    }
    const before = glanceOf(blurred, edgesOf(blurred, W, H));
    expect(sidesOf(before.edges, shelf)).toBeLessThan(0.5);
    expect(addedCards(glance(90, [card, 230], [shelf, 30]), [before, before, before, before]).every((box) => near(box, card))).toBe(true);
  });
  it("does not judge by another shot", () => {
    const other = glance(200);
    expect(addedCards(glance(90, [shelf, 30]), [other, other, other, other])).toEqual([]);
    expect(addedCards(glance(90, [shelf, 30]), [null, null])).toEqual([]);
  });
  it("follows a card that is still settling into place", () => {
    const early = { left: 42, top: 133, right: 142, bottom: 233 };
    const at = followCard(edgesOf(picture(90, [early, 230]), W, H), card);
    expect(at && near(at, early)).toBe(true);
    expect(followCard(edgesOf(picture(90, [{ left: 100, top: 300, right: 196, bottom: 396 }, 230]), W, H), card)).toBeNull();
  });
  it("notices when the card has gone", () => {
    expect(sidesOf(edgesOf(picture(90, [card, 230]), W, H), card)).toBeGreaterThan(0.9);
    expect(sidesOf(edgesOf(picture(90), W, H), card)).toBe(0);
  });
});
