import { test, expect, authed, go, ready, only, axeClean, layoutProblems, detail, master, heading, isWide, LOGIC } from "./helpers.js";
import { readFileSync } from "node:fs";

// History: ranges, paging, the period before, the table, CSV, and reading a
// chart by mouse, keyboard and touch.
const series = (page, id, params) => page.waitForRequest((r) => {
  const u = new URL(r.url());
  return u.pathname === `/api/series/${id}` && Object.entries(params).every(([k, v]) => u.searchParams.get(k) === v);
});
const plot = (page) => detail(page).locator("[data-chart]").first();
const tip = (page) => plot(page).locator(".tip");
const legend = (page) => detail(page).locator("[data-key=chart] .legend");
const range = (page, name) => detail(page).locator(".seg a", { hasText: name });

test("range, earlier and later replace the address; Back leaves the graph in one step", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await authed(page, "power");
  await go(page, "power/soc");
  for (const [name, r] of [["7 days", "7d"], ["30 days", "30d"], ["Months", "12m"], ["7 days", "7d"]]) {
    await range(page, name).click();
    await expect(range(page, name)).toHaveAttribute("aria-current", "true");
    await expect(page).toHaveURL(new RegExp(`r=${r}`));
  }
  const earlier = series(page, "soc", { range: "7d", offset: "1" });
  await detail(page).getByRole("link", { name: "Earlier" }).click();
  expect((await earlier).headers().authorization).toBe("Bearer test-token");
  await expect(page).toHaveURL(/o=1/);
  await detail(page).getByRole("link", { name: "Later" }).click();
  await expect(page).not.toHaveURL(/o=1/);
  await expect(detail(page).getByRole("link", { name: "Later" })).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/#\/power$/);
});

test("the previous period can be switched off and on", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await authed(page, "power/total");
  const compare = detail(page).getByRole("button", { name: "Compare" });
  await expect(compare).toHaveAttribute("aria-pressed", "true");
  await expect(legend(page)).toContainText("Previous period");
  await compare.click();
  await expect(compare).toHaveAttribute("aria-pressed", "false");
  await expect(legend(page)).not.toContainText("Previous period");
  await expect(detail(page).locator(".value .tag")).toContainText("7 days before");
});

test("the table lists every bucket, and a day in it opens that day", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await authed(page, "power/total");
  await detail(page).getByRole("button", { name: "Table" }).click();
  await expect(detail(page).locator("[data-chart]")).toHaveCount(0);
  await expect(detail(page).locator("tbody tr")).toHaveCount(7);
  await expect(detail(page).locator("thead")).toContainText("Before");
  expect(await layoutProblems(page)).toEqual([]);
  await axeClean(page);
  await detail(page).locator("tbody th a").first().click();
  await expect(page).toHaveURL(/#\/power\/day\/2026-12-24$/);
});

test("a line series has lowest and highest in its table, and it fits the screen", async ({ page }) => {
  await authed(page, "power/soc?t=1");
  await expect(detail(page).locator("thead")).toContainText("Low");
  await expect(detail(page).locator("thead")).toContainText("High");
  expect(await layoutProblems(page)).toEqual([]);
});

test("Export CSV gives what is on screen", async ({ page }, testInfo) => {
  only(testInfo, "desktop-chrome", "desktop-firefox");
  await authed(page, "power/soc?r=7d");
  const [d] = await Promise.all([page.waitForEvent("download"), detail(page).locator("[data-act=csv]").click()]);
  expect(d.suggestedFilename()).toBe("soc-7d.csv");
  const lines = readFileSync(await d.path(), "utf8").split("\n");
  expect(lines[0]).toBe("when,Battery (%),lowest,highest,previous period,incomplete");
  expect(lines.length).toBe(169);
  expect(lines[1]).toMatch(/^2026-12-17 \d\d:00,/);
});

