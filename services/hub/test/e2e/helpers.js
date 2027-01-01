import { test as base, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

export const LAN = "http://127.0.0.1:8180";
export const PUBLIC = "http://127.0.0.1:8181";
export const TOKEN = "test-token";
export const AUTH = { Authorization: `Bearer ${TOKEN}` };

// The fixture server runs on this pinned clock (HUB_FIXTURE_NOW in
// playwright.config.js); the browser is pinned to the same moment so "Today",
// the weather strip, countdowns and chart axes are the same on every run.
export const NOW = "2026-12-24T10:00:00+02:00";
export const NOW_MS = Date.parse(NOW);

// Every test also fails on an uncaught error in the page.
export const test = base.extend({
  page: async ({ page }, use) => {
    await page.clock.setFixedTime(new Date(NOW));
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await use(page);
    expect(errors, "uncaught errors in the page").toEqual([]);
  },
});
export { expect };

export function only(testInfo, ...projects) {
  test.skip(!projects.includes(testInfo.project.name), "device does not matter here");
}
// Behaviour that does not depend on the device runs once in desktop Chromium;
// touch behaviour also runs once on an iPhone (WebKit). Axe runs on the same two.
export const LOGIC = ["desktop-chrome", "iphone-15"];
export const isPhone = (page) => page.viewportSize().width < 760; // tab bar below, sidebar from here
export const isWide = (page) => page.viewportSize().width >= 1040; // list and detail side by side

const url = (hash, scenario, base = "") => `${base}/?scenario=${scenario}${hash ? "#/" + hash.replace(/^#?\/?/, "") : ""}`;

// Wait until the screen is drawn: nothing still loading, every chart filled.
export async function ready(page) {
  await page.waitForFunction(() => document.querySelector("#app h1") && !document.querySelector("#app .skel")
    && [...document.querySelectorAll("#app [data-chart]")].every((e) => !e.clientWidth || e.querySelector("svg"))
    && ![...document.querySelectorAll("#app .card > .body")].some((e) => e.textContent === "Loading…"));
}

export async function visit(page, hash = "", scenario = "on-grid") {
  await page.goto(url(hash, scenario));
  await ready(page);
}

// Open a screen already signed in (the token is put in storage before the page runs, once).
export async function authed(page, hash = "", scenario = "on-grid") {
  await page.addInitScript((t) => { try { if (!sessionStorage.getItem("seeded")) { localStorage.setItem("hub-admin-token", t); sessionStorage.setItem("seeded", "1"); } } catch { /* ignore */ } }, TOKEN);
  await visit(page, hash, scenario);
}

// Go to another screen of the app that is already open.
export async function go(page, path) {
  await page.evaluate((h) => { location.hash = h; }, `#/${path}`);
  await page.waitForTimeout(60);
  await ready(page);
}

export const title = (page) => page.locator(".deck #title");
export const detail = (page) => page.locator(".pane.detail");
export const master = (page) => page.locator(".pane.master");
export const heading = (page, pane = "detail") => page.locator(`.pane.${pane} header h1`);

// Accessibility violations (contrast, labels, names).
export async function axeClean(page, what = "") {
  const a11y = await new AxeBuilder({ page }).disableRules(["region", "landmark-one-main", "page-has-heading-one"]).analyze();
  expect(a11y.violations.map((v) => `${v.id}: ${v.nodes.length} ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`), what).toEqual([]);
}

// Nothing wider than the screen, and everything you can tap is big enough for a
// thumb. One exception: seven day columns do not fit in 44px each on a 320 to
// 375px phone, so calendar days there may be 36px wide (still 44px high).
export async function layoutProblems(page) {
  return page.evaluate(() => {
    const out = [];
    const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (over > 1) out.push(`scrolls sideways by ${over}px`);
    for (const e of document.querySelectorAll("button, a[href], input, select, textarea, summary, [role=button], [role=switch], [role=checkbox], .plot[tabindex]")) {
      const s = getComputedStyle(e);
      if (s.visibility === "hidden" || s.display === "none" || !e.getClientRects().length) continue;
      const r = e.getBoundingClientRect();
      const minW = innerWidth < 400 && e.closest(".month, .days14") ? 36 : 44;
      if (r.height < 43.5 || r.width < minW - 0.5) out.push(`small target ${e.tagName.toLowerCase()}.${e.className} "${(e.textContent || e.id).trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return out;
  });
}

// Text a person can see that means a value slipped through unformatted.
export async function junk(page) {
  const text = await page.locator("#app").innerText();
  return text.match(/.{0,30}(\bundefined\b|\bNaN\b|\bnull\b|\[object |Invalid Date|Infinity).{0,30}/g) || [];
}

// A screenshot of the whole page: the viewport grows to the page height so the
// fixed tab bar sits at the bottom (a plain fullPage shot would paste it over
// the middle of the content).
export async function snap(page, testInfo, name) {
  await page.mouse.move(0, 0); // a resting pointer over a chart would pin its tooltip into the shot
  await page.evaluate(() => { document.activeElement?.blur(); window.scrollTo(0, 0); });
  const vp = page.viewportSize();
  const h = await page.evaluate(() => Math.ceil(Math.max(document.documentElement.scrollHeight, ...[...document.querySelectorAll(".pane.master")].map((p) => (getComputedStyle(p).position === "sticky" ? p.scrollHeight : 0)))));
  if (h > vp.height) {
    await page.setViewportSize({ width: vp.width, height: h });
    await page.waitForTimeout(300); // charts redraw after a resize
  }
  await page.screenshot({ path: `gallery/${testInfo.project.name}/${name}.png` });
  await expect(page).toHaveScreenshot(`${name}.png`);
  if (h > vp.height) await page.setViewportSize(vp);
}

// Answer a GET with canned JSON. Returns the list of request URLs seen.
export async function mockGet(page, pattern, body, status = 200, headers = {}) {
  const seen = [];
  await page.route(pattern, (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    seen.push(r.request().url());
    return r.fulfill({ status, contentType: "application/json", headers, body: JSON.stringify(body) });
  });
  return seen;
}

// Record POSTs to a path pattern and answer them (200 ok, or the given status).
// Returns an array that fills with { url, body, headers }.
export async function recordPosts(page, pattern, status = 200, reply = { ok: true }) {
  const seen = [];
  await page.route(pattern, (r) => {
    const req = r.request();
    if (req.method() !== "POST") return r.fallback();
    seen.push({ url: new URL(req.url()).pathname, body: JSON.parse(req.postData() || "null"), headers: req.headers() });
    return r.fulfill({ status, contentType: "application/json", body: JSON.stringify(status === 200 ? reply : { error: "server said no" }) });
  });
  return seen;
}

// One write: the path, the exact body, and the two headers every write needs.
export async function sent(posts, n, path, body) {
  await expect.poll(() => posts.length).toBe(n);
  const p = posts[n - 1];
  expect([p.url, p.body]).toEqual([path, body]);
  expect(p.headers["x-hub"]).toBe("1");
  expect(p.headers.authorization).toBe(`Bearer ${TOKEN}`);
}

// The real fixture answer for a route, to change before mocking it.
export async function fixture(page, path, scenario = "on-grid") {
  const r = await page.request.get(`${path}${path.includes("?") ? "&" : "?"}scenario=${scenario}`, { headers: AUTH });
  return r.json();
}

// The page must come up whole from this port: every file it names loads, no
// request fails and nothing throws.
export async function shellLoads(page, base) {
  const failed = [];
  page.on("response", (r) => { if (r.status() >= 400 && new URL(r.url()).pathname !== "/sw.js") failed.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  page.on("requestfailed", (r) => failed.push(`failed ${new URL(r.url()).pathname}`));
  await page.goto(url("", "on-grid", base));
  await expect(title(page)).toHaveText("On the grid");
  await page.waitForTimeout(500);
  expect(failed).toEqual([]);
}
