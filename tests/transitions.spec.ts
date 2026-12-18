import { expect, test } from "@playwright/test";

import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";

test.skip(NEW_UI, "Classic Animation tab. Not ported yet (tests/v2 only checks the new panel is reachable)");

test.beforeEach(async ({ page }) => {
  await signInForTest(page);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("button", { name: /Caption 1:/u }).click();
  await page.getByRole("tab", { name: "Transitions" }).click();
});

test("groups all transition cards and supports keyboard selection", async ({ page }) => {
  for (const group of ["Fades", "Slides", "Zooms", "Text reveal", "Playful"]) {
    await expect(page.getByRole("heading", { name: group })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: /caption entrance/u })).toHaveCount(22);
  const spring = page.getByRole("button", { name: "Spring pop caption entrance" });
  await spring.focus();
  await page.keyboard.press("Enter");
  await expect(spring).toHaveAttribute("aria-pressed", "true");
  const blur = page.getByRole("button", { name: "Blur in caption entrance" });
  await expect(blur).not.toContainText("Fade fallback");
  await blur.focus();
  await page.keyboard.press("Enter");
  await expect(blur).toHaveAttribute("aria-pressed", "true");
  const glitch = page.getByRole("button", { name: "Glitch caption entrance" });
  await glitch.focus();
  await page.keyboard.press("Enter");
  await expect(glitch).toHaveAttribute("aria-pressed", "true");
  const typewriter = page.getByRole("button", { name: "Typewriter caption entrance" });
  await typewriter.focus();
  await page.keyboard.press("Enter");
  await expect(typewriter).toHaveAttribute("aria-pressed", "true");
  const compact = page.getByRole("button", { name: "Compact emphasis caption entrance" });
  await compact.focus();
  await page.keyboard.press("Enter");
  await expect(compact).toHaveAttribute("aria-pressed", "true");

  const speed = page.getByRole("slider", { name: /Animation speed/u });
  await speed.focus();
  await page.keyboard.press("End");
  await expect(speed).toHaveValue("2");
  await page.keyboard.press("Home");
  await expect(speed).toHaveValue("0.5");
});

test("selected cue override and both reset paths remain keyboard operable", async ({ page }) => {
  await page.getByLabel("Caption transition scope").getByText("Selected cue").click();
  await page.getByRole("button", { name: "Swing caption entrance" }).click();
  await page.getByRole("button", { name: "Reset selected cue" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "None caption entrance, selected" }))
    .toBeVisible();

  await page.getByLabel("Caption transition scope").getByText("Global").click();
  await page.getByRole("button", { name: "Bounce caption entrance" }).click();
  await page.getByRole("button", { name: "Reset Global" }).click();
  await expect(page.getByRole("button", { name: "None caption entrance, selected" }))
    .toBeVisible();
});
