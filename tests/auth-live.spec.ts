import { createClient } from "@supabase/supabase-js";
import { expect, test } from "@playwright/test";
import crypto from "node:crypto";

const enabled = process.env.RUN_LIVE_DB_TESTS === "1";

test("admin-created user can sign in and loses access after sign-out; public signup is disabled", async ({
  page,
}) => {
  test.skip(!enabled, "Requires exact RUN_LIVE_DB_TESTS=1 opt-in");

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  expect(url, "NEXT_PUBLIC_SUPABASE_URL must be set").toBeTruthy();
  expect(
    publishableKey,
    "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set",
  ).toBeTruthy();
  expect(serviceRoleKey, "SUPABASE_SERVICE_ROLE_KEY must be set").toBeTruthy();

  const admin = createClient(url!, serviceRoleKey!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const publicClient = createClient(url!, publishableKey!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const suffix = crypto.randomUUID();
  const email = `captiondeck-auth-${suffix}@example.invalid`;
  const password = `CaptionDeck-${crypto.randomBytes(18).toString("base64url")}!`;
  let createdUserId: string | undefined;
  let unexpectedSignupUserId: string | undefined;

  try {
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    expect(created.error).toBeNull();
    createdUserId = created.data.user?.id;
    expect(createdUserId).toBeTruthy();

    await page.goto("/login");
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page).toHaveURL(/\/editor$/);

    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto("/editor");
    await expect(page).toHaveURL(/\/login\?next=%2Feditor$/);

    const signup = await publicClient.auth.signUp({
      email: `captiondeck-signup-${suffix}@example.invalid`,
      password,
    });
    unexpectedSignupUserId = signup.data.user?.id;
    expect(signup.error).not.toBeNull();
    expect(signup.data.user).toBeNull();
  } finally {
    if (unexpectedSignupUserId) {
      await admin.auth.admin.deleteUser(unexpectedSignupUserId);
    }
    if (createdUserId) await admin.auth.admin.deleteUser(createdUserId);
  }
});
