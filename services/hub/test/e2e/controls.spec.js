import { test, expect, authed, go, only, mockGet, recordPosts, sent, fixture, axeClean, layoutProblems, master, detail, LOGIC, NOW_MS } from "./helpers.js";

// Every switch and button that changes something: what it sends, what it asks
// first, and that a refusal puts the screen back.
test.beforeEach(({}, testInfo) => only(testInfo, ...LOGIC));

const HOMEPOD = "media_player.kitchen_homepod", KITCHEN = "media_player.kitchen_kitchen";
const idle = { state: "idle", finishesAt: null, durationSec: null };
const OFF = { geyser: { available: true, on: false, powerW: 0, timer: idle } };
async function controls(page, over) {
  const c = await fixture(page, "/api/controls");
  Object.assign(c, over);
  await mockGet(page, "**/api/controls*", c);
}
const posts = (page, status) => recordPosts(page, "**/api/{controls,containers}/**", status);
const sw = (page) => master(page).getByRole("switch", { name: "Geyser", exact: true });
const ask = (page) => page.locator("dialog h2");
const ok = (page) => page.click("dialog [data-ok]");
const cancel = (page) => page.click("dialog [data-close]");
const toast = (page) => page.locator("#toast");

test.describe("geyser", () => {
  test("on with a timer: counting down, and switching off asks first", async ({ page }) => {
    const p = await posts(page);
    await authed(page, "control");
    await expect(sw(page)).toHaveAttribute("aria-checked", "true");
    await expect(master(page).locator(".countdown")).toHaveText("47:00");
    await expect(master(page).locator("[data-act=timer-start]")).toHaveCount(0);
    await sw(page).click();
    await expect(ask(page)).toHaveText("Switch the geyser off?");
    expect(await layoutProblems(page)).toEqual([]);
    await axeClean(page);
    await cancel(page);
    await expect(sw(page)).toHaveAttribute("aria-checked", "true");
    expect(p).toEqual([]);
    await sw(page).click();
    await ok(page);
    await sent(p, 1, "/api/controls/geyser", { on: false });
    await expect(toast(page)).toHaveText("Geyser off");
  });

  test("Cancel timer", async ({ page }) => {
    const p = await posts(page);
    await authed(page, "control");
    await master(page).locator("[data-act=timer-cancel]").click();
    await sent(p, 1, "/api/controls/geyser-timer", { action: "cancel" });
    await expect(toast(page)).toHaveText("Timer cancelled");
  });

  test("off: switching on asks nothing", async ({ page }) => {
    await controls(page, OFF);
    const p = await posts(page);
    await authed(page, "control");
    await expect(sw(page)).toHaveAttribute("aria-checked", "false");
    await sw(page).click();
    await sent(p, 1, "/api/controls/geyser", { on: true });
    await expect(page.locator("dialog")).toHaveCount(0);
  });

  test("timer chips, and a custom time in 5 minute steps within 5 to 240", async ({ page }) => {
    await controls(page, OFF);
    const p = await posts(page);
    await authed(page, "control");
    const m = master(page);
    const fewer = m.getByRole("button", { name: "Fewer minutes" });
    const out = m.locator(".stepper output");
    await expect(out).toHaveText("45 min");
    for (let i = 0; i < 8; i++) await fewer.click();
    await expect(out).toHaveText("5 min");
    await expect(fewer).toBeDisabled();
    await m.getByRole("button", { name: "More minutes" }).click();
    await m.getByRole("button", { name: "Start 10 min" }).click();
    await sent(p, 1, "/api/controls/geyser-timer", { action: "start", minutes: 10 });
    await expect(m.locator(".countdown")).toHaveText("10:00"); // shown at once
    await page.reload(); // the mock still says idle
    await m.locator('[data-act=timer-start][data-min="60"]').click();
    await sent(p, 2, "/api/controls/geyser-timer", { action: "start", minutes: 60 });
  });

  test("refused: the switch and the timer go back, with the reason", async ({ page }) => {
    await controls(page, OFF);
    const p = await posts(page, 500);
    await authed(page, "control");
    await sw(page).click();
    await sent(p, 1, "/api/controls/geyser", { on: true });
    await expect(page.locator("#toast.error")).toHaveText("server said no");
    await expect(sw(page)).toHaveAttribute("aria-checked", "false");
    await master(page).locator('[data-act=timer-start][data-min="30"]').click();
    await expect.poll(() => p.length).toBe(2);
    await expect(master(page).locator('[data-act=timer-start][data-min="30"]')).toBeEnabled();
    await expect(master(page).locator(".countdown")).toHaveCount(0);
  });

  test("not available: nothing can be pressed", async ({ page }) => {
    await controls(page, { geyser: { available: false, on: false, powerW: null, timer: idle } });
    await authed(page, "control");
    await expect(sw(page)).toBeDisabled();
    await expect(master(page)).toContainText("Not available right now");
    await expect(master(page).locator('[data-act=timer-start][data-min="30"]')).toBeDisabled();
  });
});

