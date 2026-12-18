import { test, expect, type Page } from "@playwright/test";
import { openPersistenceProject, setPersistenceFixture } from "../support/project-persistence-fixtures";

test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ request, page }) => {
  await setPersistenceFixture(request, "current");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => localStorage.setItem("captiondeck:editor-mode", "advanced"));
  await openPersistenceProject(page);
});

const timeline = (page: Page) => page.getByRole("region", { name: "Caption timeline" });
// All captions lists every layer's captions in time order, each with a badge naming its layer.
const captionOn = (page: Page, layer: string) =>
  page.locator(".cd-caption-item").filter({ has: page.locator(".cd-layer-badge", { hasText: layer }) }).getByRole("textbox");
async function withVideo(page: Page) {
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeEnabled({ timeout: 20000 });
}

test("a project with one layer has no layer rows, only a way to add one", async ({ page }) => {
  await expect(timeline(page).getByRole("group", { name: "Layers" })).toHaveCount(0);
  await expect(timeline(page).getByRole("button", { name: "+ Layer" })).toBeVisible();
});

test("layers show as rows, keep their own captions, and survive a reload", async ({ page }) => {
  await withVideo(page);
  await timeline(page).getByRole("button", { name: "+ Layer" }).click();
  const rows = timeline(page).getByRole("group", { name: "Layers" });
  await expect(rows.getByRole("button", { name: "Layer 2", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(timeline(page).getByText("2/5 layers")).toBeVisible();

  const tool = page.getByRole("navigation", { name: "Editor tools" }).getByRole("button", { name: "Captions", exact: true });
  if ((await tool.getAttribute("aria-pressed")) !== "true") await tool.click();
  await page.getByRole("button", { name: "+ Add Caption", exact: true }).click();
  await expect(captionOn(page, "Layer 2")).toHaveValue("New caption");
  await expect(captionOn(page, "Captions")).toHaveValue("Saved caption from fixture.");

  await expect(page.locator(".cd-owned-save")).toHaveText("Saved", { timeout: 15000 });
  await page.reload();
  await expect(timeline(page).getByText("2/5 layers")).toBeVisible();
  await expect(timeline(page).getByRole("button", { name: /Layer 2: New caption/ })).toBeVisible();
});

test("moving a caption up and down a layer, hiding, and undo", async ({ page }) => {
  await withVideo(page);
  await timeline(page).getByRole("button", { name: "+ Layer" }).click();
  const rows = timeline(page).getByRole("group", { name: "Layers" });
  await rows.getByRole("button", { name: "Captions", exact: true }).click();
  await timeline(page).getByRole("button", { name: /Caption 1:/ }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to layer above" }).click();
  // The saved caption now sits on Layer 2, which is the one being edited.
  await expect(rows.getByRole("button", { name: "Layer 2", exact: true })).toHaveAttribute("aria-pressed", "true");
  // And back down with the keyboard.
  await timeline(page).getByRole("button", { name: /Caption 1:/ }).focus();
  await page.keyboard.press("Alt+Shift+ArrowDown");
  await expect(rows.getByRole("button", { name: "Captions", exact: true })).toHaveAttribute("aria-pressed", "true");

  await rows.getByRole("button", { name: "Hide Layer 2" }).click();
  await expect(rows.getByRole("button", { name: "Show Layer 2" })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(rows.getByRole("button", { name: "Hide Layer 2" })).toBeVisible();
});

test("rename and delete come from the layer's menu, with a confirm step", async ({ page }) => {
  await timeline(page).getByRole("button", { name: "+ Layer" }).click();
  const rows = timeline(page).getByRole("group", { name: "Layers" });
  await rows.getByRole("button", { name: "Layer 2 options" }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByLabel("Layer name").fill("Titles");
  await page.getByLabel("Layer name").press("Enter");
  await expect(rows.getByRole("button", { name: "Titles", exact: true })).toBeVisible();

  await rows.getByRole("button", { name: "Titles options" }).click();
  await page.getByRole("menuitem", { name: "Delete layer" }).click();
  await expect(page.getByRole("menuitem", { name: /Delete empty layer/ })).toBeVisible();
  await page.getByRole("menuitem", { name: /Delete empty layer/ }).click();
  await expect(timeline(page).getByRole("group", { name: "Layers" })).toHaveCount(0);
  await expect(timeline(page).getByRole("button", { name: "+ Layer" })).toBeVisible();
});

test("dragging a caption onto another row moves it to that layer", async ({ page }) => {
  await withVideo(page);
  await timeline(page).getByRole("button", { name: "+ Layer" }).click();
  const rows = timeline(page).getByRole("group", { name: "Layers" });
  await rows.getByRole("button", { name: "Captions", exact: true }).click();
  const cue = timeline(page).getByRole("button", { name: /Caption 1:/ });
  const box = (await cue.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 20, { steps: 3 });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 - 42, { steps: 4 });
  await page.mouse.up();
  await expect(rows.getByRole("button", { name: "Layer 2", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(captionOn(page, "Layer 2")).toHaveValue("Saved caption from fixture.");
});
