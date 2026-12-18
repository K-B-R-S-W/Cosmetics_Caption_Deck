import { expect, test } from "@playwright/test";
import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";

if (NEW_UI) {
  // The Advanced editor has no seek bar; Basic keeps it.
  test.use({ storageState: { cookies: [], origins: [{ origin: "http://localhost:3000", localStorage: [{ name: "captiondeck:editor-mode", value: "basic" }, { name: "captiondeck:start-hint", value: "done" }] }] } });
}


const EDITOR_URL = "http://localhost:3000/editor";

test.beforeEach(async ({ page }) => {
  await signInForTest(page);
});

test("selecting 0.5x keeps the media rate through a seek and play/pause", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  const speed = page.getByLabel("Playback speed");
  await expect(speed).toHaveValue("1");
  await expect(page.locator(".cd-scrubber-slider")).toBeEnabled();

  await speed.selectOption("0.5");
  await expect.poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.playbackRate)).toBe(0.5);

  await page.locator(".cd-scrubber-slider").fill("1");
  await expect.poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime)).toBeGreaterThan(0.9);
  await expect.poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.playbackRate)).toBe(0.5);

  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expect(speed).toHaveValue("0.5");
  await expect.poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.playbackRate)).toBe(0.5);
});

test("the transport fits without horizontal overflow at editor widths", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await expect(page.locator(".cd-scrubber-slider")).toBeEnabled();

  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const transport = page.locator(".cd-transport");
    await expect(transport).toBeVisible();
    const metrics = await transport.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      const children = [...element.children].map((child) => child.getBoundingClientRect());
      return {
        clientWidth: element.clientWidth,
        scrollWidth: element.scrollWidth,
        right: Math.max(bounds.right, ...children.map((rect) => rect.right)),
        viewport: document.documentElement.clientWidth,
      };
    });
    expect(metrics.scrollWidth, `transport overflow at ${width}px`).toBeLessThanOrEqual(metrics.clientWidth + 1);
    expect(metrics.right, `transport content past the viewport at ${width}px`).toBeLessThanOrEqual(metrics.viewport + 1);
    await expect(page.getByLabel("Playback speed")).toBeVisible();
  }
});
