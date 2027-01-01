// One history endpoint for every chart: GET /api/series/{id}?range=&offset=.
// House metrics come from Home Assistant's long-term statistics (kept for
// good), machine, container and disk metrics from Prometheus (90 days). The
// answer always says how far the data really goes and where the holes are.
import { MIN, HOUR, DAY, dayStart, monthStart, hourStart, round, sum, num } from "./time.js";
import { Energy, pct } from "./energy.js";
import { bad } from "./validate.js";

export const HOUSE_RANGES = ["24h", "7d", "30d", "12m"];
export const PROM_RANGES = ["24h", "7d", "30d", "90d"];
export const PROM_DAYS = 90;
export const CONTAINER_NAME = /^[\w.-]{1,100}$/;

// kind "bar": a total per bucket. kind "line": a level with its min and max.
export const HOUSE_SERIES = {
  total: { label: "Electricity cost", unit: "R", kind: "bar", group: "money", day: "cost", hourly: ["costToday", "geyserCost"] },
  cost: { label: "House feed cost", unit: "R", kind: "bar", group: "money", day: "houseCost", hourly: ["costToday"] },
  gcost: { label: "Geyser cost", unit: "R", kind: "bar", group: "money", day: "geyserCost", hourly: ["geyserCost"] },
  kwh: { label: "Grid energy", unit: "kWh", kind: "bar", group: "use", day: "kwh", hourly: ["importToday", "geyserKwh"] },
  import: { label: "House feed energy", unit: "kWh", kind: "bar", group: "use", day: "house", hourly: ["importToday"] },
  gkwh: { label: "Geyser energy", unit: "kWh", kind: "bar", group: "use", day: "geyser", hourly: ["geyserKwh"] },
  charge: { label: "Battery charged", unit: "kWh", kind: "bar", group: "battery", stat: "chargeToday" },
  discharge: { label: "Battery discharged", unit: "kWh", kind: "bar", group: "battery", stat: "dischargeToday" },
  soc: { label: "Battery", unit: "%", kind: "line", group: "battery", stat: "soc", reference: { value: 20, label: "low" } },
  temp: { label: "Battery temperature", unit: "°C", kind: "line", group: "battery", stat: "battTemp", reference: { value: 40, label: "hot" } },
  battw: { label: "Battery power", unit: "W", kind: "line", group: "battery", stat: "battPower", note: "Above zero is discharging, below is charging." },
  load: { label: "House load", unit: "W", kind: "line", group: "use", load: true, note: "Worked out from grid, battery and solar, so there is no true minimum or maximum." },
  gridw: { label: "Grid power (house feed)", unit: "W", kind: "line", group: "grid", stat: "gridFrom" },
  volts: { label: "Grid voltage", unit: "V", kind: "line", group: "grid", stat: "volts" },
  geyser: { label: "Geyser power", unit: "W", kind: "line", group: "use", stat: "geyser" },
  invtemp: { label: "Inverter radiator temperature", unit: "°C", kind: "line", group: "equipment", stat: "radiator" },
};

