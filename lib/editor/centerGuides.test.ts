import { describe, expect, it } from "vitest";

import {
  CENTER_GUIDE_TOLERANCE,
  centeredGuideAxes,
} from "./centerGuides";

describe("centeredGuideAxes", () => {
  const frame = { width: 1_000, height: 2_000 };

  it("uses a named 0.5 percent frame tolerance", () => {
    expect(CENTER_GUIDE_TOLERANCE).toBe(0.005);
  });

  it("accepts placed centres inside and exactly on the tolerance", () => {
    expect(centeredGuideAxes({ centerX: 504.9, centerY: 1_009.9 }, frame))
      .toEqual({ horizontal: true, vertical: true });
    expect(centeredGuideAxes({ centerX: 505, centerY: 1_010 }, frame))
      .toEqual({ horizontal: true, vertical: true });
  });

  it("rejects placed centres just outside the tolerance", () => {
    expect(centeredGuideAxes({ centerX: 505.01, centerY: 1_010.01 }, frame))
      .toEqual({ horizontal: false, vertical: false });
  });

  it("uses the clamped placed centre rather than a raw edge pointer", () => {
    expect(centeredGuideAxes({ centerX: 120, centerY: 240 }, frame))
      .toEqual({ horizontal: false, vertical: false });
    expect(centeredGuideAxes({ centerX: 500, centerY: 1_000 }, frame))
      .toEqual({ horizontal: true, vertical: true });
  });

  it("rejects invalid frame dimensions", () => {
    expect(centeredGuideAxes({ centerX: 0, centerY: 0 }, { width: 0, height: 0 }))
      .toEqual({ horizontal: false, vertical: false });
  });
});
