import { test, expect, authed, go, ready, only, mockGet, fixture, NOW_MS } from "./helpers.js";
import { SCREENS } from "./screens.js";

// Everything the app shows that comes from outside (event titles, list items,
// names of automations, players, containers, weather labels) must show as
// plain text and never run.
const EVIL = '<img src=x onerror=window.__x=1>"\'><script>window.__x=2</script><svg onload=window.__x=3>';
// Keys whose string values are words for people. Ids and states are left alone.
const WORDS = new Set(["title", "name", "summary", "detail", "label", "text", "description", "location", "by", "model", "artist", "status", "image", "note", "mount", "fstype", "version", "lastRunLabel", "basis", "sparkLabel", "value", "flow"]);
const poison = (v, k) => {
  if (Array.isArray(v)) return v.map((x) => poison(x, k));
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([key, x]) => [key, poison(x, key)]));
  return typeof v === "string" && WORDS.has(k) ? EVIL : v;
};

test.beforeEach(({}, testInfo) => only(testInfo, "desktop-chrome", "iphone-15"));
const harmless = async (page, what) => {
  expect(await page.evaluate(() => window.__x), `script ran on ${what}`).toBeUndefined();
  await expect(page.locator("img[src='x'], svg[onload], [onerror], [onmouseover]"), what).toHaveCount(0);
};
function watch(page) { page.on("dialog", (d) => { throw new Error("a dialog opened: " + d.message()); }); }

test("hostile text in every answer is shown literally on every screen", async ({ page }) => {
  test.setTimeout(240000);
  watch(page);
  await page.route("**/api/**", async (r) => {
    if (r.request().method() !== "GET" || new URL(r.request().url()).pathname === "/api/health") return r.fallback();
    const res = await r.fetch();
    return r.fulfill({ response: res, json: poison(await res.json()) });
  });
  await authed(page, "today");
  let literal = 0;
  for (const path of Object.values(SCREENS).flat()) {
    await go(page, path);
    await harmless(page, path);
    if ((await page.locator("#app").innerText()).includes("<img src=x")) literal++;
  }
  expect(literal, "screens that showed the text as text").toBeGreaterThan(40);
  // The places that only appear on demand: tooltips, search, dialogs.
  await go(page, "today");
  await page.locator("[data-chart=today]").focus();
  await page.keyboard.press("ArrowLeft");
  await page.locator(".pane.master [data-act=search]").click();
  await expect(page.locator("#q-results")).toContainText("<img src=x");
  await harmless(page, "search");
  await page.keyboard.press("Escape");
  await go(page, "control");
  await page.locator(".pane.master [data-act=script]").click();
  await expect(page.locator("dialog h2")).toContainText("<img src=x");
  await harmless(page, "dialog");
});

test("hostile ids cannot break out of an attribute", async ({ page }) => {
  watch(page);
  // No dot or slash: real ids cannot have them, and the address splits there.
  const bad = 'a"><img src=x onerror=__x=1>';
  const c = await fixture(page, "/api/controls");
  c.music = [{ id: `media_player.${bad}`, name: EVIL, state: "playing", title: EVIL, artist: EVIL, volume: 0.3 }];
  c.scripts = [{ id: `script.${bad}`, name: EVIL }];
  c.automations = [{ id: `automation.${bad}`, name: EVIL, on: true, lastTriggered: null, locked: false }];
  await mockGet(page, "**/api/controls*", c);
  await mockGet(page, "**/api/lists*", { lists: [{ id: `todo.${bad}`, name: EVIL, items: [{ uid: bad, summary: EVIL, status: "needs_action", due: NOW_MS, description: EVIL, completed: null }] }] });
  await authed(page, "control");
  await harmless(page, "control");
  await page.locator(".pane.master a.row[href*='/control/player/']").click();
  await ready(page);
  await expect(page.locator(".volume input")).toHaveCount(1);
  await harmless(page, "player");
  await go(page, "plan");
  await page.locator(".pane.master a.row[href*='/plan/list/']").click();
  await ready(page);
  await harmless(page, "list");
  await page.locator(".pane.detail li.item a.row").click();
  await ready(page);
  await expect(page.locator("#ed-text")).toHaveValue(EVIL);
  await harmless(page, "item");
});

test("a hostile address cannot inject markup", async ({ page }) => {
  watch(page);
  await authed(page, "today");
  const e = encodeURIComponent("<img src=x onerror=window.__x=1>");
  for (const h of [`control/player/${e}`, `system/machine/${e}`, `system/container/${e}/${e}`, `plan/list/${e}`, `control/auto/${e}`, `power/outage/${e}`, `power/day/${e}`, `system/metric/${e}`, `power/${e}`, `system/activity?type=${e}`, `plan?m=${e}`, `power/soc?r=${e}&o=${e}`]) {
    await page.goto(`/?scenario=on-grid#/${h}`);
    await page.waitForTimeout(400);
    await harmless(page, h);
  }
});

test("a crafted address cannot add query parameters to a request", async ({ page }) => {
  const seen = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.pathname.startsWith("/api/")) seen.push(u); });
  await authed(page, "system/metric/machine%3Amac%3Acpu%3Frange%3D30d%26x%3D1");
  await page.goto("/?scenario=on-grid#/power/day/2026-12-17%26x%3D1");
  await page.goto("/?scenario=on-grid#/power/soc?r=30d%26x%3D1");
  await page.waitForTimeout(800);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.filter((u) => u.searchParams.has("x")).map(String)).toEqual([]);
  expect(seen.filter((u) => u.searchParams.getAll("range").length > 1).map(String)).toEqual([]);
});
