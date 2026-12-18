import { expect, test } from "@playwright/test";
import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";

test.skip(NEW_UI, "Classic sidebar order. In the new editor Import SRT is inside All captions, which tests/v2 checks");

const EDITOR_URL = "http://localhost:3000/editor";

test.beforeEach(async ({ page }) => {
  await signInForTest(page);
});

async function waitForEditor(page: import("@playwright/test").Page) {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
}

async function panelOrder(page: import("@playwright/test").Page) {
  return page.evaluate(() => {
    const action = document.querySelector(".cd-caption-action-card");
    const srt = document.querySelector(".cd-srt-import-card");
    const rows = document.querySelector(".cd-caption-rows");
    if (!action || !srt || !rows) return null;
    const follows = (first: Element, second: Element) =>
      Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
    return {
      actionBeforeSrt: follows(action, srt),
      srtBeforeRows: follows(srt, rows),
      srtTop: srt.getBoundingClientRect().top,
      rowsTop: rows.getBoundingClientRect().top,
    };
  });
}

for (const width of [1440, 768]) {
  test(`desktop/tablet ${width}px keeps Import SRT above the notices and rows`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await waitForEditor(page);
    const order = await panelOrder(page);
    expect(order).not.toBeNull();
    expect(order!.actionBeforeSrt).toBe(true);
    expect(order!.srtBeforeRows).toBe(true);
    expect(order!.srtTop).toBeLessThan(order!.rowsTop);
    await expect(page.getByRole("heading", { name: "Import SRT" })).toBeVisible();
    await expect(page.locator(".cd-srt-import-toggle")).toHaveCount(0);
    await expect(page.locator("#srt-import-content")).toBeVisible();
    await expect(page.getByLabel("Choose SRT file")).toHaveCount(1);
  });
}

test("mobile Import SRT is a collapsed disclosure above the rows", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await waitForEditor(page);
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await expect(page.locator(".cd-scrubber-slider")).toBeEnabled();
  const play = page.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeVisible();
  const order = await panelOrder(page);
  expect(order).not.toBeNull();
  expect(order!.actionBeforeSrt).toBe(true);
  expect(order!.srtBeforeRows).toBe(true);
  expect(order!.srtTop).toBeLessThan(order!.rowsTop);

  const toggle = page.locator(".cd-srt-import-toggle");
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toHaveAttribute("aria-controls", "srt-import-content");
  await expect(page.locator("#srt-import-content")).toBeHidden();
  await expect(page.getByLabel("Choose SRT file")).toBeHidden();

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#srt-import-content")).toBeVisible();
  await expect(page.locator("#srt-import-content")
    .getByRole("button", { name: "Import SRT", exact: true })).toBeVisible();
  await expect(play).toBeVisible();

  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#srt-import-content")).toBeHidden();
  await expect(play).toBeVisible();

  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#srt-import-content")).toBeVisible();
  await expect(play).toBeVisible();
});

test("collapsed Import SRT does not overflow at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await waitForEditor(page);
  const check = async () => page.locator(".cd-srt-import-card").evaluate((element) => ({
    right: element.getBoundingClientRect().right,
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
    viewport: document.documentElement.clientWidth,
  }));
  let metrics = await check();
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewport + 1);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);

  const toggle = page.locator(".cd-srt-import-toggle");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  metrics = await check();
  expect(metrics.right).toBeLessThanOrEqual(metrics.viewport + 1);
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth + 1);
});
