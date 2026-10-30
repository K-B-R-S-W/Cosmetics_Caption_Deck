import { expect, test } from "@playwright/test";
import fs from "node:fs";
import { signInForTest } from "./helpers/auth";

for (const theme of ["light", "dark"] as const) for (const device of ["desktop", "mobile"] as const) {
  test(`own-key settings ${theme} ${device} keyboard and visual candidate`, async ({ page }) => {
    await page.setViewportSize(device === "mobile" ? { width: 390, height: 844 } : { width: 1280, height: 900 });
    await page.addInitScript(value => localStorage.setItem("captiondeck-theme", value), theme);
    let hasKey = false;
    await page.route("**/api/settings/provider-key", async route => {
      if (route.request().method() === "PUT") hasKey = true;
      if (route.request().method() === "DELETE") hasKey = false;
      await route.fulfill({ json: { enabled: true, hasKey, last4: hasKey ? "7c1e" : null, status: hasKey ? "active" : null, updatedAt: hasKey ? "2026-10-30T00:00:00Z" : null } });
    });
    await signInForTest(page);
    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    const dialog = page.getByRole("dialog", { name: "Settings" }); await expect(dialog).toBeVisible();
    const input = dialog.getByLabel("Gemini API key"); await expect(input).toBeFocused();
    await input.fill("SENTINEL-BROWSER-API-KEY-7c1e"); await dialog.getByRole("button", { name: "Save", exact: true }).click();
    await expect(input).toHaveValue(""); await expect(dialog.getByRole("status")).toHaveText("Using your own key ending in 7c1e");
    fs.mkdirSync("scratch/phase6-run3-settings-candidates", { recursive: true });
    await dialog.screenshot({ path: `scratch/phase6-run3-settings-candidates/own-key-settings-${theme}-${device}-win32.png`, animations: "disabled", caret: "hide" });
    await page.keyboard.press("Escape"); await expect(dialog).not.toBeVisible(); await expect(page.getByRole("menuitem", { name: "Settings" })).toBeFocused();
  });
}
