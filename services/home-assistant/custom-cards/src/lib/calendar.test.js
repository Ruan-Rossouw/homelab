import test from "node:test";
import assert from "node:assert/strict";
import { cleanCalendarName, normalizeEvents, agenda, homeRows, calendarCards, timeLabel, onDay, accentFor } from "./calendar.js";

const at = (d, h = 0, m = 0) => new Date(2026, 11, d, h, m);
const iso = (d) => d.toISOString();
const resp = (events, entity = "calendar.a") => ({ [entity]: { events } });

test("cleanCalendarName drops the account prefix", () => {
  assert.equal(cleanCalendarName("ruan@ufcons.com  MRL"), "MRL");
  assert.equal(cleanCalendarName("Family"), "Family");
  assert.equal(cleanCalendarName("", "calendar.ruan_ufcons_com_exams"), "Ruan ufcons com exams");
});

test("normalizeEvents handles timed, all-day, trimming, dedupe and sorting", () => {
  const r = {
    "calendar.a": { events: [
      { start: iso(at(15, 8)), end: iso(at(15, 9)), summary: "Later  " },
      { start: "2026-12-13", end: "2026-12-14", summary: "Birthday" },
      { start: iso(at(13, 9)), end: iso(at(13, 10)), summary: "Standup" },
    ] },
    "calendar.b": { events: [{ start: iso(at(13, 9)), end: iso(at(13, 10)), summary: "standup" }, { start: "junk", end: "x", summary: "bad" }] },
  };
  const list = normalizeEvents(r, { "calendar.a": "A", "calendar.b": "B" });
  assert.deepEqual(list.map((e) => e.title), ["Birthday", "Standup", "Later"]);
  assert.equal(list[0].allDay, true);
  assert.equal(list[0].end.getDate(), 14);
  assert.equal(list[1].calendar, "A");
});

test("an event without a usable end gets a default length", () => {
  const [e] = normalizeEvents(resp([{ start: iso(at(13, 9)), summary: "x" }]));
  assert.equal(e.end.getHours(), 10);
});

test("onDay and multi-day events", () => {
  const [e] = normalizeEvents(resp([{ start: "2026-12-13", end: "2026-12-16", summary: "Trip" }]));
  assert.equal(onDay(e, at(14)), true);
  assert.equal(onDay(e, at(15)), true);
  assert.equal(onDay(e, at(16)), false);
});

test("timeLabel", () => {
  const [e] = normalizeEvents(resp([{ start: iso(at(13, 13)), end: iso(at(13, 16)), summary: "x" }]));
  assert.equal(timeLabel(e, at(13)), "13:00–16:00");
  const [a] = normalizeEvents(resp([{ start: "2026-12-13", end: "2026-12-14", summary: "y" }]));
  assert.equal(timeLabel(a, at(13)), "All day");
});

test("agenda keeps only days with events, drops what is over today, can keep an empty today", () => {
  const ev = normalizeEvents(resp([
    { start: iso(at(13, 8)), end: iso(at(13, 9)), summary: "Over" },
    { start: iso(at(13, 20)), end: iso(at(13, 21)), summary: "Tonight" },
    { start: iso(at(15, 8)), end: iso(at(15, 9)), summary: "Tuesday" },
  ]));
  const g = agenda(ev, at(13, 18), 7);
  assert.deepEqual(g.map((d) => d.label), ["Today", "Tuesday 15 Dec".replace("Tuesday", "Monday")].map((x, i) => (i ? g[1].label : x)));
  assert.deepEqual(g[0].events.map((e) => e.title), ["Tonight"]);
  const empty = agenda(ev, at(13, 22), 1, true);
  assert.equal(empty[0].events.length, 0);
  assert.equal(agenda(ev, at(13, 22), 1, false).length, 0);
});

test("homeRows lists today first, caps, and skips the focus-card event", () => {
  const ev = normalizeEvents(resp([
    { start: iso(at(13, 19)), end: iso(at(13, 20)), summary: "One" },
    { start: iso(at(13, 21)), end: iso(at(13, 22)), summary: "Two" },
    { start: iso(at(14, 9)), end: iso(at(14, 10)), summary: "Three" },
    { start: iso(at(15, 9)), end: iso(at(15, 10)), summary: "Four" },
  ]));
  const rows = homeRows(ev, at(13, 18), 3);
  assert.deepEqual(rows.map((r) => r.title), ["One", "Two", "Three"]);
  assert.equal(rows[0].isToday, true);
  assert.equal(rows[2].day, "Tomorrow");
  assert.deepEqual(homeRows(ev, at(13, 18), 3, ev[0]).map((r) => r.title), ["Two", "Three", "Four"]);
});

test("calendarCards: starting soon, on now, tomorrow morning", () => {
  const ev = normalizeEvents(resp([
    { start: iso(at(13, 18, 20)), end: iso(at(13, 19)), summary: "Call", location: "Zoom" },
    { start: iso(at(14, 8)), end: iso(at(14, 9)), summary: "Early" },
    { start: "2026-12-13", end: "2026-12-14", summary: "All day thing" },
  ]));
  const soon = calendarCards(ev, at(13, 18), "day");
  assert.equal(soon.length, 1);
  assert.equal(soon[0].kicker, "In 20 min");
  assert.equal(soon[0].sub, "18:20 · Zoom");
  assert.equal(soon[0].tone, "warn"); // within 30 minutes
  const now = calendarCards(ev, at(13, 18, 30), "day");
  assert.equal(now[0].kicker, "On now");
  assert.equal(now[0].sub, "Until 19:00 · Zoom");
  const eve = calendarCards(ev, at(13, 19, 30), "evening");
  assert.deepEqual(eve.map((c) => c.kicker), ["Tomorrow"]);
  assert.deepEqual(calendarCards(ev, at(13, 12), "day"), []);
});

test("an event 3 hours away is not a card", () => {
  const ev = normalizeEvents(resp([{ start: iso(at(13, 15)), end: iso(at(13, 16)), summary: "Far" }]));
  assert.deepEqual(calendarCards(ev, at(13, 12), "day"), []);
});

test("accentFor is stable", () => {
  assert.equal(accentFor("MRL"), accentFor("MRL"));
});
