import { expect, test, type Locator, type Page } from "@playwright/test";
import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";

test.skip(NEW_UI, "Classic panels and screenshots. Not ported yet: the new editor has a reachability checklist in tests/v2, not these keyboard and visual checks");

const EDITOR_URL = "http://localhost:3000/editor";
const FORBIDDEN_REMOTE_HOST =
  /(?:^|\.)(?:supabase\.co|supabase\.com|googleapis\.com)$|gemini/i;

async function dragPointer(
  page: Page,
  target: Locator,
  pointerId: number,
  fromX: number,
  toX: number,
  modifiers: Readonly<{ shiftKey?: boolean; altKey?: boolean }> = {},
) {
  await target.dispatchEvent("pointerdown", {
    pointerId, clientX: fromX, button: 0, ...modifiers,
  });
  await page.evaluate(({ id, x, shift, alt }) => window.dispatchEvent(new PointerEvent("pointermove", {
    pointerId: id, clientX: x, shiftKey: shift, altKey: alt, bubbles: true,
  })), { id: pointerId, x: toX, shift: modifiers.shiftKey ?? false, alt: modifiers.altKey ?? false });
  await page.evaluate(({ id, x, shift, alt }) => window.dispatchEvent(new PointerEvent("pointerup", {
    pointerId: id, clientX: x, shiftKey: shift, altKey: alt, bubbles: true,
  })), { id: pointerId, x: toX, shift: modifiers.shiftKey ?? false, alt: modifiers.altKey ?? false });
}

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

