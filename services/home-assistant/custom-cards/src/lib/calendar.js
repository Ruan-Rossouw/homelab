// Pure helpers for the wall panel's calendar (Home Assistant `calendar`
// entities). No DOM, no hass; unit-tested in calendar.test.js.
//
// Events come from the `calendar.get_events` service:
//   { "calendar.x": { events: [{ start, end, summary, location?, description? }] } }
// `start`/`end` are ISO date-times for timed events and plain "YYYY-MM-DD"
// dates for all-day ones (the end date is exclusive).

const DAY = 86400000;
const two = (n) => String(n).padStart(2, "0");
export const clock = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

function parseWhen(v) {
  if (typeof v !== "string") return null;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (day) return { date: new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])), allDay: true };
  const t = Date.parse(v);
  return Number.isFinite(t) ? { date: new Date(t), allDay: false } : null;
}

// "ruan@ufcons.com  MRL" -> "MRL": Google calendars are named after the
// account, which is noise (and an email address) on a wall.
export function cleanCalendarName(friendly, entityId = "") {
  const n = String(friendly || "").replace(/^\S+@\S+\s+/, "").replace(/\s+/g, " ").trim();
  if (n) return n;
  const id = String(entityId).replace(/^calendar\./, "").replace(/_/g, " ").trim();
  return id ? id.charAt(0).toUpperCase() + id.slice(1) : "Calendar";
}

// The calendar.get_events response -> one sorted list. `names` maps an
// entity_id to its display name. Events that cannot be parsed are dropped,
// and the same event shown by two calendars (a shared invite) only once.
export function normalizeEvents(response, names = {}) {
  const out = [];
  const seen = new Set();
  for (const [entity, body] of Object.entries(response || {})) {
    for (const e of (body && body.events) || []) {
      const s = parseWhen(e.start);
      let en = parseWhen(e.end);
      if (!s) continue;
      if (!en || en.date <= s.date) en = { date: new Date(s.date.getTime() + (s.allDay ? DAY : 3600000)), allDay: s.allDay };
      const title = String(e.summary || "").trim() || "Busy";
      const key = `${s.date.getTime()}|${en.date.getTime()}|${title.toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        entity, calendar: names[entity] || cleanCalendarName("", entity), title,
        start: s.date, end: en.date, allDay: s.allDay,
        location: String(e.location || "").trim(),
      });
    }
  }
  return out.sort((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay) || a.title.localeCompare(b.title));
}

// Does the event touch the calendar day that starts at `dayStart`?
export function onDay(ev, dayStart) {
  const next = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1);
  return ev.start < next && ev.end > dayStart;
}

// Events that are still relevant: not over yet. (An all-day event stays all day.)
export function remaining(events, now) {
  return events.filter((e) => e.end > now);
}

// "13:00 – 16:00", "From 13:00" (started on an earlier day), "All day".
export function timeLabel(ev, dayStart) {
  if (ev.allDay) return "All day";
  const begins = ev.start >= dayStart;
  const next = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1);
  const ends = ev.end <= next;
  if (begins && ends) return `${clock(ev.start)}–${clock(ev.end)}`;
  if (begins) return `From ${clock(ev.start)}`;
  return ends ? `Until ${clock(ev.end)}` : "All day";
}

export function dayLabel(dayStart, now) {
  const diff = Math.round((dayStart - startOfDay(now)) / DAY);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  return dayStart.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
}

// The next `days` calendar days that have something on, each with its events
// (still relevant ones only today). Today is always kept when `keepToday`, so
// the page can say "Nothing today".
export function agenda(events, now, days = 7, keepToday = false) {
  const out = [];
  const today = startOfDay(now);
  for (let i = 0; i < days; i++) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    let list = events.filter((e) => onDay(e, d));
    if (i === 0) list = list.filter((e) => e.end > now);
    if (!list.length && !(i === 0 && keepToday)) continue;
    out.push({ day: d, label: dayLabel(d, now), events: list.map((e) => ({ ...e, when: timeLabel(e, d) })) });
  }
  return out;
}

// Flat rows for the home screen: today's remaining events first, then the next
// ones, up to `max`. `skip` is an event already shown as a focus card.
export function homeRows(events, now, max = 3, skip = null) {
  const rows = [];
  for (const g of agenda(events, now, 14)) {
    for (const e of g.events) {
      if (skip && e.start.getTime() === skip.start.getTime() && e.title === skip.title) continue;
      const isToday = g.label === "Today";
      rows.push({ ...e, day: g.label, isToday, when: e.allDay ? "All day" : clock(e.start) });
      if (rows.length >= max) return rows;
    }
  }
  return rows;
}

// Short day tag for a row that is not today: "Tomorrow" or "Tue".
export function shortDay(label, dayStart) {
  if (label === "Tomorrow") return "Tomorrow";
  return dayStart.toLocaleDateString("en-GB", { weekday: "short" });
}

// Focus cards for the home screen (same shape as home-context's cards).
//   - a timed event starting within 2 hours, or one that is on right now
//   - in the evening / at night: the first thing tomorrow morning
// Returns [] when nothing needs attention. `part` is dayPart().
export function calendarCards(events, now, part) {
  const out = [];
  const nowMs = now.getTime();
  const timed = events.filter((e) => !e.allDay && e.end > now);
  const next = timed.find((e) => e.start > now);
  const live = timed.find((e) => e.start <= now);
  if (live) {
    out.push({ id: `event-now:${live.title}`, kind: "calendar", tone: "info", icon: "calendar", kicker: "On now", score: 70, act: "calendar",
      title: live.title, sub: `Until ${clock(live.end)}${live.location ? " · " + live.location : ""}`, event: live });
  }
  let soonShown = false;
  if (next) {
    const inMin = Math.round((next.start.getTime() - nowMs) / 60000);
    if (inMin <= 120) {
      soonShown = true;
      const when = inMin <= 1 ? "Starting now" : inMin < 60 ? `In ${inMin} min` : `In ${Math.floor(inMin / 60)} h${inMin % 60 >= 10 ? ` ${inMin % 60} min` : ""}`;
      out.push({ id: `event-soon:${next.title}`, kind: "calendar", tone: inMin <= 30 ? "warn" : "info", icon: "calendar",
        kicker: when, score: inMin <= 15 ? 93 : inMin <= 60 ? 86 : 72, act: "calendar",
        title: next.title, sub: `${clock(next.start)}${next.location ? " · " + next.location : ""}`, event: next });
    }
  }
  if (part === "evening" || part === "night") {
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const t0 = tomorrow.getTime();
    const early = timed.find((e) => e.start.getTime() >= t0 && e.start.getTime() < t0 + 11 * 3600000);
    if (early && !(soonShown && next === early)) {
      out.push({ id: `event-tomorrow:${early.title}`, kind: "calendar", tone: "info", icon: "calendar", kicker: "Tomorrow", score: 68, act: "calendar",
        title: early.title, sub: `${clock(early.start)}${early.location ? " · " + early.location : ""}`, event: early });
    }
  }
  return out;
}

// A stable accent for a calendar name (for the dot beside its events).
const ACCENTS = ["#7fd6c2", "#ffc857", "#8ab4ff", "#ff9a80", "#c9a7ff", "#9be58d", "#ff8fc0"];
export function accentFor(name) {
  let h = 0;
  for (const ch of String(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return ACCENTS[h % ACCENTS.length];
}
