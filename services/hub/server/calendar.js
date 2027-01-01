// Read-only calendar view: events from every calendar.* entity for the next
// few days, from Home Assistant's calendar REST endpoint, cached for a minute.
import { createHash } from "node:crypto";
import { cleanCalendarName } from "../../home-assistant/custom-cards/src/lib/calendar.js";
import { isInverterEntity } from "./policy.js";

const DAY = 86400000;
const startOfLocalDay = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };

// HA's REST events have { start: { dateTime } | { date }, end, summary, ... };
// the service form has plain strings. Accept both.
function when(v) {
  const s = v && typeof v === "object" ? (v.dateTime || v.date) : v;
  if (typeof s !== "string") return null;
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (day) return { ms: new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])).getTime(), allDay: true };
  const t = Date.parse(s);
  return Number.isFinite(t) ? { ms: t, allDay: false } : null;
}

const clip = (v, n) => String(v ?? "").trim().slice(0, n);

export function mapEvents(calendar, raw) {
  const out = [];
  for (const e of Array.isArray(raw) ? raw : []) {
    const s = when(e && e.start);
    if (!s) continue;
    let en = when(e.end);
    if (!en || en.ms <= s.ms) en = { ms: s.ms + (s.allDay ? DAY : 3600000) };
    const title = clip(e.summary, 200) || "Busy";
    const id = createHash("sha1").update(`${calendar}|${e.uid || ""}|${s.ms}|${title}`).digest("hex").slice(0, 16);
    out.push({ id, calendar, title, start: s.ms, end: en.ms, allDay: s.allDay, location: clip(e.location, 200) || null, description: clip(e.description, 1000) || null });
  }
  return out;
}

export function buildCalendar(perCalendar, names, from, to) {
  const events = [];
  const seen = new Set();
  for (const [cal, raw] of Object.entries(perCalendar)) {
    for (const ev of mapEvents(cal, raw)) {
      if (ev.end <= from || ev.start >= to) continue;
      const key = `${ev.start}|${ev.end}|${ev.title.toLowerCase()}`; // a shared invite shows once
      if (seen.has(key)) continue;
      seen.add(key);
      events.push(ev);
    }
  }
  events.sort((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay) || a.title.localeCompare(b.title));
  return { calendars: Object.entries(names).map(([id, name]) => ({ id, name })), events, from, to };
}

export class Calendars {
  constructor({ ha, haUrl, token, fetchImpl = fetch, ttlMs = 60000 }) {
    Object.assign(this, { ha, url: haUrl.replace(/\/$/, ""), token, f: fetchImpl, ttlMs, cache: new Map() });
  }

  ids() { return Object.keys(this.ha.states).filter((id) => id.startsWith("calendar.") && !isInverterEntity(id)).sort(); }

  async _events(id, from, to) {
    const q = `start=${encodeURIComponent(new Date(from).toISOString())}&end=${encodeURIComponent(new Date(to).toISOString())}`;
    const r = await this.f(`${this.url}/api/calendars/${encodeURIComponent(id)}?${q}`, { headers: { Authorization: `Bearer ${this.token}` }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(`calendar ${r.status}`);
    return r.json();
  }

  // `start` (local midnight) lets the month view ask for any month.
  async get(days = 7, now = Date.now(), start = null) {
    const from = start ?? startOfLocalDay(now);
    const to = new Date(from).setDate(new Date(from).getDate() + days);
    const key = `${days}|${from}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.v;
    const p = this._build(from, to);
    this.cache.set(key, { at: Date.now(), v: p });
    // nothing read at all is asked again, not kept
    p.then((v) => { if (v.failed?.length === this.ids().length) this.cache.delete(key); }, () => this.cache.delete(key));
    if (this.cache.size > 20) this.cache.delete(this.cache.keys().next().value);
    return p;
  }

  async _build(from, to) {
    const ids = this.ids();
    const names = Object.fromEntries(ids.map((id) => [id, cleanCalendarName(this.ha.states[id].attributes && this.ha.states[id].attributes.friendly_name, id)]));
    const failed = [];
    const results = await Promise.all(ids.map((id) => this._events(id, from, to).then((v) => [id, v]).catch(() => { failed.push(names[id]); return [id, []]; })));
    const out = buildCalendar(Object.fromEntries(results), names, from, to);
    return failed.length ? { ...out, failed } : out;
  }
}
