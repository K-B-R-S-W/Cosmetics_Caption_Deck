import type { Locator, Page } from "@playwright/test";

/**
 * The app serves the redesigned UI unless NEW_UI_ENABLED=false. The classic UI is kept
 * (npm run test:e2e:classic) so specs that exist for both read this to pick the right text.
 */
export const NEW_UI = !["false", "0"].includes((process.env.NEW_UI_ENABLED ?? "").trim().toLowerCase());

/**
 * One locator for "the app said X". The classic UI shows an inline notice,
 * the new UI shows a popup, and their wording differs.
 */
export function appMessage(page: Page, classicText: string, newText: RegExp): Locator {
  return NEW_UI
    ? page.getByText(newText).first()
    : page.locator(".cd-export-notice, [role=status]").filter({ hasText: classicText }).first();
}

/** Opens the font list in the Style area of whichever editor is showing. */
export async function openFontList(page: Page): Promise<void> {
  if (NEW_UI) {
    await page.getByRole("navigation", { name: "Editor tools" }).getByRole("button", { name: "Style", exact: true }).click();
    await page.locator("#cd-advanced-panel").getByRole("button", { name: "Fonts", exact: true }).click();
    return;
  }
  await page.getByRole("tab", { name: "Styles" }).click();
  await page.getByRole("radiogroup", { name: "Caption style section" }).getByText("Fonts", { exact: true }).click();
}

/** The project cards on the Projects page. */
export function projectCards(page: Page): Locator {
  return NEW_UI ? page.locator("main ul > li") : page.locator(".cd-project-card");
}

/** Opens the "Delete project permanently?" dialog for the first project. */
export async function openDeleteDialog(page: Page): Promise<void> {
  if (NEW_UI) {
    await page.getByRole("button", { name: /^Actions for / }).first().click();
    await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
    return;
  }
  await page.getByRole("button", { name: "Delete", exact: true }).first().click();
}

export const deletedMessage = (page: Page): Locator =>
  appMessage(page, "Project deleted. Cleanup continues in the background.", /Project deleted/);

/** Opens an action (Rename, Duplicate) from a project's menu on the new page, or clicks its own button on the classic one. */
export async function projectAction(page: Page, action: "Rename" | "Duplicate", title: string): Promise<void> {
  if (NEW_UI) {
    await page.getByRole("button", { name: `Actions for ${title}`, exact: true }).click();
    await page.getByRole("menuitem", { name: action, exact: true }).click();
    return;
  }
  await page.getByRole("button", { name: `${action} ${title}`, exact: true }).click();
}
