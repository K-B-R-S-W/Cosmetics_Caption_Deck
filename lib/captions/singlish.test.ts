import { describe, expect, it } from "vitest";
import { applySinglishTyping, convertTrailingSinglish, singlishToSinhala as s } from "./singlish";

describe("singlish to Sinhala", () => {
  it.each([
    ["ayubowan", "ආයුබෝවන්"],
    ["mama", "මම"],
    ["oyaa", "ඔයා"],
    ["kohomada", "කොහොමද"],
    ["karanna", "කරන්න"],
    ["gedara", "ගෙදර"],
    ["thaththa", "තත්ත"],
    ["sthuthi", "ස්තූතියි"],
    ["kriya", "ක්‍රිය"],
    ["dhanya", "ධන්‍ය"],
    ["ganga", "ගඟ"],
    ["lassana", "ලස්සන"],
    ["suba", "සුබ"],
  ])("%s -> %s", (input, expected) => expect(s(input)).toBe(expected));

  it("uses capitals for the retroflex sounds", () => {
    expect(s("Dh")).toBe("ඪ්");
    expect(s("ta")).toBe("ට");
    expect(s("Na")).toBe("ණ");
    expect(s("La")).toBe("ළ");
    expect(s("Sa")).toBe("ෂ");
  });
  it("keeps a lone vowel as the full letter and a final consonant closed", () => {
    expect(s("e")).toBe("එ");
    expect(s("ela")).toBe("එල");
    expect(s("n")).toBe("න්");
  });
  it("is case-insensitive for whole-word exceptions", () => {
    expect(s("Ayubowan")).toBe("ආයුබෝවන්");
  });
  it("leaves digits and other characters", () => {
    expect(s("2")).toBe("2");
  });
});

describe("typing", () => {
  it("converts the finished word on space and moves the caret after it", () => {
    const r = applySinglishTyping("ayubowan", "ayubowan ", 9)!;
    expect(r.text).toBe("ආයුබෝවන් ");
    expect(r.caret).toBe(r.text.length);
  });
  it("converts a word in the middle without touching the rest", () => {
    const r = applySinglishTyping("mama yanawa", "mama  yanawa", 5)!;
    expect(r.text).toBe("මම  yanawa");
  });
  it("ignores paste, deletes, and letters that do not end a word", () => {
    expect(applySinglishTyping("a", "ab", 2)).toBeNull();
    expect(applySinglishTyping("mama ", "mama", 4)).toBeNull();
    expect(applySinglishTyping("", "mama yanawa", 11)).toBeNull();
  });
  it("leaves text that is already Sinhala", () => {
    expect(applySinglishTyping("මම", "මම ", 3)).toBeNull();
  });
  it("converts a last word with no closing space", () => {
    expect(convertTrailingSinglish("mama ayubowan")).toBe("mama ආයුබෝවන්");
    expect(convertTrailingSinglish("මම")).toBe("මම");
  });
});
