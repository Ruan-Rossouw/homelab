// The feature routes through the real server: fixture mode on throwaway ports
// for routing, auth and shapes, and a second run against a fake Home Assistant
// for what really gets sent to it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startFakeHa, FAKE_TOKEN } from "./fake-ha.js";

const web = mkdtempSync(join(tmpdir(), "hub-web-"));
writeFileSync(join(web, "index.html"), "x");
let port = 21000 + Math.floor(Math.random() * 500) * 2;
const TOK = { Authorization: "Bearer t0k" };

async function withServer(env, fn) {
  const lan = port++, pub = port++;
  const logs = [];
  const child = spawn(process.execPath, ["server/index.js"], {
    env: { ...process.env, HUB_ADMIN_TOKEN: "t0k", HUB_LAN_PORT: String(lan), HUB_PUBLIC_PORT: String(pub), HUB_WEB_DIR: web + "/", ...env },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await new Promise((resolve, reject) => { child.stdout.on("data", (d) => { logs.push(String(d)); if (/public listener/.test(String(d))) resolve(); }); child.on("exit", reject); setTimeout(() => reject(new Error("no start")), 8000); });
    const url = (l, p) => `http://127.0.0.1:${l === "lan" ? lan : pub}${p}`;
    const get = (l, p, h) => fetch(url(l, p), { headers: h });
    const post = (l, p, body, h = {}) => fetch(url(l, p), { method: "POST", headers: { "Content-Type": "application/json", "X-Hub": "1", Host: `127.0.0.1:${l === "lan" ? lan : pub}`, ...h }, body: typeof body === "string" ? body : JSON.stringify(body) });
    await fn({ get, post, logs });
  } finally { child.kill(); }
}
const fixture = (publicAdmin, fn) => withServer({ HUB_FIXTURES: "1", HUB_PUBLIC_ADMIN: publicAdmin ? "1" : "0", HUB_FIXTURE_NOW: "2026-12-24T12:00:00+02:00" }, fn);

const ADMIN_GETS = ["/api/calendar", "/api/lists", "/api/controls", "/api/today", "/api/series/soc?range=30d", "/api/series/machine:mac:cpu", "/api/items", "/api/items/container:mac:home-assistant", "/api/outages", "/api/system", "/api/activity", "/api/day/2026-12-22"];
const ADMIN_POSTS = [["/api/lists/todo.todo/add", { summary: "x" }], ["/api/controls/geyser", { on: true }], ["/api/controls/geyser-timer", { action: "cancel" }], ["/api/controls/music", { player: "media_player.kitchen_homepod", action: "play" }], ["/api/controls/script", { id: "script.music_play_where_it_was" }], ["/api/controls/automation", { id: "automation.play_music_when_anyone_arrives", on: true }]];

test("public listener, admin off: every new admin route is 404 (token or not); weather is open", async () => {
  await fixture(false, async ({ get, post }) => {
    for (const p of ADMIN_GETS) { assert.equal((await get("pub", p, TOK)).status, 404, p); assert.equal((await get("pub", p)).status, 404, p); }
    for (const [p, b] of ADMIN_POSTS) assert.equal((await post("pub", p, b, TOK)).status, 404, p);
    const w = await get("pub", "/api/weather");
    assert.equal(w.status, 200); assert.equal((await w.json()).available, true);
  });
});

test("public listener, admin on: 401 without token, 200 with; POST rules", async () => {
  await fixture(true, async ({ get, post }) => {
    for (const p of ADMIN_GETS) { assert.equal((await get("pub", p)).status, 401, p); assert.equal((await get("pub", p, TOK)).status, 200, p); }
    for (const [p, b] of ADMIN_POSTS) {
      assert.equal((await post("pub", p, b)).status, 401, p);
      assert.deepEqual(await (await post("pub", p, b, TOK)).json(), { ok: true, fixture: true }, p);
    }
    assert.equal((await get("pub", "/api/weather")).status, 200);
    assert.equal((await get("pub", "/api/hass/stream")).status, 404);
  });
});

test("LAN: shapes of every GET", async () => {
  await fixture(false, async ({ get }) => {
    const j = async (p) => { const r = await get("lan", p, TOK); assert.equal(r.status, 200, p); return r.json(); };
    assert.equal((await get("lan", "/api/weather")).status, 200);
    const w = await j("/api/weather");
    assert.equal(w.available, true); assert.equal(w.hourly.length, 24); assert.equal(w.daily.length, 7);
    assert.ok(w.label && typeof w.tempC === "number" && w.daily[0].hiC > w.daily[0].loC);
    const c = await j("/api/calendar?days=7");
    assert.equal(c.calendars.length, 9); assert.ok(c.events.length >= 12);
    assert.ok(c.events.some((e) => e.allDay) && c.events.some((e) => !e.allDay));
    assert.deepEqual(c.events.map((e) => e.start), [...c.events.map((e) => e.start)].sort((a, b) => a - b));
    assert.ok(c.calendars.some((x) => x.name === "MRL"));
    assert.ok(c.events.every((e) => e.start < c.to && e.end > c.from && /^calendar\./.test(e.calendar) && e.id));
    assert.ok((await j("/api/calendar?days=31")).events.length > c.events.length);
    assert.ok((await j("/api/calendar?days=1")).events.length < c.events.length);
    const l = await j("/api/lists");
    assert.deepEqual(l.lists.map((x) => x.id), ["todo.reminders", "todo.todo", "todo.shopping_list"]);
    assert.equal(l.lists[0].name, "Reminders");
    assert.ok(l.lists.every((x) => x.items.length >= 4 && x.items.every((i) => i.uid && i.summary)));
    assert.ok(l.lists[0].items.some((i) => i.due !== null) && l.lists[0].items.some((i) => i.status === "completed"));
    const m = await j("/api/series");
    assert.ok(m.series.some((x) => x.id === "soc" && x.ranges.includes("12m")));
    assert.equal((await j("/api/series/container:mac:jellyfin:memory")).unit, "MB");
    const ct = await j("/api/controls");
    assert.equal(ct.geyser.available, true); assert.equal(ct.geyser.on, true); assert.equal(ct.geyser.timer.state, "active");
    assert.ok(ct.geyser.timer.finishesAt > Date.parse("2026-12-24T12:00:00+02:00")); assert.equal(ct.geyser.timer.durationSec, 3600);
    assert.equal(ct.music.length, 2); assert.equal(ct.scripts.length, 1);
    assert.equal(ct.automations.length, 8); assert.equal(ct.automations.filter((a) => a.locked).length, 4);
    assert.ok(!JSON.stringify(ct).includes("luxpower"));
  });
});

test("fixtures are deterministic with a pinned clock and scenario is accepted", async () => {
  await fixture(false, async ({ get }) => {
    for (const p of ["/api/weather", "/api/calendar", "/api/series/soc?range=7d&offset=1", "/api/controls"]) {
      const a = await (await get("lan", p, TOK)).text(); const b = await (await get("lan", p + (p.includes("?") ? "&" : "?") + "scenario=off-grid", TOK)).text();
      assert.equal(a, b, p);
    }
  });
});

test("bad queries are 400", async () => {
  await fixture(false, async ({ get, post }) => {
    for (const p of ["/api/calendar?days=0", "/api/calendar?days=99", "/api/calendar?days=x", "/api/calendar?from=2026-13-01", "/api/series/soc?range=1y", "/api/series/soc?offset=-1", "/api/series/container:mac:jellyfin:disk"]) {
      assert.equal((await get("lan", p, TOK)).status, 400, p);
    }
    for (const p of ["/api/series/nope", "/api/series/__proto__", "/api/items/switch.x", "/api/items/__proto__"]) assert.equal((await get("lan", p, TOK)).status, 404, p);
    assert.equal((await get("lan", "/api/calendar?from=2026-11-01&days=31", TOK)).status, 200);
    assert.equal((await get("lan", "/api/controls/geyser", TOK)).status, 404);
    // odd characters never even match the route
    for (const n of ["bad%22name", "a%7Bb", "a%20b", "a%5Cb", "a%2Fb"]) assert.equal((await get("lan", `/api/series/container:mac:${n}:cpu`, TOK)).status, 404, n);
    assert.equal((await get("lan", "/api/series/machine:mac:cpu", {})).status, 401);
    assert.equal((await get("lan", "/api/lists/todo.todo/add", TOK)).status, 404);
  });
});

test("POST rules: X-Hub header, foreign Origin, token, body, allowlists", async () => {
  await fixture(false, async ({ get, post, logs }) => {
    const url = "/api/controls/geyser";
    assert.equal((await post("lan", url, { on: true }, { "X-Hub": "0", ...TOK })).status, 403);
    assert.equal((await post("lan", url, { on: true }, { ...TOK, Origin: "http://evil.example" })).status, 403);
    assert.equal((await post("lan", url, { on: true }, TOK)).status, 200);
    assert.equal((await post("lan", url, { on: true })).status, 401);
    assert.equal((await post("lan", url, { on: "yes" }, TOK)).status, 400);
    assert.equal((await post("lan", url, "not json", TOK)).status, 400);
    assert.equal((await post("lan", url, "x".repeat(70 * 1024), TOK)).status, 413);
    assert.equal((await post("lan", url, [1], TOK)).status, 400);

    const timer = "/api/controls/geyser-timer";
    for (const b of [{ action: "start", minutes: 0 }, { action: "start", minutes: 241 }, { action: "start", minutes: "5" }, { action: "start" }, { action: "foo" }]) assert.equal((await post("lan", timer, b, TOK)).status, 400, JSON.stringify(b));
    assert.equal((await post("lan", timer, { action: "start", minutes: 240 }, TOK)).status, 200);

    const music = "/api/controls/music";
    for (const player of ["media_player.living_room_4_living_room_4", "switch.luxpower_inverter_eps", "media_player.wall_panel_adb"]) assert.equal((await post("lan", music, { player, action: "play" }, TOK)).status, 400, player);
    assert.equal((await post("lan", music, { player: "media_player.kitchen_homepod", action: "volume", volume: 2 }, TOK)).status, 400);
    assert.equal((await post("lan", music, { player: "media_player.kitchen_homepod", action: "volume", volume: 0.5 }, TOK)).status, 200);

    const script = "/api/controls/script";
    for (const id of ["script.print_home_report", "script.toggle_geyser", "switch.luxpower_inverter_eps", "script.x"]) assert.equal((await post("lan", script, { id }, TOK)).status, 400, id);

    const auto = "/api/controls/automation";
    assert.equal((await post("lan", auto, { id: "automation.alert_power_cut", on: false }, TOK)).status, 403);
    assert.equal((await post("lan", auto, { id: "automation.wall_panel_screen_off", on: false }, TOK)).status, 403);
    assert.equal((await post("lan", auto, { id: "automation.alert_battery_low_during_a_power_cut", on: false }, TOK)).status, 403);
    assert.equal((await post("lan", auto, { id: "switch.luxpower_inverter_eps", on: false }, TOK)).status, 403);
    assert.equal((await post("lan", auto, { id: "automation.does_not_exist", on: false }, TOK)).status, 404);
    assert.equal((await post("lan", auto, { id: "automation.play_music_when_anyone_arrives", on: false }, TOK)).status, 200);

    assert.equal((await post("lan", "/api/controls/switch", { on: true }, TOK)).status, 404);
    assert.equal((await post("lan", "/api/controls/restart", {}, TOK)).status, 404);

    const list = "/api/lists/todo.shopping_list";
    assert.equal((await post("lan", "/api/lists/todo.private/add", { summary: "x" }, TOK)).status, 403);
    assert.equal((await post("lan", "/api/lists/switch.luxpower_inverter_eps/add", { summary: "x" }, TOK)).status, 403);
    assert.equal((await post("lan", `${list}/add`, { summary: "x".repeat(201) }, TOK)).status, 400);
    assert.equal((await post("lan", `${list}/add`, { summary: "Milk", due: null }, TOK)).status, 200);
    assert.equal((await post("lan", `${list}/update`, { uid: "s1", status: "completed" }, TOK)).status, 200);
    assert.equal((await post("lan", `${list}/remove`, { uid: "s1" }, TOK)).status, 200);
    assert.equal((await post("lan", `${list}/remove`, {}, TOK)).status, 400);
    assert.equal((await post("lan", `${list}/frobnicate`, { uid: "s1" }, TOK)).status, 404);
    // writes do not persist in fixture mode
    assert.equal((await (await get("lan", "/api/lists", TOK)).json()).lists[2].items.length, 6);

    const text = logs.join("");
    assert.match(text, /control geyser true from (::ffff:)?127\.0\.0\.1 via lan/);
    assert.match(text, /list add todo\.shopping_list from (::ffff:)?127\.0\.0\.1 via lan/);
    assert.ok(!text.includes("t0k") && !text.includes("Milk"));
  });
});

// ---- against a fake Home Assistant ------------------------------------------
const S = (state, attributes = {}) => ({ state, attributes });
const fakeStates = {
  "weather.forecast_home": S("rainy", { temperature: 21, humidity: 70, wind_speed: 10, wind_speed_unit: "km/h", pressure: 1010 }),
  "switch.geyser_switch_1": S("off"), "sensor.geyser_power": S("0"), "timer.geyser_timer": S("idle", { duration: "1:00:00" }),
  "media_player.kitchen_homepod": S("paused", { friendly_name: "HomePod" }),
  "script.music_play_where_it_was": S("off", { friendly_name: "Music" }),
  "automation.play_music_when_anyone_arrives": S("on", { friendly_name: "Play music" }),
  "automation.alert_power_cut": S("on", { friendly_name: "Alert: power cut" }),
  "calendar.personal": S("off", { friendly_name: "Personal" }),
  "todo.todo": S("1", { friendly_name: "ToDo" }), "todo.shopping_list": S("0", { friendly_name: "Shopping list" }),
  "sensor.luxpower_inverter_battery_battery_soc": S("80"),
};

test("against a fake Home Assistant: reads map, writes build exact service calls", async () => {
  const tomorrow = new Date(); tomorrow.setDate(tomorrow.getDate() + 1); tomorrow.setHours(10, 0, 0, 0);
  const fake = await startFakeHa({
    states: fakeStates,
    events: { "calendar.personal": [{ summary: "Dentist", start: { dateTime: tomorrow.toISOString() }, end: { dateTime: new Date(tomorrow.getTime() + 3600000).toISOString() } }] },
    lists: { "todo.todo": [{ uid: "u1", summary: "Fix tap", status: "needs_action", due: null }] },
    forecasts: { hourly: [{ datetime: new Date(Date.now() + 3600000).toISOString(), temperature: 20, condition: "rainy", precipitation_probability: 60 }], daily: [{ datetime: new Date().toISOString(), temperature: 25, templow: 14, condition: "sunny" }] },
    history: [[{ entity_id: "sensor.luxpower_inverter_battery_battery_soc", state: "80", last_changed: new Date(Date.now() - 3600000).toISOString() }]],
  });
  try {
    await withServer({ HUB_PUBLIC_ADMIN: "0", HA_URL: fake.url, HA_TOKEN: FAKE_TOKEN, PROMETHEUS_URL: "http://127.0.0.1:1" }, async ({ get, post }) => {
      for (let i = 0; i < 50; i++) { if ((await (await get("lan", "/api/health")).json()).ha) break; await new Promise((r) => setTimeout(r, 100)); }
      const w = await (await get("pub", "/api/weather")).json();
      assert.equal(w.condition, "rainy"); assert.equal(w.hourly.length, 1); assert.equal(w.daily[0].hiC, 25);
      const cal = await (await get("lan", "/api/calendar", TOK)).json();
      assert.deepEqual(cal.events.map((e) => e.title), ["Dentist"]);
      const lists = await (await get("lan", "/api/lists", TOK)).json();
      assert.deepEqual(lists.lists.map((x) => x.id), ["todo.todo", "todo.shopping_list"]);
      assert.equal(lists.lists[0].items[0].summary, "Fix tap");
      const today = await (await get("lan", "/api/today", TOK)).json();
      assert.equal(today.glance.batteryPct, 80);
      assert.deepEqual(today.weather.condition, "rainy");
      const ct = await (await get("lan", "/api/controls", TOK)).json();
      assert.deepEqual(ct.automations.map((a) => [a.id, a.locked]), [["automation.alert_power_cut", true], ["automation.play_music_when_anyone_arrives", false]]);
      // Prometheus is unreachable here: a plain message, no internal address
      const down = await get("lan", "/api/series/machine:mac:cpu", TOK);
      assert.equal(down.status, 502);
      assert.deepEqual(await down.json(), { error: "could not get that right now" });

      const before = fake.calls.length;
      assert.equal((await post("lan", "/api/controls/automation", { id: "automation.alert_power_cut", on: false }, TOK)).status, 403);
      assert.equal((await post("lan", "/api/controls/music", { player: "media_player.living_room_4_living_room_4", action: "play" }, TOK)).status, 400);
      assert.equal((await post("lan", "/api/lists/todo.reminders/add", { summary: "x" }, TOK)).status, 404); // allowed list, but absent here
      assert.equal((await post("lan", "/api/lists/todo.private/add", { summary: "x" }, TOK)).status, 403);
      assert.equal(fake.calls.length, before, "refused requests never reach Home Assistant");

      assert.equal((await post("lan", "/api/controls/geyser", { on: true }, TOK)).status, 200);
      assert.equal((await post("lan", "/api/controls/geyser-timer", { action: "start", minutes: 45 }, TOK)).status, 200);
      assert.equal((await post("lan", "/api/controls/music", { player: "media_player.kitchen_homepod", action: "volume", volume: 0.3 }, TOK)).status, 200);
      assert.equal((await post("lan", "/api/controls/script", { id: "script.music_play_where_it_was" }, TOK)).status, 200);
      assert.equal((await post("lan", "/api/controls/automation", { id: "automation.play_music_when_anyone_arrives", on: false }, TOK)).status, 200);
      assert.equal((await post("lan", "/api/lists/todo.todo/add", { summary: "Buy salt", due: new Date(2026, 11, 30).getTime() }, TOK)).status, 200);
      assert.equal((await post("lan", "/api/lists/todo.todo/update", { uid: "u1", status: "completed" }, TOK)).status, 200);
      assert.equal((await post("lan", "/api/lists/todo.todo/remove", { uid: "u1" }, TOK)).status, 200);
      assert.deepEqual(fake.calls.slice(before), [
        { domain: "script", service: "toggle_geyser", data: { target_state: "on" }, target: undefined },
        { domain: "timer", service: "start", data: { duration: "0:45:00" }, target: { entity_id: "timer.geyser_timer" } },
        { domain: "media_player", service: "volume_set", data: { volume_level: 0.3 }, target: { entity_id: "media_player.kitchen_homepod" } },
        { domain: "script", service: "turn_on", data: {}, target: { entity_id: "script.music_play_where_it_was" } },
        { domain: "automation", service: "turn_off", data: {}, target: { entity_id: "automation.play_music_when_anyone_arrives" } },
        { domain: "todo", service: "add_item", data: { item: "Buy salt", due_date: "2026-12-30" }, target: { entity_id: "todo.todo" } },
        { domain: "todo", service: "update_item", data: { item: "u1", status: "completed" }, target: { entity_id: "todo.todo" } },
        { domain: "todo", service: "remove_item", data: { item: ["u1"] }, target: { entity_id: "todo.todo" } },
      ]);
      assert.ok(fake.calls.every((c) => !JSON.stringify(c).includes("luxpower")));
    });
  } finally { fake.close(); }
});

test("lockout counts only wrong tokens; Origin: null is a 403, not a 502", async () => {
  await fixture(true, async ({ get, post }) => {
    for (let i = 0; i < 8; i++) assert.equal((await get("pub", "/api/controls")).status, 401); // no token at all
    assert.equal((await get("pub", "/api/controls", TOK)).status, 200, "still signed in after unauthenticated checks");
    assert.equal((await post("pub", "/api/controls/geyser", { on: true }, { ...TOK, Origin: "null" })).status, 403);
    for (let i = 0; i < 5; i++) await get("pub", "/api/controls", { Authorization: "Bearer wrong" });
    assert.equal((await get("pub", "/api/controls", TOK)).status, 429, "five wrong tokens lock the admin out, without signing anyone out");
  });
});
