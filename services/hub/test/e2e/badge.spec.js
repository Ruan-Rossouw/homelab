// The badges count what has not been looked at yet; the list keeps everything.
import { test, expect } from "@playwright/test";
import { authed, go, detail } from "./helpers.js";

test("the bell badge clears once the list has been seen, and stays cleared", async ({ page }) => {
  await authed(page, "today");
  const bell = page.locator(".bell:visible").first();
  await expect(bell.locator(".badge")).toBeVisible();
  await go(page, "today/attention");
  await expect(detail(page).locator("li").first()).toBeVisible();
  await go(page, "today");
  await expect(page.locator(".bell .badge")).toHaveCount(0);
  await expect(page.locator("#tab-system .badge")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".bell:visible").first()).toBeVisible();
  await expect(page.locator(".bell .badge")).toHaveCount(0);
});
