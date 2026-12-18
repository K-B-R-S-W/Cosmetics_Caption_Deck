import { test, expect } from "@playwright/test";
import { signInForTest } from "./helpers/auth";
import { NEW_UI, projectAction } from "./helpers/ui";
import {
  setProjectsFixture,
  PROJECT_FIXTURE_TITLE,
} from "./support/projects-fixtures";
const states = [
  "empty",
  "populated",
  "create",
  "rename",
  "error",
  "duplicate-confirm",
] as const;
for (const viewport of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });
    for (const theme of ["light", "dark"] as const)
      for (const state of states)
        test(`projects ${state} ${theme}`, async ({ page, request }) => {
          test.skip(NEW_UI && state === "error", "The classic page has a Refresh button to trigger this state; the new page refreshes on its own");
          if (state === "duplicate-confirm") {
            await page.clock.install({
              time: new Date("2026-10-28T12:00:00Z"),
            });
            await page.route("**/api/projects/*/duplicate", (route) =>
              route.abort(),
            );
          }
          await setProjectsFixture(
            request,
            state === "empty" ? "empty" : "populated",
          );
          await page.addInitScript(
            (value) => localStorage.setItem("captiondeck-theme", value),
            theme,
          );
          await signInForTest(page, "/projects");
          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          if (state !== "error") {
            await expect(
              page.getByText("Loading projects...", { exact: true }),
            ).toHaveCount(0);
          }
          if (state === "duplicate-confirm")
            await projectAction(page, "Duplicate", PROJECT_FIXTURE_TITLE);
          // On a phone the new page keeps New project inside the menu drawer.
          if (NEW_UI && viewport.name === "mobile" && state === "create")
            await page.getByRole("button", { name: "Open menu", exact: true }).click();
          if (state === "create")
            await page
              .getByRole("button", { name: "New project", exact: true })
              .click();
          if (state === "rename")
            await projectAction(page, "Rename", PROJECT_FIXTURE_TITLE);
          if (state === "error") {
            await page.route("**/api/projects?*", (route) =>
              route.fulfill({
                status: 503,
                contentType: "application/json",
                body: JSON.stringify({ errorCode: "BACKEND_FAILURE" }),
              }),
            );
            await page
              .getByRole("button", { name: "Refresh projects", exact: true })
              .click();
            await expect(
              page.getByRole("button", { name: "Retry", exact: true }),
            ).toBeVisible();
          }
          await page.evaluate(() => document.fonts.ready);
          if (state === "duplicate-confirm")
            await page.clock.pauseAt(
              new Date(await page.evaluate(() => Date.now() + 100)),
            );
          await page.mouse.move(0, 0);
          await page.evaluate(() => {
            if (document.activeElement instanceof HTMLElement)
              document.activeElement.blur();
            window.scrollTo({ top: 0, left: 0, behavior: "instant" });
          });
          await expect(page).toHaveScreenshot(
            `projects-${state}-${theme}-${viewport.name}.png`,
            { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
          );
        });
  });
}
