import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const THEME_STORAGE_KEY = "captiondeck-theme";
const fixturePath = path.resolve(process.cwd(), "tests/fixtures/sample.mp4");

const viewports = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
] as const;

const themes = ["light", "dark"] as const;

const shells = [
  { name: "home", route: "/", editorState: null },
  { name: "login", route: "/login", editorState: null },
  { name: "editor-empty", route: "/editor", editorState: "empty" },
  { name: "editor-loaded", route: "/editor", editorState: "loaded" },
] as const;

async function setThemeBeforeNavigation(
  page: Page,
  theme: (typeof themes)[number]
): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => localStorage.setItem(key, value),
    { key: THEME_STORAGE_KEY, value: theme }
  );
}

for (const viewport of viewports) {
  test.describe(`${viewport.name} ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const theme of themes) {
      for (const shell of shells) {
        test(`${shell.name} ${theme}`, async ({ page }) => {
          await setThemeBeforeNavigation(page, theme);
          await page.goto(shell.route);
          await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
          await page.evaluate(() => document.fonts.ready);

          if (shell.editorState) {
            await page.waitForSelector(
              '.cd-editor-root[data-font-status="loaded"]'
            );
          }

          if (shell.editorState === "loaded") {
            await page
              .locator("input.cd-hidden-file-input")
              .setInputFiles(fixturePath);
            await expect(page.getByRole("button", { name: "Export MP4" })).toBeEnabled();
            await expect(page.locator(".cd-scrubber-slider")).toHaveAttribute(
              "max",
              /[2-9]|\d{2,}/
            );
          }

          const videoFrame = page.locator(".cd-video-canvas");
          await expect(page).toHaveScreenshot(
            `${shell.name}-${theme}-${viewport.name}.png`,
            {
              animations: "disabled",
              caret: "hide",
              mask: shell.editorState === "loaded" ? [videoFrame] : [],
              maxDiffPixelRatio: 0.002,
            }
          );
        });
      }
    }
  });
}
