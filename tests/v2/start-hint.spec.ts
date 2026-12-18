import { expect, test, type Page } from "@playwright/test";
import { NEW_UI } from "../helpers/ui";
import { signInForTest } from "../helpers/auth";

// Runs with NEW_UI_ENABLED=true. The shared config marks the tip as seen; these tests clear that.
test.skip(!NEW_UI, "the first-visit tip is part of the new editor");
const hint = (page: Page) => page.getByTestId("start-hint");

test.beforeEach(async ({ page }) => {
  // Once per tab, so a reload keeps what the app saved.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("hint-seeded")) return;
    sessionStorage.setItem("hint-seeded", "1");
    localStorage.removeItem("captiondeck:start-hint");
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await signInForTest(page, "/editor");
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await startFromScratch(page);
});

// The test editor opens with two sample captions; the tip is for a project with none.
async function startFromScratch(page: Page) {
  const removeAll = page.getByRole("button", { name: "Remove All Captions" });
  if (!(await removeAll.isVisible())) await page.getByRole("navigation", { name: "Editor tools" }).getByRole("button", { name: "Captions" }).click();
  await removeAll.click();
  await page.getByRole("dialog", { name: "Remove all captions?" }).getByRole("button", { name: "Remove All", exact: true }).click();
}

test("points at Choose Video, then at Transcribe, and never comes back once used", async ({ page }) => {
  await expect(hint(page)).toHaveAttribute("data-step", "video");
  await expect(hint(page)).toContainText("Choose your video");

  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await expect(hint(page)).toHaveAttribute("data-step", "transcribe");
  await expect(hint(page)).toContainText("Transcribe the video");

  await page.getByRole("button", { name: "+ Add Caption" }).click();
  await expect(hint(page)).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("captiondeck:start-hint"))).toBe("done");
  await page.reload();
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await startFromScratch(page);
  await expect(hint(page)).toHaveCount(0);
});

test("closing the tip dismisses it for good", async ({ page }) => {
  await expect(hint(page)).toBeVisible();
  await hint(page).getByRole("button", { name: "Dismiss this tip" }).click();
  await expect(hint(page)).toHaveCount(0);
  await page.reload();
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await startFromScratch(page);
  await expect(hint(page)).toHaveCount(0);
});
