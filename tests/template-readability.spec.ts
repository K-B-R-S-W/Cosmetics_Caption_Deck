import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark"] as const) {
  test(`all CaptionDeck templates remain readable on representative frames in ${theme}`, async ({ page }) => {
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("captiondeck-theme", selectedTheme);
    }, theme);
    await page.goto("/dev/template-readability");
    await page.locator('.cd-template-review-page[data-font-status="loaded"]').waitFor();
    await expect(page.locator(".cd-template-review-card")).toHaveCount(32);
    for (const name of ["CaptionDeck Voice Sweep", "CaptionDeck Voice Sweep Box"]) {
      const card = page.locator(".cd-template-review-card").filter({ has: page.getByRole("heading", { name, exact: true }) });
      await expect(card.locator("canvas")).toHaveCount(4);
      await expect(card.getByText(/shown partway/u)).toBeVisible();
      const pixels = await card.locator("figure").filter({ has: page.getByText("Dark frame", { exact: true }) })
        .locator("canvas").evaluate((element, boxed) => {
          const canvas = element as HTMLCanvasElement;
          const values = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
          const swept = boxed ? [255, 138, 61] : [245, 197, 66];
          let white = 0; let warm = 0;
          for (let i = 0; i < values.length; i += 4) {
            if ([0, 1, 2].every((channel) => values[i + channel] > 245)) white += 1;
            if ([0, 1, 2].every((channel) => Math.abs(values[i + channel] - swept[channel]) < 8)) warm += 1;
          }
          return { white, warm };
        }, name.endsWith("Box"));
      expect(pixels.white).toBeGreaterThan(20);
      expect(pixels.warm).toBeGreaterThan(20);
    }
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
