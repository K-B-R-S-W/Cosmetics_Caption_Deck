import { test, expect } from "@playwright/test";
import {
  documentPattern,
  openPersistenceProject,
  setPersistenceFixture,
} from "./support/project-persistence-fixtures";
const states = ["saved", "saving", "offline", "failed", "conflict"] as const;
for (const viewport of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
]) {
  test.describe(viewport.name, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });
    for (const theme of ["light", "dark"] as const)
      for (const state of states) {
        test(`persistence ${state} ${theme}`, async ({
          page,
          context,
          request,
        }) => {
          await setPersistenceFixture(request, "current");
          await page.clock.install({ time: new Date("2026-10-28T12:00:00Z") });
          await page.addInitScript(
            (value) => localStorage.setItem("captiondeck-theme", value),
            theme,
          );
          await openPersistenceProject(page);
          await page.evaluate(() => document.fonts.ready);
          if (state === "offline") await context.setOffline(true);
          let releaseSaving: (() => void) | undefined;
          if (state === "saving") {
            const gate = new Promise<void>((resolve) => {
              releaseSaving = resolve;
            });
            await page.route(documentPattern, async (route) => {
              if (route.request().method() !== "PUT") return route.continue();
              await gate;
              await route.abort().catch(() => {});
            });
          }
          if (state === "failed" || state === "conflict")
            await page.route(documentPattern, (route) =>
              route.request().method() === "PUT"
                ? route.fulfill({
                    status: state === "failed" ? 503 : 409,
                    contentType: "application/json",
                    body: JSON.stringify({
                      errorCode:
                        state === "failed"
                          ? "BACKEND_FAILURE"
                          : "REVISION_CONFLICT",
                    }),
                  })
                : route.continue(),
            );
          if (state !== "saved")
            await page
              .getByLabel("Project title", { exact: true })
              .fill("Autosave example");
          const text = {
            saved: "Saved",
            saving: "Saving…",
            offline: "Offline - will save when you reconnect",
            failed: "Save failed",
            conflict: "Conflict",
          }[state];
          await expect(page.locator(".cd-owned-save")).toContainText(text);
          await page.clock.pauseAt(
            new Date(await page.evaluate(() => Date.now() + 100)),
          );
          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          await page.evaluate(() => document.fonts.ready);
          if (viewport.name === "mobile") {
            const overlaps = await page.evaluate(() => {
              const status = document
                .querySelector(".cd-owned-save")!
                .getBoundingClientRect();
              return [
                ...document.querySelectorAll(
                  ".cd-topbar-right > a, .cd-topbar-right > button, .cd-account-menu-button",
                ),
              ].some((element) => {
                const control = element.getBoundingClientRect();
                return (
                  status.left < control.right &&
                  status.right > control.left &&
                  status.top < control.bottom &&
                  status.bottom > control.top
                );
              });
            });
            expect(overlaps).toBe(false);
          }
          await page.mouse.move(0, 0);
          await page.evaluate(() => {
            if (document.activeElement instanceof HTMLElement)
              document.activeElement.blur();
            window.scrollTo({ top: 0, left: 0, behavior: "instant" });
          });
          try {
            await expect(page).toHaveScreenshot(
              `persistence-${state}-${theme}-${viewport.name}.png`,
              { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
            );
          } finally {
            releaseSaving?.();
          }
        });
      }
  });
}