test("word timing zoom is keyboard accessible, stable in height, and restores scroll", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator('input[type="file"][accept*="video"]').setInputFiles("tests/fixtures/sample.mp4");
  await expect(page.locator('[data-waveform-status="ready"]')).toBeVisible();
  await page.getByRole("button", { name: /Caption 1:/ }).click();
  const strip = page.locator(".cd-word-strip");
  const before = await strip.boundingBox();
  const viewport = page.locator(".cd-timeline-viewport");
  const scroll = await viewport.evaluate((element) => element.scrollLeft);
  const zoom = await page.getByLabel("Timeline zoom", { exact: true }).textContent();
  const zoomButton = strip.getByRole("button", { name: "Zoom to this caption" });
  await zoomButton.focus();
  await page.keyboard.press("Enter");
  await expect(strip.locator(".cd-word-chip")).toHaveCount(3);
  await expect(strip.getByRole("button", { name: "Back to previous zoom" })).toBeFocused();
  expect((await strip.boundingBox())?.height).toBe(before?.height);
  await strip.getByRole("button", { name: "Back to previous zoom" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Timeline zoom", { exact: true })).toHaveText(zoom!);
  await expect(zoomButton).toBeFocused();
  await expect.poll(() => viewport.evaluate((element) => element.scrollLeft)).toBe(scroll);
  expect((await strip.boundingBox())?.height).toBe(before?.height);
});

for (const theme of ["light", "dark"] as const) {
  test(`panel sliders and helpers are themed and readable ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("captiondeck-theme", value), theme);
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    for (const tab of ["Display", "Position", "Transitions", "Styles"]) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      if (tab === "Styles") await page.getByRole("radiogroup", { name: "Caption style section" }).getByText("Styles", { exact: true }).click();
      const ranges = page.locator(".cd-inspector-panel .cd-panel-range:visible");
      expect(await ranges.count()).toBeGreaterThan(0);
      const data = await ranges.first().evaluate((element) => {
        const css = getComputedStyle(element);
        const root = getComputedStyle(document.documentElement);
        const rgb = (value: string) => {
          const canvas = document.createElement("canvas").getContext("2d")!;
          canvas.fillStyle = value; canvas.fillRect(0, 0, 1, 1);
          return Array.from(canvas.getImageData(0, 0, 1, 1).data).slice(0, 3);
        };
        const luminance = (color: number[]) => color.map((v) => v / 255)
          .map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
          .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
        const surface = luminance(rgb(root.getPropertyValue("--surface-1")));
        const contrast = (name: string) => {
          const target = luminance(rgb(root.getPropertyValue(name)));
          return (Math.max(surface, target) + .05) / (Math.min(surface, target) + .05);
        };
        return { accent: rgb(css.accentColor), expected: rgb(root.getPropertyValue("--accent")),
          thumbContrast: contrast("--accent"), trackContrast: contrast("--text-secondary") };
      });
      expect(data.accent).toEqual(data.expected);
      expect(data.thumbContrast).toBeGreaterThanOrEqual(3);
      expect(data.trackContrast).toBeGreaterThanOrEqual(3);
      await page.keyboard.press("Tab");
      await ranges.first().focus();
      await expect(ranges.first()).toHaveCSS("outline-style", "solid");
    }
    await page.getByRole("tab", { name: "Display", exact: true }).click();
    for (const helper of await page.locator(".cd-helper-text:visible").all()) {
      await expect(helper).toHaveCSS("font-size", "11px");
      await expect(helper).toHaveCSS("line-height", "16.5px");
      await expect(helper).toHaveCSS("margin-top", "0px");
    }
    await page.setViewportSize({ width: 390, height: 844 });
    const row = page.locator(".cd-word-timing-control").first();
    const range = await row.locator('input[type="range"]').boundingBox();
    const number = await row.getByLabel("Offset (ms)").boundingBox();
    expect(Math.abs(range!.y + range!.height / 2 - number!.y - number!.height / 2)).toBeLessThan(2);
  });
}

test("empty editor exposes the timeline and only available editing controls", async ({
  page,
}) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');

  await expect(page.locator('[data-editor-state="empty"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeDisabled();
  await expect(page.locator(".cd-scrubber-slider")).toBeDisabled();
  await expect(page.getByRole("region", { name: "Caption timeline" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: /split|merge|duplicate/i }))
    .toHaveCount(0);
});

test("timeline selection, keyboard navigation, and transport stay synchronized", async ({
  page,
}) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  const first = page.getByRole("button", { name: /Caption 1:/ });
  const second = page.getByRole("button", { name: /Caption 2:/ });

  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".cd-caption-item").first()).toHaveAttribute(
    "data-selected",
    "true",
  );
  await first.press("Alt+ArrowRight");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".cd-caption-item").nth(1)).toHaveAttribute(
    "data-selected",
    "true",
  );

  const startBefore = Number(await second.getAttribute("data-start-ms"));
  await second.press("ArrowRight");
  await expect(second).toHaveAttribute(
    "data-start-ms",
    String(startBefore + 30),
  );
});

test("word strip keyboard edits coalesce, undo, redo and reset", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await page.getByRole("button", { name: /Caption 1:/ }).click();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.getByRole("button", { name: "Zoom in timeline" }).click();
  }

  const strip = page.locator(".cd-word-strip");
  const firstEnd = strip.getByRole("slider", { name: /End boundary for Welcome/ });
  const originalEnd = Number(await firstEnd.getAttribute("aria-valuenow"));
  await firstEnd.focus();
  await firstEnd.press("Shift+ArrowLeft");
  await firstEnd.press("Shift+ArrowLeft");
  await expect(strip).toHaveAttribute("data-timing", "manual");
  await expect(firstEnd).toHaveAttribute("aria-valuenow", String(originalEnd - 200));

  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(firstEnd).toHaveAttribute("aria-valuenow", String(originalEnd));
  await page.getByRole("button", { name: "Redo" }).first().click();
  await expect(firstEnd).toHaveAttribute("aria-valuenow", String(originalEnd - 200));
  await strip.getByRole("button", { name: "Reset word timing" }).click();
  await expect(strip).toHaveAttribute("data-timing", "automatic");
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(strip).toHaveAttribute("data-timing", "manual");

  const firstWord = strip.getByRole("button", { name: /Welcome, start/ });
  await firstWord.press("Enter");
  await expect(page.locator(".cd-transport-time span").first()).toContainText("0:00");
});

test("word strip pointer drag commits once and Escape restores the preview", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await page.getByRole("button", { name: /Caption 1:/ }).click();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.getByRole("button", { name: "Zoom in timeline" }).click();
  }
  const strip = page.locator(".cd-word-strip");
  const firstEnd = strip.getByRole("slider", { name: /End boundary for Welcome/ });
  const before = Number(await firstEnd.getAttribute("aria-valuenow"));
  await firstEnd.dispatchEvent("pointerdown", {
    pointerId: 11, clientX: 100, button: 0, shiftKey: true, altKey: true,
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointermove", {
    pointerId: 11, clientX: 88, shiftKey: true, altKey: true, bubbles: true,
  })));
  await page.waitForTimeout(100);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerup", {
    pointerId: 11, clientX: 88, shiftKey: true, altKey: true, bubbles: true,
  })));
  await expect(firstEnd).not.toHaveAttribute("aria-valuenow", String(before));
  await expect(strip).toHaveAttribute("data-timing", "manual");

  const firstBody = strip.getByRole("button", { name: /Welcome, start/ });
  const firstChip = firstBody.locator("..");
  const beforeMove = Number(await firstChip.getAttribute("data-start-ms"));
  await dragPointer(page, firstBody, 13, 100, 104, { altKey: true });
  await expect(firstChip).not.toHaveAttribute("data-start-ms", String(beforeMove));

  const firstStart = strip.getByRole("slider", { name: "Start boundary for Welcome" });
  const beforeStartResize = Number(await firstStart.getAttribute("aria-valuenow"));
  await dragPointer(page, firstStart, 14, 100, 102, { altKey: true });
  await expect(firstStart).not.toHaveAttribute("aria-valuenow", String(beforeStartResize));

  const lastEnd = strip.getByRole("slider", { name: "End boundary for Cosmetics.lk" });
  const beforeEndResize = Number(await lastEnd.getAttribute("aria-valuenow"));
  await dragPointer(page, lastEnd, 15, 100, 98, { altKey: true });
  await expect(lastEnd).not.toHaveAttribute("aria-valuenow", String(beforeEndResize));

  const changed = Number(await firstEnd.getAttribute("aria-valuenow"));
  await firstEnd.dispatchEvent("pointerdown", {
    pointerId: 12, clientX: 100, button: 0, altKey: true,
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointermove", {
    pointerId: 12, clientX: 92, altKey: true, bubbles: true,
  })));
  await page.waitForTimeout(100);
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.dispatchEvent(new PointerEvent("pointerup", {
    pointerId: 12, clientX: 92, altKey: true, bubbles: true,
  })));
  await expect(firstEnd).toHaveAttribute("aria-valuenow", String(changed));
});

test("word strip exposes keyboard handles and offset-speed ghost guidance", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("button", { name: /Caption 1:/ }).click();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.getByRole("button", { name: "Zoom in timeline" }).click();
  }
  const strip = page.locator(".cd-word-strip");
  const firstWord = strip.getByRole("button", { name: /Welcome, start/ });
  await firstWord.focus();
  await page.keyboard.press("Tab");
  await expect(strip.getByRole("slider", { name: "Start boundary for Welcome" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(strip.getByRole("slider", { name: "End boundary for Welcome" })).toBeFocused();

  await page.getByRole("tab", { name: "Display" }).click();
  await page.getByLabel("Offset (ms)", { exact: true }).fill("100");
  await expect(strip.getByText(
    "Offset +100 ms, speed 1.00× is applied after these edits.",
  )).toBeVisible();
  await expect(strip.locator(".cd-word-chip-ghost")).toHaveCount(3);
});

test("word strip completes move, edge resize and linked-boundary edits from the keyboard", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("button", { name: /Caption 1:/ }).click();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.getByRole("button", { name: "Zoom in timeline" }).click();
  }
  const strip = page.locator(".cd-word-strip");
  const firstEnd = strip.getByRole("slider", { name: "End boundary for Welcome" });
  await firstEnd.press("Shift+ArrowLeft");
  const firstWord = strip.getByRole("button", { name: /Welcome, start/ });
  const firstChip = firstWord.locator("..");
  const movedStart = Number(await firstChip.getAttribute("data-start-ms"));
  await firstWord.press("ArrowRight");
  await expect(firstChip).toHaveAttribute("data-start-ms", String(movedStart + 10));
  const firstStart = strip.getByRole("slider", { name: "Start boundary for Welcome" });
  const resizedStart = Number(await firstStart.getAttribute("aria-valuenow"));
  await firstStart.press("ArrowRight");
  await expect(firstStart).toHaveAttribute("aria-valuenow", String(resizedStart + 10));
  const lastEnd = strip.getByRole("slider", { name: "End boundary for Cosmetics.lk" });
  const resizedEnd = Number(await lastEnd.getAttribute("aria-valuenow"));
  await lastEnd.press("ArrowLeft");
  await expect(lastEnd).toHaveAttribute("aria-valuenow", String(resizedEnd - 10));
  await expect(strip.locator(".cd-word-strip-error")).toContainText(/start .* ms.*end .* ms/u);

  await strip.getByRole("button", { name: "Reset word timing" }).click();
  const linkedEnd = strip.getByRole("slider", { name: "End boundary for Welcome" });
  const nextStart = strip.getByRole("slider", { name: "Start boundary for to" });
  const linkedBefore = Number(await linkedEnd.getAttribute("aria-valuenow"));
  await linkedEnd.press("ArrowLeft");
  await expect(linkedEnd).toHaveAttribute("aria-valuenow", String(linkedBefore - 10));
  await expect(nextStart).toHaveAttribute("aria-valuenow", String(linkedBefore - 10));
});

test("word strip snaps to playhead and neighboring words and reports golden waveform edges", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await page.getByRole("button", { name: /Caption 2:/ }).click();
  for (let attempt = 0; attempt < 4; attempt += 1) {
    await page.getByRole("button", { name: "Zoom in timeline" }).click();
  }
  await expect(page.locator('[data-waveform-status="ready"]')).toBeVisible();
  const strip = page.locator(".cd-word-strip");
  const moveOnly = async (target: Locator, pointerId: number, fromX: number, toX: number,
    modifiers: Readonly<{ altKey?: boolean }> = {}) => {
    await target.dispatchEvent("pointerdown", { pointerId, clientX: fromX, button: 0, ...modifiers });
    await page.evaluate(({ id, x, alt }) => window.dispatchEvent(new PointerEvent("pointermove", {
      pointerId: id, clientX: x, altKey: alt, bubbles: true,
    })), { id: pointerId, x: toX, alt: modifiers.altKey ?? false });
  };

  const firstStart = strip.getByRole("slider", { name: /^Start boundary for / }).first();
  await moveOnly(firstStart, 40, 100, 102);
  await expect(strip.getByText("Snapped to playhead.")).toBeVisible();
  await page.keyboard.press("Escape");

  const firstEnd = strip.getByRole("slider", { name: /^End boundary for / }).first();
  const firstChipForSnap = strip.locator(".cd-word-chip").first();
  const secondChipForSnap = strip.locator(".cd-word-chip").nth(1);
  const firstStartMs = Number(await firstChipForSnap.getAttribute("data-start-ms"));
  const firstEndMs = Number(await firstChipForSnap.getAttribute("data-end-ms"));
  const secondEndMs = Number(await secondChipForSnap.getAttribute("data-end-ms"));
  const firstBox = await firstChipForSnap.boundingBox();
  expect(firstBox).not.toBeNull();
  const pixelsPerMs = firstBox!.width / (firstEndMs - firstStartMs);
  await moveOnly(firstEnd, 41, 100, 100 + (secondEndMs - firstEndMs) * pixelsPerMs - 2);
  await expect(strip.getByText("Snapped to neighbor.")).toBeVisible();
  await page.keyboard.press("Escape");

  const edges = (await strip.getAttribute("data-speech-edges"))
    ?.split(",").filter(Boolean).map(Number) ?? [];
  expect(edges).toEqual([0, 18_368]);

  await moveOnly(firstEnd, 42, 100, 102, { altKey: true });
  await expect(strip.getByText(/Snapped to/u)).toHaveCount(0);
  await page.keyboard.press("Escape");
});

for (const theme of ["light", "dark"] as const) {
  test(`word timing strip visual ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("captiondeck-theme", value), theme);
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
    await page.getByRole("button", { name: /Caption 2:/ }).click();
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await page.getByRole("button", { name: "Zoom in timeline" }).click();
    }
    await expect(page.locator('[data-waveform-status="ready"]')).toBeVisible();
    await expect(page.locator(".cd-timeline-viewport")).toHaveScreenshot(
      `word-timing-strip-${theme}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
  });
}

test("range selection previews and applies one undoable timing edit", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  const first = page.getByRole("button", { name: /Caption 1:/ });
  const second = page.getByRole("button", { name: /Caption 2:/ });
  await first.click();
  await second.click({ modifiers: ["Shift"] });

  await expect(page.getByRole("heading", { name: "Range timing" })).toBeVisible();
  await expect(page.getByText(/2 captions selected/)).toBeVisible();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(second).toHaveAttribute("aria-pressed", "true");
  const firstStart = Number(await first.getAttribute("data-start-ms"));
  const secondStart = Number(await second.getAttribute("data-start-ms"));

  await page.getByRole("button", { name: "100 ms" }).click();
  await expect(page.locator(".cd-timeline-cue-ghost")).toHaveCount(2);
  await expect(first).toHaveAttribute("data-start-ms", String(firstStart + 100));
  await page.getByRole("button", { name: "Cancel preview" }).click();
  await expect(first).toHaveAttribute("data-start-ms", String(firstStart));

  await page.getByRole("button", { name: "100 ms" }).click();
  await page.getByRole("button", { name: "Apply" }).click();
  await expect(first).toHaveAttribute("data-start-ms", String(firstStart + 100));
  await expect(second).toHaveAttribute("data-start-ms", String(secondStart + 100));
  await expect(page.getByRole("region", { name: "Range timing" }).getByRole("status"))
    .toContainText("2 captions shifted as one edit");
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(first).toHaveAttribute("data-start-ms", String(firstStart));
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Range timing" })).toHaveCount(0);
});

test("range disappears when one of its source cues is deleted", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  const first = page.getByRole("button", { name: /Caption 1:/ });
  const second = page.getByRole("button", { name: /Caption 2:/ });
  await first.click();
  await second.click({ modifiers: ["Shift"] });
  await expect(page.getByRole("heading", { name: "Range timing" })).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Range timing" })).toHaveCount(0);
});

for (const theme of ["light", "dark"] as const) {
  test(`range timing visual ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("captiondeck-theme", value), theme);
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
    await page.getByRole("button", { name: /Caption 1:/ }).click();
    await page.getByRole("button", { name: /Caption 2:/ }).click({ modifiers: ["Shift"] });
    await page.getByRole("button", { name: "30 ms", exact: true }).click();
    await expect(page.locator(".cd-range-timing-panel")).toHaveScreenshot(
      `range-timing-${theme}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
  });
}

test("selected caption timing fields commit, cancel, step, and reset accessibly", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("button", { name: /Caption 1:/ }).click();

  const start = page.getByLabel("Caption start time");
  const end = page.getByLabel("Caption end time");
  await expect(start).toHaveValue("0.000");
  await start.fill("0.100");
  await start.press("Escape");
  await expect(start).toHaveValue("0.000");

  await start.press("ArrowUp");
  await expect(start).toHaveValue("0.030");
  await end.fill("2.400");
  await end.press("Enter");
  await expect(page.getByRole("button", { name: "Reset timing" })).toBeEnabled();
  await page.getByRole("button", { name: "Reset timing" }).click();
  await expect(start).toHaveValue("0.000");
  await expect(end).toHaveValue("2.500");
  await expect(page.getByRole("button", { name: "Reset timing" })).toBeDisabled();
});

test("long caption auto-split previews and applies as one undo step", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await expect(page.getByRole("button", { name: "Import SRT" })).toBeEnabled();
  const longText = Array.from({ length: 51 }, () => "a").join(" ");
  await page.getByLabel("Choose SRT file").setInputFiles({
    name: "long.srt",
    mimeType: "application/x-subrip",
    buffer: Buffer.from(`1\n00:00:00,000 --> 00:00:03,000\n${longText}\n`, "utf8"),
  });
  await page.getByRole("dialog", { name: "Preview Unicode SRT import" })
    .getByRole("button", { name: "Replace existing captions" }).click();
  await expect(page.getByText("This caption has 101 characters. The limit is 100.", { exact: false }))
    .toBeVisible();
  await page.getByRole("button", { name: "Auto-split long caption" }).click();
  const dialog = page.getByRole("dialog", { name: "Auto-split long caption" });
  await expect(dialog.getByRole("listitem")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Apply split" }).click();
  await expect(page.locator(".cd-caption-item")).toHaveCount(2);
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(page.locator(".cd-caption-item")).toHaveCount(1);
  await expect(page.locator(".cd-caption-input")).toHaveValue(longText);
});

test("Remove All confirms once and restores all captions with one undo", async ({
  page,
}) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');

  await page.getByRole("button", { name: "Remove All Captions" }).click();
  const dialog = page.getByRole("dialog", { name: "Remove all captions?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Remove All", exact: true }).click();
  await expect(page.locator(".cd-caption-item")).toHaveCount(0);

  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(page.locator(".cd-caption-item")).toHaveCount(2);
});

test("top bar account menu supports keyboard access without duplicating history controls", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "Redo" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Close Captions panel/u })).toBeHidden();

  const account = page.getByRole("button", { name: "Account menu" });
  await account.click();
  const menu = page.getByRole("menu", { name: "Account options" });
  await expect(menu).toContainText("staff@captiondeck.test");
  await expect(menu.getByRole("menuitem", { name: "Sign out" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await expect(account).toBeFocused();
});

test("Unicode SRT preview replaces captions only after confirmation and undoes once", async ({
  page,
}) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await expect(page.getByRole("radio", { name: "Unicode" })).toBeChecked();
  await expect(page.getByRole("button", { name: "Import SRT" })).toBeEnabled();

  await page.getByLabel("Choose SRT file").setInputFiles({
    name: "unicode.srt",
    mimeType: "application/x-subrip",
    buffer: Buffer.from(
      "1\r\n00:00:00,000 --> 00:00:01,000\r\nක්‍රීම‍ English 😀\r\n",
      "utf8",
    ),
  });
  const dialog = page.getByRole("dialog", { name: "Preview Unicode SRT import" });
  await expect(dialog).toContainText("1 cues");
  await expect(page.locator(".cd-caption-item")).toHaveCount(2);

  await dialog.getByRole("button", { name: "Replace existing captions" }).click();
  await expect(page.locator(".cd-caption-input")).toHaveValue("ක්‍රීම‍ English 😀");
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(page.locator(".cd-caption-item")).toHaveCount(2);
});

for (const theme of ["light", "dark"] as const) {
  test(`top bar visual ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("captiondeck-theme", value), theme);
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    await expect(page.locator(".cd-topbar")).toHaveScreenshot(
      `top-bar-${theme}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
  });

  test(`captions inspector visual ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("captiondeck-theme", value), theme);
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    await expect(page.locator(".cd-inspector-panel")).toHaveScreenshot(
      `caption-captions-inspector-${theme}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
  });

  test(`timeline visual ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("captiondeck-theme", value), theme);
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    await page.getByRole("button", { name: /Caption 1:/ }).click();
    await expect(page.locator(".cd-timeline-shell")).toHaveScreenshot(
      `timeline-${theme}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
  });

  test(`waveform visual ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("captiondeck-theme", value), theme);
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
    await expect(page.locator('[data-waveform-status="ready"]')).toBeVisible();
    await expect(page.getByRole("img", { name: /Audio waveform with/ })).toBeVisible();
    await expect(page.locator(".cd-timeline-shell")).toHaveScreenshot(
      `waveform-${theme}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
  });

  test(`position inspector visual ${theme}`, async ({ page }) => {
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("captiondeck-theme", selectedTheme);
    }, theme);
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    await page.getByRole("tab", { name: "Position" }).click();
    await expect(page.locator(".cd-inspector-panel")).toHaveScreenshot(
      `caption-position-inspector-${theme}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
  });

  test(`display inspector visual ${theme}`, async ({ page }) => {
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("captiondeck-theme", selectedTheme);
    }, theme);
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    await page.getByRole("tab", { name: "Display" }).click();
    await expect(page.locator(".cd-inspector-panel")).toHaveScreenshot(
      `caption-display-inspector-${theme}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
    await expect(page.locator(".cd-word-timing")).toHaveScreenshot(
      `caption-word-timing-${theme}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
  });

  test(`display sweep inspector visual ${theme}`, async ({ page }) => {
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("captiondeck-theme", selectedTheme);
    }, theme);
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    await page.getByRole("tab", { name: "Display" }).click();
    await page.getByText("Sweep", { exact: true }).click();
    await expect(page.locator(".cd-inspector-panel")).toHaveScreenshot(
      `caption-display-sweep-inspector-${theme}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
  });

  test(`transitions inspector visual ${theme}`, async ({ page }) => {
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("captiondeck-theme", selectedTheme);
    }, theme);
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    await page.getByRole("tab", { name: "Transitions" }).click();
    await page.getByLabel("Reduced-motion preview").check();
    await expect(page.locator(".cd-inspector-panel")).toHaveScreenshot(
      `caption-transitions-inspector-${theme}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
  });
}

