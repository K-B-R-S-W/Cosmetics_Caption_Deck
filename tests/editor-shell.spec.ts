import { expect, test } from "@playwright/test";
import { signInForTest } from "./helpers/auth";

const EDITOR_URL = "http://localhost:3000/editor";
const FORBIDDEN_REMOTE_HOST =
  /(?:^|\.)(?:supabase\.co|supabase\.com|googleapis\.com)$|gemini/i;

test.beforeEach(async ({ page }, testInfo) => {
  if (!testInfo.title.includes("signed-out")) await signInForTest(page);
});

test("signed-out editor access redirects to login", async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(EDITOR_URL);
  await expect(page).toHaveURL(/\/login\?next=%2Feditor$/);
  await context.close();
});

test("empty editor exposes shell controls without timeline editing", async ({
  page,
}) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');

  await expect(page.locator('[data-editor-state="empty"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeDisabled();
  await expect(page.locator(".cd-scrubber-slider")).toBeDisabled();
  await expect(
    page.locator(
      '.cd-timeline-track-placeholder button, .cd-timeline-track-placeholder input, .cd-timeline-track-placeholder [draggable="true"]',
    ),
  ).toHaveCount(0);
});

test("caption cards and status preserve their Unicode symbols", async ({
  page,
}) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');

  await expect(page.locator(".cd-timeline-meta")).toContainText(
    "2 captions · 0.0s",
  );
  await expect(page.locator(".cd-caption-timing span").first()).toHaveText(
    "0.00s → 2.50s",
  );
  await expect(page.locator(".cd-del-btn").first()).toHaveText("✕");
  await expect(page.locator(".cd-caption-input").nth(1)).toHaveValue(
    "අද අපි බලමු හොඳම skincare products",
  );
});

test("unsupported files and browser decode failures reach actionable states", async ({
  page,
}) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  const picker = page.locator("input.cd-hidden-file-input");

  await picker.setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a video"),
  });
  await expect(
    page.locator('[data-editor-state="video-unsupported"]'),
  ).toContainText("Convert unsupported video to H.264/AAC MP4");

  await page.locator("input.cd-hidden-file-input").setInputFiles({
    name: "broken.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.from("not an mp4"),
  });
  await expect(page.locator('[data-editor-state="video-error"]')).toContainText(
    "codec this browser cannot decode",
  );
});

test("tabs use focus-follows-selection keyboard navigation", async ({
  page,
}) => {
  await page.goto(EDITOR_URL);
  const captions = page.getByRole("tab", { name: "Captions" });
  await captions.focus();
  await page.keyboard.press("End");

  const position = page.getByRole("tab", { name: "Position" });
  await expect(position).toBeFocused();
  await expect(position).toHaveAttribute("aria-selected", "true");
  const panelId = await position.getAttribute("aria-controls");
  await expect(page.locator(`[id="${panelId}"]`)).toHaveAttribute(
    "role",
    "tabpanel",
  );

  await page.keyboard.press("Home");
  await expect(captions).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Styles" })).toBeFocused();
});

test("shell actions make no Supabase or Gemini requests", async ({ page }) => {
  const forbiddenRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (FORBIDDEN_REMOTE_HOST.test(url.hostname)) {
      forbiddenRequests.push(
        `${request.method()} ${url.origin}${url.pathname}`,
      );
    }
  });

  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("tab", { name: "Styles" }).click();
  await page.locator("input.cd-hidden-file-input").setInputFiles({
    name: "notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("not a video"),
  });
  await expect(
    page.locator('[data-editor-state="video-unsupported"]'),
  ).toBeVisible();
  expect(forbiddenRequests).toEqual([]);
});

test("development gallery contains every required editor shell state", async ({
  page,
}) => {
  const response = await page.goto("http://localhost:3000/dev/editor-states");
  expect(response?.status()).toBe(200);
  for (const state of [
    "fonts-loading",
    "fonts-error",
    "empty",
    "video-loading",
    "video-unsupported",
    "video-error",
    "export-error",
  ]) {
    await expect(page.locator(`[data-state-card="${state}"]`)).toBeVisible();
  }
});
