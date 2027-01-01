import { test, expect, visit, authed, ready, only, mockGet, heading, master, title, axeClean, layoutProblems, LOGIC, TOKEN } from "./helpers.js";

// Sign in, wrong tokens, the lockout (429) and sign out.
test.beforeEach(({}, testInfo) => only(testInfo, ...LOGIC));
const stored = (page) => page.evaluate(() => localStorage.getItem("hub-admin-token"));
const refuse = (status, headers) => [{ error: "no" }, status, headers];

test("a signed-out deep link asks for the token, then shows that screen", async ({ page }) => {
  await visit(page, "control/geyser");
  await expect(page.locator("#login-form")).toBeVisible();
  await expect(page.locator("#app")).toContainText("Enter the admin token to see the controls");
  expect(await layoutProblems(page)).toEqual([]);
  await axeClean(page);
  await page.fill("#tk", TOKEN);
  await page.click("#login-submit");
  await expect(heading(page)).toContainText("Geyser");
  await expect(page.locator("#login-form")).toHaveCount(0);
  expect(await stored(page)).toBe(TOKEN);
});

test("an empty box sends nothing; a wrong token is refused and not kept", async ({ page }) => {
  const asked = [];
  page.on("request", (r) => { if (new URL(r.url()).pathname === "/api/controls") asked.push(r.url()); });
  await visit(page);
  await page.click("#login-submit");
  await expect(page.locator("#tk")).toBeFocused();
  expect(asked).toEqual([]);
  // Mocked: real wrong tries would count toward the shared hub's lockout.
  await mockGet(page, "**/api/controls*", ...refuse(401));
  await page.fill("#tk", "wrong");
  await page.press("#tk", "Enter");
  await expect(page.locator("#login-error")).toHaveText("That token was not accepted.");
  await expect(page.locator("#tk")).toBeFocused();
  await expect(page.locator("#login-submit")).toBeEnabled();
  expect(await stored(page)).toBeNull();
});

test("locked out (429) says how long to wait", async ({ page }) => {
  await mockGet(page, "**/api/controls*", ...refuse(429, { "Retry-After": "240" }));
  await visit(page);
  await page.fill("#tk", TOKEN);
  await page.click("#login-submit");
  await expect(page.locator("#login-error")).toHaveText("Too many wrong tokens. Try again in 4 min.");
  expect(await stored(page)).toBeNull();
});

test("locked out while signed in: the token is kept and the screen recovers", async ({ page }) => {
  const locked = /\/api\/(today|controls|attention|system)\b/;
  await page.route(locked, (r) => r.fulfill({ status: 429, contentType: "application/json", headers: { "Retry-After": "300" }, body: '{"error":"locked"}' }));
  await authed(page, "system");
  await expect(master(page).locator(".retry")).toContainText("Try again in 5 min");
  await expect(page.locator("#login-form")).toHaveCount(0);
  expect(await stored(page)).toBe(TOKEN);
  await page.unroute(locked);
  await master(page).locator(".retry [data-act=retry]").click();
  await expect(master(page)).toContainText("Machines");
});

test("a token the hub stops accepting (401) signs out and forgets it", async ({ page }) => {
  await authed(page, "system");
  await mockGet(page, "**/api/lists*", ...refuse(401));
  await page.click("#tab-plan");
  await expect(page.locator("#login-error")).toHaveText("That token was not accepted.");
  expect(await stored(page)).toBeNull();
  await expect(page.locator("nav.tabs")).toBeHidden();
});

test("sign out asks first, then removes the token", async ({ page }) => {
  await authed(page, "system/settings");
  await page.click("[data-act=sign-out]");
  await expect(page.locator("dialog h2")).toHaveText("Sign out?");
  await page.click("dialog [data-close]");
  expect(await stored(page)).toBe(TOKEN);
  await page.click("[data-act=sign-out]");
  await page.click("dialog [data-ok]");
  await expect(page.locator("#login-form")).toBeVisible();
  await expect(title(page)).toHaveText("On the grid");
  expect(await stored(page)).toBeNull();
  await page.reload();
  await ready(page);
  await expect(page.locator("#login-form")).toBeVisible();
});
