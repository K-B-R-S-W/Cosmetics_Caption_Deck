import { test, expect } from "@playwright/test";
import { signInForTest } from "./helpers/auth";
import { NEW_UI } from "./helpers/ui";
import {
  setProjectsFixture,
  PROJECT_FIXTURE_ID,
  PROJECT_FIXTURE_TITLE,
} from "./support/projects-fixtures";
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ request }) => {
  await setProjectsFixture(request);
});
test("signed-out dashboard redirects with safe return target", async ({
  page,
}) => {
  await page.goto("/projects");
  await expect(page).toHaveURL(/\/login\?next=%2Fprojects$/);
});
for (const name of ["Go to projects"])
  test(`explicit editor return and ${name} link confirm leaving captions`, async ({
    page,
  }) => {
    await signInForTest(page);
    const link = page.getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("href", "/projects");
    await link.click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(
      "Captions in this editor are not saved. Leave anyway?",
    );
    await dialog.getByRole("button", { name: "Stay", exact: true }).click();
    await expect(link).toBeFocused();
    await link.click();
    await page.keyboard.press("Escape");
    await expect(dialog).not.toBeVisible();
    await expect(link).toBeFocused();
    await link.click();
    await dialog.getByRole("button", { name: "Leave", exact: true }).click();
    await expect(page).toHaveURL(/\/projects$/);
  });
