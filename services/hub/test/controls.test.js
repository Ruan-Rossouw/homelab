// Allowlists and validation for everything the app can change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildControlCalls, listControls, geyserCalls, geyserTimerCalls, musicCalls, scriptCalls, automationCalls, durationString, durationSec } from "../server/controls.js";
import { buildListCall, mapItems, dueFields, dueMs } from "../server/lists.js";
import { LIST_ENTITIES, MUSIC_PLAYERS, SCRIPTS, isLockedAutomation, isInverterEntity, ADMIN_SERVICES } from "../server/policy.js";
import { HomeAssistant } from "../server/ha.js";

const states = {
  "switch.geyser_switch_1": { state: "off", attributes: {} },
  "timer.geyser_timer": { state: "idle", attributes: { duration: "1:00:00" } },
  "automation.play_music_when_anyone_arrives": { state: "on", attributes: { friendly_name: "Play music when anyone arrives", last_triggered: "2026-12-24T10:00:00+00:00" } },
  "automation.alert_power_cut": { state: "on", attributes: { friendly_name: "Alert: power cut" } },
  "automation.wall_panel_screen_off": { state: "on", attributes: { friendly_name: "Wall panel screen off" } },
  "automation.something_neutral": { state: "on", attributes: { friendly_name: "Heat the Grid Pool" } },
  "automation.luxpower_thing": { state: "on", attributes: {} },
};
const throwsStatus = (fn, status) => assert.throws(fn, (e) => e.status === status, `expected ${status}`);

test("automation lock rule matches id and friendly name", () => {
  for (const id of ["automation.alert_x", "automation.wall_panel_firewall", "automation.inverter_x", "automation.battery_top", "automation.grid_voltage", "automation.backup_job", "automation.watchdog_a", "automation.heartbeat", "automation.monitor_x", "automation.security_cam", "automation.panel_power"]) assert.ok(isLockedAutomation(id), id);
  assert.ok(isLockedAutomation("automation.x", "Wall panel screen off"));
  assert.ok(isLockedAutomation("automation.x", "Alert: battery low"));
  assert.ok(!isLockedAutomation("automation.play_music_when_anyone_arrives", "Play music when anyone arrives"));
  assert.ok(!isLockedAutomation("automation.geyser_timer_started_toggle_on", "Geyser Timer Started - Toggle On"));
});

test("automation: locked is 403, unknown 404, bad id 403/400, allowed builds the exact call", () => {
  assert.deepEqual(automationCalls({ id: "automation.play_music_when_anyone_arrives", on: false }, states), [{ domain: "automation", service: "turn_off", data: {}, target: { entity_id: "automation.play_music_when_anyone_arrives" } }]);
  assert.equal(automationCalls({ id: "automation.play_music_when_anyone_arrives", on: true }, states)[0].service, "turn_on");
  throwsStatus(() => automationCalls({ id: "automation.alert_power_cut", on: false }, states), 403);
  throwsStatus(() => automationCalls({ id: "automation.wall_panel_screen_off", on: false }, states), 403);
  throwsStatus(() => automationCalls({ id: "automation.something_neutral", on: false }, states), 403); // "grid" in the name
  throwsStatus(() => automationCalls({ id: "automation.luxpower_thing", on: false }, states), 403);
  throwsStatus(() => automationCalls({ id: "automation.nope", on: false }, states), 404);
  for (const id of ["switch.luxpower_x", "script.music_play_where_it_was", "automation.x;y", "AUTOMATION.x", "automation.", "../automation.x"]) throwsStatus(() => automationCalls({ id, on: true }, states), 403);
  throwsStatus(() => automationCalls({ id: "automation.x".padEnd(300, "x"), on: true }, states), 400);
  throwsStatus(() => automationCalls({ id: 5, on: true }, states), 400);
  throwsStatus(() => automationCalls({ id: "automation.play_music_when_anyone_arrives", on: "yes" }, states), 400);
  throwsStatus(() => automationCalls({ id: "automation.play_music_when_anyone_arrives" }, states), 400);
});

test("music: exact players and actions only, volume range", () => {
  assert.deepEqual(musicCalls({ player: MUSIC_PLAYERS[0], action: "pause" }), [{ domain: "media_player", service: "media_pause", data: {}, target: { entity_id: MUSIC_PLAYERS[0] } }]);
  assert.equal(musicCalls({ player: MUSIC_PLAYERS[1], action: "next" })[0].service, "media_next_track");
  assert.equal(musicCalls({ player: MUSIC_PLAYERS[1], action: "previous" })[0].service, "media_previous_track");
  assert.deepEqual(musicCalls({ player: MUSIC_PLAYERS[0], action: "volume", volume: 0.456 })[0].data, { volume_level: 0.46 });
  for (const player of ["media_player.living_room_4_living_room_4", "media_player.wall_panel_adb", "switch.luxpower_x", "media_player.", 7, undefined]) throwsStatus(() => musicCalls({ player, action: "play" }), 400);
  for (const action of ["turn_off", "play_media", "join", "", undefined, "volume_up"]) throwsStatus(() => musicCalls({ player: MUSIC_PLAYERS[0], action }), 400);
  for (const volume of [undefined, -0.1, 1.1, "0.5", NaN, null]) throwsStatus(() => musicCalls({ player: MUSIC_PLAYERS[0], action: "volume", volume }), 400);
});

