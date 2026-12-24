import { test, expect } from "@playwright/test";
import { looksSane, signIn, snap } from "./helpers.js";

// House and Machines tabs (LAN listener, admin token).

test("sign in: asks for the token and rejects a wrong one", async ({ page }, testInfo) => {
  await page.goto("/#house");
  await expect(page.locator("#login-form")).toBeVisible();
  await looksSane(page, testInfo, "signin");
  await snap(page, "signin.png");
  await page.fill("#tk", "wrong");
  await page.click("#login-submit");
  await expect(page.locator("#login-error")).toContainText("That token was not accepted.");
  await looksSane(page, testInfo, "signin-wrong");
});

for (const scenario of ["on-grid", "off-grid"]) {
  test(`house: ${scenario}`, async ({ page }, testInfo) => {
    await signIn(page, "/#house", scenario);
    await expect(page.locator(".house-hero h2")).toHaveText(scenario === "on-grid" ? "On the grid" : "Power cut");
    await looksSane(page, testInfo, `house-${scenario}`);
    await snap(page, `house-${scenario}.png`);
  });
}

test("machines and containers", async ({ page }, testInfo) => {
  await signIn(page, "/#machines");
  await expect(page.locator("button.crow", { hasText: "jellyfin" })).toBeVisible();
  await looksSane(page, testInfo, "machines");
  await snap(page, "machines.png");
});

test("machines: the action sheet", async ({ page }, testInfo) => {
  await signIn(page, "/#machines");
  await page.locator("button.crow", { hasText: "radarr" }).click();
  await expect(page.locator("#sheet")).toBeVisible();
  await expect(page.locator("#sheet .sheet-btn[data-act=restart]")).toBeVisible();
  await looksSane(page, testInfo, "machines-sheet");
  await expect(page).toHaveScreenshot("machines-sheet.png");
});

test("machines: restart asks first, then calls the hub", async ({ page }) => {
  await signIn(page, "/#machines");
  await page.locator("button.crow", { hasText: "radarr" }).click();
  await page.click("#sheet .sheet-btn[data-act=restart]");
  await expect(page.locator("#alert-title")).toHaveText("Restart radarr?");
  const post = page.waitForRequest((r) => r.method() === "POST" && /\/api\/containers\/[\w.-]+\/radarr\/restart$/.test(r.url()));
  await page.click("#alert .alert-btns button[data-act=ok]");
  const req = await post;
  expect(req.headers()["x-hub"]).toBe("1");
  expect(req.headers().authorization).toBe("Bearer test-token");
  await expect(page.locator("#toast")).toContainText("radarr");
  await expect(page.locator("#toast")).not.toHaveClass(/error/);
});

test("machines: cancelling the confirm sends nothing", async ({ page }) => {
  await signIn(page, "/#machines");
  let posted = false;
  page.on("request", (r) => { if (r.method() === "POST") posted = true; });
  await page.locator("button.crow", { hasText: "radarr" }).click();
  await page.click("#sheet .sheet-btn[data-act=stop]");
  await expect(page.locator("#alert-title")).toHaveText("Stop radarr?");
  await page.click("#alert .alert-btns button[data-act=cancel]");
  await expect(page.locator("#alert")).toBeHidden();
  expect(posted).toBe(false);
});

test("machines: a failing action shows an error toast", async ({ page }) => {
  await signIn(page, "/#machines");
  await page.route("**/api/containers/**", (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "docker said no" }) }));
  await page.locator("button.crow", { hasText: "radarr" }).click();
  await page.click("#sheet .sheet-btn[data-act=restart]");
  await page.click("#alert .alert-btns button[data-act=ok]");
  await expect(page.locator("#toast.error")).toContainText("docker said no");
});

test("machines: protected containers cannot be stopped from the app", async ({ page }) => {
  await signIn(page, "/#machines");
  await page.locator("button.crow", { hasText: "caddy" }).first().click();
  await expect(page.locator("#sheet .sheet-btn[data-act=restart]")).toBeVisible();
  await expect(page.locator("#sheet .sheet-btn[data-act=stop]")).toHaveCount(0);
});

test("machines: search filters the list", async ({ page }) => {
  await signIn(page, "/#machines");
  await expect(page.locator("button.crow", { hasText: "jellyfin" })).toBeVisible();
  const before = await page.locator("button.crow").count();
  await page.fill("#search", "radarr");
  await expect(page.locator("button.crow", { hasText: "jellyfin" })).toHaveCount(0);
  await expect(page.locator("button.crow", { hasText: "radarr" }).first()).toBeVisible();
  expect(await page.locator("button.crow").count()).toBeLessThan(before);
  await page.click("#search-clear");
  await expect(page.locator("button.crow")).toHaveCount(before);
});

test("/admin opens the House tab", async ({ page }) => {
  await signIn(page, "/admin");
  await expect(page.locator(".house-hero h2")).toBeVisible();
  await expect(page.locator("#tab-house")).toHaveAttribute("aria-current", "page");
});

test("locking forgets the token", async ({ page }) => {
  await signIn(page, "/#house");
  await expect(page.locator(".house-hero h2")).toBeVisible();
  await page.click("#logout");
  await expect(page.locator("#login-form")).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("hub-admin-token"))).toBeNull();
});
