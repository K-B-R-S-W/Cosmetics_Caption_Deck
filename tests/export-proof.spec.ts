import { test, expect } from "@playwright/test";
import path from "path";
import fs from "fs";

test("exports MP4 with loaded fonts and audio passthrough verification", async ({ page }) => {
  // Navigate to editor page
  await page.goto("http://localhost:3000/editor");

  // Explicitly ensure fonts are loaded in page context
  const fontStatus = await page.evaluate(async () => {
    await document.fonts.load('700 40px "Noto Sans Sinhala"');
    await document.fonts.load('600 16px "Inter"');
    await document.fonts.ready;
    return {
      interLoaded: document.fonts.check('600 16px "Inter"'),
      sinhalaLoaded: document.fonts.check('700 40px "Noto Sans Sinhala"'),
      fontCount: document.fonts.size,
    };
  });
  console.log("Font status in browser:", fontStatus);
  expect(fontStatus.interLoaded).toBe(true);
  expect(fontStatus.sinhalaLoaded).toBe(true);

  // Check Export button is disabled before video selection
  const exportBtn = page.locator("button:has-text('Export MP4')");
  await expect(exportBtn).toBeDisabled();

  // Upload blur heavy.mp4 fixture
  const fixturePath = path.resolve(process.cwd(), "Test/test videos/blur heavy.mp4");
  const fileInput = page.locator("input.cd-hidden-file-input");
  await fileInput.setInputFiles(fixturePath);

  // Check Export button becomes enabled
  await expect(exportBtn).toBeEnabled({ timeout: 15000 });

  // Trigger MP4 export and wait for download
  const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
  await exportBtn.click();

  const download = await downloadPromise;
  const downloadPath = path.resolve(process.cwd(), "scratch/test_exported.mp4");
  const scratchDir = path.dirname(downloadPath);
  if (!fs.existsSync(scratchDir)) fs.mkdirSync(scratchDir, { recursive: true });
  await download.saveAs(downloadPath);

  const stats = fs.statSync(downloadPath);
  console.log("Exported file size:", stats.size, "bytes at", downloadPath);
  expect(stats.size).toBeGreaterThan(100000);

  // Check export notice banner in UI
  const notice = page.locator(".cd-export-notice");
  await expect(notice).toBeVisible();
  const noticeText = await notice.textContent();
  console.log("Export UI notice:", noticeText);
  expect(noticeText).toContain("Audio:");
  expect(noticeText).toContain("packets copied untouched");
});
