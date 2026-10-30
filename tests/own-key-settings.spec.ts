import { expect, test } from "@playwright/test";
import fs from "node:fs";
import { signInForTest } from "./helpers/auth";

const directory = "scratch/phase6-run3b-settings-candidates";
for (const theme of ["light", "dark"] as const) for (const device of ["desktop", "mobile"] as const) {
  test(`own-key settings ${theme} ${device} keyboard and visual candidate`, async ({ page }) => {
    await page.setViewportSize(device === "mobile" ? { width: 390, height: 844 } : { width: 1280, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(value => localStorage.setItem("captiondeck-theme", value), theme);
    let hasKey = false, rejected = false, failSave = false;
    await page.route("**/api/settings/provider-key", async route => {
      if (route.request().method() === "PUT" && failSave) {
        await route.fulfill({ status: 429, json: { error: "SENTINEL-NOT-FOR-DISPLAY-7c1e" } }); return;
      }
      if (route.request().method() === "PUT") hasKey = true;
      if (route.request().method() === "DELETE") hasKey = false;
      await route.fulfill({ json: { enabled: true, hasKey, last4: hasKey ? "7c1e" : null, status: hasKey ? rejected ? "rejected" : "active" : null, updatedAt: hasKey ? "2026-10-30T00:00:00Z" : null } });
    });
    fs.mkdirSync(directory, { recursive: true });
    const path = (state: string) => `${directory}/own-key-${state}-${theme}-${device}-win32.png`;
    await signInForTest(page);
    const avatar = page.getByRole("button", { name: "Account menu" });
    await page.screenshot({ path: path("menu-closed"), animations: "disabled", caret: "hide" });
    await avatar.click();
    const row = page.getByRole("menuitem", { name: /^Gemini API key/ });
    await expect(row).toContainText("Shared key");
    if (device === "mobile") {
      const menuBounds = await page.getByRole("menu").boundingBox(); expect(menuBounds).not.toBeNull();
      expect(menuBounds!.x).toBeGreaterThanOrEqual(16); expect(menuBounds!.x + menuBounds!.width).toBeLessThanOrEqual(374);
      expect(menuBounds!.y).toBeGreaterThanOrEqual(0); expect(menuBounds!.y + menuBounds!.height).toBeLessThanOrEqual(844);
      await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeInViewport();
    }
    await page.getByRole("menu").screenshot({ path: path("menu-open"), animations: "disabled", caret: "hide" });
    const email = page.locator('[class*="identity"] [class*="email"]');
    await expect(email).toHaveCSS("text-overflow", "ellipsis"); await expect(email).toHaveCSS("white-space", "nowrap");
    await row.focus(); await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("radio", { name: "System" })).toBeFocused(); await page.keyboard.press("ArrowUp"); await expect(row).toBeFocused();
    await row.click();
    const dialog = page.getByRole("dialog", { name: "Gemini API key" }); await expect(dialog).toBeVisible();
    const input = dialog.getByLabel("Gemini API key", { exact: true }).and(dialog.locator("input")); await expect(input).toBeFocused();
    await expect(dialog.getByRole("region", { name: "API key", exact: true })).toHaveCount(1);
    await expect(dialog.getByRole("link", { name: "Google AI Studio" })).toHaveAttribute("rel", "noopener noreferrer");
    const bounds = await dialog.boundingBox(); expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(15); expect(bounds!.width).toBeLessThanOrEqual((device === "mobile" ? 390 : 1280) - 30);
    expect(await dialog.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await dialog.screenshot({ path: path("popup-no-key"), animations: "disabled", caret: "hide" });
    const marker = "SENTINEL-BROWSER-API-KEY-7c1e";
    await input.fill(marker); await dialog.getByRole("button", { name: "Show API key" }).click();
    await expect(input).toHaveAttribute("type", "text"); await expect(dialog.getByRole("button", { name: "Hide API key" })).toHaveAttribute("aria-pressed", "true");
    await dialog.getByRole("button", { name: "Save key", exact: true }).click();
    await expect(input).toHaveValue(""); await expect(input).toHaveAttribute("type", "password");
    await expect(dialog.getByRole("status")).toHaveText("Using your own key ending in 7c1e"); await expect(row).toContainText("Your key ••••7c1e");
    await expect(dialog.getByRole("button", { name: "Replace key", exact: true })).toBeEnabled();
    expect(await dialog.innerHTML()).not.toContain(marker);
    await dialog.screenshot({ path: path("popup-active"), animations: "disabled", caret: "hide" });
    failSave = true; await input.fill(marker); await dialog.getByRole("button", { name: "Replace key", exact: true }).click();
    await expect(dialog.getByRole("alert")).toHaveText("Too many key changes. Wait a minute and try again."); await expect(input).toHaveValue("");
    expect(await dialog.innerHTML()).not.toContain("SENTINEL");
    await dialog.screenshot({ path: path("popup-error"), animations: "disabled", caret: "hide" });
    await page.keyboard.press("Escape"); await expect(dialog).not.toBeVisible(); await expect(row).toBeFocused();
    await row.click(); await dialog.getByRole("button", { name: "Remove key", exact: true }).click();
    const confirmation = dialog.getByRole("group", { name: "Confirm key removal" }); await expect(confirmation.getByRole("button", { name: "Keep key" })).toBeFocused();
    await dialog.screenshot({ path: path("popup-remove-confirmation"), animations: "disabled", caret: "hide" });
    await confirmation.getByRole("button", { name: "Keep key" }).click(); await expect(confirmation).toHaveCount(0);
    await page.keyboard.press("Escape"); await expect(row).toBeFocused(); await page.keyboard.press("Escape"); await expect(avatar).toBeFocused();
    rejected = true; await avatar.click(); await expect(row).toContainText("Key rejected"); await row.click();
    await expect(dialog.getByRole("status")).toHaveText("Your key was rejected, please update it");
    await dialog.screenshot({ path: path("popup-rejected"), animations: "disabled", caret: "hide" });
    if (device === "mobile") {
      await page.setViewportSize({ width: 390, height: 480 });
      await input.focus(); await expect(input).toBeInViewport();
      expect(await dialog.evaluate(element => getComputedStyle(element).overflowY)).toBe("auto");
      const inputBounds = await input.boundingBox(); expect(inputBounds!.y).toBeGreaterThanOrEqual(0); expect(inputBounds!.y + inputBounds!.height).toBeLessThanOrEqual(480);
    }
    await page.keyboard.press("Escape"); await expect(dialog).not.toBeVisible(); await expect(row).toBeFocused();
  });
}
