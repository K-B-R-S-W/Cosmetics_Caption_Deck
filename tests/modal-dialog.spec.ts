import { expect, test, type Page } from "@playwright/test";

const PROBE_URL = "http://localhost:3000/dev/modal-probe";

async function openDialog(page: Page) {
  const opener = page.getByRole("button", { name: "Open dialog" });
  await opener.click();
  const dialog = page.getByRole("dialog", { name: "Dialog behavior probe" });
  await expect(dialog).toBeVisible();
  const titleId = await dialog.getAttribute("aria-labelledby");
  expect(titleId).toBeTruthy();
  await expect(page.locator(`[id="${titleId}"]`)).toHaveText(
    "Dialog behavior probe",
  );
  return { opener, dialog };
}

test("contains focus and restores the opener for every close path", async ({
  page,
}) => {
  await page.goto(PROBE_URL);

  let probe = await openDialog(page);
  await expect(page.getByRole("button", { name: "Close dialog" })).toBeFocused();
  const programmatic = page.getByRole("button", { name: "Programmatic close" });
  await programmatic.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Close dialog" })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(programmatic).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(probe.dialog).not.toBeVisible();
  await expect(probe.opener).toBeFocused();

  probe = await openDialog(page);
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(probe.dialog).not.toBeVisible();
  await expect(probe.opener).toBeFocused();

  probe = await openDialog(page);
  const bounds = await probe.dialog.boundingBox();
  expect(bounds).not.toBeNull();
  await page.mouse.click(Math.max(1, bounds!.x - 8), Math.max(1, bounds!.y - 8));
  await expect(probe.dialog).not.toBeVisible();
  await expect(probe.opener).toBeFocused();

  probe = await openDialog(page);
  await page.getByRole("button", { name: "Programmatic close" }).click();
  await expect(probe.dialog).not.toBeVisible();
  await expect(probe.opener).toBeFocused();
});
