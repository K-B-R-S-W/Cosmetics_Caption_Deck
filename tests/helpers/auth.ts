import { expect, type Page } from "@playwright/test";

export const TEST_AUTH_EMAIL = "staff@captiondeck.test";
export const TEST_AUTH_PASSWORD = "TestPassword123!";

export async function signInForTest(page: Page, target = "/editor") {
  await page.goto(`/login?next=${encodeURIComponent(target)}`);
  await page.getByLabel("Email address").fill(TEST_AUTH_EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(TEST_AUTH_PASSWORD);
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page).toHaveURL(
    new RegExp(`${target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`),
  );
}
