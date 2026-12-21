import { test, expect } from "@playwright/test";
import { looksSane } from "./helpers.js";

async function unlock(page, scenario = "on-grid") {
  await page.goto(`/admin?scenario=${scenario}`);
  await page.fill("#tk", "test-token");
  await page.click("text=Unlock");
}

test("admin: asks for the token and rejects a wrong one", async ({ page }, testInfo) => {
  await page.goto("/admin");
  await looksSane(page, testInfo, "admin-login");
  await page.fill("#tk", "wrong");
  await page.click("text=Unlock");
  await expect(page.locator(".banner")).toContainText("not accepted");
});

for (const scenario of ["on-grid", "off-grid"]) {
  test(`admin: house view, ${scenario}`, async ({ page }, testInfo) => {
    await unlock(page, scenario);
    await expect(page.getByRole("heading", { name: scenario === "on-grid" ? "On the grid" : "Power cut" })).toBeVisible();
    await looksSane(page, testInfo, `admin-house-${scenario}`);
    await expect(page).toHaveScreenshot(`admin-house-${scenario}.png`, { fullPage: true });
  });
}

test("admin: machines and containers", async ({ page }, testInfo) => {
  await unlock(page);
  await page.click("[data-tab=machines]");
  await expect(page.locator(".crow", { hasText: "jellyfin" })).toBeVisible();
  await looksSane(page, testInfo, "admin-machines");
  await expect(page).toHaveScreenshot("admin-machines.png", { fullPage: true });
});

test("admin: restart asks first, then calls the hub", async ({ page }) => {
  await unlock(page);
  await page.click("[data-tab=machines]");
  const row = page.locator(".crow", { hasText: "radarr" });
  let asked = "";
  page.on("dialog", (d) => { asked = d.message(); d.accept(); });
  const post = page.waitForRequest((r) => r.method() === "POST" && /\/api\/containers\/dell\/radarr\/restart$/.test(r.url()));
  await row.getByRole("button", { name: "Restart" }).click();
  await post;
  expect(asked).toBe("Restart radarr on dell?");
});

test("admin: protected containers cannot be stopped from the app", async ({ page }) => {
  await unlock(page);
  await page.click("[data-tab=machines]");
  const row = page.locator(".crow", { hasText: "caddy" });
  await expect(row.getByRole("button", { name: "Restart" })).toBeVisible();
  await expect(row.getByRole("button", { name: "Stop" })).toHaveCount(0);
});
