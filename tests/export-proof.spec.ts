import { test, expect } from "@playwright/test";
import path from "path";
import fs from "fs";
import { Input, ALL_FORMATS, BufferSource } from "mediabunny";
import { signInForTest } from "./helpers/auth";
import { NEW_UI, appMessage } from "./helpers/ui";

test.setTimeout(120000);

test.beforeEach(async ({ page }) => {
  await signInForTest(page);
});

function getFixturePath(): string {
  const candidates = [
    path.resolve(process.cwd(), "tests/fixtures/sample.mp4"),
    path.resolve(process.cwd(), "Test/blur heavy.mp4"),
    path.resolve(process.cwd(), "Test/test videos/blur heavy.mp4"),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("No test fixture video found in tests/fixtures/ or Test/");
}

test("canceling mid-export triggers cleanup, leaves no download, and allows a second export", async ({
  page,
}) => {
  await page.goto("http://localhost:3000/editor");

  // Confirm app's own font check has resolved
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]', {
    timeout: 15000,
  });

  const exportBtn = page.locator("button:has-text('Export MP4')");
  await expect(exportBtn).toBeDisabled();

  const fixturePath = getFixturePath();
  const fileInput = page.locator("input.cd-hidden-file-input");
  await fileInput.setInputFiles(fixturePath);
  await expect(exportBtn).toBeEnabled({ timeout: 15000 });

  let downloadFired = false;
  page.on("download", () => {
    downloadFired = true;
  });

  // 1. Start export
  await exportBtn.click();
  await page.getByRole("button", { name: "Export", exact: true }).click();

  // 2. Cancel button should appear in TopBar
  const cancelBtn = page.getByRole("button", { name: "Cancel export" });
  await expect(cancelBtn).toBeVisible({ timeout: 5000 });

  // 3. Trigger cancellation mid-render
  await cancelBtn.click();

  // 4. Assert cancellation notice is displayed and no download was triggered
  const notice = appMessage(page, "Export canceled", /Export canceled/);
  await expect(notice).toBeVisible({ timeout: 10000 });
  await expect(notice).toContainText("Export canceled");
  expect(downloadFired).toBe(false);

  // 5. Assert export button resets and is enabled for a second export
  await expect(exportBtn).toBeEnabled({ timeout: 5000 });
  await expect(exportBtn).toHaveText("Export MP4");
});

