import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark"] as const) {
  test(`all CaptionDeck templates remain readable on representative frames in ${theme}`, async ({ page }) => {
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("captiondeck-theme", selectedTheme);
    }, theme);
    await page.goto("/dev/template-readability");
    await page.locator('.cd-template-review-page[data-font-status="loaded"]').waitFor();
    await expect(page.locator(".cd-template-review-page")).toHaveScreenshot(
      `caption-template-readability-${theme}.png`,
      {
        animations: "disabled",
        caret: "hide",
        maxDiffPixelRatio: 0.002,
        timeout: 15_000,
      },
    );
  });
}
