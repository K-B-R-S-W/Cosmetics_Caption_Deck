import { expect, test } from "@playwright/test";

test("the real segment error boundary hides details and recovers with retry", async ({
  page,
}) => {
  await page.goto("http://localhost:3000/dev/error-probe");

  const errorView = page.locator(".cd-runtime-error-card");
  await expect(errorView).toContainText("CaptionDeck needs to reload this view");
  await expect(errorView).not.toContainText("private database detail");
  await expect(errorView).not.toContainText("signed.example.invalid");

  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("heading", { name: "Error probe recovered" })).toBeVisible();
  await expect(page.locator(".cd-runtime-error-card")).not.toContainText(
    "private database detail",
  );
});