test("scripts: only the listed ones", () => {
  assert.deepEqual(scriptCalls({ id: SCRIPTS[0] }), [{ domain: "script", service: "turn_on", data: {}, target: { entity_id: SCRIPTS[0] } }]);
  for (const id of ["script.print_home_report", "script.toggle_geyser", "script.alert_notify", "script.", "switch.luxpower_x", "", 3]) throwsStatus(() => scriptCalls({ id }), 400);
});

test("geyser: boolean only; off also cancels a running timer", () => {
  assert.deepEqual(geyserCalls({ on: true }, states), [{ domain: "script", service: "toggle_geyser", data: { target_state: "on" } }]);
  assert.equal(geyserCalls({ on: false }, states).length, 1);
  const running = { ...states, "timer.geyser_timer": { state: "active", attributes: {} } };
  assert.deepEqual(geyserCalls({ on: false }, running).map((c) => c.service), ["cancel", "toggle_geyser"]);
  for (const on of ["on", 1, null, undefined]) throwsStatus(() => geyserCalls({ on }, states), 400);
  throwsStatus(() => geyserCalls(null, states), 400);
  throwsStatus(() => geyserCalls([true], states), 400);
});

test("geyser timer: start 1..240 whole minutes, cancel", () => {
  assert.deepEqual(geyserTimerCalls({ action: "start", minutes: 90 }), [{ domain: "timer", service: "start", data: { duration: "1:30:00" }, target: { entity_id: "timer.geyser_timer" } }]);
  assert.equal(durationString(240), "4:00:00");
  assert.equal(durationString(5), "0:05:00");
  assert.equal(geyserTimerCalls({ action: "start", minutes: 1 })[0].data.duration, "0:01:00");
  assert.equal(geyserTimerCalls({ action: "cancel" }, states).length, 1);
  assert.deepEqual(geyserTimerCalls({ action: "cancel" }, { "timer.geyser_timer": { state: "active" } }).map((c) => c.service), ["cancel", "toggle_geyser"]);
  for (const minutes of [0, 241, -5, 1.5, "30", null, undefined, NaN, Infinity]) throwsStatus(() => geyserTimerCalls({ action: "start", minutes }), 400);
  for (const action of ["pause", "finish", "", undefined]) throwsStatus(() => geyserTimerCalls({ action, minutes: 10 }), 400);
  // extra fields never change the entity: it is fixed
  assert.equal(geyserTimerCalls({ action: "start", minutes: 10, entity_id: "timer.other", duration: "9:00:00" })[0].target.entity_id, "timer.geyser_timer");
});

test("buildControlCalls refuses unknown kinds", () => {
  throwsStatus(() => buildControlCalls("switch", {}, states), 404);
  throwsStatus(() => buildControlCalls("__proto__", {}, states), 404);
  throwsStatus(() => buildControlCalls("constructor", {}, states), 404);
});

test("lists: allowlist, summary length, uid, due, status", () => {
  const todo = LIST_ENTITIES[1];
  assert.deepEqual(buildListCall(todo, "add", { summary: "  Milk  " }), { domain: "todo", service: "add_item", data: { item: "Milk" }, target: { entity_id: todo } });
  assert.deepEqual(buildListCall(todo, "remove", { uid: "abc" }), { domain: "todo", service: "remove_item", data: { item: ["abc"] }, target: { entity_id: todo } });
  assert.deepEqual(buildListCall(todo, "update", { uid: "abc", status: "completed" }).data, { item: "abc", status: "completed" });
  assert.equal(buildListCall(todo, "update", { uid: "abc", summary: "New" }).data.rename, "New");
  assert.deepEqual(buildListCall(todo, "update", { uid: "abc", due: null }).data, { item: "abc", due_date: null });
  throwsStatus(() => buildListCall("todo.private", "add", { summary: "x" }), 403);
  throwsStatus(() => buildListCall("switch.luxpower_x", "add", { summary: "x" }), 403);
  throwsStatus(() => buildListCall("todo.todo ", "add", { summary: "x" }), 403);
  throwsStatus(() => buildListCall(todo, "add", { summary: "" }), 400);
  throwsStatus(() => buildListCall(todo, "add", { summary: "   " }), 400);
  throwsStatus(() => buildListCall(todo, "add", { summary: "x".repeat(201) }), 400);
  throwsStatus(() => buildListCall(todo, "add", { summary: 5 }), 400);
  throwsStatus(() => buildListCall(todo, "add", { summary: "a\u0000b" }), 400);
  throwsStatus(() => buildListCall(todo, "add", { summary: "ok", due: "tomorrow" }), 400);
  throwsStatus(() => buildListCall(todo, "add", { summary: "ok", due: -1 }), 400);
  throwsStatus(() => buildListCall(todo, "remove", { uid: "u".repeat(101) }), 400);
  throwsStatus(() => buildListCall(todo, "remove", {}), 400);
  throwsStatus(() => buildListCall(todo, "update", { uid: "a" }), 400);
  throwsStatus(() => buildListCall(todo, "update", { uid: "a", status: "done" }), 400);
  throwsStatus(() => buildListCall(todo, "frobnicate", { uid: "a" }), 404);
  throwsStatus(() => buildListCall(todo, "add", "x"), 400);
  assert.equal(buildListCall(todo, "add", { summary: "x".repeat(200) }).data.item.length, 200);
});

