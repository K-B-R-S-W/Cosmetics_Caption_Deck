import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { signInForTest } from "./helpers/auth";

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
  theme: (typeof themes)[number],
): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => localStorage.setItem(key, value),
    { key: THEME_STORAGE_KEY, value: theme },
  );
}

for (const viewport of viewports) {
  test.describe(`${viewport.name} ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    for (const theme of themes) {
      for (const shell of shells) {
        test(`${shell.name} ${theme}`, async ({ page }) => {
          await setThemeBeforeNavigation(page, theme);
          if (shell.editorState) await signInForTest(page, shell.route);
          await page.goto(shell.route);
          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          await page.evaluate(() => document.fonts.ready);

          if (shell.name === "home") {
            await expect(page.getByRole("link", { name: "Sign In" })).toHaveAttribute(
              "href",
              "/login",
            );
            await expect(
              page.getByRole("link", { name: "Open Editor Workspace" }),
            ).toHaveCount(0);
          }

          if (shell.editorState) {
            await page.waitForSelector(
              '.cd-editor-root[data-font-status="loaded"]',
            );
          }

          if (shell.editorState === "loaded") {
            await page
              .locator("input.cd-hidden-file-input")
              .setInputFiles(fixturePath);
            await expect(
              page.getByRole("button", { name: "Export MP4" }),
            ).toBeEnabled();
            await expect(page.locator(".cd-scrubber-slider")).toHaveAttribute(
              "max",
              /[2-9]|\d{2,}/,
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
            },
          );
        });
      }
    }
  });
}

test.describe("scrubber alignment", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const theme of themes) {
    test(`thumb positions ${theme}`, async ({ page }) => {
      await setThemeBeforeNavigation(page, theme);
      await signInForTest(page);
      await page.goto("/editor");
      await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');

      const slider = page.locator(".cd-scrubber-slider");
      const transport = page.locator(".cd-transport");
      await expect(slider).toBeDisabled();
      await expect(slider).toHaveAttribute("aria-disabled", "true");
      await expect(slider).toHaveValue("0");
      await expect(
        page.getByRole("button", { name: "Previous caption" }),
      ).toBeDisabled();
      await expect(
        page.getByRole("button", { name: "Play", exact: true }),
      ).toBeDisabled();
      await expect(
        page.getByRole("button", { name: "Next caption" }),
      ).toBeDisabled();
      await expect(transport).toHaveScreenshot(`transport-empty-${theme}.png`, {
        animations: "disabled",
      });

      await page
        .locator("input.cd-hidden-file-input")
        .setInputFiles(fixturePath);

      const scrubber = page.locator(".cd-transport-scrubber");
      await expect(slider).toBeEnabled();
      await expect(slider).toHaveAttribute("aria-disabled", "false");
      await expect(
        page.getByRole("button", { name: "Previous caption" }),
      ).toBeEnabled();
      await expect(
        page.getByRole("button", { name: "Play", exact: true }),
      ).toBeEnabled();
      await expect(
        page.getByRole("button", { name: "Next caption" }),
      ).toBeEnabled();
      await expect(slider).toHaveAttribute("max", /[2-9]|\d{2,}/);
      const duration = Number(await slider.getAttribute("max"));

      for (const position of [0, 50, 100]) {
        await slider.evaluate((element, percentage) => {
          const input = element as HTMLInputElement;
          input.value = String((Number(input.max) * percentage) / 100);
          input.dispatchEvent(new Event("input", { bubbles: true }));
          input.dispatchEvent(new Event("change", { bubbles: true }));
        }, position);
        expect(
          Math.abs(
            Number(await slider.inputValue()) - (duration * position) / 100,
          ),
        ).toBeLessThanOrEqual(0.01);
        await expect(scrubber).toHaveScreenshot(
          `scrubber-${position}-${theme}.png`,
          { animations: "disabled" },
        );
      }
    });
  }
});