test("Display owns the single grouping control and supports keyboard swatch selection", async ({
  page,
}) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("button", { name: /Caption 1:/ }).click();
  await expect(page.getByRole("radiogroup", { name: "Word grouping" }))
    .toHaveCount(0);
  await page.getByRole("tab", { name: "Display" }).click();
  const selectedScope = page.getByRole("radio", { name: "Selected cue" });
  await selectedScope.focus();
  await selectedScope.press("Space");
  await expect(selectedScope).toBeChecked();
  await expect(page.getByText("This cue currently uses the Global highlight settings."))
    .toBeVisible();
  await expect(page.getByRole("radiogroup", { name: "Word grouping" }))
    .toHaveCount(1);
  const green = page.getByRole("button", { name: "Green active-word color" });
  await green.focus();
  await green.press("Enter");
  await expect(green).toHaveAttribute("aria-pressed", "true");
  const sweep = page.getByRole("radio", { name: "Sweep" });
  await sweep.focus();
  await sweep.press("Space");
  await expect(sweep).toBeChecked();
  const rtl = page.getByRole("radio", { name: "Right to left" });
  await rtl.focus();
  await rtl.press("Space");
  await expect(rtl).toBeChecked();
  await expect(page.getByLabel("Sweep base color")).toBeDisabled();
  await page.getByLabel("Match caption fill").uncheck();
  await expect(page.getByLabel("Sweep base color")).toBeEnabled();
  const softness = page.getByRole("slider", { name: /Edge softness:/ });
  await softness.focus();
  await softness.press("ArrowRight");
  await expect(softness).toHaveValue("0.05");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(softness).toHaveValue("0");
  await page.getByRole("button", { name: "Redo" }).click();
  await expect(softness).toHaveValue("0.05");
  const activeWord = page.getByRole("radio", { name: "Active word" });
  await activeWord.focus();
  await activeWord.press("Space");
  await expect(page.getByRole("radio", { name: "Gradient — after export parity" }))
    .toBeDisabled();
});

