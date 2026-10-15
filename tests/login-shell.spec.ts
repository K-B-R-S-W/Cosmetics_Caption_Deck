import { expect, test } from "@playwright/test";

const LOGIN_URL = "http://localhost:3000/login";
const PROHIBITED_COPY =
  /sign[ -]?up|create (?:an )?account|continue with|google|facebook|billing|credits?|sincap|reference product/i;

test("empty submit focuses a linked error summary with associated fields", async ({
  page,
}) => {
  await page.goto(LOGIN_URL);
  await page.getByRole("button", { name: "Sign In" }).click();

  const summary = page.locator(".cd-login-error-summary");
  await expect(summary).toBeFocused();
  await expect(summary).toHaveAttribute("role", "alert");
  await expect(page.getByLabel("Email address")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await expect(page.getByLabel("Password", { exact: true })).toHaveAttribute(
    "aria-invalid",
    "true",
  );

  await summary.getByRole("link", { name: "Enter your password." }).click();
  await expect(page.getByLabel("Password", { exact: true })).toBeFocused();
});

test("keyboard order and password visibility controls are deterministic", async ({
  page,
}) => {
  await page.goto(LOGIN_URL);
  const email = page.getByLabel("Email address");
  const password = page.getByLabel("Password", { exact: true });

  await email.focus();
  await page.keyboard.press("Tab");
  await expect(password).toBeFocused();
  await page.keyboard.press("Tab");
  const show = page.getByRole("button", { name: "Show password" });
  await expect(show).toBeFocused();
  await expect(show).toHaveAttribute("aria-pressed", "false");

  await page.keyboard.press("Enter");
  await expect(password).toHaveAttribute("type", "text");
  const hide = page.getByRole("button", { name: "Hide password" });
  await expect(hide).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Sign In" })).toBeFocused();
});

test("valid-looking credentials end at shell-unavailable without navigation", async ({
  page,
}) => {
  await page.goto(LOGIN_URL);
  await page.getByLabel("Email address").fill("editor@cosmetics.lk");
  await page
    .getByLabel("Password", { exact: true })
    .fill("not-a-real-password");
  await page.getByRole("button", { name: "Sign In" }).click();

  await expect(page.getByText("Sign-in is not available yet.")).toBeVisible();
  await expect(page.locator(".cd-login-error-summary")).toBeFocused();
  expect(new URL(page.url()).pathname).toBe("/login");
});

test("contains no out-of-scope account, billing, or reference-product UI", async ({
  page,
}) => {
  await page.goto(LOGIN_URL);
  await expect(page.locator("body")).not.toContainText(PROHIBITED_COPY);
  await expect(page.locator('a[href*="signup"], a[href*="billing"]')).toHaveCount(
    0,
  );
});

test("light, dark, and System themes resolve and update", async ({ page }) => {
  await page.goto(LOGIN_URL);
  const theme = page.getByRole("radiogroup", {
    name: "Interface theme selection",
  });

  await theme.getByText("Light", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await theme.getByText("Dark", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.emulateMedia({ colorScheme: "dark" });
  await theme.getByText("System", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});

test("reduced motion uses the reduced duration tokens", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(LOGIN_URL);
  const durations = await page.locator("html").evaluate((element) => {
    const styles = getComputedStyle(element);
    return [
      styles.getPropertyValue("--dur-fast").trim(),
      styles.getPropertyValue("--dur-base").trim(),
    ];
  });
  expect(durations).toEqual(["1ms", "1ms"]);
});

test("blocked localStorage falls back to the live System theme", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "light" });
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new DOMException("Storage blocked", "SecurityError");
    };
    Storage.prototype.setItem = () => {
      throw new DOMException("Storage blocked", "SecurityError");
    };
    Storage.prototype.removeItem = () => {
      throw new DOMException("Storage blocked", "SecurityError");
    };
  });
  await page.goto(LOGIN_URL);

  await expect(page.locator("html")).toHaveAttribute("data-theme-pref", "system");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
