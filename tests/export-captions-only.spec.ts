import { test, expect, type Page } from "@playwright/test";
import fs from "fs";
import path from "path";
import { Input, ALL_FORMATS, BufferSource } from "mediabunny";
import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";

test.skip(!NEW_UI, "Captions-only export is a new-UI feature");
test.setTimeout(180000);

test.beforeEach(async ({ page }) => {
  await signInForTest(page);
});

const fixture = () => path.resolve(process.cwd(), "tests/fixtures/sample.mp4");

async function exportWith(page: Page, kind: RegExp, withSound: boolean) {
  await page.goto("http://localhost:3000/editor");
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]', { timeout: 15000 });
  await page.locator("input.cd-hidden-file-input").setInputFiles(fixture());
  const exportBtn = page.getByRole("button", { name: /^Export/ }).first();
  await expect(exportBtn).toBeEnabled({ timeout: 15000 });
  await exportBtn.click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await dialog.getByRole("radio", { name: kind }).check();
  if (withSound) await dialog.getByRole("checkbox", { name: "Keep the original sound" }).check();
  // Smallest output keeps the test quick.
  await dialog.getByRole("radio", { name: /720p/ }).check();
  await dialog.getByRole("radio", { name: /Low/ }).check();
  const downloadPromise = page.waitForEvent("download", { timeout: 150000 });
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const download = await downloadPromise;
  const file = await download.path();
  return { name: download.suggestedFilename(), bytes: fs.readFileSync(file!) };
}

async function firstFramePixel(page: Page, bytes: Buffer, mime: string) {
  return page.evaluate(async ({ data, type }) => {
    const blob = new Blob([new Uint8Array(data)], { type });
    const video = document.createElement("video");
    video.muted = true;
    video.src = URL.createObjectURL(blob);
    await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = () => reject(new Error("cannot play")); });
    video.currentTime = 0.5;
    await new Promise((resolve) => { video.onseeked = resolve; });
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(video, 0, 0);
    // A corner is far from any caption.
    return Array.from(ctx.getImageData(4, 4, 1, 1).data);
  }, { data: Array.from(bytes), type: mime });
}

test("green screen export is an MP4 with captions on green and no video picture", async ({ page }) => {
  const { name, bytes } = await exportWith(page, /Green screen/, false);
  expect(name).toMatch(/-greenscreen\.mp4$/);
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  expect((await input.getVideoTracks()).length).toBe(1);
  expect((await input.getAudioTracks()).length).toBe(0);
  const [r, g, b] = await firstFramePixel(page, bytes, "video/mp4");
  // 0,177,64 after compression, so allow some drift but it must be clearly green.
  expect(g).toBeGreaterThan(130);
  expect(r).toBeLessThan(60);
  expect(b).toBeLessThan(120);
});

test("custom colour export keeps the sound when asked", async ({ page }) => {
  const { bytes } = await exportWith(page, /Custom colour/, true);
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  expect((await input.getAudioTracks()).length).toBe(1);
});

test("transparent export is a WebM whose background is see-through", async ({ page }) => {
  const { name, bytes } = await exportWith(page, /Transparent/, false);
  expect(name).toMatch(/-transparent\.webm$/);
  const input = new Input({ source: new BufferSource(bytes), formats: ALL_FORMATS });
  const video = (await input.getVideoTracks())[0];
  expect(await video.getCodec()).toBe("vp9");
  const alpha = (await firstFramePixel(page, bytes, "video/webm"))[3];
  expect(alpha).toBeLessThan(20);
});

test("the colour grade is burned into the exported video", async ({ page }) => {
  await page.goto("http://localhost:3000/editor");
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]', { timeout: 15000 });
  await page.locator("input.cd-hidden-file-input").setInputFiles(fixture());
  await page.getByRole("button", { name: "Advanced", exact: true }).click();
  await page.getByRole("navigation", { name: "Editor tools" }).getByRole("button", { name: "Colour grade" }).click();
  await page.locator("#cd-advanced-panel").getByRole("button", { name: "Black & white" }).click();
  const exportBtn = page.getByRole("button", { name: /^Export/ }).first();
  await expect(exportBtn).toBeEnabled({ timeout: 15000 });
  await exportBtn.click();
  const dialog = page.getByRole("dialog", { name: "Export" });
  await dialog.getByRole("radio", { name: /720p/ }).check();
  await dialog.getByRole("radio", { name: /Low/ }).check();
  const downloadPromise = page.waitForEvent("download", { timeout: 150000 });
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const bytes = fs.readFileSync((await (await downloadPromise).path())!);
  const colourfulness = await page.evaluate(async (data) => {
    const video = document.createElement("video");
    video.muted = true;
    video.src = URL.createObjectURL(new Blob([new Uint8Array(data)], { type: "video/mp4" }));
    await new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = () => reject(new Error("cannot play")); });
    video.currentTime = 2;
    await new Promise((resolve) => { video.onseeked = resolve; });
    const canvas = document.createElement("canvas");
    canvas.width = 120; canvas.height = 200;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(video, 0, 0, 120, 200);
    const px = ctx.getImageData(0, 0, 120, 200).data;
    let spread = 0;
    for (let i = 0; i < px.length; i += 4) spread += Math.max(px[i], px[i + 1], px[i + 2]) - Math.min(px[i], px[i + 1], px[i + 2]);
    return spread / (px.length / 4);
  }, Array.from(bytes));
  // The sample is a colourful shop; in black and white the channels stay almost equal.
  expect(colourfulness).toBeLessThan(6);
});
