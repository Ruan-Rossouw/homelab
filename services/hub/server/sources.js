// Where the numbers come from: Home Assistant (long-term statistics, short raw
// history, logbook) and Prometheus. Everything is cached and coalesced here, so
// ten screens asking the same question make one upstream request.
// `ha` is a HomeAssistant (or the fixtures' stand-in): states, request(msg),
// rest(path).
import { Cache, limiter } from "./cache.js";
import { DAY, HOUR, MIN, num } from "./time.js";

const HOUR_LOOKBACK = 400 * DAY;
const DAY_LOOKBACK = 800 * DAY;

export class Sources {
  constructor({ ha, prometheusUrl, fetchImpl = fetch, now = Date.now }) {
    Object.assign(this, { ha, prom: prometheusUrl.replace(/\/$/, ""), f: fetchImpl, now });
    this.cache = new Cache({ max: 64, now });
    this.promGate = limiter(3);
    this.haGate = limiter(2);
  }

  get states() { return this.ha.states; }
  state(id) { return id ? this.ha.states[id] : undefined; }
  value(id) { const s = this.state(id); return s ? num(s.state) : null; }
  attr(id, name) { return this.state(id)?.attributes?.[name]; }

  // The cache key of a window. One that ends now (`end` is now, rounded the way
  // the caller rounds) is named by its length, not its timestamps, so the moving
  // windows every screen asks for replace their last answer instead of piling up
  // next to it. Any other window keeps its timestamps.
  window(a, b, end) { return b === end ? `now-${b - a}` : `${a}-${b}`; }

  // Statistics rows per id: [{ t, mean, min, max, change, state }].
  // from/to are rounded to `grain` so repeat requests hit the cache.
  stats(ids, period, from, to, types) {
    const grain = period === "5minute" ? 5 * MIN : HOUR;
    const a = Math.floor(from / grain) * grain; const b = Math.ceil(to / grain) * grain;
    const key = `s|${period}|${this.window(a, b, Math.ceil(this.now() / grain) * grain)}|${types}|${ids}`;
    const ttl = period === "5minute" ? MIN : 5 * MIN;
    return this.cache.get(key, ttl, () => this.haGate(async () => {
      const res = await this.ha.request({
        type: "recorder/statistics_during_period", start_time: new Date(a).toISOString(), end_time: new Date(b).toISOString(),
        statistic_ids: ids, period, types,
      }, 30000);
      const out = {};
      for (const id of ids) {
        out[id] = (res?.[id] || []).map((r) => ({ t: toMs(r.start), mean: r.mean ?? null, min: r.min ?? null, max: r.max ?? null, change: r.change ?? null, state: r.state ?? null }))
          .filter((r) => r.t >= a && r.t < b);
      }
      return out;
    }));
  }

  // Everything HA holds, one row per day or per hour.
  daily(ids) { const n = this.now(); return this.stats(ids, "day", n - DAY_LOOKBACK, n, ["mean", "min", "max", "change"]); }
  hourlyAll(id) { const n = this.now(); return this.stats([id], "hour", n - HOUR_LOOKBACK, n, ["mean", "min", "max"]).then((r) => r[id]); }

  // Raw state changes (HA keeps about 10 days). [{ t, state, attributes }]
  history(id, days = 11, { attributes = false } = {}) {
    const to = Math.ceil(this.now() / MIN) * MIN; const from = to - days * DAY;
    return this.cache.get(`h|${id}|${days}|${attributes}`, MIN, () => this.haGate(async () => {
      const q = `filter_entity_id=${encodeURIComponent(id)}&end_time=${encodeURIComponent(new Date(to).toISOString())}&minimal_response${attributes ? "" : "&no_attributes"}`;
      const j = await this.ha.rest(`/api/history/period/${encodeURIComponent(new Date(from).toISOString())}?${q}`);
      const rows = Array.isArray(j) && Array.isArray(j[0]) ? j[0] : [];
      return rows.map((s) => ({ t: Date.parse(s.last_changed || s.last_updated), state: s.state, attributes: s.attributes }))
        .filter((s) => Number.isFinite(s.t)).sort((x, y) => x.t - y.t);
    }));
  }

  logbook(ids, days = 10) {
    const to = Math.ceil(this.now() / MIN) * MIN;
    return this.cache.get(`l|${days}|${ids}`, MIN, () => this.haGate(async () => {
      const r = await this.ha.request({ type: "logbook/get_events", start_time: new Date(to - days * DAY).toISOString(), end_time: new Date(to).toISOString(), entity_ids: ids }, 30000);
      return (Array.isArray(r) ? r : []).map((e) => ({ ...e, t: toMs(e.when) })).filter((e) => Number.isFinite(e.t));
    }));
  }

  _promGet(path, ttl, key) {
    return this.cache.get(key, ttl, () => this.promGate(async () => {
      const r = await this.f(`${this.prom}${path}`, { signal: AbortSignal.timeout(15000) });
      const j = await r.json();
      if (j.status !== "success") throw Object.assign(new Error("Prometheus query failed"), { status: 502 });
      return j.data.result;
    }));
  }

  promNow(query) {
    return this._promGet(`/api/v1/query?query=${encodeURIComponent(query)}&time=${Math.floor(this.now() / 1000)}`, 20000, `q|${query}`);
  }

  // [{ metric, values: [[ms, number]] }]
  promRange(query, from, to, stepS) {
    const a = Math.floor(from / 1000 / stepS) * stepS; const b = Math.floor(to / 1000 / stepS) * stepS;
    const key = `r|${this.window(a * 1000, b * 1000, Math.floor(this.now() / 1000 / stepS) * stepS * 1000)}|${stepS}|${query}`;
    return this._promGet(`/api/v1/query_range?query=${encodeURIComponent(query)}&start=${a}&end=${b}&step=${stepS}`, Math.min(5 * MIN, Math.max(30000, stepS * 100)), key)
      .then((res) => res.map((s) => ({ metric: s.metric, values: s.values.map(([t, v]) => [t * 1000, Number(v)]).filter((p) => Number.isFinite(p[1])) })));
  }
}

// whole milliseconds: times go back to the server as a page cursor
const toMs = (v) => Math.floor(typeof v === "number" ? (v < 1e11 ? v * 1000 : v) : Date.parse(v));
