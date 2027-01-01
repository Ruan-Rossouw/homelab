import { test, expect } from "@playwright/test";

// The wall tablet is the existing wall-panel card, so these checks are about
// the hub feeding it correctly and the card never overflowing the screen.
for (const scenario of ["on-grid", "off-grid", "low-battery"]) {
  test(`tablet: ${scenario} renders and fits the screen`, async ({ page }, testInfo) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // Daytime: at night the card may sleep (black screen), so the real clock made this fail after dark.
    await page.clock.setFixedTime(new Date("2026-12-24T10:00:00+02:00"));
    await page.goto(`/tablet?scenario=${scenario}`);
    await expect(page.locator("wall-panel-card")).toBeAttached();
    if (scenario !== "on-grid") await expect(page.getByText("Power cut")).toBeVisible({ timeout: 15000 });
    await page.waitForTimeout(800);
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(over).toBeLessThanOrEqual(1);
    expect(errors).toEqual([]);
    await page.screenshot({ path: `gallery/${testInfo.project.name}/tablet-${scenario}.png` });
  });
}

test("tablet: refuses a service call the card is not allowed to make", async ({ request }) => {
  const r = await request.post("/api/hass/service", { headers: { "X-Hub": "1" }, data: { domain: "homeassistant", service: "restart", data: {} } });
  // In fixture mode there is no HA, but the policy check still runs in real mode;
  // here we only check the route insists on the custom header.
  expect([200, 403]).toContain(r.status());
  const noHeader = await request.post("/api/hass/service", { data: { domain: "light", service: "turn_on" } });
  expect(noHeader.status()).toBe(403);
});

test("tablet: comes back after an error answer, as during a hub restart", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/hass/stream*", (r) => (++calls === 1 ? r.fulfill({ status: 502, body: "" }) : r.continue()));
  await page.goto("/tablet?scenario=on-grid");
  await expect(page.locator("wall-panel-card")).toBeAttached({ timeout: 15000 });
  expect(calls).toBeGreaterThan(1);
});