test("due times: local midnight is a date, otherwise a date-time", () => {
  const mid = new Date(2026, 11, 25).getTime();
  assert.deepEqual(dueFields(mid), { due_date: "2026-12-25" });
  assert.deepEqual(dueFields(new Date(2026, 11, 25, 17, 30).getTime()), { due_datetime: "2026-12-25 17:30:00" });
  assert.equal(dueMs("2026-12-25"), mid);
  assert.equal(dueMs("junk"), null);
  assert.equal(dueMs(null), null);
});

test("list items map from HA's shape", () => {
  const out = mapItems([{ uid: "1", summary: "A", status: "completed", due: "2026-12-25" }, { uid: "2", summary: "B", status: "needs_action", description: "d" }, { nouid: 1 }, null]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { uid: "1", summary: "A", status: "completed", due: new Date(2026, 11, 25).getTime(), description: null, completed: null });
  assert.equal(out[1].description, "d");
});

test("controls listing maps geyser, timer, players and locks", () => {
  const s = {
    ...states, "sensor.geyser_power": { state: "2310", attributes: {} },
    "switch.geyser_switch_1": { state: "on", attributes: {} },
    "timer.geyser_timer": { state: "active", attributes: { duration: "1:00:00", finishes_at: "2026-12-24T12:00:00+00:00" } },
    "media_player.kitchen_homepod": { state: "playing", attributes: { friendly_name: "HomePod", media_title: "T", media_artist: "A", volume_level: 0.4 } },
    "media_player.living_room_4_living_room_4": { state: "playing", attributes: { friendly_name: "TV" } },
    "script.music_play_where_it_was": { state: "off", attributes: { friendly_name: "Music" } },
    "script.print_home_report": { state: "off", attributes: {} },
    "switch.luxpower_inverter_x": { state: "on", attributes: {} },
  };
  const c = listControls(s, 0);
  assert.deepEqual(c.geyser, { available: true, on: true, powerW: 2310, timer: { state: "active", finishesAt: Date.parse("2026-12-24T12:00:00+00:00"), durationSec: 3600 } });
  assert.deepEqual(c.music, [{ id: "media_player.kitchen_homepod", name: "HomePod", state: "playing", title: "T", artist: "A", volume: 0.4 }]);
  assert.deepEqual(c.scripts.map((x) => x.id), ["script.music_play_where_it_was"]);
  assert.ok(!JSON.stringify(c).includes("luxpower_inverter"));
  const a = Object.fromEntries(c.automations.map((x) => [x.id, x]));
  assert.equal(a["automation.alert_power_cut"].locked, true);
  assert.equal(a["automation.play_music_when_anyone_arrives"].locked, false);
  assert.equal(a["automation.play_music_when_anyone_arrives"].lastTriggered, null, "when someone came home is not shown");
  assert.equal(a["automation.luxpower_thing"], undefined);
  assert.equal(listControls({}, 0).geyser.available, false);
  assert.equal(durationSec("0:45:30"), 2730);
  assert.equal(durationSec("bad"), null);
});

test("the inverter is never allowed anywhere", () => {
  for (const list of [LIST_ENTITIES, MUSIC_PLAYERS, SCRIPTS]) for (const id of list) assert.ok(!isInverterEntity(id), id);
  assert.ok(isInverterEntity("switch.luxpower_inverter_eps"));
  assert.ok(isInverterEntity("sensor.Inverter_x"));
  for (const svc of ADMIN_SERVICES) assert.ok(!/^(switch|homeassistant|hassio|config_entries|automation\.(trigger|reload)|shell_command|notify)/.test(svc), svc);
  assert.ok(!ADMIN_SERVICES.has("automation.trigger") && !ADMIN_SERVICES.has("automation.reload") && !ADMIN_SERVICES.has("switch.turn_on"));
});

test("callAdmin refuses services outside its list", () => {
  const ha = new HomeAssistant({ url: "http://x", token: "t", log: console });
  for (const [d, s] of [["automation", "trigger"], ["automation", "reload"], ["switch", "turn_on"], ["homeassistant", "restart"], ["script", "print_home_report"], ["shell_command", "x"]]) {
    assert.throws(() => ha.callAdmin(d, s, {}), (e) => e.status === 403, `${d}.${s}`);
  }
});
