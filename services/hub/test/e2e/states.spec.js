import { test, expect, authed, visit, go, ready, junk, layoutProblems, axeClean, only, fixture, mockGet, title, master, detail, LOGIC, NOW_MS } from "./helpers.js";
import { SCREENS } from "./screens.js";

// Power cut, low battery, unknown grid, stale, empty and failing data.
test.describe("grid states", () => {
  test("power cut: amber deck, how long it lasts, and the geyser has no power", async ({ page }) => {
    await authed(page, "today", "off-grid");
    const deck = page.locator(".deck").first();
    await expect(deck).toHaveClass(/\bcut\b/);
    await expect(title(page)).toHaveText("Power cut");
    await expect(deck).toContainText(/Battery lasts until about\s*11:59/);
    await expect(deck).toContainText("1 h 59 left");
    await expect(deck.locator(".alert")).toContainText("no power");
    await expect(deck.locator(".flow")).toContainText("No power");
    // Heating is never offered without power.
    await go(page, "control/geyser");
    await expect(detail(page)).toContainText("has no power in a power cut");
    await expect(page.locator("[data-act=timer-start]")).toHaveCount(0);
    await expect(page.locator("#app")).not.toContainText(/keep the geyser off/i);
  });

  test("low battery in a cut", async ({ page }) => {
    await authed(page, "today", "low-battery");
    await expect(page.locator(".deck").first()).toHaveClass(/\bcut\b/);
    await expect(page.locator(".deck").first()).toContainText("Battery 14%");
    await expect(page.locator(".deck").first()).toContainText("8 min left");
  });

  test("grid unknown is said, not guessed", async ({ page }) => {
    await visit(page, "", "grid-unknown");
    await expect(page.locator(".deck")).toHaveClass(/\bunknown\b/);
    await expect(title(page)).toHaveText("Grid unknown");
    await expect(page.locator(".deck")).not.toContainText("Power cut");
    await expect(page.locator(".deck")).not.toHaveClass(/\bcut\b/);
  });

  test("signed out: the answer, the weather and a sign-in, and nothing else is asked for", async ({ page }) => {
    const asked = [];
    page.on("request", (r) => { const p = new URL(r.url()).pathname; if (p.startsWith("/api/")) asked.push(p); });
    await visit(page);
    await expect(title(page)).toHaveText("On the grid");
    await expect(master(page)).toContainText("25 °C");
    await expect(page.locator("#login-form")).toBeVisible();
    await expect(page.locator("nav.tabs")).toBeHidden();
    await expect(page.locator("[data-act=search], .bell")).toHaveCount(0);
    expect([...new Set(asked)].sort()).toEqual(["/api/glance", "/api/health", "/api/weather"]);
    await axeClean(page);
    expect(await layoutProblems(page)).toEqual([]);
  });

  test("stale: the last answer stays, with a banner that retries", async ({ page }, testInfo) => {
    only(testInfo, ...LOGIC);
    await authed(page, "today");
    await expect(page.locator("#stale")).toHaveCount(0);
    await page.route("**/api/today*", (r) => r.abort());
    await page.clock.setFixedTime(new Date(NOW_MS + 120000));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await expect(page.locator("#stale")).toContainText("Can't reach the house");
    await expect(title(page)).toHaveText("On the grid");
    await page.unroute("**/api/today*");
    await page.click("#stale");
    await expect(page.locator("#stale")).toHaveCount(0);
  });

  test("stale, signed out: a reload with the house gone shows the last glance", async ({ page }, testInfo) => {
    only(testInfo, ...LOGIC);
    await visit(page);
    await expect(title(page)).toHaveText("On the grid");
    await page.route("**/api/glance*", (r) => r.abort());
    await page.reload();
    await expect(page.locator("#stale")).toBeVisible();
    await expect(title(page)).toHaveText("On the grid");
  });
});

test.describe("no data and broken sources", () => {
  test("empty: every tab says so, with no invented zeros or junk", async ({ page }, testInfo) => {
    only(testInfo, ...LOGIC);
    await authed(page, "today", "empty");
    await expect(title(page)).toHaveText("Grid unknown");
    for (const list of Object.values(SCREENS)) {
      await go(page, list[0]);
      expect(await junk(page), list[0]).toEqual([]);
      expect(await layoutProblems(page), list[0]).toEqual([]);
      await axeClean(page, list[0]);
    }
    await go(page, "plan/list/todo.todo");
    await expect(detail(page)).toContainText("Nothing open");
    await go(page, "power/soc");
    await expect(detail(page)).toContainText("No data for this period");
    await expect(page.locator("[data-act=csv]")).toHaveCount(0);
    await go(page, "power/runtime");
    await expect(detail(page)).toContainText("No estimate right now");
    await expect(detail(page)).not.toContainText("0 min");
    await expect(detail(page)).not.toContainText("?%");
  });

  test("failing sources: every tab still draws and offers a retry", async ({ page }, testInfo) => {
    only(testInfo, ...LOGIC);
    await authed(page, "today", "error");
    await expect(page.locator(".pane.master .retry")).toContainText("Could not load");
    for (const list of Object.values(SCREENS)) {
      await go(page, list[0]);
      expect(await junk(page), list[0]).toEqual([]);
      await axeClean(page, list[0]);
    }
    await go(page, "power/soc");
    await expect(detail(page).locator(".retry [data-act=retry]")).toBeVisible();
    await go(page, "today/attention");
    await expect(detail(page)).toContainText("Could not load");
  });

  test("Try again asks again and the screen recovers", async ({ page }, testInfo) => {
    only(testInfo, ...LOGIC);
    await page.route("**/api/system*", (r) => r.fulfill({ status: 502, contentType: "application/json", body: '{"error":"could not get that right now"}' }));
    await authed(page, "system");
    await expect(master(page).locator(".retry")).toContainText("could not get that right now");
    await page.unroute("**/api/system*");
    await master(page).locator(".retry [data-act=retry]").click();
    await expect(master(page)).toContainText("Backups and jobs");
  });

  test("a hole in the data is drawn as a hole", async ({ page }, testInfo) => {
    only(testInfo, ...LOGIC);
    await authed(page, "today", "data-gap");
    await expect(page.locator('[data-chart=today] rect[fill="url(#hz)"]')).not.toHaveCount(0);
    await go(page, "power/soc");
    await expect(detail(page).locator(".legend")).toContainText("No data");
  });

  test("a machine that does not answer, and a Docker that does not either", async ({ page }, testInfo) => {
    only(testInfo, ...LOGIC);
    const s = await fixture(page, "/api/system");
    s.machines[1] = { ...s.machines[1], up: false, cpuPct: null, memUsedPct: null, tempC: null, uptimeS: null };
    s.containers = [...s.containers.filter((c) => c.host === "mac"), { host: "dell", error: "Docker on this machine did not answer" }];
    await mockGet(page, "**/api/system*", s);
    await authed(page, "system");
    await expect(master(page)).toContainText("Not answering");
    await expect(master(page)).toContainText("dell: Docker did not answer");
    await go(page, "system/containers");
    await expect(detail(page)).toContainText("Docker did not answer");
    await ready(page);
    expect(await junk(page)).toEqual([]);
  });
});
