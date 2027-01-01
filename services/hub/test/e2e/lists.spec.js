import { test, expect, authed, go, only, mockGet, recordPosts, sent, axeClean, layoutProblems, master, detail, LOGIC, NOW_MS } from "./helpers.js";

// Every list write: what it sends, and that a refusal puts things back.
test.beforeEach(({}, testInfo) => only(testInfo, ...LOGIC));

const posts = (page, status) => recordPosts(page, "**/api/lists/**", status);
const P = "/api/lists/todo.todo";
const open = (page) => detail(page).locator("[aria-label='Open items'] li");
const item = (page, name) => detail(page).locator("li", { hasText: name });
const DUE = new Date("2026-12-31T00:00:00+02:00").getTime();
const redraw = async (page) => {
  await page.clock.setFixedTime(new Date(NOW_MS + 120000));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForTimeout(500);
};

test("ticking posts the new state", async ({ page }) => {
  const p = await posts(page);
  await authed(page, "plan/list/todo.todo");
  await page.getByRole("checkbox", { name: "Mark done: Order the new router" }).click();
  await sent(p, 1, `${P}/update`, { uid: "t4", status: "completed" });
});

test("a refused tick goes back", async ({ page }) => {
  const p = await posts(page, 500);
  await authed(page, "plan/list/todo.todo");
  await expect(open(page)).toHaveCount(4);
  await page.getByRole("checkbox", { name: "Mark done: Order the new router" }).click();
  await expect.poll(() => p.length).toBe(1);
  await expect(page.locator("#toast.error")).toHaveText("server said no");
  await expect(open(page)).toHaveCount(4);
});

test("completed items fold away and can be reopened", async ({ page }) => {
  const p = await posts(page);
  await authed(page, "plan/list/todo.todo");
  const fold = detail(page).locator("[data-act=done-list]");
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  expect(await layoutProblems(page)).toEqual([]);
  await axeClean(page);
  await page.getByRole("checkbox", { name: "Mark not done: Water the herbs" }).click();
  await sent(p, 1, `${P}/update`, { uid: "t5", status: "needs_action" });
});

test("adding: the summary is sent and the box cleared; blank sends nothing", async ({ page }) => {
  const p = await posts(page);
  await authed(page, "plan/list/todo.todo");
  const box = detail(page).locator("#add-item");
  await expect(box).toHaveAttribute("maxlength", "200");
  await box.fill("   ");
  await box.press("Enter");
  await box.fill("  Buy a torch ");
  await box.press("Enter");
  await sent(p, 1, `${P}/add`, { summary: "Buy a torch", due: null });
  await expect(box).toHaveValue("");
});

test("typing in the add box survives a redraw", async ({ page }) => {
  await authed(page, "plan/list/todo.todo");
  const box = detail(page).locator("#add-item");
  await box.fill("half a thou");
  await box.blur();
  await redraw(page);
  await expect(box).toHaveValue("half a thou");
});

test("a refused add takes the row away again", async ({ page }) => {
  const p = await posts(page, 500);
  await authed(page, "plan/list/todo.todo");
  await detail(page).locator("#add-item").fill("Buy a torch");
  await detail(page).getByRole("button", { name: "Add", exact: true }).click();
  await expect.poll(() => p.length).toBe(1);
  await expect(page.locator("#toast.error")).toBeVisible();
  await expect(open(page)).toHaveCount(4);
});

test("editing: title and date, kept while the page redraws underneath", async ({ page }) => {
  const p = await posts(page);
  await authed(page, "plan/item/todo.todo/t1");
  await detail(page).locator("#ed-text").fill("Replace both light bulbs");
  await detail(page).locator("#ed-due").fill("2026-12-31");
  await detail(page).locator("#ed-due").blur();
  await redraw(page);
  await expect(detail(page).locator("#ed-text")).toHaveValue("Replace both light bulbs");
  await expect(detail(page).locator("#ed-due")).toHaveValue("2026-12-31");
  await detail(page).getByRole("button", { name: "Save" }).click();
  await sent(p, 1, `${P}/update`, { uid: "t1", summary: "Replace both light bulbs", due: DUE });
});

