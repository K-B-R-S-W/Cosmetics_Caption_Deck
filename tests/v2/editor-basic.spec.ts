import fs from "node:fs/promises";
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
  // The shared config opens Advanced; this file is about Basic. Seed once per tab, so a
  // switch to Advanced followed by a reload is not undone.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("basic-seeded")) return;
    sessionStorage.setItem("basic-seeded", "1");
    localStorage.setItem("captiondeck:editor-mode", "basic");
  });
  await openPersistenceProject(page);
});

const rail = (page: Page) => page.getByRole("navigation", { name: "Editor tools" });
const open = (page: Page, tool: "Style" | "Customize" | "Correct") =>
  rail(page).getByRole("button", { name: tool, exact: true }).click();
const mode = (page: Page, name: "Basic" | "Advanced") =>
  page.getByRole("group", { name: "Editor mode" }).getByRole("button", { name, exact: true }).click();
const caption = (page: Page) => page.getByLabel("Caption 1 text", { exact: true });
const attachVideo = async (page: Page) => {
  // Playwright's WebKit on Windows has no WebCodecs, so it cannot read any video; Safari 16.4+ can.
  test.skip(await page.evaluate(() => typeof (globalThis as { VideoDecoder?: unknown }).VideoDecoder === "undefined"), "this test browser has no WebCodecs");
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
};

test("Basic: Correct, Highlights, Style, Customize in order; opens on styles; no timeline", async ({ page }) => {
  await expect(rail(page).getByRole("button", { name: /^(Correct|Highlights|Style|Customize)$/ })).toHaveText(["Correct", "Highlights", "Style", "Customize"]);
  await expect(page.getByRole("heading", { name: "Choose a style" })).toBeVisible();
  await expect(page.locator(".cd-timeline-cue")).toHaveCount(0);
  await expect(page.getByRole("group", { name: "Editor view" })).toHaveCount(0);
});

test("six recommended styles, with the rest behind All styles", async ({ page }) => {
  const cards = page.getByRole("button", { name: /^Use .+ style$/ });
  await expect(cards).toHaveCount(6);
  await page.getByRole("button", { name: /^All styles/ }).click();
  expect(await cards.count()).toBeGreaterThan(6);
  await page.getByRole("button", { name: "Show fewer" }).click();
  await expect(cards).toHaveCount(6);
});

test("choosing a style is one undo step", async ({ page }) => {
  const card = page.getByRole("button", { name: "Use Cyan Box style" });
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await undo.click();
  await expect(undo).toBeDisabled();
});

test("Customize: text colour, highlight, position and size", async ({ page }) => {
  await open(page, "Customize");
  const green = page.getByRole("button", { name: "Green text colour" });
  await green.click();
  await expect(green).toHaveAttribute("aria-pressed", "true");

  const toggle = page.getByLabel("Highlight each word as it is said");
  await toggle.setChecked(true);
  await expect(page.getByRole("button", { name: "Gold highlight colour" })).toBeVisible();
  await page.getByRole("button", { name: "Gold highlight colour" }).click();
  await expect(page.getByRole("button", { name: "Gold highlight colour" })).toHaveAttribute("aria-pressed", "true");
  await toggle.setChecked(false);
  await expect(page.getByRole("button", { name: "Gold highlight colour" })).toHaveCount(0);

  const top = page.getByRole("button", { name: "Top", exact: true });
  await top.click();
  await expect(top).toHaveAttribute("aria-pressed", "true");

  const size = page.getByLabel("Caption size");
  await size.fill("0.08");
  await expect(page.locator("output", { hasText: "8%" })).toBeVisible();
});

test("a text colour replaces a style's first-word colour", async ({ page }) => {
  await page.getByRole("button", { name: /^All styles/ }).click();
  await page.getByRole("button", { name: /^Use .+ style$/ }).last().click();
  await open(page, "Customize");
  await page.getByRole("button", { name: "White text colour" }).click();
  await mode(page, "Advanced");
  await rail(page).getByRole("button", { name: "Style", exact: true }).click();
  await page.locator("#cd-advanced-panel").getByRole("button", { name: "Colours", exact: true }).click();
  for (const name of ["Separate Sinhala color", "Separate English color", "First-word accent"])
    await expect(page.getByLabel(name, { exact: true }).and(page.locator('[type="checkbox"]'))).not.toBeChecked();
});

