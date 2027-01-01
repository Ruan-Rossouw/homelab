import { test, expect, authed, visit, go, ready, only, isPhone, isWide, title, heading, master, detail, axeClean, layoutProblems, PUBLIC, LOGIC } from "./helpers.js";

// Navigation, deep links, old addresses, search, themes, offline, glance-only.
const TABS = ["today", "power", "control", "plan", "system"];
const hash = (page) => page.evaluate(() => location.hash);

test("five tabs: a bar at the bottom of a phone, a column on the left of anything wider", async ({ page }) => {
  await authed(page, "today");
  const nav = page.locator("nav.tabs");
  expect(await nav.locator("a").evaluateAll((a) => a.map((x) => x.id))).toEqual(TABS.map((t) => `tab-${t}`));
  const box = await nav.boundingBox(); const vp = page.viewportSize();
  if (isPhone(page)) {
    expect(box.y + box.height).toBeGreaterThan(vp.height - 2);
    expect(box.width).toBeGreaterThan(vp.width - 2);
  } else {
    expect(box.x).toBeLessThan(2);
    expect(box.width).toBeLessThan(vp.width / 3);
    expect(box.height).toBeGreaterThan(vp.height - 2);
  }
  for (const t of TABS) {
    await page.click(`#tab-${t}`);
    await expect(page.locator(`#tab-${t}`)).toHaveAttribute("aria-current", "page");
    await ready(page);
  }
});

test("list and detail: side by side when wide, one at a time when not", async ({ page }) => {
  await authed(page, "power");
  const row = page.locator('.pane.master a.row[href="#/power/battery"]');
  if (isWide(page)) {
    await expect(master(page)).toBeVisible();
    await expect(heading(page)).toContainText("Grid and power cuts"); // picked for you
    await row.click();
    await expect(heading(page)).toContainText("Battery");
    await expect(master(page)).toBeVisible();
    await expect(row).toHaveAttribute("aria-current", "true");
    await expect(page.locator("[data-act=back]")).toBeHidden();
  } else {
    await expect(detail(page)).toBeHidden();
    await row.click();
    await expect(heading(page)).toContainText("Battery");
    await expect(master(page)).toBeHidden();
    await page.click("[data-act=back]");
    await expect(detail(page)).toBeHidden();
    await expect(master(page)).toBeVisible();
    expect(await hash(page)).toBe("#/power");
  }
});

test("a number opens its detail, and back returns to where you were", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await authed(page, "today");
  const link = page.locator('.pane.master .card a[href="#/today/attention"]').first();
  await link.scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  const y = await page.evaluate(() => window.scrollY);
  await link.click();
  await expect(heading(page)).toContainText("Needs attention");
  await expect(heading(page)).toBeFocused();
  await expect(page).toHaveTitle("Needs attention · Home");
  await detail(page).locator("a.row").first().click();
  await expect.poll(() => hash(page)).not.toContain("attention");
  await page.goBack();
  await expect(heading(page)).toContainText("Needs attention");
  await page.goBack();
  await expect(detail(page)).toBeHidden();
  expect(await hash(page)).toBe("#/today");
  if (!isWide(page)) await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y);
  await page.goForward();
  await expect(heading(page)).toContainText("Needs attention");
});

test("a deep link reloads to the same screen, and Back goes up to its tab", async ({ page }, testInfo) => {
  only(testInfo, "iphone-15");
  await authed(page, "power/soc?r=30d&t=1");
  await expect(detail(page).locator("table")).toBeVisible();
  await page.reload();
  await ready(page);
  await expect(detail(page).locator(".seg a[aria-current=true]")).toHaveText("30 days");
  await page.click("[data-act=back]");
  await expect(detail(page)).toBeHidden();
  expect(await hash(page)).toBe("#/power");
});

test("old addresses still work", async ({ page }, testInfo) => {
  only(testInfo, "desktop-chrome");
  await authed(page);
  for (const [old, tab] of [["#home", "today"], ["#home/weather", "today"], ["#house", "control"], ["#machines", "system"], ["#plan", "plan"], ["#nonsense", "today"]]) {
    await page.goto(`/?scenario=on-grid${old}`);
    await ready(page);
    await expect(page.locator(`#tab-${tab}`)).toHaveAttribute("aria-current", "page");
  }
  await page.goto("/?scenario=on-grid#house/geyser");
  await ready(page);
  await expect(heading(page)).toContainText("Geyser");
});

test("an address that names nothing says so", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await authed(page, "today");
  for (const [path, words] of [["power/nope", "There is no such screen"], ["system/disk/nope", "This is not there any more"], ["power/outage/nope", "This is not there any more"], ["control/player/nope", "That speaker is not here"], ["plan/item/todo.todo/nope", "not on the list any more"], ["plan/event/2026-12-24/nope", "not on the calendar any more"], ["today/weather/1", "no longer in the forecast"]]) {
    await go(page, path);
    await expect(detail(page), path).toContainText(words);
  }
});

