import { test, expect, type Locator, type Page } from "@playwright/test";
import { openPersistenceProject, setPersistenceFixture } from "../support/project-persistence-fixtures";

// A person going through the whole new editor: every rail tab, every section, every button,
// switch, chip, slider, list and field, in Advanced and in Basic, then undo and redo all of it.
// It fails on any page error, console error, or a panel that spills sideways.
test.describe.configure({ mode: "serial" });
test.setTimeout(600_000);

// Buttons that leave the editor, start work on a server, open the file picker, or wipe everything.
const SKIP = /^(Projects|Export|Export MP4|Account|Basic|Advanced|Undo|Redo)$|delete|sign out|transcribe|import|upload|replace|choose|download|make it|find them|filler|remove all|subtitle|\.srt|\.vtt|keyboard shortcuts|add caption|add$|retry|log ?out/i;

type Problems = { errors: string[]; used: number };

function watch(page: Page): Problems {
  const problems: Problems = { errors: [], used: 0 };
  page.on("pageerror", (error) => problems.errors.push(`page error: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    // The fixture project has no stored video and the test server has no storage bucket.
    if (/Failed to load resource|net::ERR|404|401|stored video|thumbnail/i.test(text)) return;
    problems.errors.push(`console: ${text}`);
  });
  return problems;
}

const panel = (page: Page) => page.locator("#cd-advanced-panel");
const rail = (page: Page) => page.getByRole("navigation", { name: "Editor tools" });
const controls = (page: Page) => page.locator('[class*="advanced-module"][class*="controls"]');

async function closeOverlays(page: Page) {
  for (let i = 0; i < 3; i += 1) {
    if (await page.locator("dialog[open], [role='menu']:visible").count() === 0) return;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  }
}

async function noSidewaysSpill(page: Page, where: string) {
  const spill = await page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('[class*="advanced-module"][class*="controls"]');
    return {
      panel: box ? box.scrollWidth - box.clientWidth : 0,
      page: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  expect(spill.panel, `${where}: panel spills sideways`).toBeLessThanOrEqual(1);
  expect(spill.page, `${where}: page spills sideways`).toBeLessThanOrEqual(1);
}

async function nameOf(control: Locator) {
  return ((await control.getAttribute("aria-label")) ?? (await control.innerText().catch(() => "")) ?? "").trim().replace(/\s+/g, " ");
}

/** Press every button in the panel once (twice for toggles), use every slider, field and list. */
async function tryEverything(page: Page, where: string, problems: Problems) {
  const scope = panel(page);
  const pressed = new Set<string>();
  for (let round = 0; round < 80; round += 1) {
    const buttons = scope.locator("button:visible:not([disabled])");
    const count = await buttons.count();
    let next: Locator | null = null;
    let label = "";
    for (let i = 0; i < count; i += 1) {
      const candidate = buttons.nth(i);
      const name = await nameOf(candidate);
      if (!name || SKIP.test(name) || pressed.has(name)) continue;
      next = candidate;
      label = name;
      break;
    }
    if (!next) break;
    pressed.add(label);
    problems.used += 1;
    await next.scrollIntoViewIfNeeded().catch(() => undefined);
    await next.click({ timeout: 3_000 }).catch(() => undefined);
    await page.waitForTimeout(120);
    await closeOverlays(page);
    expect(problems.errors, `${where} after "${label}"`).toEqual([]);
  }

  for (const toggle of await scope.locator("input[type=checkbox]:visible:not([disabled])").all()) {
    await toggle.scrollIntoViewIfNeeded().catch(() => undefined);
    await toggle.click({ timeout: 3_000 }).catch(() => undefined);
    problems.used += 1;
    await page.waitForTimeout(80);
    await toggle.click({ timeout: 3_000 }).catch(() => undefined);
  }
  for (const slider of (await scope.locator("input[type=range]:visible:not([disabled])").all()).slice(0, 30)) {
    await slider.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowLeft");
    problems.used += 1;
  }
  for (const select of (await scope.locator("select:visible:not([disabled])").all()).slice(0, 20)) {
    const options = await select.locator("option").evaluateAll((list) => list.map((option) => (option as HTMLOptionElement).value));
    if (options.length > 1) await select.selectOption(options[1]).catch(() => undefined);
  }
  for (const field of (await scope.locator("input[type=text]:visible:not([disabled]), input:not([type]):visible:not([disabled])").all()).slice(0, 10)) {
    await field.fill("Walkthrough").catch(() => undefined);
    await field.press("Tab").catch(() => undefined);
  }
  await closeOverlays(page);
  await noSidewaysSpill(page, where);
  expect(problems.errors, where).toEqual([]);
}

async function everySection(page: Page, tools: readonly string[], prefix: string, problems: Problems, act: boolean) {
  for (const tool of tools) {
    const button = rail(page).getByRole("button", { name: tool, exact: true });
    if ((await button.getAttribute("aria-pressed")) !== "true") await button.click();
    await page.waitForTimeout(250);
    const sections = panel(page).locator('[class*="subButton"]');
    const names = (await sections.allInnerTexts()).map((text) => text.trim());
    for (const section of names.length ? names : [""]) {
      if (section) await panel(page).getByRole("button", { name: section, exact: true }).click();
      await page.waitForTimeout(250);
      const where = `${prefix} ${tool}${section ? ` > ${section}` : ""}`;
      await noSidewaysSpill(page, where);
      if (act) await tryEverything(page, where, problems);
    }
  }
}

test.beforeEach(async ({ request }) => {
  await setPersistenceFixture(request, "current");
});

test("a person uses every control in Advanced and Basic without an error", async ({ page }) => {
  const problems = watch(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPersistenceProject(page);
  if (await page.evaluate(() => typeof (globalThis as { VideoDecoder?: unknown }).VideoDecoder !== "undefined")) {
    await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
    await page.waitForTimeout(1_500);
  }

  await everySection(page, ["Captions", "Style", "Animation", "Smart Styles", "Colour grade"], "Advanced", problems, true);

  // The top bar and the timeline toolbar.
  await page.getByRole("button", { name: "Keyboard shortcuts", exact: true }).click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await closeOverlays(page);
  await page.getByRole("button", { name: "Export MP4", exact: true }).click();
  await expect(page.locator("dialog[open]")).toBeVisible();
  await page.locator("dialog[open]").getByRole("button", { name: "Cancel" }).click();
  for (const name of ["Focus", "Standard"]) await page.getByRole("button", { name, exact: true }).click();
  await page.keyboard.press("Space");
  await page.keyboard.press("Space");

  // Everything done is undone and redone, as one person would after trying things out.
  const undo = page.getByRole("button", { name: "Undo" }).first();
  for (let i = 0; i < 40 && await undo.isEnabled(); i += 1) await undo.click();
  const redo = page.getByRole("button", { name: "Redo" }).first();
  for (let i = 0; i < 10 && await redo.isEnabled(); i += 1) await redo.click();
  expect(problems.errors, "undo and redo").toEqual([]);

  await page.getByRole("group", { name: "Editor mode" }).getByRole("button", { name: "Basic", exact: true }).click();
  await everySection(page, ["Correct", "Highlights", "Style", "Customize"], "Basic", problems, true);
  await page.getByRole("group", { name: "Editor mode" }).getByRole("button", { name: "Advanced", exact: true }).click();

  // A guard against the walkthrough quietly pressing nothing.
  console.log(`walkthrough used ${problems.used} controls`);
  expect(problems.used).toBeGreaterThan(200);
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved", { timeout: 20_000 });
  await page.reload();
  await expect(rail(page)).toBeVisible();
  expect(problems.errors, "after reload").toEqual([]);
});

test("every section fits a phone screen", async ({ page }) => {
  const problems = watch(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await openPersistenceProject(page);
  await everySection(page, ["Captions", "Style", "Animation", "Smart Styles", "Colour grade"], "Phone Advanced", problems, false);
  expect(problems.errors).toEqual([]);
});

test("no buttons in the top bar cover each other", async ({ page }) => {
  await openPersistenceProject(page);
  for (const width of [360, 390, 600, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    const covered = await page.locator(".cd-topbar").evaluate((bar) => {
      const boxes = [...bar.querySelectorAll("button, a")].map((el) => ({ name: el.getAttribute("aria-label") || el.textContent, box: el.getBoundingClientRect() })).filter(({ box }) => box.width > 0);
      return boxes.flatMap((a, i) => boxes.slice(i + 1).filter((b) => a.box.left < b.box.right - 1 && b.box.left < a.box.right - 1 && a.box.top < b.box.bottom - 1 && b.box.top < a.box.bottom - 1).map((b) => `${a.name} / ${b.name}`))
        .concat(boxes.filter(({ box }) => box.right > window.innerWidth + 1 || box.left < 0).map(({ name }) => `${name} off screen`));
    });
    expect(covered, `${width}px wide`).toEqual([]);
    if (process.env.SHOT) await page.screenshot({ path: `scratch/layers-live/out/shots/top-${width}.png`, clip: { x: 0, y: 0, width, height: 130 } });
  }
});

test("a click on the video changes nothing; a drag still moves the captions", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openPersistenceProject(page);
  test.skip(await page.evaluate(() => typeof (globalThis as { VideoDecoder?: unknown }).VideoDecoder === "undefined"), "this test browser has no WebCodecs");
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  const canvas = page.locator(".cd-video-canvas");
  await expect(canvas).toHaveAttribute("data-caption-drag", "enabled");
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  await expect(undo).toBeDisabled();
  const box = (await canvas.boundingBox())!;
  // A click, and a click with a small wobble, are not moves.
  await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.3);
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.6);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.6 + 2, box.y + box.height * 0.6 + 1);
  await page.mouse.up();
  await expect(undo).toBeDisabled();
  // A real drag moves them, as one undo step.
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4, { steps: 4 });
  await page.mouse.up();
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(undo).toBeDisabled();
});
