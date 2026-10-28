import { expect, test } from "@playwright/test";
import { TEST_AUTH_EMAIL, TEST_AUTH_PASSWORD } from "./helpers/auth";

const LOGIN_URL = "http://localhost:3000/login";
const PROHIBITED_COPY =
  /sign[ -]?up|create (?:an )?account|continue with|google|facebook|billing|credits?|sincap|reference product/i;

test("signed-out home keeps the landing page and Sign In destination", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("heading", { name: "Cosmetics.lk CaptionDeck" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Sign In" })).toHaveAttribute(
    "href",
    "/login",
  );
});

test("default sign-in and signed-in home both land on projects", async ({
  page,
}) => {
  await page.goto(LOGIN_URL);
  await page.getByLabel("Email address").fill(TEST_AUTH_EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(TEST_AUTH_PASSWORD);
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/projects$/);
  await expect(page.locator(".cd-home-hero")).toHaveCount(0);
});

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

test("invalid credentials keep the user on login with generic copy", async ({
  page,
}) => {
  await page.goto(LOGIN_URL);
  await page.getByLabel("Email address").fill("unknown@captiondeck.test");
  await page
    .getByLabel("Password", { exact: true })
    .fill("not-a-real-password");
  await page.getByRole("button", { name: "Sign In" }).click();

  await expect(
    page.getByText(
      "Sign-in failed. Check your email and password, then try again.",
    ),
  ).toBeVisible();
  await expect(page.locator(".cd-login-error-summary")).toBeFocused();
  expect(new URL(page.url()).pathname).toBe("/login");
});

test("unknown email and wrong password use identical copy", async ({
  page,
}) => {
  const attempts = [
    ["unknown@captiondeck.test", "not-a-real-password"],
    [TEST_AUTH_EMAIL, "wrong-password"],
  ] as const;
  const messages: string[] = [];

  for (const [email, password] of attempts) {
    await page.goto(LOGIN_URL);
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign In" }).click();
    const summary = page.locator(".cd-login-error-summary");
    await expect(summary).toBeFocused();
    messages.push((await summary.textContent())?.trim() ?? "");
  }

  expect(messages[0]).toBe(messages[1]);
});

for (const [email, copy] of [
  [
    "rate-limited@captiondeck.test",
    "Sign-in is temporarily unavailable. Please wait and try again.",
  ],
  [
    "network-error@captiondeck.test",
    "The sign-in service could not be reached. Check your connection and try again.",
  ],
] as const) {
  test(`maps ${email} to its safe failure state`, async ({ page }) => {
    await page.goto(LOGIN_URL);
    await page.getByLabel("Email address").fill(email);
    await page
      .getByLabel("Password", { exact: true })
      .fill("valid-looking-password");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page.locator(".cd-login-error-summary")).toBeFocused();
    await expect(page.getByText(copy)).toBeVisible();
    await expect(page.getByLabel("Email address")).toHaveValue(email);
    await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");
  });
}

test("successful sign-in uses a safe return path and sign-out removes access", async ({
  page,
}) => {
  await page.goto(`${LOGIN_URL}?next=%2Feditor%3Ffrom%3Dlogin-test`);
  await page.getByLabel("Email address").fill(TEST_AUTH_EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(TEST_AUTH_PASSWORD);
  await page.getByRole("button", { name: "Sign In" }).click();
  await expect(page).toHaveURL(/\/editor\?from=login-test$/);

  await page.goto("/login");
  await expect(page).toHaveURL(/\/projects$/);

  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/editor");
  await expect(page).toHaveURL(/\/login\?next=%2Feditor$/);
});

for (const target of [
  "https://evil.example/editor",
  "//evil.example/editor",
  "/%5C%5Cevil.example/editor",
  "/login?next=/login",
] as const) {
  test(`unsafe return target falls back to /projects: ${target}`, async ({
    page,
  }) => {
    await page.goto(`${LOGIN_URL}?next=${encodeURIComponent(target)}`);
    await page.getByLabel("Email address").fill(TEST_AUTH_EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(TEST_AUTH_PASSWORD);
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page).toHaveURL(/\/projects$/);
  });
}

test("contains no out-of-scope account, billing, or reference-product UI", async ({
  page,
}) => {
  await page.goto(LOGIN_URL);
  await expect(page.locator("body")).not.toContainText(PROHIBITED_COPY);
  await expect(
    page.locator('a[href*="signup"], a[href*="billing"]'),
  ).toHaveCount(0);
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

  await expect(page.locator("html")).toHaveAttribute(
    "data-theme-pref",
    "system",
  );
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
});
