import { describe, expect, it } from "vitest";
import { ruleSummary, versionTime } from "./ScenePanel";

describe("versionTime", () => {
  const now = new Date(2026, 11, 22, 15, 0);
  it("shows the time for a version made today, whatever its suffix", () => {
    const stamp = new Date(2026, 11, 22, 12, 41).getTime();
    expect(versionTime(`v${stamp}`, now)).toBe("12:41");
    expect(versionTime(`v${stamp}-0`, now)).toBe("12:41");
    expect(versionTime(`v${stamp}-e`, now)).toBe("12:41");
  });
  it("adds the day for an older one", () => {
    expect(versionTime(`v${new Date(2026, 11, 20, 9, 5).getTime()}`, now)).toBe("20 Dec, 09:05");
  });
  it("is null for ids without a time", () => {
    expect(versionTime("v1", now)).toBeNull();
    expect(versionTime("custom", now)).toBeNull();
  });
});

describe("ruleSummary", () => {
  it("names what an instruction changes, in order", () => {
    expect(ruleSummary({ from: "left", size: 1.4, color: "#ffffff" })).toBe("From the left · Bigger · Colour");
    expect(ruleSummary({ depth: "behind", effects: ["sparkles"] })).toBe("Behind the person · Sparkles");
  });
  it("keeps it short when there is a lot", () => {
    expect(ruleSummary({ from: "zoom", size: 0.5, color: "#000000", font: "Inter", boxColor: "#111111", rotation: 8 }))
      .toBe("Zoom · Smaller · Colour · Font +2");
  });
  it("leaves out what changes nothing", () => {
    expect(ruleSummary({})).toBe("No changes yet");
    expect(ruleSummary({ boxColor: "none", loop: "none", size: 1 })).toBe("No changes yet");
  });
  it("counts steps and says how it leaves", () => {
    expect(ruleSummary({ keys: [{ id: "a", at: 0 }, { id: "b", at: 1 }], exit: "fade" })).toBe("2 steps · Fade out");
    expect(ruleSummary({ exit: "none" })).toBe("Leaves at once");
  });
});