test("search finds screens and things, with the keyboard alone", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await authed(page, "today");
  await page.locator(".pane.master [data-act=search]").focus();
  await page.keyboard.press("Enter");
  const q = page.locator("#q");
  await expect(q).toBeFocused();
  await expect(page.locator("#q-results li")).not.toHaveCount(0);
  await q.fill("backrest");
  await expect(page.locator("#q-results a").first()).toContainText("Backrest backup");
  expect(await layoutProblems(page)).toEqual([]);
  await axeClean(page);
  await page.keyboard.press("Enter");
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(heading(page)).toContainText("Backrest backup");
  await page.locator(".pane.detail [data-act=search]").click();
  await q.fill("zzzz");
  await expect(page.locator("#q-results")).toContainText("Nothing matches");
  await q.fill(""); // Escape in a search box with text clears it first
  await page.keyboard.press("Escape");
  await expect(page.locator("dialog")).toHaveCount(0);
});

test("a left-edge swipe goes back", async ({ page }, testInfo) => {
  only(testInfo, "pixel-7"); // WebKit has no constructable Touch
  await authed(page, "power");
  await page.click('.pane.master a.row[href="#/power/solar"]');
  const swipe = (from, to) => page.evaluate(([from, to]) => {
    for (const [type, x] of [["touchstart", from], ["touchend", to]]) {
      const t = new Touch({ identifier: 1, target: document.body, clientX: x, clientY: 300 });
      document.body.dispatchEvent(new TouchEvent(type, { touches: type === "touchend" ? [] : [t], changedTouches: [t], bubbles: true }));
    }
  }, [from, to]);
  await swipe(150, 300);
  await expect(detail(page)).toBeVisible();
  await swipe(8, 140);
  await expect(detail(page)).toBeHidden();
});

test("the theme choice is kept", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await page.emulateMedia({ colorScheme: "light" });
  await authed(page, "system/settings");
  await page.click("[data-act=theme][data-v=dark]");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await axeClean(page);
  await page.reload();
  await ready(page);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("[data-act=theme][data-v=dark]")).toHaveAttribute("aria-pressed", "true");
});

test("dark paints a dark page", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await page.emulateMedia({ colorScheme: "dark" });
  await visit(page, "", "off-grid");
  const lum = await page.evaluate(() => { const m = getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number); return (m[0] + m[1] + m[2]) / 3; });
  expect(lum).toBeLessThan(60);
});

test.describe("offline", () => {
  test.use({ serviceWorkers: "allow" });
  test("the shell opens with no signal and shows the last glance", async ({ page, context }, testInfo) => {
    only(testInfo, "desktop-chrome");
    await page.goto("/?scenario=on-grid");
    await expect(title(page)).toHaveText("On the grid");
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(async () => { const k = await caches.keys(); if (!k.length) return false; const c = await caches.open(k[0]); return !!(await c.match("/")) && !!(await c.match("/app.js")); })).toBe(true);
    await context.setOffline(true);
    await page.reload();
    await expect(title(page)).toHaveText("On the grid");
    await expect(page.locator("#stale")).toBeVisible();
  });
});

test.describe("glance-only (public listener)", () => {
  test.beforeEach(({}, testInfo) => only(testInfo, ...LOGIC));
  test("no tabs, no sign-in, and every admin address stays on the glance", async ({ page }) => {
    const asked = [];
    page.on("request", (r) => { const p = new URL(r.url()).pathname; if (p.startsWith("/api/")) asked.push(p); });
    for (const h of ["", "#/power", "#/control/geyser", "#/plan/list/todo.todo", "#/system/settings", "#house"]) {
      await page.goto(`${PUBLIC}/?scenario=on-grid${h}`);
      await expect(title(page)).toHaveText("On the grid");
      await expect(page.locator("nav.tabs")).toBeHidden();
      await expect(page.locator("#login-form")).toHaveCount(0);
      await expect(detail(page)).toBeEmpty();
    }
    await expect(master(page)).toContainText("25 °C");
    expect([...new Set(asked)].sort()).toEqual(["/api/glance", "/api/health", "/api/weather"]);
    expect(await layoutProblems(page)).toEqual([]);
    await axeClean(page);
  });
  test("the weather opens", async ({ page }) => {
    await page.goto(`${PUBLIC}/?scenario=on-grid`);
    await page.click('a.row[href="#/today/weather"]');
    await expect(heading(page)).toContainText("Weather");
    await expect(detail(page)).toContainText("The week");
    await expect(page.locator("#login-form")).toHaveCount(0);
  });
});
