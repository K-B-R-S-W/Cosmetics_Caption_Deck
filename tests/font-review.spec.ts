import { expect, test } from "@playwright/test";

for (const theme of ["light", "dark"] as const) {
  test(`Unicode Sinhala font contact sheet ${theme}`, async ({ page }) => {
    // Checking every sign of 31 fonts takes about 30 seconds on a slower computer.
    test.setTimeout(120_000);
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("captiondeck-theme", selectedTheme);
    }, theme);
    await page.goto("/dev/font-review");
    const gallery = page.locator('.cd-font-review-page[data-font-status="loaded"]');
    await gallery.waitFor({ timeout: 80_000 });
    await expect(page.locator(".cd-font-review-row")).toHaveCount(31);
    await expect(gallery).toHaveAttribute("data-english-fonts-checked", "42");
    await expect(page.getByText("LOAD FAIL")).toHaveCount(0);
    await expect(page.locator('[data-font-id="af-sigiri"] .cd-font-review-meta'))
      .toContainText("යී");
    await expect(page.locator('[data-font-id="afsandarenu"] .cd-font-review-meta'))
      .toContainText("යී");
    await expect(page.locator('[data-font-id="afsandarenu"] .cd-font-review-meta'))
      .toContainText("ඞ්");
    await expect(page.locator('[data-font-id="afsandarenu"] .cd-font-review-meta'))
      .toContainText("ඞේ");
    if (theme === "light") {
      console.table(await page.locator(".cd-font-review-row").evaluateAll((rows) => rows.map((row) => ({
        font: row.querySelector("strong")?.textContent ?? "unknown",
        result: [...row.querySelectorAll(".cd-font-review-meta span")]
          .map((node) => node.textContent).filter(Boolean).join(" | "),
      }))));
      console.log(`Largest-family cold load: ${await gallery.getAttribute("data-largest-cold-load-ms")} ms`);
    }
    await expect(gallery).toHaveScreenshot(`caption-sinhala-font-contact-sheet-${theme}.png`, {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.002,
      timeout: 30_000,
    });
  });
}
