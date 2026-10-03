import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

function getAllTsFiles(dir: string): string[] {
  let results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) {
      results = results.concat(getAllTsFiles(filePath));
    } else if (file.endsWith(".tsx") || file.endsWith(".ts")) {
      results.push(filePath);
    }
  }
  return results;
}

describe("Static Token Check", () => {
  it("rejects hardcoded hex and rgba colors in UI components, app, and lib", () => {
    const dirs = ["components", "app", "lib"];
    const files = dirs.flatMap((d) => getAllTsFiles(path.resolve(process.cwd(), d)));

    const hexRegex = /#([A-Fa-f0-9]{3}|[A-Fa-f0-9]{6}|[A-Fa-f0-9]{8})\b/g;
    const rgbaRegex = /rgba?\([^)]+\)/g;

    const violations: { file: string; line: number; match: string; content: string }[] = [];

    for (const file of files) {
      // Exempt test files, design token definitions, theme pre-paint script, and canvas raster rendering
      if (
        file.endsWith(".test.ts") ||
        file.endsWith(".test.tsx") ||
        file.includes("themeScript.ts") ||
        file.includes("canvasRenderer.ts")
      ) {
        continue;
      }

      const lines = fs.readFileSync(file, "utf-8").split("\n");
      lines.forEach((line, index) => {
        // Exclude caption style data defaults (fc/sc) and Next.js layout viewport themeColor metadata
        if (
          line.includes("fc:") ||
          line.includes("sc:") ||
          line.includes("themeColor") ||
          line.includes("prefers-color-scheme")
        ) {
          return;
        }

        const hexMatches = line.match(hexRegex);
        if (hexMatches) {
          hexMatches.forEach((m) => {
            violations.push({
              file: path.relative(process.cwd(), file),
              line: index + 1,
              match: m,
              content: line.trim(),
            });
          });
        }

        const rgbaMatches = line.match(rgbaRegex);
        if (rgbaMatches) {
          rgbaMatches.forEach((m) => {
            violations.push({
              file: path.relative(process.cwd(), file),
              line: index + 1,
              match: m,
              content: line.trim(),
            });
          });
        }
      });
    }

    expect(
      violations,
      `Found hardcoded UI colors in scanned directories: ${JSON.stringify(violations, null, 2)}`
    ).toEqual([]);
  });
});
