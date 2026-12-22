import { expect, test, type Page } from "@playwright/test";
import {
  RESET_PASSWORD_COPY,
  SET_PASSWORD_COPY,
} from "../lib/auth/passwordState";
import { CONTINUE_COPY, LINK_ERROR_COPY } from "../lib/auth/authPageCopy";

const stub = "http://127.0.0.1:54329";
const recovery = "rec_valid_0123456789abcdef";
const invite = "inv_valid_0123456789abcdef";
// Counter assertions share the synthetic stub: run this spec serially. No real
// project, mail delivery, snapshot generation or browser run by the author.
test.describe.configure({ mode: "serial" });
async function start(page: Page, token = recovery, type = "recovery") {
  await page.goto(`/auth/continue?token_hash=${token}&type=${type}`);
  await page
    .getByRole("button", { name: CONTINUE_COPY.submit, exact: true })
    .click();
  await expect(page).toHaveURL(/\/auth\/set-password$/);
  await expect(page.getByText("Account: staff@captiondeck.test")).toBeVisible();
  expect(page.url()).not.toContain("token_hash");
}
async function password(page: Page, value: string, confirmation = value) {
  await page.waitForFunction(() => {
    const input = document.querySelector<HTMLInputElement>(
      'form[aria-label="Set password"] input[type="password"]',
    );
    return Boolean(
      input && Object.keys(input).some((key) => key.startsWith("__reactProps$")),
    );
  });
  await page
    .getByLabel(SET_PASSWORD_COPY.newPasswordLabel, { exact: true })
    .fill(value);
  await page
    .getByLabel(SET_PASSWORD_COPY.confirmationLabel, { exact: true })
    .fill(confirmation);
  await page
    .getByRole("button", { name: SET_PASSWORD_COPY.submit, exact: true })
    .click();
}
async function count(page: Page) {
  return (await (await page.request.get(`${stub}/__test/verify-count`)).json())
    .count as number;
}

