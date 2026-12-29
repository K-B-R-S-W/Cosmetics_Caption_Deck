/**
 * Finds picture cards laid over a video: upright rectangles with four clear, straight edges. The
 * person models miss them or take them for part of the presenter. A box on a shelf looks the same,
 * so a card only counts when its edges are not there at other times.
 */
export type CardBox = Readonly<{ left: number; top: number; right: number; bottom: number }>;

/** Difference between neighbours (0 to 255, any one colour) that makes an edge. */
const EDGE = 28;
/** Edges may sit this far off, in pixels of a 360-wide frame: cards have soft corners and may drift. */
const SLACK = 2;

type Edges = Readonly<{ width: number; height: number; upright: Uint8Array; level: Uint8Array }>;

/** Where the picture changes sharply from left to right (`upright`) and from top to bottom (`level`). */
export function edgesOf(pixels: ArrayLike<number>, width: number, height: number): Edges {
  const upright = new Uint8Array(width * height);
  const level = new Uint8Array(width * height);
  const differs = (a: number, b: number) => Math.abs(pixels[a] - pixels[b]) > EDGE || Math.abs(pixels[a + 1] - pixels[b + 1]) > EDGE || Math.abs(pixels[a + 2] - pixels[b + 2]) > EDGE;
  for (let y = 1; y < height - 1; y += 1) for (let x = 1; x < width - 1; x += 1) {
    const i = y * width + x;
    if (differs((i - 1) * 4, (i + 1) * 4)) upright[i] = 1;
    if (differs((i - width) * 4, (i + width) * 4)) level[i] = 1;
  }
  return { width, height, upright, level };
}

/** The line near this one that lies most on an edge, the nearest of equals, and the share of it that does. */
function bestLine({ width, height, upright, level }: Edges, isUpright: boolean, at: number, from: number, to: number, slack: number): Readonly<{ at: number; share: number }> {
  const map = isUpright ? upright : level;
  const limit = isUpright ? width : height;
  let best = 0;
  let where = at;
  for (let line = Math.max(0, at - slack); line <= Math.min(limit - 1, at + slack); line += 1) {
    let on = 0;
    for (let i = from; i <= to; i += 1) on += isUpright ? map[i * width + line] : map[line * width + i];
    if (on > best || (on === best && Math.abs(line - at) < Math.abs(where - at))) { best = on; where = line; }
  }
  return { at: where, share: best / (to - from + 1) };
}

function linesOf(edges: Edges, box: CardBox, slack: number) {
  const inX = Math.round((box.right - box.left) * 0.1);
  const inY = Math.round((box.bottom - box.top) * 0.1);
  return {
    left: bestLine(edges, true, box.left, box.top + inY, box.bottom - inY, slack), right: bestLine(edges, true, box.right, box.top + inY, box.bottom - inY, slack),
    top: bestLine(edges, false, box.top, box.left + inX, box.right - inX, slack), bottom: bestLine(edges, false, box.bottom, box.left + inX, box.right - inX, slack),
  };
}

/** The weakest of a box's four sides, 0 to 1. Corners are left out: they are often round. */
export function sidesOf(edges: Edges, box: CardBox, slack = SLACK): number {
  return Math.min(...Object.values(linesOf(edges, box, slack)).map((line) => line.share));
}

/** Where a card is on this frame: it may still be settling into place. Null when it is not there. */
export function followCard(edges: Edges, box: CardBox): CardBox | null {
  const lines = linesOf(edges, box, Math.round(edges.width * 0.04));
  if (Object.values(lines).some((line) => line.share < 0.6)) return null;
  return { left: lines.left.at, right: lines.right.at, top: lines.top.at, bottom: lines.bottom.at };
}

