import { describe, expect, it, vi } from "vitest";

import { paintSafeZone } from "./canvasRenderer";

describe("paintSafeZone", () => {
  it("draws the planned safe-zone boundaries at exact output pixels", () => {
    const context = {
      save: vi.fn(),
      restore: vi.fn(),
      setLineDash: vi.fn(),
      strokeRect: vi.fn(),
      fillRect: vi.fn(),
      fillText: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    paintSafeZone(context, 1_000, 2_000);

    expect(context.strokeRect).toHaveBeenCalledWith(40, 160, 820, 1_400);
    expect(context.fillRect).toHaveBeenNthCalledWith(1, 860, 160, 140, 1_400);
    expect(context.fillRect).toHaveBeenNthCalledWith(2, 0, 1_560, 1_000, 440);
    expect(context.save).toHaveBeenCalledOnce();
    expect(context.restore).toHaveBeenCalledOnce();
  });
});
