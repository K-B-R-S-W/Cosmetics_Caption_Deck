import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

/**
 * Static Token Enforcement Test
 *
 * Scans components/, app/, and lib/ to ensure that all UI chrome and component styling
 * utilizes design tokens (var(--...)) rather than raw hex or rgba literals.
 *
 * DOCUMENTED EXEMPTIONS:
 * 1. Caption Payload Data Defaults (`fc`/`sc` and the versioned caption style fields):
 *    These represent editable video caption payload data (not UI chrome styling),
 *    which are saved into project metadata and burned onto exported frames.
 * 2. Next.js Static Viewport Metadata (app/layout.tsx: viewport.themeColor):
 *    HTML <meta name="theme-color"> tags in document <head> do not support CSS variables
 *    and require literal hex colors for mobile browser address-bar tinting.
 * 3. 2D Canvas Raster Engine (lib/renderer/canvasRenderer.ts):
 *    HTML5 CanvasRenderingContext2D executes imperative bitmap drawing operations
 *    where CSS variables cannot be resolved by the browser's 2D canvas context.
 * 4. Pre-paint Script Fallback (lib/design/themeScript.ts):
 *    Executes synchronously in <head> before stylesheets parse to prevent theme flash.
 */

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

function getAllModuleCssFiles(dir: string): string[] {
  let results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    if (stat.isDirectory()) {
      results = results.concat(getAllModuleCssFiles(filePath));
    } else if (file.endsWith(".module.css")) {
      results.push(filePath);
    }
  }
  return results;
}

