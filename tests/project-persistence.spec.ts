import { test, expect } from "@playwright/test";
import {
  documentPattern,
  openPersistenceProject,
  setPersistenceFixture,
  PERSISTENCE_EDITOR,
} from "./support/project-persistence-fixtures";
import { signInForTest } from "./helpers/auth";
test.describe.configure({ mode: "serial" });
const completedJob = {
  id: "22222222-2222-4222-8222-000000000001",
  status: "completed",
  retryAvailable: false,
  result_document: {
    version: 1,
    captions: [
      {
        s: 0,
        e: 2,
        t: "Old job replay",
        timingSource: "estimated",
        words: [
          { text: "Old", start: 0, end: 0.5 },
          { text: "job", start: 0.5, end: 1 },
          { text: "replay", start: 1, end: 2 },
        ],
      },
    ],
  },
};
test("empty project saves edited captions and reloads the owned document", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request);
  await openPersistenceProject(page);
  const status = page.locator(".cd-owned-save");
  await expect(status).toHaveText("Saved");
  expect(
    (
      await (
        await request.get("http://127.0.0.1:54329/__test/persistence")
      ).json()
    ).writes,
  ).toBe(0);
  await page
    .locator("input.cd-hidden-file-input")
    .setInputFiles("tests/fixtures/sample.mp4");
  await page.getByRole("button", { name: "Use this file anyway" }).click();
  await expect(page.getByRole("button", { name: "Export MP4" })).toBeEnabled();
  await expect
    .poll(
      async () =>
        (
          await (
            await request.get("http://127.0.0.1:54329/__test/persistence")
          ).json()
        ).writes,
    )
    .toBeGreaterThan(0);
  await expect(status).toHaveText("Saved");
  let release!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  await page.route(documentPattern, async (route) => {
    if (route.request().method() === "PUT") {
      await gate;
      await route.continue();
    } else await route.continue();
  });
  await page
    .getByRole("button", { name: "+ Add Caption", exact: true })
    .click();
  await page
    .getByLabel("Caption 1 text", { exact: true })
    .fill("Saved captions across reload");
  await expect(status).toHaveText("Saving…");
  release();
  await expect(status).toHaveText("Saved");
  await page.reload();
  await expect(page.getByLabel("Caption 1 text", { exact: true })).toHaveValue(
    "Saved captions across reload",
  );
  await expect(status).toHaveText("Saved");
});
test("503 retries automatically, retaining the edit", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
  let puts = 0;
  await page.route(documentPattern, (route) =>
    route.request().method() === "PUT" && ++puts === 1
      ? route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ errorCode: "BACKEND_FAILURE" }),
        })
      : route.continue(),
  );
  await page.getByLabel("Caption 1 text").fill("Retained after retry");
  await expect(page.locator(".cd-owned-save")).toContainText("Save failed");
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved");
  expect(puts).toBe(2);
  await page.reload();
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(
    "Retained after retry",
  );
});
test("offline edits pause and save after reconnect", async ({
  page,
  context,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
  await page.evaluate(() => document.fonts.ready);
  let puts = 0;
  page.on("request", (request) => {
    if (request.method() === "PUT" && request.url().endsWith("/document"))
      puts++;
  });
  await context.setOffline(true);
  await page.getByLabel("Caption 1 text").fill("Offline retained edit");
  await expect(page.locator(".cd-owned-save")).toHaveText(
    "Offline - will save when you reconnect",
  );
  expect(puts).toBe(0);
  await context.setOffline(false);
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved");
  expect(puts).toBe(1);
  await page.reload();
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(
    "Offline retained edit",
  );
});
test("lost ACK commits once, retries the stale revision and reconciles without false Conflict", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
  let puts = 0;
  await page.route(documentPattern, async (route) => {
    if (route.request().method() === "PUT" && ++puts === 1) {
      await route.fetch();
      await route.abort("failed");
    } else await route.continue();
  });
  await page.getByLabel("Caption 1 text").fill("Committed before lost ACK");
  await expect.poll(() => puts).toBe(2);
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved");
  await expect(
    page.getByText(
      "This project was changed elsewhere. Your recent edits are not saved.",
    ),
  ).toHaveCount(0);
  await page.reload();
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(
    "Committed before lost ACK",
  );
});
test("two writers retain the conflicting draft and Reload latest requires explicit discard", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
  const second = await page.context().newPage();
  await second.route("**/api/transcription/projects/*/latest-job", (route) =>
    route.fulfill({ contentType: "application/json", body: '{"job":null}' }),
  );
  await second.goto(PERSISTENCE_EDITOR);
  await expect(second.getByLabel("Caption 1 text")).toHaveValue(
    "Saved caption from fixture.",
  );
  await page.getByLabel("Caption 1 text").fill("First writer saved edit");
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved");
  await second.getByLabel("Caption 1 text").fill("Second writer unsaved draft");
  await expect(
    second.getByText(
      "This project was changed elsewhere. Your recent edits are not saved.",
    ),
  ).toBeVisible();
  await expect(second.getByLabel("Caption 1 text")).toHaveValue(
    "Second writer unsaved draft",
  );
  await second.getByRole("button", { name: "Reload latest" }).click();
  await expect(second.getByRole("dialog")).toContainText(
    "Your unsaved local edits will be discarded.",
  );
  await second.getByRole("button", { name: "Stay", exact: true }).click();
  await expect(second.getByLabel("Caption 1 text")).toHaveValue(
    "Second writer unsaved draft",
  );
  await second.getByRole("button", { name: "Reload latest" }).click();
  await second
    .getByRole("dialog")
    .getByRole("button", { name: "Reload latest" })
    .click();
  await expect(second.getByLabel("Caption 1 text")).toHaveValue(
    "First writer saved edit",
  );
  await second.close();
});
for (const mode of ["unsupported", "invalid"])
  test(`${mode} project mounts no editor and makes zero PUTs`, async ({
    page,
    request,
  }) => {
    await setPersistenceFixture(request, mode);
    let puts = 0;
    page.on("request", (request) => {
      if (request.method() === "PUT") puts++;
    });
    await openPersistenceProjectReadOnly(page);
    await expect(
      page.getByRole("heading", {
        name: "Project cannot be opened for editing",
      }),
    ).toBeVisible();
    await expect(page.locator(".cd-editor-root")).toHaveCount(0);
    expect(puts).toBe(0);
  });
