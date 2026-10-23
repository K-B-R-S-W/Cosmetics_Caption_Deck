import { expect, test, type Page } from "@playwright/test";

const themes = ["light", "dark"] as const;

async function setTheme(page: Page, theme: (typeof themes)[number]) {
  await page.addInitScript((value) => {
    localStorage.setItem("captiondeck-theme", value);
  }, theme);
}

for (const theme of themes) {
  test(`legacy typing preview ${theme}`, async ({ page }) => {
    await setTheme(page, theme);
    await page.goto("/dev/legacy-input");
    await page.evaluate(() => document.fonts.ready);
    await page.getByLabel("Gallery caption text").pressSequentially("wms");
    await expect(page.getByLabel("Unicode preview")).toContainText("අපි");
    await expect(page).toHaveScreenshot(`legacy-typing-${theme}.png`, {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.002,
    });
  });

  test(`legacy paste preview ${theme}`, async ({ page }) => {
    await setTheme(page, theme);
    await page.goto("/dev/legacy-input");
    await page.evaluate(() => document.fonts.ready);
    await page.getByLabel("Gallery caption text").evaluate((element) => {
      const data = new DataTransfer();
      data.setData("text/plain", "Pkao wms skincare 20%");
      element.dispatchEvent(new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: data,
      }));
    });
    await expect(page.getByRole("dialog", { name: "Preview pasted text" })).toBeVisible();
    await expect(page).toHaveScreenshot(`legacy-paste-${theme}.png`, {
      animations: "disabled",
      caret: "hide",
      maxDiffPixelRatio: 0.002,
    });
  });
}