test("by keyboard: arrows read values, Escape lets go, Enter opens a day", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await authed(page, "power/total");
  await expect(plot(page)).toHaveAttribute("role", "img");
  await expect(plot(page)).toHaveAttribute("aria-label", /left and right arrows.*Enter to open the day/);
  await plot(page).focus();
  await page.keyboard.press("ArrowLeft"); // starts at the newest
  await expect(tip(page)).toContainText("Thu 24 Dec");
  await page.keyboard.press("ArrowLeft");
  await expect(tip(page)).toContainText("Wed 23 Dec");
  await page.keyboard.press("ArrowRight");
  await expect(tip(page)).toContainText("Thu 24 Dec");
  await page.keyboard.press("Escape");
  await expect(tip(page)).toBeHidden();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/power\/day\/2026-12-2\d$/);
});

test("the day tape opens a day, and a day pages to its neighbours", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await authed(page, "today");
  await master(page).locator("[data-chart=today]").focus();
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/power\/day\/2026-12-24$/);
  await expect(detail(page)).toContainText("Today, so far");
  await detail(page).getByRole("link", { name: /23 Dec/ }).click();
  await expect(heading(page)).toContainText("Wednesday 23 December");
});

test("the pointer shows a value inside the chart, and a click opens the day", async ({ page }, testInfo) => {
  only(testInfo, "desktop-chrome", "macbook-air");
  await authed(page, "power/total");
  const box = await plot(page).boundingBox();
  for (const x of [box.x + 45, box.x + box.width - 4]) {
    await page.mouse.move(x, box.y + 90);
    await expect(tip(page)).toBeVisible();
    const t = await tip(page).boundingBox();
    expect(t.x).toBeGreaterThanOrEqual(box.x - 1);
    expect(t.x + t.width).toBeLessThanOrEqual(box.x + box.width + 1);
  }
  await page.mouse.move(0, 0);
  await expect(tip(page)).toBeHidden();
  await page.mouse.click(box.x + box.width - 20, box.y + 90);
  await expect(page).toHaveURL(/#\/power\/day\/2026-12-24$/);
});

test("by touch: first tap reads, second opens", async ({ page }, testInfo) => {
  only(testInfo, "pixel-7");
  await authed(page, "power/total");
  await plot(page).scrollIntoViewIfNeeded();
  const box = await plot(page).boundingBox();
  const at = { position: { x: box.width - 20, y: 90 } };
  await plot(page).tap(at);
  await expect(tip(page)).toContainText("Press again to open the day");
  await expect(page).toHaveURL(/#\/power\/total$/);
  await plot(page).tap(at);
  await expect(page).toHaveURL(/#\/power\/day\/2026-12-24$/);
});

test("machine history goes to 90 days, and says how far it really reaches", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await authed(page, "system/machine/mac");
  await expect(detail(page).locator("[data-chart]")).not.toHaveCount(0);
  await detail(page).locator('a.head[href="#/system/metric/machine%3Amac%3Acpu"]').click();
  await expect(heading(page)).toContainText("Mac CPU");
  await expect(detail(page).locator(".seg a")).toHaveText(["24 h", "7 days", "30 days", "90 days"]);
  await detail(page).getByRole("link", { name: "Earlier" }).click();
  await expect(page).toHaveURL(/o=1/);
  const req = series(page, "machine%3Amac%3Acpu", { range: "90d" });
  await range(page, "90 days").click();
  await req;
  await ready(page);
  await expect(detail(page)).toContainText("kept for up to 90 days");
  await expect(detail(page)).toContainText("Data since Wed 9 Dec 2026");
  await expect(detail(page).getByRole("link", { name: "Earlier" })).toHaveCount(0);
});

test("the graph redraws to the width it has", async ({ page }, testInfo) => {
  only(testInfo, ...LOGIC);
  await authed(page, "power/soc");
  const off = () => plot(page).evaluate((e) => Number(e.querySelector("svg").getAttribute("width")) - e.clientWidth);
  expect(await off()).toBe(0);
  const vp = page.viewportSize();
  await page.setViewportSize({ width: isWide(page) ? 800 : 700, height: vp.height });
  await expect.poll(off).toBe(0);
  expect(await layoutProblems(page)).toEqual([]);
});
