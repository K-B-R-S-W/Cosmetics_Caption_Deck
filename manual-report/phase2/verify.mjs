import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";

const baseURL = "http://localhost:3000";
const outDir = path.join("manual-report", "phase2");
const viewports = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "768x1024", width: 768, height: 1024 },
  { name: "390x844", width: 390, height: 844 },
  { name: "320x568", width: 320, height: 568 },
];
const themes = ["light", "dark"];
const results = [];
const failures = [];

async function screenshot(page, theme, viewport, name) {
  const dir = path.join(outDir, theme);
  await fs.mkdir(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}-${viewport.name}.png`), fullPage: true });
}

async function assertNoOverflow(page, theme, viewport, name) {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement;
    const body = document.body;
    return {
      innerWidth: window.innerWidth,
      docScrollWidth: doc.scrollWidth,
      docClientWidth: doc.clientWidth,
      bodyScrollWidth: body.scrollWidth,
      bodyClientWidth: body.clientWidth,
    };
  });
  const ok = metrics.docScrollWidth === metrics.docClientWidth && metrics.bodyScrollWidth === metrics.bodyClientWidth;
  results.push({ page: name, theme, viewport: viewport.name, ok, metrics });
  if (!ok) failures.push({ page: name, theme, viewport: viewport.name, metrics });
}

async function waitForEditor(page) {
  await page.waitForSelector('.cd-editor-root[data-font-status="loaded"]', { timeout: 60000 });
  await page.waitForTimeout(600);
}

async function resetFixtures() {
  const response = await fetch("http://127.0.0.1:54329/__test/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ mode: "populated" }),
  });
  if (!response.ok) throw new Error(`fixture reset failed: ${response.status}`);
}

async function attachSample(page) {
  if ((await page.getByRole("button", { name: "Video attached" }).count()) > 0) return;
  const button = page.getByRole("button", { name: /Reconnect video|Choose Video/ }).first();
  if ((await button.count()) === 0) return;
  await button.click();
  await page.locator("input.cd-hidden-file-input").setInputFiles("tests/fixtures/sample.mp4");
  await page.waitForTimeout(700);
  const useAnyway = page.getByRole("button", { name: "Use this file anyway" });
  if (await useAnyway.count()) await useAnyway.click();
  await page.waitForTimeout(1500);
}

async function checkEditorTitle(page, theme, viewport) {
  const metrics = await page.evaluate(() => {
    const input = document.querySelector(".cd-topbar-title");
    if (!(input instanceof HTMLInputElement)) return null;
    const rect = input.getBoundingClientRect();
    const style = getComputedStyle(input);
    return {
      width: rect.width,
      height: rect.height,
      textOverflow: style.textOverflow,
      value: input.value,
    };
  });
  const ok = Boolean(metrics) && metrics.width > 40 && metrics.height > 0 && metrics.textOverflow === "ellipsis";
  results.push({ page: "editor-title", theme, viewport: viewport.name, ok, metrics });
  if (!ok) failures.push({ page: "editor-title", theme, viewport: viewport.name, metrics });
}

async function checkCaptionFocus(page, theme, viewport) {
  const before = await page.locator(".cd-caption-rows input").count();
  await page.getByRole("button", { name: "+ Add Caption" }).click();
  await page.waitForTimeout(700);
  const after = await page.locator(".cd-caption-rows input").count();
  const active = await page.evaluate(() => {
    const el = document.activeElement;
    if (!(el instanceof HTMLInputElement)) return null;
    const row = el.closest(".cd-caption-item");
    const rect = row?.getBoundingClientRect();
    return {
      ariaLabel: el.getAttribute("aria-label"),
      rowTop: rect?.top,
      rowBottom: rect?.bottom,
      viewportHeight: window.innerHeight,
    };
  });
  const inView = active && typeof active.rowTop === "number" && typeof active.rowBottom === "number" && active.rowBottom > 0 && active.rowTop < active.viewportHeight;
  const ok = after === before + 1 && Boolean(active?.ariaLabel) && Boolean(inView);
  results.push({ page: "captions-add-focus", theme, viewport: viewport.name, ok, active });
  if (!ok) failures.push({ page: "captions-add-focus", theme, viewport: viewport.name, active });
  const overflow = await page.evaluate(() => {
    const body = document.querySelector(".cd-inspector-body");
    return body ? getComputedStyle(body).overflowY : null;
  });
  const oneScroll = overflow === "visible";
  results.push({ page: "captions-one-scroll", theme, viewport: viewport.name, ok: oneScroll, overflow });
  if (!oneScroll) failures.push({ page: "captions-one-scroll", theme, viewport: viewport.name, overflow });
}

const browser = await chromium.launch();
for (const theme of themes) {
  await resetFixtures();
  const homeContext = await browser.newContext();
  await homeContext.addInitScript((value) => localStorage.setItem("captiondeck-theme", value), theme);
  const homePage = await homeContext.newPage();
  for (const viewport of viewports) {
    await homePage.setViewportSize({ width: viewport.width, height: viewport.height });
    await homePage.goto(baseURL + "/");
    await homePage.waitForTimeout(500);
    await assertNoOverflow(homePage, theme, viewport, "home");
    await screenshot(homePage, theme, viewport, "home");
  }
  await homeContext.close();

  const authContext = await browser.newContext();
  await authContext.addInitScript((value) => localStorage.setItem("captiondeck-theme", value), theme);
  const page = await authContext.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(baseURL + "/login");
  await page.getByLabel("Email address").fill("staff@captiondeck.test");
  await page.getByLabel("Password", { exact: true }).fill("TestPassword123!");
  await page.getByRole("button", { name: "Sign In" }).click();
  await page.waitForURL("**/projects");

  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.goto(baseURL + "/projects");
    await page.waitForTimeout(500);
    await assertNoOverflow(page, theme, viewport, "projects");
    await screenshot(page, theme, viewport, "projects");

    await page.goto(baseURL + "/editor");
    await waitForEditor(page);
    await assertNoOverflow(page, theme, viewport, "editor-empty");
    await checkEditorTitle(page, theme, viewport);
    await screenshot(page, theme, viewport, "editor-empty");
  }

  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(baseURL + "/editor?project=11111111-1111-4111-8111-000000000001");
  await waitForEditor(page);
  await attachSample(page);
  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    await page.waitForTimeout(500);
    await assertNoOverflow(page, theme, viewport, "editor-loaded");
    await checkEditorTitle(page, theme, viewport);
    await screenshot(page, theme, viewport, "editor-loaded");
  }
  await authContext.close();
}
await browser.close();
await fs.writeFile(path.join(outDir, "results.json"), JSON.stringify({ results, failures }, null, 2));
console.log(JSON.stringify({ checks: results.length, failures }, null, 2));
if (failures.length) process.exitCode = 1;
