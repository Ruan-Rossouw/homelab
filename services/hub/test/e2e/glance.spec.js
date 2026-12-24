import { test, expect } from "@playwright/test";
import { looksSane, snap } from "./helpers.js";

// Home tab: the public glance, in every grid state.
const cases = [
  ["on-grid", /On the grid/],
  ["off-grid", /Power cut/],
  ["low-battery", /Power cut/],
  ["grid-unknown", /Grid unknown/],
];

for (const [scenario, title] of cases) {
  test(`home: ${scenario}`, async ({ page }, testInfo) => {
    await page.goto(`/?scenario=${scenario}`);
    await expect(page.locator("#title")).toHaveText(title);
    if (scenario !== "grid-unknown") await expect(page.locator(".pct")).toBeVisible();
    // The clock-dependent bits must not make screenshots flaky.
    await page.addStyleTag({ content: "#updated,#since{visibility:hidden}" });
    await looksSane(page, testInfo, `home-${scenario}`);
    await snap(page, `home-${scenario}.png`);
  });
}

test("home: off-grid says how long the battery lasts", async ({ page }) => {
  await page.goto("/?scenario=off-grid");
  await expect(page.locator(".run")).toContainText("Battery lasts about");
});

test("home: shows the stale banner when the house cannot be reached", async ({ page }, testInfo) => {
  test.skip(!["iphone-se", "desktop-chrome"].includes(testInfo.project.name), "same logic on every device");
  await page.goto("/?scenario=on-grid");
  await expect(page.locator("#title")).toHaveText(/On the grid/);
  await page.route("**/api/glance*", (r) => r.abort());
  await expect(page.locator("#stale")).toBeVisible({ timeout: 25000 }); // the page checks every 15 seconds
  await expect(page.locator("#title")).toHaveText(/On the grid/); // still shows the last known state
});
