import { expect, test, type Page } from "@playwright/test";
import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";

const EDITOR_URL = "http://localhost:3000/editor";

test.beforeEach(async ({ page }) => {
  await signInForTest(page);
});

async function editorWithVideo(page: Page) {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeEnabled();
  return {
    play: page.getByRole("button", { name: "Play", exact: true }),
    pause: page.getByRole("button", { name: "Pause", exact: true }),
  };
}

// The new UI has no caption button row (those actions are keys and the right-click menu),
// so the three button-focus cases below only apply to the classic UI.
test("Space with +30 ms focused toggles playback without nudging again", async ({ page }) => {
  test.skip(NEW_UI, "no caption button row in the new UI");
  const { play, pause } = await editorWithVideo(page);
  await page.getByRole("button", { name: /Caption 1:/ }).click();
  const nudge = page.getByRole("button", { name: "+30 ms", exact: true });
  await nudge.click();
  await expect(nudge).toBeFocused();
  const start = page.getByLabel("Caption start time");
  await expect(start).toHaveValue("0.030");

  await page.keyboard.press("Space");
  await expect(pause).toBeVisible();
  await expect(start).toHaveValue("0.030");

  await page.keyboard.press("Space");
  await expect(play).toBeVisible();
  await expect(start).toHaveValue("0.030");
});

test("Space with Split focused toggles playback without splitting again", async ({ page }) => {
  test.skip(NEW_UI, "no caption button row in the new UI");
  const { play, pause } = await editorWithVideo(page);
  await page.getByRole("button", { name: /Caption 2:/ }).click();
  await page.locator(".cd-scrubber-slider").fill("3.5");
  await expect.poll(() => page.locator("video").evaluate(
    (video: HTMLVideoElement) => video.currentTime,
  )).toBeGreaterThan(3.4);

  const split = page.getByRole("button", { name: "Split", exact: true });
  await split.click();
  await expect(page.locator(".cd-caption-item")).toHaveCount(3);
  await expect(split).toBeFocused();

  await page.keyboard.press("Space");
  await expect(pause).toBeVisible();
  await expect(page.locator(".cd-caption-item")).toHaveCount(3);

  await page.keyboard.press("Space");
  await expect(play).toBeVisible();
  await expect(page.locator(".cd-caption-item")).toHaveCount(3);
});

test("Space after Delete toggles playback without deleting another caption", async ({ page }) => {
  test.skip(NEW_UI, "no caption button row in the new UI");
  const { play, pause } = await editorWithVideo(page);
  await page.getByRole("button", { name: /Caption 1:/ }).click();
  const before = await page.locator(".cd-caption-item").count();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.locator(".cd-caption-item")).toHaveCount(before - 1);

  await page.keyboard.press("Space");
  await expect(pause).toBeVisible();
  await expect(page.locator(".cd-caption-item")).toHaveCount(before - 1);

  await page.keyboard.press("Space");
  await expect(play).toBeVisible();
  await expect(page.locator(".cd-caption-item")).toHaveCount(before - 1);
});

test("Space in input, textarea and select does not toggle playback", async ({ page }) => {
  const { play } = await editorWithVideo(page);
  const input = page.getByLabel("Caption 1 text");
  await input.focus();
  await page.keyboard.press("Space");
  await expect(play).toBeVisible();

  await page.evaluate(() => {
    const textarea = document.createElement("textarea");
    textarea.id = "space-test-textarea";
    const text = document.createElement("input");
    text.id = "space-test-input";
    document.body.append(textarea, text);
  });
  await page.locator("#space-test-textarea").focus();
  await page.keyboard.press("Space");
  await expect(play).toBeVisible();
  await page.locator("#space-test-input").focus();
  await page.keyboard.press("Space");
  await expect(play).toBeVisible();

  const speed = page.getByLabel("Playback speed");
  await speed.focus();
  await page.keyboard.press("Space");
  await expect(play).toBeVisible();
  await page.keyboard.press("Escape");
});
