import { test, expect, authed, go, ready, only, isWide, heading, detail, master, mockGet, fixture, recordPosts, LOGIC } from "./helpers.js";

// Back always returns to the screen you came from.
test.beforeEach(({}, testInfo) => only(testInfo, ...LOGIC));

const hash = (page) => page.evaluate(() => location.hash);
const at = (page, h) => expect.poll(() => hash(page)).toBe(h);
const y = (page) => page.evaluate(() => window.scrollY);
const back = async (page, h) => { await page.goBack(); await at(page, h); await ready(page); };
const tab = (page, t) => page.click(`#tab-${t}`);
const row = (page, h) => page.locator(`#app a.row[href="${h}"]:visible`).first();

test("Back from a tab returns to Today, and tabs never pile up", async ({ page }) => {
  await authed(page, "today");
  const start = await page.evaluate(() => history.state.depth);
  const deep = () => page.evaluate(() => history.state.depth);
  await tab(page, "power");
  await at(page, "#/power");
  await back(page, "#/today");
  await tab(page, "power");
  await row(page, "#/power/battery").click();
  await tab(page, "power"); // the current tab: back to its top
  await at(page, "#/power");
  await expect.poll(deep).toBe(start + 1);
  await tab(page, "system");
  await at(page, "#/system");
  await expect.poll(deep).toBe(start + 1);
  await expect(page.locator(".pane.master [data-act=back]")).toHaveCount(0);
  await back(page, "#/today");
  await tab(page, "plan");
  await tab(page, "today");
  await at(page, "#/today");
  await expect.poll(deep).toBe(start);
  await page.goBack(); // Today is the first screen: out of the app
  await expect.poll(() => page.url()).toBe("about:blank");
});

test("a link to the screen you came from goes back to it", async ({ page }) => {
  await authed(page, "plan");
  await row(page, "#/plan/list/todo.todo").click();
  await detail(page).locator("[aria-label='Open items'] a.row").first().click();
  await expect(detail(page).locator("form.edit")).toBeVisible();
  await row(page, "#/plan/list/todo.todo").click(); // the "In" row
  await at(page, "#/plan/list/todo.todo");
  await back(page, "#/plan");
});

test("Back after deleting an item does not show the deleted item", async ({ page }) => {
  await recordPosts(page, "**/api/lists/**");
  await authed(page, "plan");
  await row(page, "#/plan/list/todo.todo").click();
  await detail(page).locator("[aria-label='Open items'] a.row").first().click();
  await detail(page).locator("[data-act=remove-item]").click();
  await page.locator("dialog [data-ok]").click();
  await at(page, "#/plan/list/todo.todo");
  await back(page, "#/plan");
  await expect(page.locator("#app")).not.toContainText("not on the list any more");
});

test("each visit to a screen keeps its own scroll position, also over a reload", async ({ page }) => {
  await authed(page, "power");
  test.skip(isWide(page), "the window is what scrolls on a phone");
  await page.setViewportSize({ width: 390, height: 500 });
  const down = async (to) => { await page.evaluate((v) => window.scrollTo(0, v), to); await page.waitForTimeout(250); return y(page); };
  const top = await down(600);
  await row(page, "#/power/volts").evaluate((a) => a.click());
  await ready(page);
  const volts = await down(150);
  await page.locator('#app a[href="#/power/grid"]:visible').last().evaluate((a) => a.click());
  await ready(page);
  const grid = await down(300);
  await row(page, "#/power/gridw").evaluate((a) => a.click());
  await ready(page);
  await page.reload();
  await ready(page);
  await back(page, "#/power/grid");
  await expect.poll(() => y(page)).toBe(grid);
  await back(page, "#/power/volts");
  await expect.poll(() => y(page)).toBe(volts);
  await back(page, "#/power");
  await expect.poll(() => y(page)).toBe(top);
});

test("a tab screen reached by a link has a Back button", async ({ page }) => {
  await authed(page, "today");
  await expect(page.locator("[data-act=back]")).toHaveCount(0);
  await master(page).locator('a.head[href="#/plan"]').click();
  await at(page, "#/plan");
  await page.locator(".pane.master [data-act=back]").click();
  await at(page, "#/today");
});