test("Correct shows the lines first, with the other tools tucked away", async ({ page }) => {
  await open(page, "Correct");
  await expect(caption(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Play caption 1" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Remove All Captions" })).toBeHidden();
  await page.getByText("More caption tools").click();
  await expect(page.getByRole("button", { name: "Remove All Captions" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Legacy FM FM Abhaya" })).toBeVisible();
});

test("playing a line stops at the end of that line", async ({ page }) => {
  await attachVideo(page);
  await open(page, "Correct");
  const play = page.getByRole("button", { name: "Play caption 1" });
  await expect(play).toBeEnabled();
  const end = parseFloat((await page.locator(".cd-caption-timing span").first().innerText()).split("→")[1]);
  const video = page.locator("video");
  const length = await video.evaluate((v: HTMLVideoElement) => v.duration);
  test.skip(end >= length - 0.2, "the fixture caption runs to the end of the fixture video");
  await play.click();
  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.paused && v.currentTime > 0), { timeout: 15_000 }).toBe(true);
  const stopped = await video.evaluate((v: HTMLVideoElement) => v.currentTime);
  expect(stopped).toBeGreaterThanOrEqual(end - 0.05);
  expect(stopped).toBeLessThan(end + 0.5);
});

test("edits survive switching modes, and the mode survives a reload", async ({ page }) => {
  await open(page, "Correct");
  await caption(page).fill("Fixed in Basic");
  await caption(page).blur();
  await mode(page, "Advanced");
  await expect(page.locator(".cd-timeline-cue").first()).toBeVisible();
  await expect(caption(page)).toHaveValue("Fixed in Basic");
  await caption(page).fill("Fixed in Advanced");
  await caption(page).blur();
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved");
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByRole("button", { name: "Advanced", exact: true })).toHaveAttribute("aria-pressed", "true");
  await mode(page, "Basic");
  await open(page, "Correct");
  await expect(caption(page)).toHaveValue("Fixed in Advanced");
});

test("the attached video is not reloaded by switching modes", async ({ page }) => {
  await attachVideo(page);
  const video = page.locator("video");
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeEnabled();
  await video.evaluate((v: HTMLVideoElement) => { v.dataset.same = "yes"; });
  await mode(page, "Advanced");
  await expect(video).toHaveAttribute("data-same", "yes");
  await mode(page, "Basic");
  await expect(video).toHaveAttribute("data-same", "yes");
});

test("subtitle files download from the export dialog", async ({ page }) => {
  await attachVideo(page);
  await page.getByRole("button", { name: "Export MP4" }).click();
  const dialog = page.getByRole("dialog", { name: /^Export( MP4)?$/ });
  for (const extension of ["srt", "txt"]) {
    const pending = page.waitForEvent("download");
    await dialog.getByRole("button", { name: `Download .${extension}` }).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe(`Persistence project.${extension}`);
    expect((await fs.readFile((await file.path())!, "utf8")).length).toBeGreaterThan(0);
  }
});

test("video to finished MP4 without opening Advanced", async ({ page }) => {
  test.setTimeout(180_000);
  await attachVideo(page);
  await page.getByRole("button", { name: "Use Clean style" }).click();
  await open(page, "Customize");
  await page.getByRole("button", { name: "Bottom", exact: true }).click();
  await open(page, "Correct");
  await caption(page).fill("Exported from Basic");
  await caption(page).blur();
  await page.getByRole("button", { name: "Export MP4" }).click();
  await page.getByRole("dialog", { name: /^Export( MP4)?$/ }).getByRole("button", { name: "Export", exact: true }).click();
  await expect(page.getByText(/Video exported|Export complete|exported/i).first()).toBeVisible({ timeout: 150_000 });
  // The toast is the only thing that announces a finished export.
  await expect(page.getByText(/Reloading discards this download/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download again" })).toHaveCount(0);
});