async function openPersistenceProjectReadOnly(
  page: import("@playwright/test").Page,
) {
  await signInForTest(page, PERSISTENCE_EDITOR);
}
test("saved captions and saved-empty intent are never overwritten by job replay", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page, completedJob);
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(
    "Saved caption from fixture.",
  );
  await page
    .getByRole("button", { name: "Remove All Captions", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Remove/ })
    .click();
  await expect(page.locator(".cd-owned-save")).toHaveText("Saved");
  await page.reload();
  await expect(page.getByLabel("Caption 1 text")).toHaveCount(0);
  await expect(page.getByText("Old job replay", { exact: true })).toHaveCount(
    0,
  );
});
test("the no-project workspace has no save indicator", async ({ page }) => {
  await signInForTest(page);
  await expect(page.locator(".cd-owned-save")).toHaveCount(0);
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(
    "Welcome to Cosmetics.lk",
  );
});
test("401 retains the draft and stops automatic writes without navigation", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
  let puts = 0;
  await page.route(documentPattern, (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    puts++;
    return route.fulfill({
      status: 401,
      contentType: "application/json",
      body: '{"errorCode":"AUTH_REQUIRED"}',
    });
  });
  await page.getByLabel("Caption 1 text").fill("Signed-out retained draft");
  await expect(page.locator(".cd-owned-save")).toHaveText(
    "Signed out - sign in again",
  );
  await expect(page.getByLabel("Caption 1 text")).toHaveValue(
    "Signed-out retained draft",
  );
  expect(puts).toBe(1);
  await expect(page).toHaveURL(/\/editor\?project=/);
});
