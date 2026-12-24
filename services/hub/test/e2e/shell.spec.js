import { test, expect } from "@playwright/test";
import { axeClean, isPhone, signIn, PUBLIC } from "./helpers.js";

// The app shell: navigation, edges, colour schemes, offline, glance-only mode.

test("navigation: tab bar on phones, sidebar on wide screens", async ({ page }) => {
  await page.goto("/?scenario=on-grid");
  await expect(page.locator("#tab-machines")).toBeVisible();
  const nav = await page.locator("#tabbar").boundingBox();
  const vp = page.viewportSize();
  if (isPhone(page)) {
    // Along the bottom edge, full width, no sidebar.
    expect(nav.y + nav.height).toBeGreaterThan(vp.height - 2);
    expect(nav.width).toBeGreaterThan(vp.width - 2);
    expect(nav.height).toBeLessThan(120);
  } else {
    // A column on the left, no bottom bar.
    expect(nav.x).toBeLessThan(2);
    expect(nav.width).toBeLessThan(vp.width / 2);
    expect(nav.height).toBeGreaterThan(vp.height - 2);
    await expect(page.locator(".side-title")).toBeVisible();
  }
  await expect(page.locator("#tab-home")).toHaveAttribute("aria-current", "page");
});

test("navigation: tabs switch the view", async ({ page }) => {
  await signIn(page, "/#house");
  await expect(page.locator(".house-hero h2")).toBeVisible();
  await page.click("#tab-home");
  await expect(page).toHaveURL(/#home$/);
  await page.click("#tab-house");
  await expect(page).toHaveURL(/#house$/);
  await expect(page.locator("#tab-house")).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".house-hero h2")).toBeVisible();
  await page.click("#tab-machines");
  await expect(page.locator("#tab-machines")).toHaveAttribute("aria-current", "page");
  await expect(page.locator("button.crow").first()).toBeVisible();
  await page.click("#tab-home");
  await expect(page.locator("#title")).toHaveText(/On the grid|Checking/);
});

test("edges: no black strip under or above the content", async ({ page }, testInfo) => {
  test.skip(!isPhone(page), "the strip is a phone thing");
  await page.goto("/?scenario=on-grid");
  await expect(page.locator("#title")).toHaveText(/On the grid/);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);
  // The page paints its own background all the way (html and a fixed layer).
  const bg = await page.evaluate(() => {
    const alpha = (c) => (c.match(/rgba?\(([^)]+)\)/)?.[1].split(",")[3]?.trim() ?? "1");
    const h = getComputedStyle(document.documentElement).backgroundColor;
    const l = document.getElementById("bg"), s = getComputedStyle(l), r = l.getBoundingClientRect();
    return { html: h, htmlAlpha: alpha(h), layer: s.backgroundColor, pos: s.position, top: r.top, bottom: r.bottom, h: innerHeight };
  });
  expect(bg.htmlAlpha, "html background is opaque").not.toBe("0");
  expect(bg.layer).not.toBe("rgba(0, 0, 0, 0)");
  expect(bg.pos).toBe("fixed");
  expect(bg.top).toBeLessThanOrEqual(0);
  expect(bg.bottom).toBeGreaterThanOrEqual(bg.h);
  // Light scheme: the first and last pixel rows are light, not black.
  const shot = await page.screenshot({ type: "png" });
  const px = await page.evaluate(async (b64) => {
    const img = new Image(); img.src = "data:image/png;base64," + b64; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    const row = (y) => { const d = g.getImageData(0, y, img.width, 1).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) / 3; return s / (d.length / 4); };
    return { top: row(0), bottom: row(img.height - 1) };
  }, shot.toString("base64"));
  expect(px.top, "top row is not black").toBeGreaterThan(120);
  expect(px.bottom, "bottom row is not black").toBeGreaterThan(120);
  // Safe-area emulation (--test-safe-bottom) is not supported by the CSS, which reads env(safe-area-inset-*) directly: not tested here.
});

for (const scheme of ["light", "dark"]) {
  test(`colour scheme: ${scheme} has no accessibility violations`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await signIn(page, "/#house");
    await expect(page.locator(".house-hero h2")).toBeVisible();
    await axeClean(page);
    await page.click("#tab-home");
    await expect(page.locator("#title")).toHaveText(/On the grid/);
    await page.addStyleTag({ content: "#updated,#since{visibility:hidden}" });
    await axeClean(page);
    await page.click("#tab-machines");
    await expect(page.locator("button.crow").first()).toBeVisible();
    await axeClean(page);
    await page.locator("button.crow").first().click();
    await expect(page.locator("#sheet")).toBeVisible();
    await axeClean(page);
  });
}

test("colour scheme: dark paints a dark page", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/?scenario=off-grid");
  await expect(page.locator("#title")).toHaveText(/Power cut/);
  const lum = await page.evaluate(() => { const m = getComputedStyle(document.documentElement).backgroundColor.match(/\d+/g).map(Number); return (m[0] + m[1] + m[2]) / 3; });
  expect(lum).toBeLessThan(60);
});

test.describe("offline", () => {
  test.use({ serviceWorkers: "allow" });
  test("the shell opens with no signal and shows the last glance", async ({ page, context }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chrome", "service workers: once, in Chromium");
    await page.goto("/?scenario=on-grid");
    await expect(page.locator("#title")).toHaveText(/On the grid/);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(async () => { const k = await caches.keys(); if (!k.length) return false; return !!(await (await caches.open(k[0])).match("/")) && !!(await (await caches.open(k[0])).match("/app.js")); })).toBe(true);
    expect(await page.evaluate(() => localStorage.getItem("hub-last-glance"))).toContain("onGrid");
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator("#title")).toHaveText(/On the grid/);
    await expect(page.locator(".pct")).toBeVisible();
    await expect(page.locator("#stale")).toBeVisible({ timeout: 25000 });
  });
});

test.describe("glance-only (public listener)", () => {
  test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name !== "desktop-chrome", "device does not matter here"); });
  test("shows Home only, no tab bar, and /#house stays on Home", async ({ page }) => {
    await page.goto(`${PUBLIC}/?scenario=on-grid`);
    await expect(page.locator("#title")).toHaveText(/On the grid/);
    await expect(page.locator("#tabbar")).toBeHidden();
    await page.goto(`${PUBLIC}/?scenario=on-grid#house`);
    await expect(page.locator("#title")).toHaveText(/On the grid/);
    await expect(page.locator("#screen-house")).toBeHidden();
    await expect(page.locator("#tabbar")).toBeHidden();
    await expect(page.locator("#login-form")).toHaveCount(0);
  });
  test("/admin is a 404 there", async ({ request }) => {
    expect((await request.get(PUBLIC + "/admin")).status()).toBe(404);
  });
});