test("exports MP4 with app font verification, container inspection, and comparative frame check", async ({
  page,
}) => {
  // Navigate to editor
  await page.goto("http://localhost:3000/editor");

  // 1. Confirm the app's own ensureFontsLoaded() ran and succeeded
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]', {
    timeout: 15000,
  });

  const appFontAudit = await page.evaluate(async () => {
    const win = window as unknown as Window & {
      __CAPTIONDECK_FONTS__: {
        status: string;
        faces: { family: string; weight: string; status: string }[];
      };
      ensureFontsLoaded: () => Promise<
        { family: string; weight: string; status: string }[]
      >;
    };

    const directFaces = await win.ensureFontsLoaded();
    return {
      exposed: win.__CAPTIONDECK_FONTS__,
      directFaces,
    };
  });

  console.log("App font audit result:", appFontAudit);
  expect(appFontAudit.exposed.status).toBe("loaded");
  expect(
    appFontAudit.exposed.faces.some(
      (f) => f.family === "Inter" && f.status === "loaded",
    ),
  ).toBe(true);
  expect(
    appFontAudit.exposed.faces.some(
      (f) => f.family === "Noto Sans Sinhala" && f.status === "loaded",
    ),
  ).toBe(true);
  expect(appFontAudit.directFaces.length).toBeGreaterThan(0);

  // 2. Export button state verification
  const exportBtn = page.locator("button:has-text('Export MP4')");
  await expect(exportBtn).toBeDisabled();

  // 3. Select fixture video
  const fixturePath = getFixturePath();
  const fileInput = page.locator("input.cd-hidden-file-input");
  await fileInput.setInputFiles(fixturePath);
  await expect(exportBtn).toBeEnabled({ timeout: 15000 });

  // 4. Confirm captions render in the live preview canvas at 1.0s
  await page.evaluate(async () => {
    const video = document.querySelector("video") as HTMLVideoElement;
    if (video) {
      video.currentTime = 1.0;
      await new Promise<void>((resolve) => {
        if (video.seeking) {
          video.onseeked = () => resolve();
        } else {
          resolve();
        }
      });
    }
  });

  await page.waitForTimeout(300);

  const previewCheck = await page.evaluate(() => {
    const canvas = document.querySelector(
      "canvas.cd-video-canvas",
    ) as HTMLCanvasElement;
    if (!canvas) throw new Error("Preview canvas not found");
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No canvas context");

    const captionY = Math.round(canvas.height * 0.72);
    const sampleH = Math.round(canvas.height * 0.08);
    const sampleW = Math.round(canvas.width * 0.5);
    const sampleX = Math.round(canvas.width * 0.25);

    const imgData = ctx.getImageData(
      sampleX,
      captionY - sampleH / 2,
      sampleW,
      sampleH,
    ).data;
    let whitePixels = 0;
    let blackOutlinePixels = 0;
    for (let i = 0; i < imgData.length; i += 4) {
      const r = imgData[i];
      const g = imgData[i + 1];
      const b = imgData[i + 2];
      if (r > 200 && g > 200 && b > 200) whitePixels++;
      if (r < 30 && g < 30 && b < 30) blackOutlinePixels++;
    }

    return {
      width: canvas.width,
      height: canvas.height,
      whitePixels,
      blackOutlinePixels,
    };
  });

  console.log(
    "In-browser preview canvas caption sample at 1.0s:",
    previewCheck,
  );
  expect(previewCheck.width).toBe(1080);
  expect(previewCheck.height).toBe(1920);
  expect(previewCheck.whitePixels).toBeGreaterThan(2000);
  expect(previewCheck.blackOutlinePixels).toBeGreaterThan(2000);

  // 5. Trigger export and save download
  const downloadPromise = page.waitForEvent("download", { timeout: 60000 });
  await exportBtn.click();
  await page.getByRole("button", { name: "Export", exact: true }).click();

  const download = await downloadPromise;
  const downloadPath = path.resolve(process.cwd(), "scratch/test_exported.mp4");
  const scratchDir = path.dirname(downloadPath);
  if (!fs.existsSync(scratchDir)) fs.mkdirSync(scratchDir, { recursive: true });
  await download.saveAs(downloadPath);

  // 6. Check UI notification banner
  // The new UI says "Video exported" and leaves the audio details to the file checks below.
  const notice = appMessage(page, "Export finished", /Video exported/);
  await expect(notice).toBeVisible();
  // One retrying assertion: the new UI's message disappears on its own.
  if (!NEW_UI) await expect(notice).toContainText("Audio: 399 packets copied untouched");

  // 7. Deep Bitstream & Codec Assertions (using mediabunny probe)
  const fileBuffer = fs.readFileSync(downloadPath);
  const input = new Input({
    source: new BufferSource(fileBuffer),
    formats: ALL_FORMATS,
  });

  const videoTrack = await input.getPrimaryVideoTrack();
  expect(videoTrack).not.toBeNull();
  expect(videoTrack!.codec).toBe("avc");
  expect(videoTrack!.displayWidth).toBe(1080);
  expect(videoTrack!.displayHeight).toBe(1920);

  const audioTrack = await input.getPrimaryAudioTrack();
  expect(audioTrack).not.toBeNull();
  expect(audioTrack!.codec).toBe("aac");
  expect(audioTrack!.sampleRate).toBe(44100);

  const duration = await input.computeDuration();
  console.log(
    `Exported video metrics: ${videoTrack!.displayWidth}x${videoTrack!.displayHeight}, codec=${videoTrack!.codec}, audio=${audioTrack!.codec}, dur=${duration.toFixed(2)}s`,
  );
  expect(duration).toBeGreaterThan(18.0);
  expect(duration).toBeLessThan(19.0);

  // 8. MP4 Container Atom Assertions
  const majorBrand = fileBuffer.toString("ascii", 8, 12);
  expect(majorBrand).toBe("isom");

  const moovPos = fileBuffer.indexOf(Buffer.from("moov"));
  const mdatPos = fileBuffer.indexOf(Buffer.from("mdat"));
  expect(moovPos).toBeGreaterThan(0);
  expect(mdatPos).toBeGreaterThan(moovPos); // faststart ready: moov placed before mdat

  // 9. Comparative Frame Check in Browser (1.0s with caption vs 7.0s without caption)
  const frameComparison = await page.evaluate(async (blobBase64) => {
    const binary = atob(blobBase64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    const blob = new Blob([bytes], { type: "video/mp4" });
    const videoUrl = URL.createObjectURL(blob);

    const video = document.createElement("video");
    video.src = videoUrl;
    video.muted = true;
    video.playsInline = true;

    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error("Video load failed"));
    });

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No canvas 2D context");

    const captionY = Math.round(canvas.height * 0.72);
    const sampleH = Math.round(canvas.height * 0.08);
    const sampleW = Math.round(canvas.width * 0.5);
    const sampleX = Math.round(canvas.width * 0.25);

    const sampleBandAtTime = async (timeSec: number) => {
      video.currentTime = timeSec;
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
      });
      ctx.drawImage(video, 0, 0);
      const imageData = ctx.getImageData(
        sampleX,
        captionY - sampleH / 2,
        sampleW,
        sampleH,
      );
      const data = imageData.data;

      let whitePixels = 0;
      let blackOutlinePixels = 0;

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        // White text fill
        if (r > 200 && g > 200 && b > 200) {
          whitePixels++;
        }
        // Black stroke outline
        if (r < 30 && g < 30 && b < 30) {
          blackOutlinePixels++;
        }
      }

      return { whitePixels, blackOutlinePixels, total: data.length / 4 };
    };

    // 1.0s has active caption ("Welcome to Cosmetics.lk")
    const sample1s = await sampleBandAtTime(1.0);
    // 7.0s has no caption
    const sample7s = await sampleBandAtTime(7.0);

    URL.revokeObjectURL(videoUrl);

    return {
      width: canvas.width,
      height: canvas.height,
      sample1s,
      sample7s,
    };
  }, fileBuffer.toString("base64"));

  console.log("Comparative frame check results:", frameComparison);
  expect(frameComparison.width).toBe(1080);
  expect(frameComparison.height).toBe(1920);

  // Require significant white pixel excess at 1.0s vs 7.0s (distinguishing caption from white lab coat / background)
  const whiteDiff =
    frameComparison.sample1s.whitePixels - frameComparison.sample7s.whitePixels;
  expect(whiteDiff).toBeGreaterThan(3000);

  // Require presence of black stroke outline pixels at 1.0s
  expect(frameComparison.sample1s.blackOutlinePixels).toBeGreaterThan(3000);
  const blackDiff =
    frameComparison.sample1s.blackOutlinePixels -
    frameComparison.sample7s.blackOutlinePixels;
  expect(blackDiff).toBeGreaterThan(2000);
});
