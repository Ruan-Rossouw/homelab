import test from "node:test";
import assert from "node:assert/strict";
import { rainOutlook, dayOutlook, homeFocus, recentArrivals, dayPart, fmtIn, isWetRow } from "./home-context.js";

const at = (h, m = 0, d = 13) => new Date(2026, 11, d, h, m);
const hour = (h, mm, cond = "cloudy", d = 13) => ({ datetime: at(h, 0, d).toISOString(), precipitation: mm, condition: cond, temperature: 25 });

test("wet rows use the rain amount, falling back to the condition", () => {
  assert.equal(isWetRow({ precipitation: 1, condition: "cloudy" }), true);
  assert.equal(isWetRow({ precipitation: 0, condition: "rainy" }), false);
  assert.equal(isWetRow({ condition: "rainy" }), true);
  assert.equal(isWetRow({ condition: "sunny" }), false);
});

test("rainOutlook: dry day is null", () => {
  const hourly = [8, 9, 10, 11, 12].map((h) => hour(h, 0));
  assert.equal(rainOutlook({ hourly, now: at(8, 20), currentState: "sunny" }), null);
});

test("rainOutlook: rain coming reports minutes and amount of the whole run", () => {
  const hourly = [hour(8, 0), hour(9, 0), hour(10, 1.2, "rainy"), hour(11, 2, "rainy"), hour(12, 0)];
  const r = rainOutlook({ hourly, now: at(9, 20), currentState: "cloudy" });
  assert.equal(r.state, "soon");
  assert.equal(r.inMin, 40);
  assert.equal(Math.round(r.mm * 10), 32);
});

test("rainOutlook: raining now says when it eases", () => {
  const hourly = [hour(9, 1, "rainy"), hour(10, 0.5, "rainy"), hour(11, 0), hour(12, 0)];
  const r = rainOutlook({ hourly, now: at(9, 30), currentState: "rainy" });
  assert.equal(r.state, "now");
  assert.equal(r.until.getHours(), 11);
});

test("rainOutlook: beyond the horizon is ignored", () => {
  const hourly = [hour(8, 0), hour(20, 5, "rainy")];
  assert.equal(rainOutlook({ hourly, now: at(8, 10), currentState: "sunny", horizonH: 8 }), null);
});

test("rainOutlook: no forecast but wet now", () => {
  assert.deepEqual(rainOutlook({ hourly: [], now: at(9), currentState: "pouring" }), { state: "now", until: null, mm: 0 });
});

test("dayOutlook picks the calendar day in local time", () => {
  const daily = [
    { datetime: at(12, 0, 13).toISOString(), temperature: 31.7, templow: 24.2, condition: "rainy", precipitation: 7.1, uv_index: 14 },
    { datetime: at(12, 0, 14).toISOString(), temperature: 20, templow: 10, condition: "sunny" },
  ];
  const t = dayOutlook(daily, at(9), 0);
  assert.equal(t.high, 32);
  assert.equal(t.low, 24);
  assert.equal(t.uv, 14);
  assert.equal(dayOutlook(daily, at(9), 1).high, 20);
  assert.equal(dayOutlook(daily, at(9), 2), null);
});

test("dayPart", () => {
  assert.equal(dayPart(at(7)), "morning");
  assert.equal(dayPart(at(13)), "day");
  assert.equal(dayPart(at(19)), "evening");
  assert.equal(dayPart(at(23)), "night");
  assert.equal(dayPart(at(3)), "night");
});

test("fmtIn", () => {
  assert.equal(fmtIn(0), "1 min");
  assert.equal(fmtIn(40), "40 min");
  assert.equal(fmtIn(90), "1 h 30 min");
  assert.equal(fmtIn(240), "4 h");
});

const base = { now: at(7, 30), part: "morning" };

test("homeFocus: a quiet midday shows nothing", () => {
  assert.deepEqual(homeFocus({ now: at(13), part: "day", today: { high: 28, low: 18 } }), []);
});

test("homeFocus: there is no Today card; the header already has the numbers", () => {
  const f = homeFocus({ ...base, today: { high: 31, low: 24, condition: "partlycloudy", mm: 2 } });
  assert.deepEqual(f, []);
});