test("labels approximate timing for the visible cue", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles(
    "tests/fixtures/sample.mp4",
  );
  await expect(page.locator(".cd-approximate-timing-label")).toHaveCount(0);
  await expect(page.getByText("Word timing", { exact: true })).toHaveAttribute("title", "Approximate word timing");
});

test("transition cards, scope, sliders and reduced-motion preview are keyboard operable", async ({
  page,
}) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("button", { name: /Caption 1:/ }).click();
  await page.getByRole("tab", { name: "Transitions" }).click();
  const swing = page.getByRole("button", { name: "Swing caption entrance" });
  await swing.focus();
  await swing.press("Enter");
  await expect(swing).toHaveAttribute("aria-pressed", "true");
  const speed = page.getByRole("slider", { name: /Animation speed/ });
  await speed.focus();
  await speed.press("ArrowRight");
  await expect(speed).toHaveValue("1.1");
  await expect(page.getByText("1.1x", { exact: true })).toBeVisible();
  await page.locator('label[for="caption-transition-scope-selected"]').click();
  await page.getByRole("button", { name: "Slide up caption entrance" }).click();
  await expect(page.getByRole("button", {
    name: "Slide up caption entrance, selected",
  })).toBeVisible();
  await page.getByLabel("Reduced-motion preview").check();
  await expect(page.getByText(/Exported MP4 files always use/u)).toBeVisible();
  await page.getByRole("button", { name: "Reset selected cue" }).click();
  await expect(page.getByRole("button", {
    name: "Swing caption entrance, selected",
  })).toBeVisible();
  await page.locator('label[for="caption-transition-scope-global"]').click();
  await page.getByRole("button", { name: "Reset Global" }).click();
  await expect(page.getByRole("button", { name: "None caption entrance, selected" }))
    .toBeVisible();
});