test("the search box keeps its words through a result and Back", async ({ page }) => {
  await authed(page, "system");
  await page.locator('#app a.head[href="#/system/containers"]').click();
  await detail(page).locator("#search").fill("jelly");
  await detail(page).locator("a.row").first().click();
  await expect(heading(page)).toContainText("jellyfin");
  await page.goBack();
  await expect(detail(page).locator("#search")).toHaveValue("jelly");
});

test("Back with a question open closes the question and stays", async ({ page }) => {
  await authed(page, "system");
  await row(page, "#/system/settings").click();
  await detail(page).locator("[data-act=sign-out]").click();
  await expect(page.locator("dialog")).toHaveCount(1);
  await page.goBack();
  await expect(page.locator("dialog")).toHaveCount(0);
  await at(page, "#/system/settings");
  await back(page, "#/system");
});

test("signing out leaves nothing to go back into, and a sign-in screen has a way out", async ({ page }) => {
  await authed(page, "system");
  await row(page, "#/system/settings").click();
  await detail(page).locator("[data-act=sign-out]").click();
  await page.locator("dialog [data-ok]").click();
  await at(page, "#/today");
  await page.goto("/?scenario=on-grid#/power/battery");
  await page.click("[data-act=back]");
  await at(page, "#/today");
  await expect(page.locator("#login-form")).toBeVisible();
});

test("there is no edge swipe of our own to go back twice", async ({ page }) => {
  await authed(page, "power");
  await row(page, "#/power/solar").click();
  // what the old handler listened for
  await page.evaluate(() => {
    for (const [type, x] of [["touchstart", 8], ["touchend", 200]]) {
      const e = new Event(type, { bubbles: true });
      const t = [{ clientX: x, clientY: 300 }];
      Object.defineProperties(e, { touches: { value: t }, changedTouches: { value: t } });
      document.body.dispatchEvent(e);
    }
  });
  await page.waitForTimeout(300);
  await at(page, "#/power/solar");
});

test("the geyser has no power in a cut, even as the first screen opened", async ({ page }) => {
  await authed(page, "control", "off-grid");
  await expect(page.locator("#app")).toContainText("No power: own grid feed");
  await expect(page.locator("#app")).not.toContainText("Heating,");
});

test("an add or an edit that fails keeps what was typed", async ({ page }) => {
  await recordPosts(page, "**/api/lists/**", 500);
  await authed(page, "plan/list/todo.todo");
  const box = detail(page).locator("#add-item");
  await box.fill("Buy a torch");
  await box.press("Enter");
  await expect(page.locator("#toast.error")).toBeVisible();
  await expect(box).toHaveValue("Buy a torch");
  await detail(page).locator("[aria-label='Open items'] a.row").first().click();
  const text = detail(page).locator("#ed-text");
  await text.fill("A longer title");
  await detail(page).locator("#ed-due").fill("2026-12-31");
  await detail(page).locator("form.edit [type=submit]").click();
  await page.waitForTimeout(500);
  await expect(text).toHaveValue("A longer title");
  await expect(detail(page).locator("#ed-due")).toHaveValue("2026-12-31");
});

test("money charts can page back", async ({ page }) => {
  await authed(page, "power/total?r=30d");
  await detail(page).getByRole("link", { name: "Earlier" }).click();
  await expect(page).toHaveURL(/o=1/);
});

test("one tap on a chart reads it, even when the browser calls the click a mouse's", async ({ page }) => {
  await authed(page, "power/total");
  const plot = detail(page).locator("[data-chart]");
  await plot.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const o = { bubbles: true, clientX: r.right - 20, clientY: r.top + 90 };
    el.dispatchEvent(new PointerEvent("pointerdown", { ...o, pointerType: "touch" }));
    el.dispatchEvent(new PointerEvent("click", { ...o, pointerType: "mouse" }));
  });
  await expect(plot.locator(".tip")).toContainText("Press again to open the day");
  await at(page, "#/power/total");
});
