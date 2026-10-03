import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

function getAllComponentFiles(dir: string): string[] {
  let results: string[] = [];
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) {
      results = results.concat(getAllComponentFiles(filePath));
    } else if (file.endsWith(".tsx") || file.endsWith(".ts")) {
      results.push(filePath);
    }
  }
  return results;
}

describe("Static Token Check", () => {
  it("rejects hardcoded hex colors in UI components", () => {
    const componentsDir = path.resolve(__dirname, "../../components");
    const files = getAllComponentFiles(componentsDir);
    const violations: { file: string; match: string }[] = [];

    // Hex regex matching #RGB, #RRGGBB, #RRGGBBAA
    const hexRegex = /#([A-Fa-f0-9]{3}|[A-Fa-f0-9]{6}|[A-Fa-f0-9]{8})\b/g;

    for (const file of files) {
      const content = fs.readFileSync(file, "utf-8");
      const matches = content.match(hexRegex);
      if (matches) {
        matches.forEach((m) => {
          violations.push({ file: path.relative(process.cwd(), file), match: m });
        });
      }
    }

    expect(
      violations,
      `Found hardcoded hex colors in UI components: ${JSON.stringify(violations)}`
    ).toEqual([]);
  });
});
