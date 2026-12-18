import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";

test.skip(NEW_UI, "Classic Styles tab. Not ported yet");

const EDITOR_URL = "http://localhost:3000/editor";

test.beforeEach(async ({ page }) => {
  await signInForTest(page);
});

async function openStyleControls(page: Page) {
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("tab", { name: "Styles" }).click();
  await page.getByRole("radiogroup", { name: "Caption style section" })
    .getByText("Styles", { exact: true }).click();
}

async function dragRange(page: Page, slider: Locator, fraction: number) {
  const box = await slider.boundingBox();
  if (!box) throw new Error("Slider is not visible");
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * fraction, y, { steps: 6 });
  await page.mouse.up();
}

async function waitForCanvasDifference(canvas: Locator, before: Buffer) {
  await expect.poll(async () => (await canvas.screenshot()).equals(before))
    .toBe(false);
}

async function waitForCanvasMatch(canvas: Locator, before: Buffer) {
  await expect.poll(async () => (await canvas.screenshot()).equals(before))
    .toBe(true);
}

test("script size sliders update the canvas and reset in both scopes", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await expect(page.locator(".cd-scrubber-slider")).toBeEnabled();
  await page.getByRole("button", { name: /Caption 2:/ }).click();
  await openStyleControls(page);

  const sinhala = page.getByLabel(/^Sinhala size:/u);
  const english = page.getByLabel(/^English size:/u);
  const canvas = page.locator(".cd-video-canvas");
  await expect(canvas).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset Sinhala size" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Reset English size" })).toBeDisabled();

  const globalBefore = await canvas.screenshot();
  await dragRange(page, sinhala, 0.82);
  expect(await sinhala.inputValue()).not.toBe("1");
  await waitForCanvasDifference(canvas, globalBefore);
  await page.getByRole("button", { name: "Reset Sinhala size" }).click();
  await waitForCanvasMatch(canvas, globalBefore);

  await dragRange(page, english, 0.18);
  expect(await english.inputValue()).not.toBe("1");
  await waitForCanvasDifference(canvas, globalBefore);
  await page.getByRole("button", { name: "Reset English size" }).click();
  await waitForCanvasMatch(canvas, globalBefore);

  await page.getByRole("radiogroup", { name: "Caption style scope" })
    .getByText("Selected cue", { exact: true }).click();
  await expect(page.getByText("Inherited from Global").first()).toBeVisible();
  const selectedBefore = await canvas.screenshot();
  await dragRange(page, sinhala, 0.82);
  await expect(page.getByText("Override").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset Sinhala size" })).toBeEnabled();
  await waitForCanvasDifference(canvas, selectedBefore);
  await page.getByRole("button", { name: "Reset Sinhala size" }).click();
  await expect(page.getByText("Inherited from Global").first()).toBeVisible();
  await waitForCanvasMatch(canvas, selectedBefore);

  await dragRange(page, english, 0.18);
  await expect(page.getByText("Override").first()).toBeVisible();
  await waitForCanvasDifference(canvas, selectedBefore);
  await page.getByRole("button", { name: "Reset English size" }).click();
  await expect(page.getByText("Inherited from Global").first()).toBeVisible();
  await waitForCanvasMatch(canvas, selectedBefore);
});

test("script size controls fit at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(EDITOR_URL);
  await openStyleControls(page);

  const metrics = await page.evaluate(() => {
    const root = document.documentElement;
    const controls = [...document.querySelectorAll(".cd-script-size-control")]
      .map((element) => element.getBoundingClientRect());
    return {
      overflow: root.scrollWidth - root.clientWidth,
      right: Math.max(0, ...controls.map((rect) => rect.right)),
      viewport: root.clientWidth,
    };
  });
  expect(metrics.overflow).toBeLessThanOrEqual(1);
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewport + 1);
  await expect(page.getByLabel(/^Sinhala size:/u)).toBeVisible();
  await expect(page.getByLabel(/^English size:/u)).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset Sinhala size" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Reset English size" })).toBeVisible();
});