test("position presets and sliders expose live values and keyboard control", async ({
  page,
}) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("tab", { name: "Position" }).click();
  const x = page.getByRole("slider", { name: /X position/ });
  const y = page.getByRole("slider", { name: /Y position/ });
  await expect(x).toHaveValue("50");
  await expect(y).toHaveValue("72");
  await page.getByRole("button", { name: "Top" }).click();
  await expect(y).toHaveValue("20");
  await x.focus();
  await x.press("ArrowRight");
  await expect(x).toHaveValue("51");
  await expect(page.getByText("51%")).toBeVisible();
  await expect(page.getByLabel("Keep the complete caption inside the frame"))
    .toBeChecked();

  await page.getByRole("button", { name: /Caption 1:/ }).click();
  await page.getByLabel("Position scope").getByText("Selected caption").click();
  await page.getByRole("button", { name: "Center" }).click();
  await expect(page.getByText("This caption has a position override.")).toBeVisible();
  await page.getByRole("button", { name: "Reset to global" }).click();
  await expect(page.getByText("This caption has a position override.")).toHaveCount(0);
});

test("timeline ruler seeks accessibly and wheel zoom remains pointer anchored", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  const viewport = page.locator(".cd-timeline-viewport");
  const ruler = page.getByRole("slider", { name: "Timeline seek" });
  await ruler.click({ position: { x: 120, y: 10 } });
  await expect(ruler).not.toHaveAttribute("aria-valuenow", "0");
  await ruler.focus();
  const beforeKeyboard = Number(await ruler.getAttribute("aria-valuenow"));
  await ruler.press("ArrowRight");
  await expect(ruler).toHaveAttribute("aria-valuenow", String(beforeKeyboard + 100));

  await viewport.evaluate((element) => { element.scrollLeft = 160; });
  const bounds = await viewport.boundingBox();
  if (!bounds) throw new Error("Timeline viewport bounds unavailable");
  const pointerX = Math.min(240, bounds.width / 2);
  const before = await viewport.evaluate((element, x) => ({
    scrollLeft: element.scrollLeft,
    zoom: Number((element.closest(".cd-timeline-shell")?.querySelector(".cd-timeline-zoom")?.textContent ?? "100").replace("%", "")) / 100,
    x,
  }), pointerX);
  await page.mouse.move(bounds.x + pointerX, bounds.y + 40);
  await page.mouse.wheel(0, -100);
  await expect(page.locator(".cd-timeline-zoom")).not.toHaveText("100%");
  const after = await viewport.evaluate((element, x) => ({
    scrollLeft: element.scrollLeft,
    zoom: Number((element.closest(".cd-timeline-shell")?.querySelector(".cd-timeline-zoom")?.textContent ?? "100").replace("%", "")) / 100,
    x,
  }), pointerX);
  const beforeTime = (before.scrollLeft + before.x) / (48 * before.zoom);
  const afterTime = (after.scrollLeft + after.x) / (48 * after.zoom);
  expect(Math.abs(beforeTime - afterTime)).toBeLessThan(0.05);

  const wave = page.getByRole("img", { name: /Audio waveform with/ });
  await expect(wave).toHaveAttribute("data-pixels-per-ms", String(48 * after.zoom / 1_000));
  const beforePan = await viewport.evaluate((element) => element.scrollLeft);
  await page.keyboard.down("Shift");
  await page.mouse.wheel(0, 80);
  await page.keyboard.up("Shift");
  expect(await viewport.evaluate((element) => element.scrollLeft)).toBeGreaterThan(beforePan);
  await page.getByRole("button", { name: "Zoom in timeline" }).click();
  await expect(page.locator(".cd-timeline-zoom")).not.toHaveText(`${Math.round(after.zoom * 100)}%`);
  const zoomAfterButton = await page.locator(".cd-timeline-zoom").textContent();
  await page.getByRole("button", { name: "Zoom out timeline" }).click();
  await expect(page.locator(".cd-timeline-zoom")).not.toHaveText(zoomAfterButton ?? "");
});

