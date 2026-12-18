import {
  createProjectDocument,
  fromTranscriptionResult,
} from "../lib/captions/document";
import {
  setSourceReconnectFixture,
  installSourceHandleFixture,
  PROJECT_FIXTURE_ID,
} from "./support/projects-fixtures";
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";
import {
  setPersistenceFixture,
  PERSISTENCE_EDITOR,
} from "./support/project-persistence-fixtures";
const viewports = [
  { name: "1920", width: 1920, height: 930 },
  { name: "1440", width: 1440, height: 900 },
  { name: "1366", width: 1366, height: 650 },
  { name: "mobile", width: 390, height: 844 },
];
for (const viewport of viewports)
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });
    for (const theme of ["light", "dark"])
      test(`portrait frame contained ${theme}`, async ({ page, request }) => {
  test.skip(NEW_UI, "Minimum frame sizes are for the classic layout; the new editor puts panels beside the preview and has a Focus view");
        await setPersistenceFixture(request, "empty");
        await page.addInitScript(
          (theme) => localStorage.setItem("captiondeck-theme", theme),
          theme,
        );
        await page.route(
          "**/api/transcription/projects/*/latest-job",
          (route) => route.fulfill({ json: { job: null } }),
        );
        await signInForTest(page, PERSISTENCE_EDITOR);
        await expect(
          page.locator('.cd-editor-root[data-font-status="loaded"]'),
        ).toBeVisible();
        await page
          .locator(".cd-hidden-file-input")
          .setInputFiles("tests/fixtures/sample.mp4");
        const pill = page
          .locator("header")
          .getByRole("button", { name: "Video attached", exact: true });
        await expect(pill).toBeVisible();
        await expect(page.locator(".cd-timeline-viewport")).toHaveAttribute(
          "data-waveform-status",
          "ready",
        );
        await expect(page.locator(".cd-owned-save")).toContainText("Saved");
        await page.evaluate(() => document.fonts.ready);
        const measures = await page.evaluate(() => {
          const rect = (selector: string) => {
            const r = document.querySelector(selector)!.getBoundingClientRect();
            return { x: r.x, y: r.y, width: r.width, height: r.height };
          };
          const video = document.querySelector("video")!;
          const canvas =
            document.querySelector<HTMLCanvasElement>(".cd-video-canvas")!;
          return {
            stage: rect(".cd-video-stage"),
            frame: rect(".cd-video-canvas"),
            video: rect("video"),
            intrinsic: [video.videoWidth, video.videoHeight],
            canvasIntrinsic: [canvas.width, canvas.height],
          };
        });
        console.log(
          "EDITOR_LAYOUT",
          JSON.stringify({ phase: "after", viewport, theme, ...measures }),
        );
        expect(measures.frame.x).toBeGreaterThanOrEqual(measures.stage.x);
        expect(measures.frame.y).toBeGreaterThanOrEqual(measures.stage.y);
        expect(measures.frame.x + measures.frame.width).toBeLessThanOrEqual(
          measures.stage.x + measures.stage.width + 1,
        );
        expect(measures.frame.y + measures.frame.height).toBeLessThanOrEqual(
          measures.stage.y + measures.stage.height + 1,
        );
        expect(measures.frame.width / measures.frame.height).toBeCloseTo(
          measures.intrinsic[0] / measures.intrinsic[1],
          2,
        );
        expect(measures.stage.height).toBeGreaterThanOrEqual(
          viewport.name === "1920" ? 520 : 320,
        );
        expect(measures.stage.width).toBeGreaterThan(300);
        await expect(page.locator(".cd-approximate-timing-label")).toHaveCount(
          0,
        );
        await expect(
          page.getByText("Word timing", { exact: true }),
        ).toHaveAttribute("title", "Approximate word timing");
        const safe = page
          .locator(".cd-transport")
          .getByRole("checkbox", { name: "Safe Zone" });
        const previous = await safe.isChecked();
        await safe.click();
        await expect(safe).toBeChecked({ checked: !previous });
        await safe.click();
        await page.mouse.move(0, 0);
        await page.evaluate(() => {
          if (document.activeElement instanceof HTMLElement)
            document.activeElement.blur();
          window.scrollTo(0, 0);
        });
        fs.mkdirSync("tests/editor-layout-candidates", { recursive: true });
        await page.screenshot({
          path: `tests/editor-layout-candidates/after-portrait-${viewport.name}-${theme}.png`,
          animations: "disabled",
          caret: "hide",
        });
        await pill.focus();
        await pill.press("ArrowDown");
        await expect(
          page.getByRole("menuitem", { name: "Change video" }),
        ).toBeFocused();
        await page
          .getByRole("menuitem", { name: "Change video" })
          .press("Escape");
        await expect(pill).toBeFocused();
        await pill.click();
        await page.getByRole("menuitem", { name: "Remove video" }).click();
        const dialog = page.getByRole("dialog", { name: "Remove video?" });
        await expect(dialog).toBeVisible();
        await dialog
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
        await expect(pill).toBeFocused();
      });
  });