/** Every upright rectangle of a card's size, the outermost where they nest. */
export function findCards(edges: Edges): CardBox[] {
  const { width, height, upright } = edges;
  const shortest = Math.round(width * 0.09);
  const longest = Math.round(width * 0.8);
  // Straight runs down each column.
  const runs: { x: number; top: number; bottom: number }[] = [];
  for (let x = 2; x < width - 2; x += 1) {
    let start = -1;
    let last = -10;
    for (let y = 0; y <= height; y += 1) {
      if (y < height && upright[y * width + x]) { if (start < 0) start = y; last = y; }
      else if (start >= 0 && (y - last > 3 || y === height)) {
        if (last - start >= shortest) runs.push({ x, top: start, bottom: last });
        start = -1;
      }
    }
  }
  const found: { box: CardBox; size: number }[] = [];
  for (const left of runs) for (const right of runs) {
    const w = right.x - left.x;
    if (w < shortest || w > longest || Math.abs(left.top - right.top) > 8 || Math.abs(left.bottom - right.bottom) > 8) continue;
    const box = { left: left.x, right: right.x, top: Math.min(left.top, right.top), bottom: Math.max(left.bottom, right.bottom) };
    const h = box.bottom - box.top;
    if (h > w * 2.5 || w > h * 2.5 || sidesOf(edges, box, 5) < 0.8) continue;
    if (sidesOf(edges, box) < 0.9) continue;
    found.push({ box, size: w * h });
  }
  found.sort((a, b) => b.size - a.size);
  const cards: CardBox[] = [];
  for (const { box } of found) {
    const apart = cards.every((card) => box.left >= card.right || box.right <= card.left || box.top >= card.bottom || box.bottom <= card.top);
    if (apart) cards.push(box);
  }
  return cards;
}

/** One moment, kept small, to compare others with. */
export type Glance = Readonly<{ edges: Edges; colors: Float32Array }>;
const BLOCK = 10;

export function glanceOf(pixels: ArrayLike<number>, edges: Edges): Glance {
  const { width, height } = edges;
  const across = Math.floor(width / BLOCK);
  const down = Math.floor(height / BLOCK);
  const colors = new Float32Array(across * down * 3);
  for (let y = 0; y < down * BLOCK; y += 1) for (let x = 0; x < across * BLOCK; x += 1) {
    const to = (Math.floor(y / BLOCK) * across + Math.floor(x / BLOCK)) * 3;
    for (let c = 0; c < 3; c += 1) colors[to + c] += pixels[(y * width + x) * 4 + c] / (BLOCK * BLOCK);
  }
  return { edges, colors };
}

const recoloured = (a: Glance, b: Glance, i: number) => Math.hypot(a.colors[i] - b.colors[i], a.colors[i + 1] - b.colors[i + 1], a.colors[i + 2] - b.colors[i + 2]) > 45;

/** Share of a card's place that has other colours at another moment. A box on the shelf keeps its own, even when blurred. */
function changedIn(box: CardBox, a: Glance, b: Glance): number {
  const across = Math.floor(a.edges.width / BLOCK);
  let blocks = 0;
  let changed = 0;
  for (let y = Math.ceil(box.top / BLOCK); y < Math.floor(box.bottom / BLOCK); y += 1) for (let x = Math.ceil(box.left / BLOCK); x < Math.floor(box.right / BLOCK); x += 1) {
    blocks += 1;
    if (recoloured(a, b, (y * across + x) * 3)) changed += 1;
  }
  return blocks ? changed / blocks : 0;
}

/** The same shot, though someone moved in it or it was blurred: most of the picture has the same colours. */
export function sameShot(a: Glance, b: Glance): boolean {
  if (a.colors.length !== b.colors.length) return false;
  let changed = 0;
  for (let i = 0; i < a.colors.length; i += 3) if (recoloured(a, b, i)) changed += 1;
  return changed < a.colors.length / 3 / 2;
}

/** The cards at one moment that are not there at others of the same shot. */
export function addedCards(now: Glance, others: readonly (Glance | null)[]): CardBox[] {
  const shot = others.filter((other): other is Glance => other !== null && sameShot(now, other));
  return findCards(now.edges).filter((card) => {
    const without = shot.filter((other) => sidesOf(other.edges, card) < 0.5 && changedIn(card, now, other) > 0.4).length;
    return without >= 2 && without > shot.length / 2;
  });
}