test("owned list and enabled cleanup-aware Delete", async ({ page }) => {
  test.skip(NEW_UI, "Checks the classic Projects header; the new page is covered in tests/v2/projects-v2.spec.ts");
  await signInForTest(page, "/projects");
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", { name: "Projects", exact: true })).toHaveCount(0);
  const brand = header.getByRole("link", { name: "CaptionDeck home" });
  await expect(brand).toHaveText("CaptionDeck");
  await expect(brand).toHaveAttribute("href", "/");
  await expect(header.getByRole("button", { name: "Account menu" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New project", exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Projects", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: PROJECT_FIXTURE_TITLE }),
  ).toHaveAttribute("href", `/editor?project=${PROJECT_FIXTURE_ID}`);
  for (const button of await page
    .getByRole("button", { name: "Delete", exact: true })
    .all())
    await expect(button).toBeEnabled();
  await expect(
    page.getByText("Available after cleanup-safe deletion is added"),
  ).toHaveCount(0);
  await expect(
    page.getByText(
      "Saving captions to projects is coming soon. Opening a project starts a fresh editor.",
    ),
  ).toHaveCount(0);
});
test("create validates, focuses summary and opens an empty owned editor", async ({
  page,
  request,
}) => {
  test.skip(NEW_UI, "Classic Projects page. Not ported yet (tests/v2/projects-v2.spec.ts covers the new page's own flows)");
  await setProjectsFixture(request, "empty");
  await signInForTest(page, "/projects");
  await expect(page.getByText("No projects yet")).toBeVisible();
  await page.getByRole("button", { name: "New project", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(
    "Creates an empty project. Your captions save automatically while you edit.",
  );
  await page.getByLabel("Project title", { exact: true }).fill(" ");
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(page.locator('.cd-project-dialog [role="alert"]')).toBeFocused();
  await page
    .getByRole("link", { name: "Check the project details and try again." })
    .click();
  await expect(page.getByLabel("Project title", { exact: true })).toBeFocused();
  await page
    .getByLabel("Project title", { exact: true })
    .fill("New local project");
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(page).toHaveURL(/\/editor\?project=[0-9a-f-]+$/);
});
test("rename refreshes first page and preserves conflict input", async ({
  page,
  request,
}) => {
  test.skip(NEW_UI, "Classic Projects page. Not ported yet (tests/v2/projects-v2.spec.ts covers the new page's own flows)");
  await signInForTest(page, "/projects");
  await page
    .getByRole("button", {
      name: `Rename ${PROJECT_FIXTURE_TITLE}`,
      exact: true,
    })
    .click();
  await page
    .getByLabel("Project title", { exact: true })
    .fill("Renamed project");
  await page
    .getByRole("button", { name: "Rename project", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "Renamed project", exact: true }),
  ).toBeVisible();
  await setProjectsFixture(request, "conflict");
  await page.reload();
  await page
    .getByRole("button", {
      name: `Rename ${PROJECT_FIXTURE_TITLE}`,
      exact: true,
    })
    .click();
  await page.getByLabel("Project title", { exact: true }).fill("Keep my input");
  await page
    .getByRole("button", { name: "Rename project", exact: true })
    .click();
  await expect(page.locator('.cd-project-dialog [role="alert"]')).toContainText(
    "This project changed. Refresh and try again.",
  );
  await expect(page.getByLabel("Project title", { exact: true })).toHaveValue(
    "Keep my input",
  );
});
test("create cap retains entered title", async ({ page, request }) => {
  test.skip(NEW_UI, "Classic Projects page. Not ported yet (tests/v2/projects-v2.spec.ts covers the new page's own flows)");
  await setProjectsFixture(request, "limit");
  await signInForTest(page, "/projects");
  await page.getByRole("button", { name: "New project", exact: true }).click();
  await page
    .getByLabel("Project title", { exact: true })
    .fill("Keep cap input");
  await page
    .getByRole("button", { name: "Create project", exact: true })
    .click();
  await expect(page.locator('.cd-project-dialog [role="alert"]')).toContainText(
    "You have reached the project limit. Projects still being deleted count toward the limit until cleanup finishes.",
  );
  await expect(page.getByLabel("Project title", { exact: true })).toHaveValue(
    "Keep cap input",
  );
});
test("Load more uses keyset paging without duplicate rows", async ({
  page,
  request,
}) => {
  test.skip(NEW_UI, "Classic Projects page. Not ported yet (tests/v2/projects-v2.spec.ts covers the new page's own flows)");
  await setProjectsFixture(request, "paged");
  await signInForTest(page, "/projects");
  await expect(page.locator(".cd-project-card")).toHaveCount(20);
  await page.getByRole("button", { name: "Load more", exact: true }).click();
  await expect(page.locator(".cd-project-card")).toHaveCount(25);
  await expect(
    page.getByRole("button", { name: "Load more", exact: true }),
  ).toHaveCount(0);
});
test("list error Retry and 401 discard prior rows", async ({ page }) => {
  test.skip(NEW_UI, "Classic Projects page. Not ported yet (tests/v2/projects-v2.spec.ts covers the new page's own flows)");
  await signInForTest(page, "/projects");
  await page.route("**/api/projects?*", (route) =>
    route.fulfill({
      status: 503,
      contentType: "application/json",
      body: JSON.stringify({ errorCode: "BACKEND_FAILURE", error: "private" }),
    }),
  );
  await page
    .getByRole("button", { name: "Refresh projects", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Retry", exact: true }),
  ).toBeVisible();
  await expect(page.locator("main")).not.toContainText("private");
  await page.unroute("**/api/projects?*");
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Retry", exact: true }),
  ).toHaveCount(0);
  await page.context().clearCookies();
  await page.route("**/api/projects?*", (route) =>
    route.fulfill({ status: 401, contentType: "application/json", body: "{}" }),
  );
  await page
    .getByRole("button", { name: "Refresh projects", exact: true })
    .click();
  await expect(page).toHaveURL(/\/login\?next=%2Fprojects$/);
  await expect(page.locator(".cd-project-card")).toHaveCount(0);
});
test("foreign or missing project IDs are non-enumerating", async ({ page }) => {
  await signInForTest(page, "/projects");
  await page.goto("/editor?project=99999999-9999-4999-8999-999999999999");
  await expect(
    page.getByRole("heading", { name: "Page not found", exact: true }),
  ).toBeVisible();
});

test.describe("Duplicate owned project", () => {
  test.skip(NEW_UI, "Classic Projects page. Not ported yet; the new page has its own Duplicate test in tests/v2/projects-v2.spec.ts");
  test("creates a copy at the top without navigation or a list refetch", async ({
    page,
    request,
  }) => {
    await setProjectsFixture(request);
    await signInForTest(page, "/projects");
    let reads = 0;
    page.on("request", (request) => {
      if (
        request.method() === "GET" &&
        request.url().includes("/api/projects?")
      )
        reads++;
    });
    await page
      .getByRole("button", {
        name: "Duplicate " + PROJECT_FIXTURE_TITLE,
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Duplicate", exact: true })
      .click();
    const title = PROJECT_FIXTURE_TITLE + " (copy)";
    await expect(page.getByRole("status")).toHaveText(
      'Created "' + title + '".',
    );
    await expect(
      page.locator(".cd-project-list > li").first().getByRole("link"),
    ).toHaveText(title);
    expect(reads).toBe(0);
    await expect(page).toHaveURL(/\/projects$/);
  });
  test("long titles truncate 113 code points and remove trailing whitespace", async ({
    page,
    request,
  }) => {
    await setProjectsFixture(request, "duplicate-long");
    await signInForTest(page, "/projects");
    await page
      .locator(".cd-project-card")
      .first()
      .getByRole("button", { name: /^Duplicate / })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Duplicate", exact: true })
      .click();
    const title = "A".repeat(112) + " (copy)";
    await expect(
      page.locator(".cd-project-list > li").first().getByRole("link"),
    ).toHaveText(title);
    expect([...title].length).toBeLessThanOrEqual(120);
  });
  for (const [mode, message] of [
    ["duplicate-cap", "You have reached the project limit. Projects still being deleted count toward the limit until cleanup finishes."],
    ["duplicate-not-found", "Project not found."],
    ["duplicate-unsupported", "This project's content can't be duplicated."],
    ["duplicate-unavailable", "Projects are unavailable. Try again later."],
  ])
    test(
      mode + " keeps the dialog and source row",
      async ({ page, request }) => {
        await setProjectsFixture(request, mode);
        await signInForTest(page, "/projects");
        await page
          .getByRole("button", {
            name: "Duplicate " + PROJECT_FIXTURE_TITLE,
            exact: true,
          })
          .click();
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "Duplicate", exact: true })
          .click();
        await expect(page.getByRole("dialog").getByRole("status")).toHaveText(
          message,
        );
        await expect(
          page
            .getByRole("dialog")
            .getByRole("button", { name: "Duplicate", exact: true }),
        ).toBeEnabled();
        await page.getByRole("button", { name: "Cancel", exact: true }).click();
        await expect(
          page.getByRole("link", { name: PROJECT_FIXTURE_TITLE, exact: true }),
        ).toBeVisible();
      },
    );
  test("rapid double click dispatches exactly one Duplicate request", async ({
    page,
    request,
  }) => {
    await setProjectsFixture(request);
    await signInForTest(page, "/projects");
    let count = 0,
      release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/projects/*/duplicate", async (route) => {
      count++;
      await gate;
      await route.continue();
    });
    await page
      .getByRole("button", {
        name: "Duplicate " + PROJECT_FIXTURE_TITLE,
        exact: true,
      })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Duplicate", exact: true })
      .dblclick();
    await expect.poll(() => count).toBe(1);
    await expect(
      page.getByRole("button", {
        name: "Duplicate " + PROJECT_FIXTURE_TITLE,
        exact: true,
      }),
    ).toBeDisabled();
    release();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(count).toBe(1);
  });
  test("Cancel sends nothing and restores the opener focus", async ({
    page,
    request,
  }) => {
    await setProjectsFixture(request);
    await signInForTest(page, "/projects");
    let count = 0;
    page.on("request", (request) => {
      if (request.url().includes("/duplicate")) count++;
    });
    const button = page.getByRole("button", {
      name: "Duplicate " + PROJECT_FIXTURE_TITLE,
      exact: true,
    });
    await button.click();
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    expect(count).toBe(0);
    await expect(button).toBeFocused();
  });
});
