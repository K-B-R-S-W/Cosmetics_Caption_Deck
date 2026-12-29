import { test, expect, type Page } from "@playwright/test";
import { openPersistenceProject, setPersistenceFixture } from "../support/project-persistence-fixtures";

test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ request, page }) => {
  await setPersistenceFixture(request, "current");
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPersistenceProject(page);
});

const caption = (page: Page) => page.locator(".cd-timeline-cue").first();
const item = (page: Page, name: string) => page.getByRole("menuitem", { name, exact: true });

test("right-click sends a caption back one step at a time, forward again, and it is saved", async ({ page }) => {
  await caption(page).click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Caption actions" });
  await expect(menu.getByRole("status")).toHaveText("In front of everything");
  await expect(item(page, "Bring forward")).toBeDisabled();
  await item(page, "Send backward").click();
  await expect(menu.getByRole("status")).toHaveText("Behind the presenter");
  // The menu stays open for the second step.
  await item(page, "Send backward").click();
  await expect(menu.getByRole("status")).toHaveText("Behind the presenter and people in added pictures");
  await expect(item(page, "Send backward")).toBeDisabled();
  await item(page, "Bring forward").click();
  await expect(menu.getByRole("status")).toHaveText("Behind the presenter");
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved", { timeout: 15000 });

  await page.reload();
  await caption(page).click({ button: "right" });
  await expect(menu.getByRole("status")).toHaveText("Behind the presenter");
  await page.keyboard.press("Escape");
});

test("each step is one undo", async ({ page }) => {
  await caption(page).click({ button: "right" });
  await item(page, "Send backward").click();
  await item(page, "Send backward").click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Undo" }).first().click();
  await caption(page).click({ button: "right" });
  await expect(page.getByRole("menu", { name: "Caption actions" }).getByRole("status")).toHaveText("Behind the presenter");
});

test("the same menu opens on the video, for the caption on screen", async ({ page }) => {
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeEnabled({ timeout: 20000 });
  await page.locator("canvas.cd-video-canvas").click({ button: "right" });
  const menu = page.getByRole("menu", { name: "Caption on the video" });
  await expect(menu.getByRole("status")).toHaveText("In front of everything");
  await item(page, "Send backward").click();
  await expect(menu.getByRole("status")).toHaveText("Behind the presenter");
  await item(page, "This is the presenter").click();
  await expect(menu).toHaveCount(0);
  await caption(page).click({ button: "right" });
  await expect(page.getByRole("menu", { name: "Caption actions" }).getByRole("status")).toHaveText("Behind the presenter");
});

test("hiding a caption behind something on the video puts it on the last step", async ({ page }) => {
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeEnabled({ timeout: 20000 });
  await page.locator("canvas.cd-video-canvas").click({ button: "right" });
  await item(page, "Hide caption behind this").click();
  await caption(page).click({ button: "right" });
  await expect(page.getByRole("menu", { name: "Caption actions" }).getByRole("status")).toHaveText("Behind the presenter and people in added pictures");
});

test("a caption that was sent back can still be dragged on the video, and stays back", async ({ page }) => {
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeEnabled({ timeout: 20000 });
  await caption(page).click({ button: "right" });
  await item(page, "Send backward").click();
  await page.keyboard.press("Escape");
  const box = (await page.locator("canvas.cd-video-canvas").boundingBox())!;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, box.y + box.height * 0.72);
  await page.mouse.down();
  await page.mouse.move(x, box.y + box.height * 0.4, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByLabel(/Y position/).first()).toHaveValue("40");
  await caption(page).click({ button: "right" });
  await expect(page.getByRole("menu", { name: "Caption actions" }).getByRole("status")).toHaveText("Behind the presenter");
});

test("the presenter model and its files are served by the app", async ({ request }) => {
  for (const path of ["/models/magic_touch.tflite", "/mediapipe/touch/vision_wasm_internal.wasm", "/mediapipe/touch/vision_wasm_internal.js"]) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
});