test("editing: nothing changed or an empty title sends nothing", async ({ page }) => {
  const p = await posts(page);
  await authed(page, "plan/item/todo.todo/t1");
  await detail(page).getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#toast")).toHaveText("Nothing to save.");
  await detail(page).locator("#ed-text").fill("");
  await detail(page).locator("#ed-text").press("Enter");
  await expect(page.locator("#toast.error")).toContainText("Enter a title");
  expect(p).toEqual([]);
});

test("clearing a date, and marking done from the item", async ({ page }) => {
  const p = await posts(page);
  await authed(page, "plan/item/todo.todo/t2");
  await expect(detail(page).locator("#ed-due")).not.toHaveValue("");
  await detail(page).getByRole("button", { name: "Clear date" }).click();
  await sent(p, 1, `${P}/update`, { uid: "t2", due: null });
  await detail(page).getByRole("button", { name: "Mark done" }).click();
  await sent(p, 2, `${P}/update`, { uid: "t2", status: "completed" });
});

test("delete asks first; Cancel sends nothing", async ({ page }) => {
  const p = await posts(page);
  await authed(page, "plan/item/todo.todo/t1");
  await detail(page).getByRole("button", { name: "Delete item" }).click();
  await expect(page.locator("dialog h2")).toHaveText("Delete this item?");
  await page.click("dialog [data-close]");
  expect(p).toEqual([]);
  await detail(page).getByRole("button", { name: "Delete item" }).click();
  await page.click("dialog [data-ok]");
  await sent(p, 1, `${P}/remove`, { uid: "t1" });
  await expect(page).toHaveURL(/#\/plan\/list\/todo\.todo$/);
});

test("a refused delete puts the item back", async ({ page }) => {
  await posts(page, 500);
  await authed(page, "plan/item/todo.todo/t1");
  await detail(page).getByRole("button", { name: "Delete item" }).click();
  await page.click("dialog [data-ok]");
  await expect(page.locator("#toast.error")).toBeVisible();
  await expect(item(page, "Replace the hallway light bulb")).toHaveCount(1);
});

test("overdue items are marked, on the tab and the list", async ({ page }) => {
  await mockGet(page, "**/api/lists*", { lists: [{ id: "todo.todo", name: "ToDo", items: [
    { uid: "o1", summary: "Late", status: "needs_action", due: NOW_MS - 3 * 86400000, description: null, completed: null },
    { uid: "o2", summary: "Finished", status: "completed", due: NOW_MS - 3 * 86400000, description: null, completed: NOW_MS },
  ] }] });
  await authed(page, "plan");
  await expect(master(page)).toContainText("1 overdue");
  await go(page, "plan/list/todo.todo");
  await expect(item(page, "Late").locator(".over")).toContainText("Overdue");
});

test("calendar: days to show, calendars off, and month paging", async ({ page }) => {
  await authed(page, "plan");
  const m = master(page);
  for (const n of [7, 30]) {
    const req = page.waitForRequest((r) => r.url().includes("/api/calendar") && r.url().includes(`days=${n}`));
    await m.getByRole("button", { name: `${n} days` }).click();
    await req;
    await expect(m.getByRole("button", { name: `${n} days` })).toHaveAttribute("aria-pressed", "true");
  }
  await m.locator("summary").click();
  const chips = m.locator("[data-act=calendar]");
  for (let i = 0; i < (await chips.count()); i++) await chips.nth(i).click();
  await expect(m).toContainText("Every calendar with events is switched off above.");
  await expect(m.locator("summary")).toContainText("off)");
  await m.getByRole("link", { name: "Next month" }).click();
  await expect(m.locator(".month-card h2")).toHaveText("January 2027");
  await m.getByRole("link", { name: "Previous month" }).click();
  await expect(m.locator(".month-card h2")).toHaveText("December 2026");
});
