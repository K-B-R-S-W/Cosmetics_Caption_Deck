import { test, expect, type Page } from "@playwright/test";
import {
  openPersistenceProject,
  setPersistenceFixture,
} from "../support/project-persistence-fixtures";

// Runs with NEW_UI_ENABLED=true: npm run test:e2e:v2
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ request, page }) => {
  await setPersistenceFixture(request, "current");
  await page.setViewportSize({ width: 1440, height: 900 });
  // Basic is the default editor.
  await page.addInitScript(() => localStorage.setItem("captiondeck:editor-mode", "advanced"));
  await openPersistenceProject(page);
});

const rail = (page: Page) => page.getByRole("navigation", { name: "Editor tools" });
async function open(page: Page, tool: string, section: string) {
  const button = rail(page).getByRole("button", { name: tool, exact: true });
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
  await page.locator("#cd-advanced-panel").getByRole("button", { name: section, exact: true }).click();
}
const caption = (page: Page) => page.getByLabel("Caption 1 text", { exact: true });
const attachVideo = async (page: Page) => {
  // Playwright's WebKit on Windows has no WebCodecs, so it cannot read any video; Safari 16.4+ can.
  test.skip(await page.evaluate(() => typeof (globalThis as { VideoDecoder?: unknown }).VideoDecoder === "undefined"), "this test browser has no WebCodecs");
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
};

