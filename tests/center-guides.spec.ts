import fs from "node:fs";
import { expect, test } from "@playwright/test";

import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";
import {
  installSourceHandleFixture,
  PROJECT_FIXTURE_ID,
  setSourceReconnectFixture,
} from "./support/projects-fixtures";

test("caption drag guides follow the canvas and activate from the placed centre", async ({ page, request }) => {
  const media = await setSourceReconnectFixture(request, "exact");
  await installSourceHandleFixture(page, media, { stored: true, legacy: false });
  await page.route("**/api/transcription/projects/*/latest-job", (route) =>
    route.fulfill({ json: { job: null } }));
  await signInForTest(page, `/editor?project=${PROJECT_FIXTURE_ID}`);
  await expect(page.locator('.cd-editor-root[data-font-status="loaded"]')).toBeVisible();
  // The new UI has no Video attached pill.
  if (!NEW_UI) await expect(page.locator("header").getByRole("button", { name: "Video attached" })).toBeVisible();
  await expect(page.locator(".cd-video-canvas")).toBeVisible();

  fs.mkdirSync("scratch/ui-center-guides", { recursive: true });
  for (const width of [320, 400, 1280]) {
    for (const theme of ["light", "dark"] as const) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 });
      await page.evaluate((nextTheme) => {
        localStorage.setItem("captiondeck-theme", nextTheme);
        document.documentElement.dataset.theme = nextTheme;
      }, theme);
      const canvas = page.locator(".cd-video-canvas");
      await canvas.scrollIntoViewIfNeeded();
      await expect(canvas).toHaveAttribute("data-caption-drag", "enabled");
      const box = await canvas.boundingBox();
      expect(box).not.toBeNull();
      await page.mouse.move(box!.x + box!.width * 0.35, box!.y + box!.height * 0.65);
      await page.mouse.down();
      await page.mouse.move(box!.x + box!.width * 0.5, box!.y + box!.height * 0.5, { steps: 4 });
      const guides = page.locator(".cd-center-guides");
      await expect(guides).toHaveAttribute("data-visible", "true");
      await expect(guides).toHaveAttribute("data-horizontal-centered", "true");
      await expect(guides).toHaveAttribute("data-vertical-centered", "true");
      const geometry = await page.evaluate(() => {
        const canvasRect = document.querySelector(".cd-video-canvas")!.getBoundingClientRect();
        const guideRect = document.querySelector(".cd-center-guides")!.getBoundingClientRect();
        return {
          left: Math.abs(canvasRect.left - guideRect.left),
          top: Math.abs(canvasRect.top - guideRect.top),
          width: Math.abs(canvasRect.width - guideRect.width),
          height: Math.abs(canvasRect.height - guideRect.height),
        };
      });
      expect(Math.max(...Object.values(geometry))).toBeLessThanOrEqual(0.5);
      await page.screenshot({
        path: `scratch/ui-center-guides/${theme}-${width}.png`,
        animations: "disabled",
        caret: "hide",
      });
      await page.mouse.up();
      await expect(guides).toHaveAttribute("data-visible", "false");
    }
  }
});