test("homeFocus: rain soon says how long, rain later says when, with amount and end", () => {
  const soon = homeFocus({ ...base, rain: { state: "soon", at: at(9), inMin: 90, mm: 3 } });
  assert.match(soon[0].title, /Rain in 1 h 30 min/);
  const later = homeFocus({ ...base, rain: { state: "soon", at: at(15), endsAt: at(17), inMin: 450, mm: 1.6 } });
  assert.equal(later[0].title, "Rain around 15:00");
  assert.equal(later[0].sub, "about 1.6 mm · easing 17:00");
});

test("homeFocus: rain outranks the heat warning", () => {
  const f = homeFocus({ ...base, today: { high: 39, low: 26, uv: 14 }, rain: { state: "soon", at: at(14), inMin: 390, mm: 2.7 } });
  assert.deepEqual(f.map((c) => c.id), ["rain", "heat"]);
});

test("homeFocus: low battery while discharging is the top alert", () => {
  const f = homeFocus({ ...base, today: { high: 30, low: 20 }, power: { soc: 22, flowW: 400, gridOn: true } });
  assert.equal(f[0].id, "battery-low");
  assert.equal(f[0].tone, "alert");
});

test("homeFocus: low battery that is charging is not an alert", () => {
  const f = homeFocus({ now: at(13), part: "day", power: { soc: 22, flowW: -800, gridOn: true } });
  assert.equal(f.length, 0);
});

test("homeFocus: hot day warns with UV", () => {
  const f = homeFocus({ now: at(11), part: "day", today: { high: 39, low: 26, uv: 14.1 } });
  assert.equal(f[0].id, "heat");
  assert.equal(f[0].title, "Hot day");
  assert.equal(f[0].sub, "UV 14 (extreme) · stay hydrated");
  assert.doesNotMatch(JSON.stringify(f[0]), /39/);
});

test("homeFocus: evening previews tomorrow", () => {
  const f = homeFocus({ now: at(19), part: "evening", tomorrow: { high: 33, low: 22, condition: "rainy", mm: 7.1 } });
  assert.equal(f[0].id, "tomorrow");
  assert.match(f[0].sub, /7.1 mm/);
});

test("homeFocus: arrivals, geyser and todos; capped at the limit", () => {
  const f = homeFocus({
    ...base, today: { high: 36, low: 20 }, rain: { state: "now", until: at(9) },
    arrivals: [{ name: "Mieks", minutesAgo: 2 }], geyser: { heating: true, watts: 2200, left: "30 min left" },
    todos: { overdue: 1, today: 2 }, limit: 3,
  });
  assert.equal(f.length, 3);
  assert.deepEqual(f.map((c) => c.id), ["rain", "arrived:Mieks", "heat"]);
});

test("homeFocus: todo due today only is calm in the afternoon, quiet at night", () => {
  const day = homeFocus({ now: at(14), part: "day", todos: { today: 3 } });
  assert.equal(day[0].title, "3 things today");
  assert.equal(day[0].act, "list:todo");
});

test("recentArrivals only counts people who just got home", () => {
  const now = at(10).getTime();
  const p = (state, minsAgo, name) => ({ state, last_changed: new Date(now - minsAgo * 60000).toISOString(), attributes: { friendly_name: name } });
  const r = recentArrivals([p("home", 3, "Mieks Rossouw"), p("home", 120, "Ruan R"), p("not_home", 1, "X")], now);
  assert.deepEqual(r, [{ name: "Mieks", minutesAgo: 3 }]);
});

import { hourStrip } from "./home-context.js";
test("hourStrip starts at the current hour and steps", () => {
  const hourly = [8, 9, 10, 11, 12, 13, 14].map((h) => hour(h, h === 12 ? 2 : 0, h === 12 ? "rainy" : "cloudy"));
  const s = hourStrip(hourly, at(8, 40), 3, 2);
  assert.deepEqual(s.map((x) => x.label), ["Now", "10:00", "12:00"]);
  assert.equal(s[2].wet, true);
  assert.equal(s[0].temp, 25);
});

test("homeFocus merges extra cards by score", () => {
  const f = homeFocus({ ...base, today: { high: 39, low: 26 }, extra: [{ id: "event", score: 93, title: "Call" }] });
  assert.equal(f[0].id, "event");
  assert.equal(f[1].id, "heat");
});
