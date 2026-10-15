import { expect, test, type Page } from "@playwright/test";

const themes = ["light", "dark"] as const;
const viewports = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
] as const;

async function setTheme(page: Page, theme: (typeof themes)[number]) {
  await page.addInitScript((value) => {
    localStorage.setItem("captiondeck-theme", value);
  }, theme);
}

for (const viewport of viewports) {
  test.describe(`${viewport.name} ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    for (const theme of themes) {
      test(`editor states ${theme}`, async ({ page }) => {
        await setTheme(page, theme);
        const response = await page.goto(
          "http://localhost:3000/dev/editor-states",
        );
        expect(response?.status()).toBe(200);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        await page.evaluate(() => document.fonts.ready);
        await expect(page).toHaveScreenshot(
          `editor-states-${theme}-${viewport.name}.png`,
          {
            animations: "disabled",
            caret: "hide",
            fullPage: true,
            maxDiffPixelRatio: 0.002,
          },
        );
      });
    }
  });
}