const instance = (ip) => `${ip.replace(/\./g, "\\\\.")}(:.*)?`;
const esc = (v) => String(v).replace(/[\\"]/g, "\\$&");
const NET = 'device!~"lo|veth.*|docker.*|br-.*|tailscale.*"';
export const MACHINE_SERIES = {
  cpu: { label: "CPU", unit: "%", q: (i) => `100 - avg(rate(node_cpu_seconds_total{mode="idle",instance=~"${i}"}[5m])) * 100` },
  memory: { label: "Memory", unit: "%", q: (i) => `max((1 - node_memory_MemAvailable_bytes{instance=~"${i}"} / node_memory_MemTotal_bytes{instance=~"${i}"}) * 100)` },
  disk: { label: "System disk", unit: "%", q: (i) => `max((1 - node_filesystem_avail_bytes{instance=~"${i}",mountpoint="/"} / node_filesystem_size_bytes{instance=~"${i}",mountpoint="/"}) * 100)` },
  load: { label: "Load", unit: "", q: (i) => `max(node_load1{instance=~"${i}"})` },
  temp: { label: "CPU temperature", unit: "°C", q: (i) => `max(node_hwmon_temp_celsius{instance=~"${i}",chip=~".*coretemp.*"})` },
  netin: { label: "Network in", unit: "Mbit/s", q: (i) => `sum(rate(node_network_receive_bytes_total{instance=~"${i}",${NET}}[5m])) * 8 / 1000000` },
  netout: { label: "Network out", unit: "Mbit/s", q: (i) => `sum(rate(node_network_transmit_bytes_total{instance=~"${i}",${NET}}[5m])) * 8 / 1000000` },
};
export const CONTAINER_SERIES = {
  cpu: { label: "CPU", unit: "%", q: (i, n) => `sum(rate(container_cpu_usage_seconds_total{name="${esc(n)}",instance=~"${i}"}[5m])) * 100` },
  memory: { label: "Memory", unit: "MB", q: (i, n) => `sum(container_memory_working_set_bytes{name="${esc(n)}",instance=~"${i}"}) / 1000000` },
};

// [days, point spacing in seconds, sample spacing for min and max] per
// Prometheus range: about 360 points however long the range.
const PROM = { "24h": [1, 300, "1m"], "7d": [7, 1800, "1m"], "30d": [30, 7200, "5m"], "90d": [90, 21600, "5m"] };

export class Series {
  constructor({ src, energy, e, machines, disks, now }) { Object.assign(this, { src, energy, e, machines, disks, now }); }

  list() {
    return {
      series: Object.entries(HOUSE_SERIES).map(([id, d]) => ({ id, label: d.label, unit: d.unit, kind: d.kind, group: d.group, ranges: HOUSE_RANGES })),
      machine: Object.keys(MACHINE_SERIES), container: Object.keys(CONTAINER_SERIES), disk: ["used", "temp"],
    };
  }

  async get(id, { range, offset = "0" } = {}) {
    if (!/^\d{1,3}$/.test(String(offset))) throw bad("offset must be a number of periods back");
    const k = Number(offset);
    if (Object.hasOwn(HOUSE_SERIES, id)) return this._house(id, HOUSE_SERIES[id], range || (HOUSE_SERIES[id].kind === "bar" ? "7d" : "24h"), k);
    const parts = String(id).split(":");
    const r = range || "24h";
    if (!PROM_RANGES.includes(r)) throw bad("range must be 24h, 7d, 30d or 90d");
    const span = PROM[r][0] * DAY;
    if (k * span >= PROM_DAYS * DAY) throw bad(`offset goes beyond the ${PROM_DAYS} days that are kept`);
    const ip = (host) => { const v = this.machines[host]; if (!v) throw bad("unknown machine"); return v; };
    if (parts[0] === "machine" && parts.length === 3) {
      const d = Object.hasOwn(MACHINE_SERIES, parts[2]) && MACHINE_SERIES[parts[2]];
      if (!d) throw bad("unknown metric");
      return this._prom(id, d, d.q(instance(ip(parts[1]))), r, k, span);
    }
    if (parts[0] === "container" && parts.length === 4) {
      const d = Object.hasOwn(CONTAINER_SERIES, parts[3]) && CONTAINER_SERIES[parts[3]];
      if (!d) throw bad("unknown metric");
      if (!CONTAINER_NAME.test(parts[2])) throw bad("bad container name");
      return this._prom(id, d, d.q(instance(ip(parts[1])), parts[2]), r, k, span);
    }
    if (parts[0] === "disk" && parts.length === 3 && (parts[2] === "used" || parts[2] === "temp")) {
      const q = await this.disks(parts[1], parts[2]);
      if (!q) throw bad("unknown disk", 404);
      return this._prom(id, q, q.query, r, k, span);
    }
    throw bad("unknown series", 404);
  }

  // ---- Prometheus ------------------------------------------------------------
  async _prom(id, d, query, range, offset, span) {
    const n = this.now();
    const [, res, sample] = PROM[range]; const bucket = res * 1000;
    const to = n - offset * span; const from = to - span;
    // True extremes: min and max are taken over one-minute samples, not over
    // the averages.
    const q = (fn) => `${fn}_over_time((${query})[${res}s:${sample}])`;
    const [avg, min, max] = await Promise.all(["avg", "min", "max"].map((fn) => this.src.promRange(q(fn), from, to, res)));
    const at = (series) => new Map((series[0]?.values || []));
    const [a, lo, hi] = [avg, min, max].map(at);
    const points = [];
    for (let t = Math.ceil(from / bucket) * bucket; t <= to; t += bucket) {
      points.push(a.has(t) ? [t, round(a.get(t)), round(lo.get(t)), round(hi.get(t))] : [t, null, null, null]);
    }
    const first = points.findIndex((p) => p[1] !== null);
    const coverageFrom = first < 0 ? null : points[first][0];
    const gaps = [];
    for (let i = Math.max(0, first); first >= 0 && i < points.length - 1; i++) {
      if (points[i][1] !== null) continue;
      const last = gaps.at(-1);
      if (last && last.to === points[i][0]) last.to = points[i][0] + bucket; else gaps.push({ from: points[i][0], to: points[i][0] + bucket });
    }
    const have = points.filter((p) => p[1] !== null).length;
    // The period before, point for point, while it is still inside retention.
    let previous = null; let comparison = null;
    if ((offset + 1) * span < PROM_DAYS * DAY) {
      const b = at(await this.src.promRange(q("avg"), from - span, to - span, res));
      const before = points.map((p) => { const v = b.get(p[0] - span); return v === undefined ? null : round(v); });
      if (before.some((v) => v !== null)) {
        previous = { from: from - span, to: to - span, points: before, summary: summarise(before.map((v, i) => [points[i][0] - span, v]), "line") };
        const pairs = points.map((p, i) => [p[1], before[i]]).filter(([x, y]) => x !== null && y !== null);
        const mean = (i) => round(sum(pairs.map((p) => p[i])) / pairs.length);
        comparison = pairs.length >= 0.7 * have && pairs.length
          ? { current: mean(0), previous: mean(1), deltaPct: pct(mean(0), mean(1)), buckets: pairs.length, basis: "average of the readings present in both periods" }
          : { current: null, previous: null, deltaPct: null, buckets: pairs.length, basis: "No earlier data" };
      }
    }
    return {
      id, label: d.label, unit: d.unit, kind: "line", range, offset, ranges: PROM_RANGES, bucketMs: bucket,
      from, to, points, partial: [], gaps,
      coverage: { from: coverageFrom, pct: Math.round((100 * have) / points.length), retentionDays: PROM_DAYS, source: "Prometheus" },
      summary: summarise(points, "line"),
      previous, comparison, reference: null,
      note: `Machine history is kept for up to ${PROM_DAYS} days.`,
    };
  }

  // ---- house -------------------------------------------------------------------
  // Bucket start times for a window; the window ends with the current bucket.
  buckets(range, offset, kind) {
    const n = this.now();
    if (range === "12m") {
      const last = monthStart(n, -12 * offset);
      if (kind === "bar") return { bucket: "month", starts: Array.from({ length: 12 }, (_, i) => monthStart(last, i - 11)), end: monthStart(last, 1) };
      const end = dayStart(n, 1 - 365 * offset);
      return { bucket: "day", starts: Array.from({ length: 365 }, (_, i) => dayStart(end, i - 365)), end };
    }
    const days = range === "24h" ? 1 : range === "7d" ? 7 : 30;
    if (kind === "bar" && range !== "24h") {
      const end = dayStart(n, 1 - days * offset);
      return { bucket: "day", starts: Array.from({ length: days }, (_, i) => dayStart(end, i - days)), end };
    }
    const fine = kind === "line" && range === "24h" && offset <= 8; // 5-minute statistics are kept ~10 days
    const step = kind === "bar" ? HOUR : range === "24h" ? (fine ? 5 * MIN : HOUR) : range === "7d" ? HOUR : 3 * HOUR;
    const end = Math.ceil(n / step) * step - offset * days * DAY;
    const count = Math.round((days * DAY) / step);
    return { bucket: step === 5 * MIN ? "5m" : step === HOUR ? "1h" : "3h", starts: Array.from({ length: count }, (_, i) => end - (count - i) * step), end };
  }

  async _house(id, d, range, offset) {
    if (!HOUSE_RANGES.includes(range)) throw bad("range must be 24h, 7d, 30d or 12m");
    if (offset > (range === "12m" ? 3 : range === "30d" ? 24 : range === "7d" ? 104 : 400)) throw bad("offset is too far back");
    const n = this.now();
    const cov = await this.energy.coverage();
    const here = await this._window(d, this.buckets(range, offset, d.kind), cov);
    const before = await this._window(d, this.buckets(range, offset + 1, d.kind), cov);
    const gaps = cov.gaps.filter((g) => g.to > here.from && g.from < here.to);
    // Compare like with like: only bucket pairs that are complete on both sides.
    const pairs = here.points.map((p, i) => [p, before.points[i], here.partial.has(p[0]) || before.partial.has(before.points[i]?.[0])])
      .filter(([p, q, part]) => !part && p[1] !== null && q && q[1] !== null);
    const enough = pairs.length >= 0.7 * here.points.filter((p) => p[0] < n).length && pairs.length > 0;
    const agg = (list) => (d.kind === "bar" ? round(sum(list)) : list.length ? round(sum(list) / list.length) : null);
    const cur = agg(pairs.map(([p]) => p[1])); const prev = agg(pairs.map(([, q]) => q[1]));
    const have = here.points.filter((p) => p[1] !== null).length;
    return {
      id, label: d.label, unit: d.unit, kind: d.kind, range, offset, ranges: HOUSE_RANGES, bucket: here.bucket,
      from: here.from, to: here.to, points: here.points, partial: [...here.partial], gaps,
      coverage: { from: here.since, pct: Math.round(100 * Energy.covered(cov, here.from, here.to, n)), buckets: have, source: "Home Assistant statistics" },
      summary: summarise(here.points, d.kind),
      previous: before.points.some((p) => p[1] !== null) ? { from: before.from, to: before.to, points: before.points.map((p) => p[1]), summary: summarise(before.points, d.kind) } : null,
      comparison: enough
        ? { current: cur, previous: prev, deltaPct: pct(cur, prev), buckets: pairs.length, basis: d.kind === "bar" ? "total of the buckets that are complete in both periods" : "average of the buckets that are complete in both periods" }
        : { current: null, previous: null, deltaPct: null, buckets: pairs.length, basis: "No earlier data" },
      reference: d.reference || null,
      note: d.note || null,
    };
  }

  async _window(d, w, cov) {
    const n = this.now(); const e = this.e;
    const { starts, end, bucket } = w;
    const from = starts[0];
    const nextOf = (i) => (i + 1 < starts.length ? starts[i + 1] : end);
    const partial = new Set();
    const values = new Array(starts.length).fill(null);
    let since = cov.since;
    // index of the bucket a time belongs to
    const find = (t) => { let lo = 0; let hi = starts.length - 1; if (t < from || t >= end) return -1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= t) lo = m; else hi = m - 1; } return lo; };
    const collect = (rows) => { const out = starts.map(() => []); for (const r of rows) { const i = find(r.t); if (i >= 0) out[i].push(r); } return out; };

    if (d.day && (bucket === "day" || bucket === "month")) {
      const first = bucket === "month" ? from : starts[0];
      // from the first day with any data, so `since` is not just this window's start
      const oldest = Math.min(first, cov.since ?? first);
      const days = await this.energy.days(Math.max(1, Math.round((dayStart(n) - oldest) / DAY) + 1));
      since = days.find((x) => x[d.day] !== null)?.t ?? null;
      collect(days).forEach((list, i) => { const v = list.map((x) => x[d.day]).filter((x) => x !== null); if (v.length) values[i] = round(sum(v)); });
    } else if (d.kind === "bar") {
      // hourly totals, or daily and monthly totals of one statistic
      const ids = (d.stat ? [d.stat] : d.hourly).map((k) => e[k]);
      const st = bucket === "1h" ? await this.src.stats(ids, "hour", from, end, ["change"]) : await this.src.daily(ids);
      since = Math.min(...ids.map((i) => st[i][0]?.t ?? Infinity));
      if (bucket === "1h") since = cov.since;
      for (const i of ids) collect(st[i]).forEach((list, k) => { for (const r of list) if (r.change !== null) values[k] = round((values[k] ?? 0) + Math.max(0, r.change)); });
    }

    let points;
    if (d.kind === "bar") {
      points = starts.map((t, i) => {
        const c = Energy.covered(cov, t, nextOf(i), n);
        const future = t >= n;
        if (future || c === 0) return [t, null];
        if (nextOf(i) > n || c < 0.9) partial.add(t);
        return [t, values[i]];
      });
    } else {
      const ids = d.load ? [e.gridFrom, e.gridTo, e.battPower, e.pv] : [e[d.stat]];
      const period = bucket === "5m" ? "5minute" : bucket === "day" ? "day" : "hour";
      const st = period === "day" ? await this.src.daily(ids) : await this.src.stats(ids, period, from, end, ["mean", "min", "max"]);
      if (d.stat) since = st[ids[0]][0] && period === "day" ? st[ids[0]][0].t : cov.since;
      const grouped = ids.map((i) => collect(st[i]));
      points = starts.map((t, i) => {
        const c = Energy.covered(cov, t, nextOf(i), n);
        const hole = t >= n || (c === 0 && t < hourStart(n) - HOUR);
        if (nextOf(i) > n || (!hole && c < 0.9 && t < hourStart(n) - HOUR)) partial.add(t);
        const means = grouped.map((g) => avgOf(g[i].map((r) => r.mean)));
        if (d.load) {
          const [f, to, bat, pv] = means;
          return [t, hole || f === null || to === null || bat === null ? null : Math.max(0, Math.round(f - to + bat + (pv ?? 0))), null, null];
        }
        const rows = grouped[0][i].filter((r) => r.mean !== null);
        if (hole || !rows.length) return [t, null, null, null];
        return [t, round(means[0]), round(Math.min(...rows.map((r) => r.min))), round(Math.max(...rows.map((r) => r.max)))];
      });
    }
    return { from, to: end, bucket, points, partial, since: Number.isFinite(since) ? since : null };
  }
}

const avgOf = (a) => { const v = a.filter((x) => x !== null && x !== undefined); return v.length ? sum(v) / v.length : null; };

// min and max are the true extremes (from each bucket's own min and max).
export function summarise(points, kind) {
  const have = points.filter((p) => p[1] !== null);
  const out = { total: null, avg: null, min: null, minAt: null, max: null, maxAt: null, latest: have.length ? have.at(-1)[1] : null };
  if (!have.length) return out;
  const total = sum(have.map((p) => p[1]));
  out.avg = round(total / have.length);
  if (kind === "bar") out.total = round(total);
  for (const p of have) {
    const lo = p[2] ?? (kind === "line" && p.length > 2 ? null : p[1]);
    const hi = p[3] ?? (kind === "line" && p.length > 2 ? null : p[1]);
    if (lo !== null && (out.min === null || lo < out.min)) { out.min = lo; out.minAt = p[0]; }
    if (hi !== null && (out.max === null || hi > out.max)) { out.max = hi; out.maxAt = p[0]; }
  }
  return out;
}