test("login recovery affordance navigates and reset validation focuses the summary", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page).toHaveURL(/\/forgot-password$/);
  await page.getByRole("button", { name: RESET_PASSWORD_COPY.submit }).click();
  await expect(page.locator(".cd-login-error-summary")).toBeFocused();
  await page
    .getByRole("link", { name: RESET_PASSWORD_COPY.emailRequired })
    .click();
  await expect(page.getByLabel(RESET_PASSWORD_COPY.emailLabel)).toBeFocused();
});
for (const email of [
  "staff@captiondeck.test",
  "unknown@captiondeck.test",
  "rate-limited@captiondeck.test",
  "network-error@captiondeck.test",
]) {
  test(`reset response is identical for ${email}`, async ({ page }) => {
    await page.goto("/forgot-password");
    await page.clock.install();
    await page.getByLabel(RESET_PASSWORD_COPY.emailLabel).fill(email);
    await page
      .getByRole("button", { name: RESET_PASSWORD_COPY.submit })
      .click();
    await expect(
      page.getByText(RESET_PASSWORD_COPY.accepted, { exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: RESET_PASSWORD_COPY.resend }),
    ).toBeDisabled();
    await page.clock.fastForward(61000);
    await expect(
      page.getByRole("button", { name: RESET_PASSWORD_COPY.resend }),
    ).toBeEnabled();
  });
}
for (const [token, type] of [
  [recovery, "recovery"],
  [invite, "invite"],
]) {
  test(`real Continue click verifies ${type} and cleans the URL`, async ({
    page,
  }) => {
    await start(page, token, type);
  });
}
for (const [token, type, network] of [
  ["rec_expired_0123456789abcdef", "recovery", false],
  ["inv_used_0123456789abcdef", "invite", false],
  ["rec_invalid_0123456789abcdef", "recovery", false],
  ["rec_network_0123456789abcdef", "recovery", true],
  ["invalid", "recovery", false],
] as const) {
  test(`bad link ${token} yields safe error copy`, async ({ page }) => {
    await page.goto(`/auth/continue?token_hash=${token}&type=${type}`);
    const button = page.getByRole("button", {
      name: CONTINUE_COPY.submit,
      exact: true,
    });
    if (token !== "invalid") await button.click();
    await expect(page).toHaveURL(/\/auth\/link-error\?/);
    await expect(
      page.getByText(
        network ? LINK_ERROR_COPY.network : LINK_ERROR_COPY.invalid,
        { exact: true },
      ),
    ).toBeVisible();
    expect(page.url()).not.toContain("token_hash");
    if (token.length > 7) expect(page.url()).not.toContain(token);
    if (type === "invite")
      await expect(page.getByText(LINK_ERROR_COPY.invite)).toBeVisible();
  });
}
test("GET Continue/confirm and foreign-origin POST never consume a hash", async ({
  page,
}) => {
  await page.request.get(`${stub}/__test/verify-count?reset=1`);
  await page.goto(`/auth/continue?token_hash=${recovery}&type=recovery`);
  expect(await count(page)).toBe(0);
  await page.goto(`/auth/confirm?token_hash=${recovery}&type=recovery`);
  expect(await count(page)).toBe(0);
  const response = await page.request.post("/auth/confirm", {
    headers: { Origin: "https://foreign.invalid" },
    form: { token_hash: recovery, type: "recovery" },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
  expect(response.headers().location).toContain(
    "/auth/link-error?reason=invalid",
  );
  expect(await count(page)).toBe(0);
});
test("set-password validation, provider errors and success", async ({
  page,
}) => {
  await start(page);
  await password(page, "short");
  await expect(page.locator(".cd-login-error-summary")).toContainText(
    SET_PASSWORD_COPY.passwordTooShort,
  );
  await password(page, "LongPassword123!", "different");
  await expect(page.locator(".cd-login-error-summary")).toContainText(
    SET_PASSWORD_COPY.confirmationMismatch,
  );
  await password(page, "WeakPassword123!");
  await expect(page.locator(".cd-login-error-summary")).toContainText(
    SET_PASSWORD_COPY.weakPassword,
  );
  await password(page, "SamePassword123!");
  await expect(page.locator(".cd-login-error-summary")).toContainText(
    SET_PASSWORD_COPY.samePassword,
  );
  await password(page, "NewPassword123!");
  await expect(page.locator('.cd-login-card [role="status"]')).toContainText(
    SET_PASSWORD_COPY.successTitle,
  );
  await expect(
    page.getByLabel(SET_PASSWORD_COPY.newPasswordLabel, { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: SET_PASSWORD_COPY.continue }),
  ).toHaveAttribute("href", "/projects");
});
test("signed-out setup uses the server guard and safe login fallback", async ({
  page,
}) => {
  await page.goto("/auth/set-password");
  await expect(page).toHaveURL(/\/login\?next=%2Fprojects$/);
});
test("keyboard Continue and form controls work without pointer submission", async ({
  page,
}) => {
  await page.goto(`/auth/continue?token_hash=${recovery}&type=recovery`);
  await page
    .getByRole("button", { name: CONTINUE_COPY.submit, exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/auth\/set-password$/);
  const next = page.getByLabel(SET_PASSWORD_COPY.newPasswordLabel, { exact: true });
  const again = page.getByLabel(SET_PASSWORD_COPY.confirmationLabel, { exact: true });
  // A page that is still starting (dev compile) can clear what was typed: type until it stays.
  await expect(async () => {
    if ((await next.inputValue()) !== "NewPassword123!") await next.fill("NewPassword123!");
    if ((await again.inputValue()) !== "NewPassword123!") await again.fill("NewPassword123!");
    await page.waitForTimeout(150);
    expect(await next.inputValue()).toBe("NewPassword123!");
    expect(await again.inputValue()).toBe("NewPassword123!");
  }).toPass({ timeout: 15_000 });
  await page
    .getByRole("button", { name: SET_PASSWORD_COPY.submit, exact: true })
    .focus();
  await page.keyboard.press("Enter");
  await expect(
    page.getByText(SET_PASSWORD_COPY.successTitle, { exact: true }),
  ).toBeVisible();
});
test("every new page includes the existing theme control", async ({ page }) => {
  for (const route of [
    "/forgot-password",
    `/auth/continue?token_hash=${recovery}&type=recovery`,
    "/auth/link-error?reason=invalid",
  ]) {
    await page.goto(route);
    await expect(
      page.getByRole("radiogroup", { name: "Interface theme selection" }),
    ).toBeVisible();
  }
  await start(page);
  await expect(
    page.getByRole("radiogroup", { name: "Interface theme selection" }),
  ).toBeVisible();
});