test.describe("music", () => {
  test("play and pause on a row; previous, next and volume on the speaker", async ({ page }) => {
    const p = await posts(page);
    await authed(page, "control");
    await master(page).getByRole("button", { name: "Pause on HomePod" }).click();
    await sent(p, 1, "/api/controls/music", { player: HOMEPOD, action: "pause" });
    await master(page).getByRole("button", { name: "Play on Kitchen" }).click();
    await sent(p, 2, "/api/controls/music", { player: KITCHEN, action: "play" });
    await go(page, "control/player/kitchen_homepod");
    await detail(page).getByRole("button", { name: "Next track on HomePod" }).click();
    await sent(p, 3, "/api/controls/music", { player: HOMEPOD, action: "next" });
    await detail(page).getByRole("button", { name: "Previous track on HomePod" }).click();
    await sent(p, 4, "/api/controls/music", { player: HOMEPOD, action: "previous" });
    await detail(page).getByLabel("Volume for HomePod").fill("70");
    await sent(p, 5, "/api/controls/music", { player: HOMEPOD, action: "volume", volume: 0.7 });
    // The label is not checked here: the sample house never changes its volume, so the next refresh puts it back.
  });

  test("a refused volume change goes back", async ({ page }) => {
    const p = await posts(page, 500);
    await authed(page, "control/player/kitchen_homepod");
    const v = detail(page).getByLabel("Volume for HomePod");
    await v.fill("90");
    await expect.poll(() => p.length).toBe(1);
    await expect(page.locator("#toast.error")).toBeVisible();
    await expect(v).toHaveValue("35");
  });
});

test.describe("scripts and automations", () => {
  test("a script asks before it runs", async ({ page }) => {
    const p = await posts(page);
    await authed(page, "control");
    const run = master(page).getByRole("button", { name: "Run Music: play where it was" });
    await run.click();
    await cancel(page);
    await expect(page.locator("dialog")).toHaveCount(0);
    expect(p).toEqual([]);
    await run.click();
    await ok(page);
    await sent(p, 1, "/api/controls/script", { id: "script.music_play_where_it_was" });
  });

  test("turning an automation off asks; on does not; locked ones have no switch", async ({ page }) => {
    const p = await posts(page);
    await authed(page, "control");
    const m = master(page);
    await expect(m.getByRole("switch", { name: "Alert: power cut" })).toHaveCount(0);
    await m.getByRole("switch", { name: "Printer - keep-alive print" }).click();
    await expect(ask(page)).toHaveText("Turn off Printer - keep-alive print?");
    await ok(page);
    await sent(p, 1, "/api/controls/automation", { id: "automation.printer_keep_alive_print", on: false });
    await m.getByRole("switch", { name: "Pause music when everyone leaves" }).click();
    await sent(p, 2, "/api/controls/automation", { id: "automation.pause_music_when_everyone_leaves", on: true });
    await expect(page.locator("dialog")).toHaveCount(0);
  });

  test("when someone came or went is not shown", async ({ page }) => {
    await authed(page, "control");
    const row = master(page).locator("li", { hasText: "Play music when anyone arrives" });
    await expect(row).not.toContainText("Last ran");
    await expect(master(page).locator("li", { hasText: "Printer - keep-alive print" })).toContainText("Last ran");
  });

  test("search narrows the list and keeps what you typed", async ({ page }) => {
    await authed(page, "control");
    const m = master(page);
    await m.locator("#auto-search").pressSequentially("alert");
    await expect(m.locator("[aria-label=Automations] li")).toHaveCount(2);
    await expect(m.locator("#auto-search")).toBeFocused();
    await m.locator("#auto-search").fill("zzz");
    await expect(m).toContainText("No automations match “zzz”.");
  });

  test("from an automation's own screen", async ({ page }) => {
    const p = await posts(page);
    await authed(page, "control/auto/printer_keep_alive_print");
    await detail(page).getByRole("button", { name: "Turn off" }).click();
    await ok(page);
    await sent(p, 1, "/api/controls/automation", { id: "automation.printer_keep_alive_print", on: false });
    await go(page, "control/auto/alert_power_cut");
    await expect(detail(page).locator("[data-act=item-action]")).toHaveCount(0);
  });
});

test.describe("containers", () => {
  test("restart and stop ask first, then post", async ({ page }) => {
    const p = await posts(page);
    await authed(page, "system/container/mac/home-assistant");
    await detail(page).getByRole("button", { name: "Stop", exact: true }).click();
    await expect(ask(page)).toHaveText("Stop home-assistant?");
    await cancel(page);
    expect(p).toEqual([]);
    for (const [i, [label, action]] of [["Restart", "restart"], ["Stop", "stop"]].entries()) {
      await detail(page).getByRole("button", { name: label, exact: true }).click();
      await ok(page);
      await sent(p, i + 1, `/api/containers/mac/home-assistant/${action}`, {});
    }
  });

  test("a protected container cannot be stopped", async ({ page }) => {
    await authed(page, "system/container/mac/caddy");
    await expect(detail(page)).toContainText("Protected: the app can restart this but not stop it.");
    await expect(detail(page).getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
  });

  test("a refused action says why", async ({ page }) => {
    await posts(page, 500);
    await authed(page, "system/container/mac/home-assistant");
    await detail(page).getByRole("button", { name: "Restart" }).click();
    await ok(page);
    await expect(page.locator("#toast.error")).toHaveText("server said no");
  });
});

test("a finished countdown fetches the new state", async ({ page }) => {
  const c = await fixture(page, "/api/controls");
  c.geyser.timer = { state: "active", finishesAt: NOW_MS - 4000, durationSec: 60 };
  const seen = await mockGet(page, "**/api/controls*", c);
  await authed(page, "control");
  await expect.poll(() => seen.length).toBeGreaterThan(1);
});