describe("Static Token Check", () => {
  it("rejects unauthorized hardcoded hex and rgba colors in UI styling while tracking documented exemptions", () => {
    const dirs = ["components", "app", "lib"];
    const files = dirs.flatMap((d) =>
      getAllTsFiles(path.resolve(process.cwd(), d)),
    );

    const hexRegex = /#([A-Fa-f0-9]{3}|[A-Fa-f0-9]{6}|[A-Fa-f0-9]{8})\b/g;
    const rgbaRegex = /rgba?\([^)]+\)/g;

    const violations: {
      file: string;
      line: number;
      match: string;
      content: string;
    }[] = [];
    const exemptionsApplied: { file: string; reason: string; count: number }[] =
      [];

    for (const file of files) {
      const relPath = path.relative(process.cwd(), file);

      // Exempt test files and theme pre-paint inline script
      if (
        file.endsWith(".test.ts") ||
        file.endsWith(".test.tsx") ||
        file.includes("themeScript.ts")
      ) {
        continue;
      }

      if (relPath.endsWith(path.join("lib", "export", "exportOptions.ts"))) {
        exemptionsApplied.push({
          file: relPath,
          reason:
            "Green screen and blue screen key colours written into exported files: export colors, not UI chrome",
          count: 1,
        });
        continue;
      }

      if (relPath.endsWith(path.join("lib", "captions", "grade.ts"))) {
        exemptionsApplied.push({
          file: relPath,
          reason:
            "Warm and cool tint washes drawn over the video picture: export colors, not UI chrome",
          count: 1,
        });
        continue;
      }

      if (relPath.endsWith(path.join("lib", "captions", "smartStyle.ts"))) {
        exemptionsApplied.push({
          file: relPath,
          reason:
            "Smart Styles pack word colors: drawn onto exported frames, not UI chrome",
          count: 1,
        });
        continue;
      }

      if (relPath.endsWith(path.join("lib", "captions", "design.ts")) || relPath.endsWith(path.join("lib", "captions", "scene.ts")) || relPath.endsWith(path.join("lib", "captions", "designPromptServer.ts")) || relPath.endsWith(path.join("lib", "renderer", "effects.ts")) || relPath.endsWith(path.join("lib", "renderer", "designRenderer.ts"))) {
        exemptionsApplied.push({
          file: relPath,
          reason: "Caption looks and brand colours drawn onto exported frames, not UI chrome",
          count: 1,
        });
        continue;
      }

      if (relPath.endsWith(path.join("lib", "captions", "metallicFills.ts"))) {
        exemptionsApplied.push({
          file: relPath,
          reason:
            "Gold, silver and chrome text-fill payloads: serialized export colors, not UI chrome",
          count: 1,
        });
        continue;
      }

      if (relPath.endsWith(path.join("lib", "captions", "templates.ts"))) {
        exemptionsApplied.push({
          file: relPath,
          reason:
            "Proposed footage-caption template payloads: serialized export colors, not UI chrome",
          count: 1,
        });
        continue;
      }

      // Exempt canvasRenderer (bitmap drawing engine)
      if (file.includes("canvasRenderer.ts")) {
        exemptionsApplied.push({
          file: relPath,
          reason:
            "2D Canvas raster engine: CanvasRenderingContext2D cannot resolve CSS custom properties",
          count: 1,
        });
        continue;
      }

      if (relPath.endsWith(path.join("lib", "renderer", "styleEngineBenchmark.ts"))) {
        exemptionsApplied.push({
          file: relPath,
          reason: "Canvas benchmark fixture colors: serialized raster inputs, not UI chrome",
          count: 1,
        });
        continue;
      }

      const lines = fs.readFileSync(file, "utf-8").split("\n");
      lines.forEach((line, index) => {
        // Exemption 1: Serialized caption-output style data, not UI chrome.
        if (
          line.includes("fc:") ||
          line.includes("sc:") ||
          (
            relPath.endsWith(path.join("lib", "captions", "document.ts")) &&
            ["fillColor:", "outlineColor:", "shadowColor:", "color:", "stops:"].some(
              (property) => line.includes(property),
            )
          ) ||
          (
            relPath.endsWith(path.join("lib", "captions", "presets.ts")) &&
            line.includes("style.glow =")
          )
        ) {
          exemptionsApplied.push({
            file: `${relPath}:${index + 1}`,
            reason:
              "Caption data model defaults: Serialized video metadata payload, not UI styling",
            count: 1,
          });
          return;
        }

        // Exemption 2: Next.js layout viewport themeColor metadata
        if (
          line.includes("themeColor") ||
          line.includes("prefers-color-scheme")
        ) {
          exemptionsApplied.push({
            file: `${relPath}:${index + 1}`,
            reason:
              "Next.js viewport metadata: HTML <meta name=theme-color> does not support CSS variables",
            count: 1,
          });
          return;
        }

        const hexMatches = line.match(hexRegex);
        if (hexMatches) {
          hexMatches.forEach((m) => {
            violations.push({
              file: relPath,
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
              file: relPath,
              line: index + 1,
              match: m,
              content: line.trim(),
            });
          });
        }
      });
    }

    console.log(
      `Scanned ${files.length} TypeScript files across components/, app/, and lib/.`,
    );
    console.log(`Documented exemptions applied: ${exemptionsApplied.length}`);

    expect(
      violations,
      `Found unauthorized hardcoded UI colors: ${JSON.stringify(violations, null, 2)}`,
    ).toEqual([]);
  });

  it("rejects CSP-incompatible JSX styling and next/image imports", () => {
    const files = ["components", "app"].flatMap((dir) =>
      getAllTsFiles(path.resolve(process.cwd(), dir)),
    );
    const violations: {
      file: string;
      line: number;
      rule: string;
      content: string;
    }[] = [];

    for (const file of files) {
      const relativeFile = path.relative(process.cwd(), file);
      const lines = fs.readFileSync(file, "utf8").split("\n");

      lines.forEach((line, index) => {
        const checks = [
          { rule: "styled-jsx", pattern: /<style\s+jsx\b/ },
          { rule: "JSX style attribute", pattern: /\bstyle\s*=\s*\{/ },
          {
            rule: "next/image import",
            pattern: /(?:from\s+|require\()['"]next\/image['"]/,
          },
        ];

        for (const check of checks) {
          if (check.pattern.test(line)) {
            violations.push({
              file: relativeFile,
              line: index + 1,
              rule: check.rule,
              content: line.trim(),
            });
          }
        }
      });
    }

    expect(
      violations,
      `Found CSP-incompatible UI styling: ${JSON.stringify(violations, null, 2)}`,
    ).toEqual([]);
  });

  it("rejects hardcoded colors in CSS Modules", () => {
    const files = ["components", "app", "lib"].flatMap((dir) =>
      getAllModuleCssFiles(path.resolve(process.cwd(), dir)),
    );
    const colorPattern =
      /#(?:[A-Fa-f0-9]{3}|[A-Fa-f0-9]{6}|[A-Fa-f0-9]{8})\b|rgba?\([^)]+\)/g;
    const violations: {
      file: string;
      line: number;
      match: string;
    }[] = [];

    for (const file of files) {
      fs.readFileSync(file, "utf8")
        .split("\n")
        .forEach((line, index) => {
          for (const match of line.matchAll(colorPattern)) {
            violations.push({
              file: path.relative(process.cwd(), file),
              line: index + 1,
              match: match[0],
            });
          }
        });
    }

    expect(
      violations,
      `Found hardcoded colors in CSS Modules: ${JSON.stringify(violations, null, 2)}`,
    ).toEqual([]);
  });
});
