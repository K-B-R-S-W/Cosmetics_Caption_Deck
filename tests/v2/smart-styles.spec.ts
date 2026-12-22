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
  await panel(page).getByRole("button", { name: "Add a badge at the playhead" }).click();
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

test("a prompt writes instructions, saves a version, and both can be edited and undone", async ({ page }) => {
  // Gemini is not called in tests: the answer is what the checked route would return.
  await page.route("**/design-prompt", (route) => route.fulfill({ json: { plan: {
    set: [{ id: "all", target: { kind: "all" }, style: { color: "#ff66b2", size: 1.2 } }], remove: [], settings: {}, cannotDo: "I cannot add fire.",
  } } }));
  await open(page, "Describe it");
  await panel(page).getByRole("textbox", { name: "Describe what you want" }).fill("pink captions with fire");
  await panel(page).getByRole("button", { name: "Make it" }).click();
  await expect(panel(page).getByRole("status")).toContainText("I cannot add fire.");
  await expect(panel(page).getByRole("list", { name: "Versions" }).getByRole("listitem")).toHaveCount(2);
  const instructions = panel(page).getByRole("list", { name: "Instructions" });
  await instructions.getByRole("button", { name: /All captions/ }).first().click();
  await instructions.getByRole("combobox", { name: "Arrives" }).selectOption("left");
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved", { timeout: 15000 });
  await page.reload();
  await open(page, "Describe it");
  await expect(instructions.getByText("From the left")).toBeVisible();
  // Going back keeps the hand edit as a version of its own.
  await panel(page).getByRole("list", { name: "Versions" }).getByRole("button", { name: "Go back" }).first().click();
  await expect(instructions.getByRole("listitem")).toHaveCount(0);
  await expect(panel(page).getByRole("list", { name: "Versions" }).getByText("Your edits")).toBeVisible();
});

test("the style tools stay locked until there are captions", async ({ page }) => {
  await open(page, "Describe it");
  await expect(panel(page).getByTestId("design-locked")).toHaveCount(0);
  const tools = page.getByRole("navigation", { name: "Editor tools" });
  await tools.getByRole("button", { name: "Captions", exact: true }).click();
  await panel(page).getByRole("button", { name: "Remove All Captions" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /Remove/ }).click();
  await open(page, "Describe it");
  await expect(panel(page).getByTestId("design-locked")).toContainText("Transcribe your video first to unlock this.");
  await expect(panel(page).getByRole("button", { name: "Transcribe Video" })).toHaveCount(0);
  await expect(panel(page).getByRole("button", { name: "Make it" })).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(panel(page).getByTestId("design-locked")).toHaveCount(0);
});
