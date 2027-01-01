import { test } from "node:test";
import assert from "node:assert/strict";
import { buildWeather, mapHourly, mapDaily, conditionLabel, Weather } from "../server/weather.js";
import { mapEvents, buildCalendar, Calendars } from "../server/calendar.js";
import { parseDays } from "../server/features.js";

const now = new Date(2026, 11, 24, 12, 30).getTime();
const iso = (y, mo, d, h = 0, mi = 0) => new Date(y, mo, d, h, mi).toISOString();

test("weather mapping from HA state and forecasts", () => {
  const state = { state: "rainy", attributes: { temperature: 21.44, apparent_temperature: 22, humidity: 78.2, wind_speed: 5, wind_speed_unit: "m/s", pressure: 1012.4 } };
  const hourly = [{ datetime: iso(2026, 11, 24, 12), temperature: 21.4, condition: "rainy", precipitation_probability: 40 }, { datetime: iso(2026, 11, 24, 13), temperature: 22, condition: "cloudy" }, { datetime: iso(2026, 11, 20, 1), temperature: 1 }, { datetime: "junk", temperature: 5 }];
  const daily = [{ datetime: iso(2026, 11, 24), temperature: 25, templow: 14, condition: "sunny", precipitation_probability: 10 }, { datetime: iso(2026, 11, 23), temperature: 30 }, { datetime: iso(2026, 11, 25), temperature: 24, templow: 15, condition: "rainy" }];
  const w = buildWeather(state, { hourly, daily }, now, 99);
  assert.equal(w.available, true); assert.equal(w.label, "Rainy"); assert.equal(w.tempC, 21.4); assert.equal(w.feelsC, 22);
  assert.equal(w.humidityPct, 78); assert.equal(w.windKph, 18); assert.equal(w.pressureHpa, 1012); assert.equal(w.updatedAt, 99);
  assert.equal(w.hourly.length, 2); assert.deepEqual(w.hourly[1], { t: new Date(2026, 11, 24, 13).getTime(), tempC: 22, condition: "cloudy", rainPct: null });
  assert.equal(w.daily.length, 2); assert.equal(w.daily[0].t, new Date(2026, 11, 24).getTime()); assert.deepEqual([w.daily[0].hiC, w.daily[0].loC, w.daily[0].rainPct], [25, 14, 10]);
});

test("weather: missing or unavailable entity, caps, labels", () => {
  assert.deepEqual(buildWeather(undefined, {}, now), { available: false });
  assert.deepEqual(buildWeather({ state: "unavailable", attributes: {} }, {}, now), { available: false });
  const w = buildWeather({ state: "sunny", attributes: {} }, {}, now);
  assert.deepEqual([w.tempC, w.feelsC, w.humidityPct, w.windKph, w.hourly, w.daily], [null, null, null, null, [], []]);
  const many = Array.from({ length: 60 }, (_, i) => ({ datetime: new Date(now + i * 3600000).toISOString(), temperature: 20 }));
  assert.equal(mapHourly(many, now).length, 24);
  assert.equal(mapDaily(Array.from({ length: 10 }, (_, i) => ({ datetime: iso(2026, 11, 24 + i), temperature: 20 })), now).length, 7);
  assert.equal(conditionLabel("partlycloudy"), "Partly cloudy");
  assert.equal(conditionLabel("lightning-rainy"), "Thunderstorm");
  assert.equal(conditionLabel("something-new"), "Something new");
});

test("Weather class: subscribes for both, caches ten minutes, survives one failing", async () => {
  let subs = 0;
  const ha = { states: { "weather.x": { state: "sunny", attributes: { temperature: 20 } } }, subscribeOnce: async (m) => { subs++; if (m.forecast_type === "daily") throw new Error("nope"); return { forecast: [{ datetime: new Date(now + 3600000).toISOString(), temperature: 19 }] }; } };
  const w = new Weather({ ha, entity: "weather.x" });
  const a = await w.get(now);
  assert.equal(a.hourly.length, 1); assert.deepEqual(a.daily, []); assert.equal(subs, 2);
  await w.get(now + 5 * 60000); assert.equal(subs, 2);
  await w.get(now + 11 * 60000); assert.equal(subs, 4);
  assert.deepEqual(await new Weather({ ha, entity: "weather.gone" }).get(now), { available: false });
  assert.deepEqual(await new Weather({ ha, entity: undefined }).get(now), { available: false });
});

