import { expect, test, type Page } from "@playwright/test";

/**
 * v0.6.5 — application interaction lock after closing the Keyboard Shortcuts
 * dialog. Opening a Dialog from a modal DropdownMenuItem previously left
 * `body { pointer-events: none }` behind (competing react-remove-scroll body
 * locks), making the whole app unclickable. These tests use real clicks to
 * verify the page is interactive again after the dialog closes.
 */
async function bodyPointerEvents(page: Page): Promise<string> {
  return page.evaluate(() => getComputedStyle(document.body).pointerEvents);
}

async function openShortcuts(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Help" }).click();
  await page.getByTestId("shortcuts-menu-item").click();
  await expect(page.getByTestId("shortcuts-dialog")).toBeVisible();
}

test("app is interactive after closing Keyboard Shortcuts via Done", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");

  await openShortcuts(page);
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByTestId("shortcuts-dialog")).toBeHidden();

  expect(await bodyPointerEvents(page)).toBe("auto");

  // A real click on a main app control must actually work.
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
});

test("app is interactive after closing Keyboard Shortcuts via Escape", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");

  await openShortcuts(page);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("shortcuts-dialog")).toBeHidden();

  expect(await bodyPointerEvents(page)).toBe("auto");
  await page.getByRole("button", { name: "Toggle schema explorer" }).click();
});

test("repeated open/close does not leave an interaction lock", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");

  for (let i = 0; i < 6; i++) {
    await openShortcuts(page);
    await page.getByRole("button", { name: "Done" }).click();
    await expect(page.getByTestId("shortcuts-dialog")).toBeHidden();
  }
  expect(await bodyPointerEvents(page)).toBe("auto");
});

test("menu-triggered Report Bug also restores interactivity", async ({ page }) => {
  await page.goto("/");
  await page.waitForLoadState("networkidle");

  await page.getByRole("button", { name: "Help" }).click();
  await page.getByTestId("report-bug-menu-item").click();
  await expect(page.getByTestId("report-bug-dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("report-bug-dialog")).toBeHidden();

  expect(await bodyPointerEvents(page)).toBe("auto");
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-dialog")).toBeVisible();
});
