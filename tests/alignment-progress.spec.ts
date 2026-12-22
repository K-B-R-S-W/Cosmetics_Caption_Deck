import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

import { signInForTest } from "./helpers/auth";
import { NEW_UI, appMessage } from "./helpers/ui";
import {
  PERSISTENCE_EDITOR,
  PERSISTENCE_ID,
  persistenceCompletedJob,
  setPersistenceFixture,
} from "./support/project-persistence-fixtures";

const JOB_ID = "22222222-2222-4222-8222-222222222222";
const fixturePath = path.resolve(process.cwd(), "tests/fixtures/sample.mp4");

type MockAlignmentState = "queued" | "aligning" | "completed" | "failed";

/** Word timing in progress: the progress notification in the new editor, the banner in the classic one. */
const timing = (page: Page) =>
  NEW_UI ? page.getByTestId("caption-progress").filter({ hasText: /Timing/ }) : page.getByTestId("alignment-banner");

async function openResumedAlignment(
  page: Page,
  getState: () => MockAlignmentState,
): Promise<void> {
  await page.route(
    `**/api/transcription/projects/${PERSISTENCE_ID}/latest-job`,
    (route) =>
      route.fulfill({
        json: { job: { ...persistenceCompletedJob, id: JOB_ID } },
      }),
  );
  await page.route(
    `**/api/transcription/jobs/${JOB_ID}/alignment`,
    (route) => {
      const state = getState();
      return route.fulfill({
        json: state === "completed"
          ? { state, words: [] }
          : { state },
      });
    },
  );
  await signInForTest(page, PERSISTENCE_EDITOR);
  await expect(
    page.locator('.cd-editor-root[data-font-status="loaded"]'),
  ).toBeVisible();
  await expect(timing(page)).toBeVisible();
}

test.beforeEach(async ({ request }) => {
  await setPersistenceFixture(request, "current");
});

