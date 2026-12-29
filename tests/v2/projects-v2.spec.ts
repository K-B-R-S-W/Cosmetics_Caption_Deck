import { test, expect, type Page } from "@playwright/test";
import { signInForTest } from "../helpers/auth";
import { setProjectsFixture, PROJECT_FIXTURE_TITLE } from "../support/projects-fixtures";

// Runs with NEW_UI_ENABLED=true: npm run test:e2e:v2
test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ request }) => {
  await setProjectsFixture(request);
});

const tiles = (page: Page) => page.locator("main ul > li");
// On a phone the sidebar (filters and New project) is a drawer behind the menu button.
const openDrawerOnPhone = async (page: Page) => {
  const menu = page.getByRole("button", { name: "Open menu" });
  if (!(await menu.isVisible())) return false;
  await menu.click();
  return true;
};
const openProjects = async (page: Page, keepDrawer = false) => {
  await signInForTest(page, "/projects");
  const drawer = await openDrawerOnPhone(page);
  // The filters appear once each project's progress has loaded, which compiles a route on first use in dev.
  await expect(page.getByRole("navigation", { name: "Filter projects" })).toBeVisible({ timeout: 30_000 });
  // Close it again so it does not cover the project cards.
  if (drawer && !keepDrawer) {
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Open menu" })).toHaveAttribute("aria-expanded", "false");
  }
};
const cardAction = async (page: Page, title: string, action: string) => {
  await page.getByRole("button", { name: `Actions for ${title}`, exact: true }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
};

test("sidebar holds the filters and nothing redundant", async ({ page }) => {
  await openProjects(page, true);
  const nav = page.getByRole("navigation", { name: "Filter projects" });
  await expect(nav.getByRole("button")).toHaveText(["All projects", "In progress", "Ready"]);
  await expect(page.getByRole("button", { name: /collapse|refresh/i })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Projects", exact: true })).toHaveCount(0);
});

test("New project focuses the name, so a name with spaces can be typed straight away", async ({ page, request }) => {
  await setProjectsFixture(request, "empty");
  await signInForTest(page, "/projects");
  await openDrawerOnPhone(page);
  await page.getByRole("button", { name: "New project", exact: true }).click();
  const input = page.getByLabel("Project title", { exact: true });
  await expect(input).toBeFocused();
  await page.keyboard.type("Sunscreen ad");
  await expect(input).toHaveValue("Sunscreen ad");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/editor\?project=[0-9a-f-]+$/);
});

test("Rename focuses and selects the old name", async ({ page }) => {
  await openProjects(page);
  await cardAction(page, PROJECT_FIXTURE_TITLE, "Rename");
  await expect(page.getByLabel("Project title", { exact: true })).toBeFocused();
  await page.keyboard.type("Serum launch reel");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "Serum launch reel", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("Duplicate shows a notice that goes away by itself", async ({ page }) => {
  await openProjects(page);
  await cardAction(page, PROJECT_FIXTURE_TITLE, "Duplicate");
  await page.getByRole("dialog").getByRole("button", { name: "Duplicate", exact: true }).click();
  const notice = page.getByText(/^Created ".*\(copy\)"\.$/);
  await expect(notice).toBeVisible();
  // Top centre of the window, floating above the page.
  const toast = page.getByRole("status").filter({ has: notice });
  await expect.poll(async () => {
    const box = (await toast.boundingBox())!;
    return Math.abs(box.x + box.width / 2 - page.viewportSize()!.width / 2);
  }).toBeLessThan(12);
  expect((await toast.boundingBox())!.y).toBeLessThan(40);
  await expect(notice).toHaveCount(0, { timeout: 8000 });
});

test("Delete asks first; Cancel keeps the project and confirm removes it", async ({ page }) => {
  await openProjects(page);
  const link = page.getByRole("link", { name: PROJECT_FIXTURE_TITLE, exact: true });
  await cardAction(page, PROJECT_FIXTURE_TITLE, "Delete");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(link).toBeVisible();
  await cardAction(page, PROJECT_FIXTURE_TITLE, "Delete");
  await page.getByRole("dialog").getByRole("button", { name: "Delete permanently", exact: true }).click();
  await expect(link).toHaveCount(0);
});

test("Delete defaults to Cancel, and Escape or Enter in the title never delete", async ({ page, request }) => {
  await openProjects(page);
  const link = page.getByRole("link", { name: PROJECT_FIXTURE_TITLE, exact: true });
  const deleteCalls = async () => (await (await request.get("http://127.0.0.1:54329/__test/deletion")).json()).calls;
  await cardAction(page, PROJECT_FIXTURE_TITLE, "Delete");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await dialog.locator(".cd-project-delete-title").click();
  await page.keyboard.press("Enter");
  expect(await deleteCalls()).toBe(0);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(link).toBeVisible();
  expect(await deleteCalls()).toBe(0);
});

test("search finds a project that is not on the first page", async ({ page, request }) => {
  await setProjectsFixture(request, "paged");
  await openProjects(page);
  await expect(tiles(page)).toHaveCount(20);
  await page.getByRole("searchbox").fill("Project 25");
  await expect(page.getByRole("link", { name: "Project 25", exact: true })).toBeVisible();
  await expect(tiles(page)).toHaveCount(1);
  await expect(page.getByText("Nothing matches")).toHaveCount(0);
});

test("a search with no results says so", async ({ page, request }) => {
  await setProjectsFixture(request, "paged");
  await openProjects(page);
  await page.getByRole("searchbox").fill("zzzz-no-such-project");
  await expect(page.getByText("Nothing matches")).toBeVisible();
});

test("a filter covers every page, not just the loaded one", async ({ page, request }) => {
  await setProjectsFixture(request, "paged");
  await openProjects(page, true);
  await expect(tiles(page)).toHaveCount(20);
  await page.getByRole("button", { name: "Ready", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ready");
  await expect.poll(() => tiles(page).count()).toBeGreaterThan(10);
  await openDrawerOnPhone(page);
  await page.getByRole("button", { name: "All projects", exact: true }).click();
  await expect(tiles(page)).toHaveCount(25);
});

test("coming back to the tab picks up changes made elsewhere", async ({ page }) => {
  await openProjects(page);
  await page.route("**/api/projects?*", async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.projects[0].title = "Renamed on another laptop";
    await route.fulfill({ response, json: body });
  });
  await expect(async () => {
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByRole("link", { name: "Renamed on another laptop" })).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15000 });
});

test("a background refresh keeps the pages already loaded", async ({ page, request }) => {
  await setProjectsFixture(request, "paged");
  await openProjects(page);
  await page.getByRole("button", { name: "Load more", exact: true }).click();
  await expect(tiles(page)).toHaveCount(25);
  await page.waitForTimeout(2200);
  const secondPage = page.waitForResponse((r) => /\/api\/projects\?.*cursor/.test(r.url()));
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await secondPage;
  await expect(tiles(page)).toHaveCount(25);
});

test("a failed background refresh leaves the list alone", async ({ page }) => {
  await openProjects(page);
  const count = await tiles(page).count();
  await page.waitForTimeout(2200);
  await page.route("**/api/projects?*", (route) => route.fulfill({ status: 503, json: {} }));
  const failed = page.waitForResponse((r) => r.url().includes("/api/projects?") && r.status() === 503);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await failed;
  await expect(tiles(page)).toHaveCount(count);
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
});

test("the whole Account row opens the menu, and clicking away closes it", async ({ page }) => {
  await openProjects(page, true);
  await page.getByText("Account", { exact: true }).click();
  const menu = page.getByRole("menu", { name: "Account options" });
  await expect(menu).toBeVisible();
  await page.mouse.click(page.viewportSize()!.width - 10, 600);
  await expect(menu).toHaveCount(0);
});

test("on a phone the drawer holds the filters and closes after choosing one", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 });
  await signInForTest(page, "/projects");
  const shell = page.locator('[data-ui="v2"]');
  await page.getByRole("button", { name: "Open menu" }).click();
  await expect(shell).toHaveAttribute("data-drawer", "true");
  await page.getByRole("button", { name: "Ready", exact: true }).click();
  await expect(shell).toHaveAttribute("data-drawer", "false");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Ready");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
});
