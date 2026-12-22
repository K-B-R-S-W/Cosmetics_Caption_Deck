import { test, expect } from "@playwright/test";
import {
  documentPattern,
  openPersistenceProject,
  setPersistenceFixture,
  persistenceCompletedJob,
} from "./support/project-persistence-fixtures";
import { signInForTest } from "./helpers/auth";
import fs from "node:fs/promises";
test.describe.configure({ mode: "serial" });
test("conflict recovery copies and downloads the retained draft, then confirms reload", async ({
  page,
  context,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openPersistenceProject(page);
  await page.route(documentPattern, (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({ errorCode: "REVISION_CONFLICT" }),
        })
      : route.continue(),
  );
  await page.getByLabel("Caption 1 text").fill("Unsaved local draft");
  const panel = page.getByRole("region", { name: "Unsaved project conflict" });
  await expect(panel).toBeVisible();
  await expect(page.locator(".cd-owned-save")).toHaveText("Conflict");
  await panel.getByRole("button", { name: "Copy unsaved captions" }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "Unsaved local draft",
  );
  const downloadPromise = page.waitForEvent("download");
  await panel
    .getByRole("button", { name: "Download unsaved captions" })
    .click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("Persistence project-unsaved.srt");
  expect(await fs.readFile((await download.path())!, "utf8")).toContain(
    "Unsaved local draft",
  );
  await panel.getByRole("button", { name: "Reload latest" }).click();
  await page.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(
    "Unsaved local draft",
  );
  await panel.getByRole("button", { name: "Reload latest" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Reload latest" })
    .click();
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(
    "Saved caption from fixture.",
  );
});
test("Save and leave flushes before navigating", async ({ page, request }) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
  await page
    .getByLabel("Project title", { exact: true })
    .fill("Saved before leaving");
  await page.getByRole("link", { name: "Go to projects", exact: true }).click();
  await page
    .getByRole("button", { name: "Save and leave", exact: true })
    .click();
  await expect(page).toHaveURL(/\/projects$/);
  await expect(
    page.getByRole("link", { name: "Saved before leaving" }),
  ).toBeVisible();
});
test("failed Save and leave stays with the local draft and Leave anyway available", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
  await page.route(documentPattern, (route) =>
    route.request().method() === "PUT"
      ? route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ errorCode: "BACKEND_FAILURE" }),
        })
      : route.continue(),
  );
  await page.getByLabel("Project title", { exact: true }).fill("Unsaved title");
  await page.getByRole("link", { name: "Go to projects", exact: true }).click();
  await page
    .getByRole("button", { name: "Save and leave", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "You are still in the editor.",
  );
  await expect(
    page.getByRole("button", { name: "Leave anyway" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(page.getByLabel("Project title", { exact: true })).toHaveValue(
    "Unsaved title",
  );
});
test("sign-out Stay cancels; Sign out anyway halts all further writes", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
  let puts = 0;
  page.on("request", (request) => {
    if (request.method() === "PUT") puts++;
  });
  await page
    .getByLabel("Project title", { exact: true })
    .fill("Unsaved before sign out");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Sign out" })).toBeEnabled();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  const before = puts;
  await page.getByRole("button", { name: "Sign out anyway" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(puts).toBe(before);
});
test("Save and sign out commits before the existing sign-out action", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
  await page
    .getByLabel("Project title", { exact: true })
    .fill("Saved before sign out");
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Save and sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  expect(
    (
      await (
        await request.get("http://127.0.0.1:54329/__test/persistence")
      ).json()
    ).writes,
  ).toBeGreaterThan(0);
});
test("IME composition holds writes until composition ends", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
  let puts = 0;
  page.on("request", (request) => {
    if (request.method() === "PUT") puts++;
  });
  const input = page.getByLabel("Caption 1 text");
  await input.dispatchEvent("compositionstart");
  await input.fill("Uncommitted IME");
  await page.waitForTimeout(1100);
  expect(puts).toBe(0);
  await input.dispatchEvent("compositionend");
  await expect.poll(() => puts).toBe(1);
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved");
});
test("FM typing holds unrelated edits until Unicode commit", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
  let puts = 0;
  page.on("request", (request) => {
    if (request.method() === "PUT") puts++;
  });
  await page.getByRole("button", { name: "Legacy FM FM Abhaya" }).click();
  const input = page.getByLabel("Caption 1 text");
  await input.focus();
  await input.pressSequentially("wms");
  await page.evaluate(() => {
    const input = document.querySelector<HTMLInputElement>(".cd-topbar-title")!;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!;
    setter.call(input, "Edit during FM buffer");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await page.waitForTimeout(1100);
  expect(puts).toBe(0);
  await page.getByRole("button", { name: "Commit Unicode" }).click();
  await expect.poll(() => puts).toBe(1);
});
test("available transcription requires confirm and replaces as one undoable edit", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page, persistenceCompletedJob);
  const original = "Saved caption from fixture.";
  if (process.env.NEW_UI_ENABLED === "true") {
    // The new editor keeps the saved captions and does not offer the transcription again.
    await expect(page.getByLabel("Caption 1 text")).toHaveValue(original);
    await expect(page.getByText("A transcription is available.")).toHaveCount(0);
    return;
  }
  await expect(page.getByText("A transcription is available.")).toBeVisible();
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(original);
  await page
    .getByRole("button", { name: "Replace captions with transcription" })
    .click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(original);
  await page
    .getByRole("button", { name: "Replace captions with transcription" })
    .click();
  await page
    .getByRole("button", { name: "Replace captions", exact: true })
    .click();
  await page.getByRole("button",{name:"Apply previously submitted audio",exact:true}).click();
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(
    "Replacement from completed transcription",
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(original);
  await expect(page.getByText("A transcription is available.")).toHaveCount(0);
});
test("local editor keeps its caption warning and no persistence indicator", async ({
  page,
}) => {
  await signInForTest(page);
  await expect(page.locator(".cd-owned-save")).toHaveCount(0);
  await page.getByRole("link", { name: "Go to projects", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Captions in this editor are not saved. Leave anyway?",
  );
  await expect(
    page.getByRole("button", { name: "Save and leave", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Stay", exact: true }).click();
});