test("calendar events: timed, all-day, nested and plain shapes, ids stable", () => {
  const ev = mapEvents("calendar.personal", [
    { summary: "Lunch", start: { dateTime: iso(2026, 11, 25, 13) }, end: { dateTime: iso(2026, 11, 25, 14) }, location: " Cafe " },
    { summary: "Holiday", start: { date: "2026-12-26" }, end: { date: "2026-12-27" } },
    { start: "2026-12-27T10:00:00+02:00" },
    { summary: "bad" }, null,
  ]);
  assert.equal(ev.length, 3);
  assert.deepEqual([ev[0].allDay, ev[0].location, ev[0].end - ev[0].start], [false, "Cafe", 3600000]);
  assert.deepEqual([ev[1].allDay, ev[1].start, ev[1].end], [true, new Date(2026, 11, 26).getTime(), new Date(2026, 11, 27).getTime()]);
  assert.equal(ev[2].title, "Busy"); assert.equal(ev[2].end - ev[2].start, 3600000);
  assert.equal(mapEvents("calendar.personal", [{ summary: "Lunch", start: { dateTime: iso(2026, 11, 25, 13) } }])[0].id, ev[0].id);
  assert.notEqual(mapEvents("calendar.other", [{ summary: "Lunch", start: { dateTime: iso(2026, 11, 25, 13) } }])[0].id, ev[0].id);
});

test("calendar merge: sorted, windowed, shared invite deduplicated, all-day first", () => {
  const from = new Date(2026, 11, 24).getTime(); const to = new Date(2026, 11, 31).getTime();
  const e = (t, h, extra = {}) => ({ summary: t, start: { dateTime: iso(2026, 11, 25, h) }, end: { dateTime: iso(2026, 11, 25, h + 1) }, ...extra });
  const out = buildCalendar({
    "calendar.a": [e("Late", 15), e("Shared", 9), { summary: "All day", start: { date: "2026-12-25" }, end: { date: "2026-12-26" } }, { summary: "Old", start: { date: "2026-12-01" }, end: { date: "2026-12-02" } }, { summary: "Future", start: { date: "2027-02-01" } }],
    "calendar.b": [e("shared", 9)],
  }, { "calendar.a": "A", "calendar.b": "B" }, from, to);
  assert.deepEqual(out.events.map((x) => x.title), ["All day", "Shared", "Late"]);
  assert.deepEqual(out.calendars, [{ id: "calendar.a", name: "A" }, { id: "calendar.b", name: "B" }]);
  assert.deepEqual([out.from, out.to], [from, to]);
});

test("Calendars class: REST request shape, name cleaning, one failing calendar, cache", async () => {
  const urls = [];
  const f = async (url, init) => {
    urls.push([String(url), init.headers.Authorization]);
    if (String(url).includes("calendar.broken")) return { ok: false, status: 500 };
    return { ok: true, json: async () => [{ summary: "X", start: { dateTime: iso(2026, 11, 24, 15) }, end: { dateTime: iso(2026, 11, 24, 16) } }] };
  };
  const ha = { states: { "calendar.mrl": { attributes: { friendly_name: "ruan@example.com  MRL" } }, "calendar.broken": { attributes: {} }, "sensor.luxpower_x": {}, "calendar.luxpower_x": { attributes: {} } } };
  const c = new Calendars({ ha, haUrl: "http://ha:8123/", token: "TOK", fetchImpl: f });
  const r = await c.get(3, now);
  assert.deepEqual(r.calendars.map((x) => x.name), ["Broken", "MRL"]);
  assert.equal(r.events.length, 1);
  assert.match(urls[0][0], /^http:\/\/ha:8123\/api\/calendars\/calendar\.\w+\?start=.*&end=/);
  assert.equal(urls[0][1], "Bearer TOK");
  assert.equal(r.to - r.from, 3 * 86400000);
  const before = urls.length; await c.get(3, now); assert.equal(urls.length, before);
});

test("days parameter", () => {
  assert.equal(parseDays(null), 7); assert.equal(parseDays("1"), 1); assert.equal(parseDays("31"), 31);
  for (const v of ["0", "63", "-1", "abc", "1.5", "007x", "100"]) assert.throws(() => parseDays(v), (e) => e.status === 400, v);
});