test("banner survives tabs and reload, gates Export, and releases on completion", async ({
  page,
}) => {
  let state: MockAlignmentState = "aligning";
  await openResumedAlignment(page, () => state);

  const banner = timing(page);
  const exportButton = page.getByRole("button", { name: "Export MP4" });
  if (NEW_UI) {
    await expect(banner).toContainText("Timing each word");
    await expect(banner).toContainText("step 3 of 3");
    await expect(banner.getByText(/^\d+:\d\d$/)).toHaveAttribute("aria-hidden", "true");
  } else {
    await expect(banner).toContainText("Transcribed ✓");
    await expect(banner).toContainText("Aligning word timing…");
    await expect(banner).toContainText(
      "You can keep editing text and style. Export unlocks when timing is ready.",
    );
    await expect(page.locator(".cd-alignment-banner-timer")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  }
  await expect(exportButton).toBeDisabled();
  await expect(
    page.getByText("Waiting for word timing", { exact: true }),
  ).toBeVisible();

  await page.reload();
  await expect(
    page.locator('.cd-editor-root[data-font-status="loaded"]'),
  ).toBeVisible();
  await expect(banner).toBeVisible();
  await expect(exportButton).toBeDisabled();

  await page.locator("input.cd-hidden-file-input").setInputFiles(fixturePath);
  await expect(exportButton).toBeDisabled();
  await expect(
    page.getByText("Waiting for word timing", { exact: true }),
  ).toBeVisible();

  const caption = page.getByLabel("Caption 1 text");
  await caption.fill("Edited while alignment runs");
  await expect(caption).toHaveValue("Edited while alignment runs");

  // Switching tools must not hide the banner.
  if (NEW_UI) await page.getByRole("navigation", { name: "Editor tools" }).getByRole("button", { name: "Style", exact: true }).click();
  else await page.getByRole("tab", { name: "Styles", exact: true }).click();
  await expect(banner).toBeVisible();

  state = "completed";
  await expect(banner).toBeHidden({ timeout: 15_000 });
  await expect(exportButton).toBeEnabled();
  // The new editor's progress notification finishes as "Captions ready" instead.
  await expect(appMessage(page, "Word timing ready", /Captions ready/)).toBeVisible();
  await expect(page).toHaveTitle(/✓ Ready — /);

  await page.keyboard.press("Shift");
  await expect(page).toHaveTitle("CaptionDeck — Cosmetics.lk");
});

test("failed alignment releases the Export gate and keeps the fallback notice", async ({
  page,
}) => {
  let state: MockAlignmentState = "aligning";
  await openResumedAlignment(page, () => state);

  const exportButton = page.getByRole("button", { name: "Export MP4" });
  await page.locator("input.cd-hidden-file-input").setInputFiles(fixturePath);
  await expect(exportButton).toBeDisabled();

  state = "failed";
  await expect(timing(page)).toBeHidden({
    timeout: 15_000,
  });
  await expect(exportButton).toBeEnabled();
  await expect(appMessage(page, "Using the original timing.", /Using the original timing/)).toBeVisible();
  await expect(page).toHaveTitle("CaptionDeck — Cosmetics.lk");
});

test("Export without word timing unlocks Export while alignment is stuck", async ({
  page,
}) => {
  await openResumedAlignment(page, () => "aligning");

  const exportButton = page.getByRole("button", { name: "Export MP4" });
  await page.locator("input.cd-hidden-file-input").setInputFiles(fixturePath);
  await expect(exportButton).toBeDisabled();

  await page.getByRole("button", { name: "Export without word timing" }).click();
  const dialog = page.getByRole("dialog", { name: /^Export( MP4)?$/ });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await expect(exportButton).toBeEnabled();
  await expect(timing(page)).toContainText(NEW_UI
    ? "Timing words, export is open"
    : "You can export now. Word timing will still be applied if it finishes.");
  if (NEW_UI) await expect(page.getByRole("button", { name: "Export without word timing" })).toHaveCount(0);
});

test("a transcription that finished while away loads without its video attached", async ({
  page,
  request,
}) => {
  await setPersistenceFixture(request, "empty");
  await page.route(
    `**/api/transcription/projects/${PERSISTENCE_ID}/latest-job`,
    (route) =>
      route.fulfill({
        json: {
          job: {
            ...persistenceCompletedJob,
            id: JOB_ID,
            result_document: {
              version: 1,
              captions: [
                { s: 0, e: 3, t: "first caption" },
                { s: 40, e: 48, t: "much later caption" },
              ],
            },
          },
        },
      }),
  );
  await page.route(`**/api/transcription/jobs/${JOB_ID}/alignment`, (route) =>
    route.fulfill({ json: { state: "aligning" } }),
  );
  await signInForTest(page, PERSISTENCE_EDITOR);
  await expect(page.getByLabel("Caption 2 text")).toHaveValue("much later caption");
  await expect(page.getByText(/invalid caption timing/)).toBeHidden();
});

test("word timing progress does not overflow at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await openResumedAlignment(page, () => "aligning");

  const measurements = await page.evaluate(() => {
    const banner = document.querySelector<HTMLElement>(
      '[data-testid="alignment-banner"], [data-testid="caption-progress"]',
    )!;
    const bounds = banner.getBoundingClientRect();
    return {
      viewportWidth: window.innerWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      left: bounds.left,
      right: bounds.right,
      scrollWidth: banner.scrollWidth,
      clientWidth: banner.clientWidth,
    };
  });

  expect(measurements.left).toBeGreaterThanOrEqual(0);
  expect(measurements.right).toBeLessThanOrEqual(
    measurements.viewportWidth + 1,
  );
  expect(measurements.scrollWidth).toBeLessThanOrEqual(
    measurements.clientWidth + 1,
  );
  expect(measurements.documentScrollWidth).toBeLessThanOrEqual(
    measurements.viewportWidth + 1,
  );
});
