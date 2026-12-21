import { test, expect, type Page } from "@playwright/test";
import { openPersistenceProject, setPersistenceFixture } from "../support/project-persistence-fixtures";

test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ request, page }) => {
  await setPersistenceFixture(request, "current");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("captiondeck:editor-mode", "advanced"));
  await openPersistenceProject(page);
});

const panel = (page: Page) => page.locator("#cd-advanced-panel");
async function open(page: Page, section: string) {
  const tool = page.getByRole("navigation", { name: "Editor tools" }).getByRole("button", { name: "Smart Styles", exact: true });
  if ((await tool.getAttribute("aria-pressed")) !== "true") await tool.click();
  await panel(page).getByRole("button", { name: section, exact: true }).click();
}

test("a template sets layout, look and motion, is saved, and can be undone", async ({ page }) => {
  await open(page, "Templates");
  const gold = panel(page).getByRole("button", { name: /Gold hook/ });
  await gold.click();
  await expect(gold).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved", { timeout: 15000 });
  await page.reload();
  await open(page, "Layout & look");
  await expect(panel(page).getByRole("group", { name: "Layout" }).getByRole("button", { name: "Two-level" })).toHaveAttribute("aria-pressed", "true");
  await open(page, "Templates");
  await panel(page).getByRole("button", { name: "Surprise me" }).click();
  await expect(panel(page).getByRole("button", { name: /Gold hook/ })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(panel(page).getByRole("button", { name: /Gold hook/ })).toHaveAttribute("aria-pressed", "true");
});

test("badges, extras and titles behind the person are edited and kept", async ({ page }) => {
  await open(page, "Offer badges");
  await panel(page).getByRole("button", { name: "Add a badge here" }).click();
  await expect(panel(page).getByRole("textbox", { name: "Badge text" })).toHaveValue("New offer");
  await open(page, "Extras");
  await panel(page).getByRole("switch", { name: "Progress bar" }).check();
  await open(page, "Behind the person");
  // Without a video the title is placed near the top.
  await panel(page).getByRole("checkbox").first().check();
  await expect(panel(page).getByRole("textbox", { name: "Title text" })).toBeVisible();
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved", { timeout: 15000 });
  await page.reload();
  await open(page, "Extras");
  await expect(panel(page).getByRole("switch", { name: "Progress bar" })).toBeChecked();
});

test("the person model and its files are served by the app", async ({ request }) => {
  for (const path of ["/models/selfie_segmenter.tflite", "/mediapipe/vision_wasm_internal.wasm", "/mediapipe/vision_wasm_internal.js"]) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
});
