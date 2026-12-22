import { expect, test, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

import { ALL_FORMATS, BufferSource, Input } from "mediabunny";

import { signInForTest } from "./helpers/auth";
import { NEW_UI, appMessage } from "./helpers/ui";

const FIXTURE = path.resolve(process.cwd(), "tests/fixtures/sample.mp4");
const OUTPUT_DIRECTORY = path.resolve(process.cwd(), "scratch/export-options");

async function openLoadedEditor(page: Page): Promise<void> {
  await signInForTest(page);
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]');
  await page.locator("input.cd-hidden-file-input").setInputFiles(FIXTURE);
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeEnabled();
}

async function openOptions(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Export MP4" }).click();
  await expect(page.getByRole("dialog", { name: /^Export( MP4)?$/ })).toBeVisible();
}

test("export choices are keyboard operable, prevent upscaling, and are remembered", async ({ page }) => {
  await openLoadedEditor(page);
  await openOptions(page);

  const dialog = page.getByRole("dialog", { name: /^Export( MP4)?$/ });
  await expect(dialog.getByRole("radio", { name: /^Original/u })).toBeChecked();
  // The 1080 × 1920 fixture: 1080p would be a second Original, so only 720p is offered besides it.
  await expect(dialog.getByRole("radio", { name: /^1080p/u })).toHaveCount(0);
  await expect(dialog.getByRole("radio", { name: /^720p/u })).toBeEnabled();
  await dialog.getByRole("radio", { name: /^720p/u }).focus();
  await page.keyboard.press("Space");
  await dialog.getByRole("radio", { name: /^Low/u }).focus();
  await page.keyboard.press("Space");
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await openOptions(page);
  await expect(dialog.getByRole("radio", { name: /^Original/u })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: /^High/u })).toBeChecked();
  await dialog.getByRole("radio", { name: /^720p/u }).click();
  await dialog.getByRole("radio", { name: /^Low/u }).click();
  const exportButton = dialog.getByRole("button", { name: "Export", exact: true });
  await exportButton.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Cancel export" }).click();
  await expect(appMessage(page, "Export canceled", /Export canceled/)).toBeVisible();

  await openOptions(page);
  await expect(dialog.getByRole("radio", { name: /^720p/u })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: /^Low/u })).toBeChecked();
});

for (const theme of ["light", "dark"] as const) {
  test(`export options visual ${theme}`, async ({ page }) => {
    await page.addInitScript((value) => {
      localStorage.setItem("captiondeck-theme", value);
      localStorage.removeItem("captiondeck-export-settings-v1");
    }, theme);
    await openLoadedEditor(page);
    await openOptions(page);
    await expect(page.getByRole("dialog", { name: /^Export( MP4)?$/ })).toHaveScreenshot(
      `export-options-${theme}${NEW_UI ? "-new" : ""}.png`,
      { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
    );
  });
}

test("golden MP4 fixture exports every resolution and quality with video and audio intact", async ({ page }) => {
  test.setTimeout(900_000);
  fs.mkdirSync(OUTPUT_DIRECTORY, { recursive: true });
  await openLoadedEditor(page);

  const sourceInput = new Input({
    source: new BufferSource(fs.readFileSync(FIXTURE)),
    formats: ALL_FORMATS,
  });
  const sourceVideo = await sourceInput.getPrimaryVideoTrack();
  const sourceDuration = await sourceInput.computeDuration();
  const sourceRotation = await sourceVideo!.getRotation();
  const sourcePacketRate = (await sourceVideo!.computePacketStats(100)).averagePacketRate;
  const records: Array<Record<string, string | number>> = [];

  for (const resolution of ["Original", "720p"] as const) {
    for (const quality of ["High", "Medium", "Low"] as const) {
      await openOptions(page);
      const dialog = page.getByRole("dialog", { name: /^Export( MP4)?$/ });
      await dialog.getByRole("radio", { name: new RegExp(`^${resolution}`, "u") }).click();
      await dialog.getByRole("radio", { name: new RegExp(`^${quality}`, "u") }).click();

      const started = Date.now();
      const downloadPromise = page.waitForEvent("download", { timeout: 180_000 });
      await dialog.getByRole("button", { name: "Export", exact: true }).click();
      const download = await downloadPromise;
      const outputPath = path.join(
        OUTPUT_DIRECTORY,
        `${resolution.toLowerCase()}-${quality.toLowerCase()}.mp4`,
      );
      // The new UI's message is a popup that goes away on its own, so look before the slow part.
      await expect(appMessage(page, "Export finished", /Video exported/)).toBeVisible();
      await download.saveAs(outputPath);

      const bytes = fs.readFileSync(outputPath);
      const outputInput = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
      const video = await outputInput.getPrimaryVideoTrack();
      const audio = await outputInput.getPrimaryAudioTrack();
      const duration = await outputInput.computeDuration();
      const rotation = await video!.getRotation();
      const packetRate = (await video!.computePacketStats(100)).averagePacketRate;
      const expected = resolution === "720p"
        ? { width: 720, height: 1280 }
        : { width: 1080, height: 1920 };

      expect(video!.codec).toBe("avc");
      expect(video!.displayWidth).toBe(expected.width);
      expect(video!.displayHeight).toBe(expected.height);
      expect(audio?.codec).toBe("aac");
      expect(rotation).toBe(sourceRotation);
      expect(Math.abs(duration - sourceDuration)).toBeLessThan(0.1);
      expect(Math.abs(packetRate - sourcePacketRate)).toBeLessThan(0.2);

      const playback = page.locator('input[data-export-playback="true"]');
      if (await playback.count() === 0) {
        await page.evaluate(() => {
          const input = document.createElement("input");
          input.type = "file";
          input.dataset.exportPlayback = "true";
          document.body.append(input);
        });
      }
      await page.locator('input[data-export-playback="true"]').setInputFiles(outputPath);
      const playable = await page.evaluate(async () => {
        const input = document.querySelector<HTMLInputElement>('input[data-export-playback="true"]');
        const file = input?.files?.[0];
        if (!file) return false;
        const video = document.createElement("video");
        const url = URL.createObjectURL(file);
        video.src = url;
        try {
          await new Promise<void>((resolve, reject) => {
            video.onloadedmetadata = () => resolve();
            video.onerror = () => reject(new Error("playback metadata failed"));
          });
          return video.duration > 0 && video.videoWidth > 0;
        } finally {
          URL.revokeObjectURL(url);
        }
      });
      expect(playable).toBe(true);

      records.push({
        resolution,
        quality,
        width: video!.displayWidth,
        height: video!.displayHeight,
        bytes: bytes.byteLength,
        durationMs: Date.now() - started,
      });
    }
  }

  console.table(records);
});