// Phase 2 is done when nothing from the old editor has been lost in the move.
test.describe("every control from the old editor is still reachable", () => {
  test("header", async ({ page }) => {
    const header = page.getByRole("banner");
    await expect(header.getByRole("link", { name: "Go to projects" })).toHaveText("Projects");
    await expect(header.getByLabel("Project title")).toBeVisible();
    await expect(page.locator(".cd-owned-save")).toBeVisible();
    for (const name of ["Undo", "Redo", "Export MP4"])
      await expect(header.getByRole("button", { name, exact: true })).toBeVisible();
    // The account button sits at the bottom of the tool rail.
    await expect(page.getByRole("navigation", { name: "Editor tools" }).getByRole("button", { name: "Account menu", exact: true })).toBeVisible();
  });

  test("captions", async ({ page }) => {
    await open(page, "Captions", "All captions");
    for (const name of ["Transcribe Video", "+ Add Caption", "Remove All Captions", "Delete caption 1"])
      await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Unicode / English" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Legacy FM FM Abhaya" })).toBeVisible();
    await expect(caption(page)).toBeVisible();
    await open(page, "Captions", "Segmentation");
    await expect(page.locator(".cd-display-inspector")).toBeVisible();
    // Importing is a way of adding captions, so it lives with them and has no tab of its own.
    await expect(page.locator("#cd-advanced-panel").getByRole("button", { name: "Import SRT", exact: true })).toHaveCount(0);
    await open(page, "Captions", "All captions");
    await page.locator(".cd-srt-inline summary").click();
    await expect(page.getByRole("button", { name: "Choose .srt file" })).toBeVisible();
  });

  test("style", async ({ page }) => {
    await open(page, "Style", "Templates");
    await expect(page.getByRole("button", { name: "Apply CaptionDeck Clean template" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Reset template colors" })).toBeAttached();
    await open(page, "Style", "My presets");
    await expect(page.getByRole("button", { name: "Save current" })).toBeVisible();
    await open(page, "Style", "Fonts");
    await expect(page.getByRole("radiogroup", { name: "English font" })).toBeVisible();
    await expect(page.getByRole("radiogroup", { name: "Sinhala font" })).toBeAttached();
    await expect(page.getByLabel("Sinhala rendering")).toBeVisible();
    await open(page, "Style", "Size & spacing");
    for (const label of ["Size:", "Sinhala size:", "English size:", "Letter spacing:", "Line height:", "Maximum line width:", "Alignment"])
      await expect(page.locator(".cd-control-label", { hasText: label }).first()).toBeVisible();
    await open(page, "Style", "Colours");
    for (const label of ["Fill mode", "Separate Sinhala color", "Separate English color", "First-word accent"])
      await expect(page.getByText(label, { exact: true })).toBeVisible();
    await open(page, "Style", "Outline & shadow");
    for (const label of ["Outline width", "Shadow preset", "Shadow blur", "Shadow X offset", "Shadow Y offset", "Glow blur", "Glow strength"])
      await expect(page.getByLabel(label, { exact: true })).toBeVisible();
    await open(page, "Style", "Background");
    await expect(page.getByLabel("Background opacity", { exact: true })).toHaveCount(0);
    await page.getByRole("combobox", { name: "Background", exact: true }).selectOption("box");
    for (const label of ["Background color", "Background opacity", "Background padding", "Background radius"])
      await expect(page.getByLabel(label, { exact: true })).toBeVisible();
  });

  test("animation", async ({ page }) => {
    await open(page, "Animation", "Word highlight");
    for (const name of ["Off", "Active word", "Sweep"])
      await expect(page.getByRole("radiogroup", { name: "Highlight mode" }).getByText(name, { exact: true })).toBeVisible();
    await open(page, "Animation", "Entrance");
    await expect(page.locator(".cd-transition-card")).toHaveCount(22);
    await expect(page.getByLabel(/Entrance duration/)).toBeVisible();
    await expect(page.getByLabel(/Animation speed/)).toBeVisible();
    await expect(page.getByText("Reduced-motion preview")).toBeVisible();
  });

  test("position", async ({ page }) => {
    const panel = page.getByRole("complementary", { name: "Position" });
    await expect(panel.getByText(/^All .*captions?$|^The only caption$/)).toBeVisible();
    await expect(panel.locator(".cd-position-anchors button")).toHaveCount(9);
    await expect(panel.getByLabel(/X position/)).toBeVisible();
    await expect(panel.getByLabel(/Y position/)).toBeVisible();
    await expect(panel.getByText("Keep the complete caption inside the frame")).toBeVisible();
    await expect(panel.getByText("Snap near safe-zone boundaries")).toBeVisible();
  });

  test("playback and timeline", async ({ page }) => {
    await expect(page.getByText("Safe Zone")).toHaveCount(0);
    await expect(page.getByLabel("Playback speed")).toBeVisible();
    for (const name of ["Zoom out timeline", "Zoom in timeline", "Add"])
      await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
    // No row of caption buttons: the actions are keys and a right-click menu.
    await expect(page.getByRole("button", { name: "Timeline keyboard shortcuts" })).toBeVisible();
    await expect(page.locator(".cd-timeline-selection-actions")).toHaveCount(0);
    await page.locator(".cd-timeline-cue").first().click({ button: "right" });
    for (const name of ["Split at playhead", "Merge with next", "Duplicate", "Copy", "Set exact time…", "Delete"])
      await expect(page.getByRole("menuitem", { name, exact: true })).toBeVisible();
  });
});

test("an edited caption autosaves and survives a reload", async ({ page }) => {
  await caption(page).fill("Edited in the new editor");
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved");
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(caption(page)).toHaveValue("Edited in the new editor");
});

test("caption text wraps and Enter does not add a line break", async ({ page }) => {
  await expect(caption(page)).toHaveJSProperty("tagName", "TEXTAREA");
  await caption(page).fill("A much longer caption that will not fit on a single line of the panel");
  await caption(page).press("End");
  await caption(page).press("Enter");
  await expect(caption(page)).toHaveValue("A much longer caption that will not fit on a single line of the panel");
  expect((await caption(page).boundingBox())!.height).toBeGreaterThan(48);
});

test("legacy FM typing still converts to Sinhala", async ({ page }) => {
  await caption(page).fill("");
  await page.getByRole("button", { name: "Legacy FM FM Abhaya" }).click();
  await caption(page).click();
  await page.keyboard.press("l");
  await page.keyboard.press("Space");
  await expect(caption(page)).toHaveValue(/ක/);
});

test("sync moves the captions and one undo puts them back", async ({ page }) => {
  await attachVideo(page);
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeEnabled();
  const block = page.locator(".cd-timeline-cue").first();
  await open(page, "Captions", "Sync");
  const slider = page.getByLabel("Caption sync");
  const max = Number(await slider.getAttribute("max"));
  test.skip(max < 10, "fixture video leaves no room to move captions");
  await page.getByRole("button", { name: "+10 ms", exact: true }).click();
  await page.getByRole("button", { name: "Apply to all captions" }).click();
  await expect(block).toHaveAttribute("data-start-ms", "10");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(block).toHaveAttribute("data-start-ms", "0");
});

test("sync does not offer a shift that would push captions out of the video", async ({ page }) => {
  await open(page, "Captions", "Sync");
  await expect(page.getByText(/Can't move earlier/)).toBeVisible();
  await expect(page.getByRole("button", { name: "−100 ms" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Apply to all captions" })).toBeDisabled();
});

test("a placement anchor sets the position and undo restores it", async ({ page }) => {
  const anchor = page.getByRole("button", { name: "Top left", exact: true });
  await anchor.click();
  await expect(anchor).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("button", { name: "Bottom", exact: true })).toHaveAttribute("aria-pressed", "false");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(anchor).toHaveAttribute("aria-pressed", "false");
});

test("clicking the open tool slides its panel away and back", async ({ page }) => {
  const tool = rail(page).getByRole("button", { name: "Captions", exact: true });
  const panel = page.locator("#cd-advanced-panel");
  await expect(panel).toBeVisible();
  await tool.click();
  await expect(panel).not.toBeVisible();
  await tool.click();
  await expect(panel).toBeVisible();
});

test("focus view hides both panels and gives the preview the room", async ({ page }) => {
  const main = page.locator("#main-content");
  const before = (await main.boundingBox())!.width;
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await expect(page.locator("#cd-advanced-panel")).not.toBeVisible();
  await expect(page.getByRole("complementary", { name: "Position" })).not.toBeVisible();
  await expect.poll(async () => (await main.boundingBox())!.width).toBeGreaterThan(before + 500);
  await page.getByRole("button", { name: "Standard", exact: true }).click();
  await expect(page.locator("#cd-advanced-panel")).toBeVisible();
});

test("a template applies from the new style panel", async ({ page }) => {
  await open(page, "Style", "Templates");
  await page.getByRole("button", { name: "Apply CaptionDeck Clean template" }).click();
  const message = page.getByText(/Template applied as one undoable edit/);
  const toast = page.getByRole("status").filter({ has: message });
  await expect(message).toBeVisible();
  await expect.poll(async () => {
    const box = (await toast.boundingBox())!;
    return Math.abs(box.x + box.width / 2 - 720);
  }).toBeLessThan(12);
  await expect(message).toHaveCount(0, { timeout: 8000 });
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeEnabled();
});

test("a video plays in the preview and export options open", async ({ page }) => {
  await attachVideo(page);
  const canvas = page.locator(".cd-video-canvas");
  await expect(canvas).toBeVisible();
  const box = (await canvas.boundingBox())!;
  expect(box.height).toBeGreaterThan(200);
  const exportButton = page.getByRole("button", { name: "Export MP4" });
  await expect(exportButton).toBeEnabled();
  await exportButton.click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("the editor fits the window without scrolling the page", async ({ page }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
    await page.setViewportSize(viewport);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, `${viewport.width}px`).toBeLessThanOrEqual(0);
    await expect(page.locator("#main-content")).toBeInViewport();
  }
});

test("on a narrower laptop, position moves into the rail", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect(page.getByRole("complementary", { name: "Position" })).toHaveCount(0);
  await rail(page).getByRole("button", { name: "Position", exact: true }).click();
  await expect(page.locator(".cd-position-anchors button")).toHaveCount(9);
});

test("on a phone everything stacks with no sideways scroll", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(rail(page)).toBeVisible();
  const overflow = await page.locator(".cd-editor-root").evaluate((root) => root.scrollWidth - root.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
  const preview = (await page.locator(".cd-video-stage").boundingBox())!;
  const tools = (await rail(page).boundingBox())!;
  expect(tools.y).toBeGreaterThan(preview.y);
});

test("the caption right-click menu opens fully inside the window", async ({ page }) => {
  const cue = page.locator(".cd-timeline-cue").first();
  const box = (await cue.boundingBox())!;
  await cue.click({ button: "right", position: { x: Math.min(10, box.width / 2), y: box.height / 2 } });
  const menu = (await page.getByRole("menu", { name: "Caption actions" }).boundingBox())!;
  const view = page.viewportSize()!;
  expect(menu.x).toBeGreaterThanOrEqual(0);
  expect(menu.y).toBeGreaterThanOrEqual(0);
  expect(menu.x + menu.width).toBeLessThanOrEqual(view.width);
  expect(menu.y + menu.height).toBeLessThanOrEqual(view.height);
});


test.describe("Apply to", () => {
  const applyTo = (page: Page) => page.getByRole("radiogroup", { name: "Apply to" });
  test("there is one control on screen, in the open panel or in Position", async ({ page }) => {
    await open(page, "Captions", "All captions");
    await expect(applyTo(page)).toHaveCount(1);
    await expect(page.getByRole("complementary", { name: "Position" }).getByRole("radiogroup", { name: "Apply to" })).toBeVisible();
    await open(page, "Style", "Colours");
    await expect(applyTo(page)).toHaveCount(1);
    await expect(page.locator("#cd-advanced-panel").getByRole("radiogroup", { name: "Apply to" })).toBeVisible();
  });

  test("the choice carries across style, animation and position", async ({ page }) => {
    await open(page, "Style", "Size & spacing");
    await applyTo(page).getByText("This one").click();
    await expect(applyTo(page).getByRole("radio", { name: "This one" })).toBeChecked();
    await expect(page.locator("#cd-advanced-panel").getByRole("status").first()).toContainText("This one");
    await open(page, "Animation", "Entrance");
    await expect(applyTo(page).getByRole("radio", { name: "This one" })).toBeChecked();
    await expect(page.getByRole("complementary", { name: "Position" })).toContainText("This one");
  });

  test("nothing can be edited until a caption is ticked", async ({ page }) => {
    await open(page, "Style", "Size & spacing");
    await applyTo(page).getByText("Selected").click();
    const clear = page.getByRole("button", { name: "Clear", exact: true });
    if (await clear.isEnabled()) await clear.click();
    await expect(page.locator('#cd-advanced-panel [inert] input[type="range"]').first()).toBeAttached();
    await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Select all" }).click();
    await expect(page.locator('#cd-advanced-panel [inert]')).toHaveCount(0);
  });

  test("an edit to several ticked captions is one undo step", async ({ page }) => {
    await open(page, "Captions", "All captions");
    await page.locator(".cd-srt-inline summary").click();
    await page.getByLabel("Choose SRT file").setInputFiles({
      name: "two.srt",
      mimeType: "application/x-subrip",
      buffer: Buffer.from("1\n00:00:00,000 --> 00:00:01,000\nFirst\n\n2\n00:00:01,500 --> 00:00:02,500\nSecond\n"),
    });
    await page.getByRole("button", { name: /Replace existing captions|Import captions/ }).click();
    await expect(page.locator("textarea.cd-caption-input")).toHaveCount(2);

    const preset = page.getByLabel("Shadow preset", { exact: true });
    await open(page, "Style", "Outline & shadow");
    const before = await preset.inputValue();
    await applyTo(page).getByText("Selected").click();
    await page.getByRole("button", { name: "Select all" }).click();
    await preset.selectOption("strong");
    // Only the ticked captions changed; the style for all captions did not.
    await applyTo(page).getByText("All", { exact: true }).click();
    await expect(preset).toHaveValue(before);
    const cues = page.locator(".cd-timeline-cue");
    for (const index of [0, 1]) {
      await cues.nth(index).focus();
      await page.keyboard.press("Enter");
      await applyTo(page).getByText("This one").click();
      await expect(preset).toHaveValue("strong");
    }
    await page.getByRole("button", { name: "Undo", exact: true }).click();
    for (const index of [0, 1]) {
      await cues.nth(index).focus();
      await page.keyboard.press("Enter");
      await expect(preset).toHaveValue(before);
    }
  });
});

for (const colorScheme of ["dark", "light"] as const) {
  test(`the play icon stands out from its button (${colorScheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await attachVideo(page);
    const play = page.getByRole("button", { name: "Play", exact: true });
    await expect(play).toBeEnabled();
    await expect.poll(() => play.evaluate((button) => {
      const icon = getComputedStyle(button.querySelector("svg")!).color;
      return icon !== getComputedStyle(button).backgroundColor;
    })).toBe(true);
  });
}