test("video-stage drag commits to the selected caption position scope", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await page.getByRole("button", { name: /Caption 1:/ }).click();
  await page.getByRole("tab", { name: "Position" }).click();
  await page.getByLabel("Position scope").getByText("Selected caption").click();
  const canvas = page.locator(".cd-video-canvas");
  const bounds = await canvas.boundingBox();
  if (!bounds) throw new Error("Caption preview bounds unavailable");
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.35, bounds.y + bounds.height * 0.4);
  await page.mouse.up();
  await expect(page.getByText("This caption has a position override.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).first().click();
  await expect(page.getByText("This caption has a position override.")).toHaveCount(0);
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

test("unsupported and unreadable files reach actionable states", async ({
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
  await expect(page.locator('[data-editor-state="video-unsupported"]')).toContainText(
    "not a readable video",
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

for (const theme of ["light", "dark"] as const) {
  test(`caption style inspector sub-tabs visual ${theme}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((selectedTheme) => {
      localStorage.setItem("captiondeck-theme", selectedTheme);
    }, theme);
    await page.route("**/api/caption-presets", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ presets: [] }),
      });
    });
    await page.goto(EDITOR_URL);
    await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
    await page.getByRole("tab", { name: "Styles" }).click();
    const sectionControl = page.getByRole("radiogroup", { name: "Caption style section" });
    for (const section of ["Templates", "Styles", "Fonts", "Presets"] as const) {
      if (section !== "Templates") await sectionControl.getByText(section, { exact: true }).click();
      if (section === "Templates") {
        await page.locator(".cd-template-card").last().scrollIntoViewIfNeeded();
      }
      if (section === "Fonts") {
        await expect(page.getByRole("radiogroup", { name: "English font" })).toBeVisible();
        await expect(page.getByRole("radiogroup", { name: "Sinhala font" })).toBeVisible();
      }
      if (section === "Presets") await expect(page.getByText("No saved presets yet.")).toBeVisible();
      await expect(page.locator(".cd-inspector-panel")).toHaveScreenshot(
        `caption-${section.toLowerCase()}-inspector-${theme}.png`,
        { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
      );
    }
  });
}

test("Styles sections support keyboard collapse and gate background details", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("tab", { name: "Styles" }).click();
  await page.getByRole("radiogroup", { name: "Caption style section" })
    .getByText("Styles", { exact: true }).click();

  const textSection = page.getByRole("button", { name: "Text" });
  await textSection.focus();
  await page.keyboard.press("Enter");
  await expect(textSection).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByLabel("Size: 0.055")).toBeHidden();
  await textSection.press("Enter");
  await expect(textSection).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Size: 0.055")).toBeVisible();

  const backgroundSection = page.getByRole("button", { name: "Background" });
  await backgroundSection.click();
  await expect(page.getByLabel("Background color")).toBeDisabled();
  await expect(page.getByLabel("Background opacity: 0.65")).toBeDisabled();
  await page.getByRole("combobox", { name: "Background" }).selectOption("box");
  await expect(page.getByLabel("Background color")).toBeEnabled();
  await expect(page.getByLabel("Background opacity: 0.65")).toBeEnabled();
});

test("the expanded template catalog scrolls to every built-in template", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.getByRole("tab", { name: "Styles" }).click();

  const grid = page.locator(".cd-template-grid");
  await expect(grid.locator(".cd-template-card")).toHaveCount(32);
  expect(await grid.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);

  const lastTemplate = page.getByRole("button", {
    name: "Apply CaptionDeck Voice Sweep Box template",
  });
  await lastTemplate.scrollIntoViewIfNeeded();
  await expect(lastTemplate).toBeVisible();
});

test("Voice Sweep templates, variants and reset preserve the keyboard path", async ({ page }) => {
  await page.goto(EDITOR_URL);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  for (const name of ["CaptionDeck Voice Sweep", "CaptionDeck Voice Sweep Box"]) {
    await page.getByRole("tab", { name: "Styles", exact: true }).click();
    const apply = page.getByRole("button", { name: `Apply ${name} template`, exact: true });
    await apply.scrollIntoViewIfNeeded();
    await apply.focus();
    await page.keyboard.press("Enter");
    await expect(apply).toHaveAttribute("aria-pressed", "true");
    const variant = page.getByRole("button", { name: `Apply Rose colors to ${name}`, exact: true });
    await variant.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("highlight", { exact: true })).toHaveValue("#ff5d9e");
    await page.getByRole("button", { name: "Reset template colors" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByLabel("highlight", { exact: true })).toHaveValue(name.endsWith("Box") ? "#ff8a3d" : "#f5c542");
    await page.getByRole("tab", { name: "Display", exact: true }).click();
    await expect(page.getByRole("radio", { name: "Sweep", exact: true })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Match caption fill" })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Keep completed words filled" })).toBeChecked();
    await expect(page.getByRole("radio", { name: "Left to right", exact: true })).toBeChecked();
    await expect(page.getByLabel(/Edge softness:/)).toHaveValue(name.endsWith("Box") ? "0.1" : "0.05");
  }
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
