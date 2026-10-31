import { expect, test } from "@playwright/test";

import {
  openPersistenceProject,
  setPersistenceFixture,
} from "./support/project-persistence-fixtures";

test.beforeEach(async ({ page, request }) => {
  await setPersistenceFixture(request, "current");
  await openPersistenceProject(page);
});

test("Delete removes the selected list caption and Ctrl+Z restores it", async ({ page }) => {
  const caption = page.getByRole("textbox", { name: "Caption 1 text" });
  await caption.click();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Delete");
  await expect(caption).toHaveCount(0);
  await page.keyboard.press("Control+z");
  await expect(page.getByRole("textbox", { name: "Caption 1 text" })).toHaveValue(
    "Saved caption from fixture.",
  );
});

test("Delete edits a caption text field without deleting its caption", async ({ page }) => {
  const caption = page.getByRole("textbox", { name: "Caption 1 text" });
  await caption.click();
  await caption.evaluate((element: HTMLTextAreaElement) => {
    const position = element.value.length - 1;
    element.setSelectionRange(position, position);
  });
  await page.keyboard.press("Delete");
  await expect(caption).toHaveCount(1);
  await expect(caption).toHaveValue("Saved caption from fixture");
});