test("selected-caption toolbar keeps every timing action and a large contained frame", async ({
  page,
  request,
}) => {
  test.skip(NEW_UI, "Minimum frame sizes are for the classic layout; the new editor puts panels beside the preview and has a Focus view");
  await page.setViewportSize({ width: 1920, height: 930 });
  const media = await setSourceReconnectFixture(request, "exact");
  let sequence = 0;
  const cues = fromTranscriptionResult(
    Array.from({ length: 19 }, (_, i) => ({
      s: i * 0.8,
      e: i * 0.8 + 0.6,
      t: `Layout caption ${i + 1}`,
    })),
    () => `layout-${++sequence}`,
  );
  const response = await request.post(
    "http://127.0.0.1:54329/__test/source-reconnect",
    {
      data: {
        identity: media.identity,
        summary: media.summary,
        document: createProjectDocument({ cues }),
      },
    },
  );
  expect(response.ok()).toBe(true);
  await installSourceHandleFixture(page, media, {
    stored: true,
    legacy: false,
  });
  await page.route("**/api/transcription/projects/*/latest-job", (route) =>
    route.fulfill({ json: { job: null } }),
  );
  await signInForTest(page, `/editor?project=${PROJECT_FIXTURE_ID}`);
  await expect(
    page.locator("header").getByRole("button", { name: "Video attached" }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: /Caption 1: Layout caption 1/ })
    .focus();
  await page
    .getByRole("button", { name: /Caption 1: Layout caption 1/ })
    .press("Enter");
  const sourcePill = page.locator("header").getByRole("button", {name:"Video attached",exact:true});
  await sourcePill.click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("menuitem",{name:"Change video"}).click();
  await (await chooser).setFiles("tests/fixtures/sample.mp4");
  await expect(sourcePill).toBeVisible();
  await expect(page.locator(".cd-timeline-cue")).toHaveCount(19);
  const stage = await page.locator(".cd-video-stage").boundingBox();
  console.log("EDITOR_SELECTED_LAYOUT", JSON.stringify(stage));
  expect(stage!.height).toBeGreaterThanOrEqual(520);
  expect(stage!.height).toBeLessThan(700);
  for (const name of [
    "Split",
    "Merge next",
    "Duplicate",
    "Delete",
    "Reset timing",
  ])
    await expect(
      page
        .locator(".cd-timeline-toolbar")
        .getByRole("button", { name, exact: true }),
    ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Caption start time" }),
  ).toBeVisible();
  await expect(
    page.getByRole("textbox", { name: "Caption end time" }),
  ).toBeVisible();
  const tools = page.getByRole("button", { name: "Timing tools" });
  await tools.click();
  await page
    .getByRole("menuitem", { name: "From this caption to the end" })
    .click();
  await expect(page.locator(".cd-timeline-cue-range")).toHaveCount(19);
  await tools.click();
  await page.getByRole("menuitem", { name: "Clear range" }).click();
  await expect(page.locator(".cd-timeline-cue-range")).toHaveCount(0);
  await tools.click();
  await page
    .getByRole("menuitemcheckbox", { name: "Between two captions" })
    .click();
  await page
    .getByRole("button", { name: /Caption 2: Layout caption 2/ })
    .focus();
  await page
    .getByRole("button", { name: /Caption 2: Layout caption 2/ })
    .press("Enter");
  await expect(page.locator(".cd-timeline-cue-range")).toHaveCount(2);
  await tools.click();
  await page.getByRole("menuitem", { name: "Clear range" }).click();
  await expect(page.locator(".cd-timeline-cue-range")).toHaveCount(0);
  await tools.click();
  await page.getByRole("menuitem", { name: "Shortcuts" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("dialog").press("Escape");
  const pill = page
    .locator("header")
    .getByRole("button", { name: "Video attached" });
  await pill.click();
  await page.getByRole("menuitem", { name: "Remove video" }).click();
  await page
    .getByRole("dialog", { name: "Remove video?" })
    .getByRole("button", { name: "Remove video", exact: true })
    .click();
  await expect(
    page.getByText("Video not connected", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(".cd-timeline-cue")).toHaveCount(19);
});
