import { expect, type Page } from "@playwright/test";

export const TEST_AUTH_EMAIL = "staff@captiondeck.test";
export const TEST_AUTH_PASSWORD = "TestPassword123!";

export async function signInForTest(page: Page, target = "/editor") {
  await page.goto(`/login?next=${encodeURIComponent(target)}`);
  const email = page.getByLabel("Email address");
  const password = page.getByLabel("Password", { exact: true });
  // A slower browser (WebKit in dev) can still be starting the page when typing begins, and the
  // start-up clears what was typed. Type again until both values stay.
  await expect(async () => {
    if ((await email.inputValue()) !== TEST_AUTH_EMAIL) await email.fill(TEST_AUTH_EMAIL);
    if ((await password.inputValue()) !== TEST_AUTH_PASSWORD) await password.fill(TEST_AUTH_PASSWORD);
    await page.waitForTimeout(150);
    expect(await email.inputValue()).toBe(TEST_AUTH_EMAIL);
    expect(await password.inputValue()).toBe(TEST_AUTH_PASSWORD);
  }).toPass({ timeout: 15_000 });
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page).toHaveURL(
    new RegExp(`${target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
  );
}
