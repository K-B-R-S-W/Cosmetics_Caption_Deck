import { expect, test, type Page } from "@playwright/test";
import {
  RESET_PASSWORD_COPY,
  SET_PASSWORD_COPY,
} from "../lib/auth/passwordState";
import { CONTINUE_COPY } from "../lib/auth/authPageCopy";

// Author only. Every new baseline remains PENDING owner approval. Existing
// login PNGs, comparison options and configs are intentionally untouched.
const themes = ["light", "dark"] as const;
const viewports = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
] as const;
const states = [
  "forgot-idle",
  "forgot-accepted",
  "continue-recovery",
  "link-error",
  "set-password-idle",
  "set-password-success",
] as const;
async function setup(page: Page, state: (typeof states)[number]) {
  if (state.startsWith("forgot")) {
    await page.goto("/forgot-password");
    if (state === "forgot-accepted") {
      // Freeze only the countdown in this isolated new capture, never mask UI.
      await page.clock.setFixedTime(new Date());
      await page
        .getByLabel(RESET_PASSWORD_COPY.emailLabel)
        .fill("staff@captiondeck.test");
      await page
        .getByRole("button", { name: RESET_PASSWORD_COPY.submit })
        .click();
      await expect(
        page.getByText(RESET_PASSWORD_COPY.accepted, { exact: true }),
      ).toBeVisible();
    }
  } else if (state === "link-error")
    await page.goto("/auth/link-error?reason=invalid");
  else {
    await page.goto(
      "/auth/continue?token_hash=rec_valid_0123456789abcdef&type=recovery",
    );
    if (state.startsWith("set-password")) {
      await page
        .getByRole("button", { name: CONTINUE_COPY.submit, exact: true })
        .click();
      await expect(page).toHaveURL(/\/auth\/set-password$/);
      if (state === "set-password-success") {
        await page
          .getByLabel(SET_PASSWORD_COPY.newPasswordLabel, { exact: true })
          .fill("NewPassword123!");
        await page
          .getByLabel(SET_PASSWORD_COPY.confirmationLabel, { exact: true })
          .fill("NewPassword123!");
        await page
          .getByRole("button", { name: SET_PASSWORD_COPY.submit, exact: true })
          .click();
        await expect(
          page.getByText(SET_PASSWORD_COPY.successTitle, { exact: true }),
        ).toBeVisible();
      }
    }
  }
}
for (const viewport of viewports) {
  test.describe(`${viewport.name} ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });
    for (const theme of themes)
      for (const state of states) {
        test(`recovery ${state} ${theme}`, async ({ page }) => {
          await page.addInitScript(
            (value) => localStorage.setItem("captiondeck-theme", value),
            theme,
          );
          await setup(page, state);
          await expect(page.locator("html")).toHaveAttribute(
            "data-theme",
            theme,
          );
          await page.evaluate(() => document.fonts.ready);
          await page.mouse.move(0, 0);
          await page.evaluate(() => {
            if (document.activeElement instanceof HTMLElement)
              document.activeElement.blur();
          });
          await expect(page).toHaveScreenshot(
            `auth-recovery-${state}-${theme}-${viewport.name}.png`,
            { animations: "disabled", caret: "hide", maxDiffPixelRatio: 0.002 },
          );
        });
      }
  });
}
