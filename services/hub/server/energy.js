// Everything about the house's power, worked out from Home Assistant: data
// coverage and gaps, the outage log, cost and tariff, battery, geyser, runtime,
// the shared-time day timeline and the highlights.
// Rules: a gap is a gap (null, never a line across it or a zero), and numbers
// that are estimates say so.
import { outageRuntimeMin } from "../../home-assistant/custom-cards/src/lib/panel-scene.js";
import { MIN, HOUR, DAY, dayStart, monthStart, hourStart, ymd, round, sum, num } from "./time.js";
import { buildGlance } from "./glance.js";
import { PRESENCE } from "./policy.js";

const CUT_VOLTS = 100;   // hourly minimum below this = the grid was off in that hour
const MIN_CUT = 2 * MIN; // shorter "off" states are restart artefacts
export const HEATING_W = 500;

export class Energy {
  constructor({ src, e, panel, now }) { Object.assign(this, { src, e, panel, now }); }

  // ---- coverage ------------------------------------------------------------
  // The grid voltage has a statistics row for every hour Home Assistant could
  // see the inverter, so the hours without one are the holes in all house data.
  async coverage() {
    const rows = await this.src.hourlyAll(this.e.volts);
    if (this._cov?.rows === rows && this._cov.hour === hourStart(this.now())) return this._cov;
    const have = new Set(rows.map((r) => r.t));
    const since = rows.length ? rows[0].t : null;
    const gaps = [];
    const end = hourStart(this.now()) - HOUR; // the last hour may not be compiled yet
    if (since !== null) {
      for (let t = since; t < end; t += HOUR) {
        if (have.has(t)) continue;
        const last = gaps[gaps.length - 1];
        if (last && last.to === t) last.to = t + HOUR; else gaps.push({ from: t, to: t + HOUR });
      }
    }
    return (this._cov = { rows, hour: hourStart(this.now()), since, gaps });
  }

  // Share (0..1) of the elapsed part of [from, to) that has data.
  static covered(cov, from, to, now) {
    const end = Math.min(to, now);
    if (end <= from || cov.since === null) return 0;
    let missing = Math.max(0, Math.min(end, cov.since) - from);
    for (const g of cov.gaps) missing += Math.max(0, Math.min(end, g.to) - Math.max(from, g.from, cov.since));
    return Math.max(0, 1 - missing / (end - from));
  }

  // ---- outages -------------------------------------------------------------
  async outages() {
    const n = this.now();
    const [rows, raw, socRows] = await Promise.all([
      this.src.hourlyAll(this.e.volts),
      this.src.history(this.e.grid).catch(() => []),
      this.src.hourlyAll(this.e.soc).catch(() => []),
    ]);
    const exact = []; let off = null;
    for (const s of raw) {
      if (s.state === "off") off ??= s.t;
      else if (s.state === "on" && off !== null) { if (s.t - off >= MIN_CUT) exact.push({ start: off, end: s.t }); off = null; }
    }
    const live = this.src.state(this.e.grid);
    if (live?.state === "off") {
      const since = off ?? Date.parse(live.last_changed);
      exact.push({ start: Number.isFinite(since) ? since : n, end: null });
    }
    const rawFrom = raw.length ? raw[0].t : Infinity;
    // Older than the raw history: hours whose lowest voltage was zero. The
    // length is estimated from the mean (a half-dead hour averages half).
    const hourly = [];
    for (const r of rows) {
      if (r.min === null || r.min >= CUT_VOLTS || r.t + HOUR > Math.min(rawFrom, n)) continue;
      const share = r.max === null || r.max < CUT_VOLTS ? 1 : Math.min(1, Math.max(0, 1 - r.mean / r.max));
      const minutes = share * 60;
      if (minutes < 2) continue;
      const last = hourly[hourly.length - 1];
      if (last && last.lastHour === r.t - HOUR) { last.minutes += minutes; last.lastHour = r.t; last.end = r.t + HOUR; }
      else hourly.push({ start: r.t, end: r.t + HOUR, lastHour: r.t, minutes });
    }
    const socAt = new Map(socRows.map((r) => [r.t, r]));
    const list = [
      ...hourly.map((o) => ({ start: o.start, end: o.end, minutes: Math.round(o.minutes), precision: "hour", ongoing: false })),
      ...exact.map((o) => ({ start: o.start, end: o.end, minutes: Math.round(((o.end ?? n) - o.start) / MIN), precision: "exact", ongoing: o.end === null })),
    ].sort((a, b) => b.start - a.start);
    return list.map((o) => {
      let before = null; let low = null;
      for (let t = hourStart(o.start); t < (o.end ?? n); t += HOUR) {
        const r = socAt.get(t);
        if (!r) continue;
        before ??= r.max;
        low = low === null ? r.min : Math.min(low, r.min);
      }
      const livePct = o.ongoing ? this.src.value(this.e.soc) : null;
      if (livePct !== null) { before ??= livePct; low = low === null ? livePct : Math.min(low, livePct); }
      return { id: `cut-${Math.floor(o.start / 1000)}`, ...o, batteryStartPct: before, batteryLowPct: low, batteryUsedPct: before !== null && low !== null ? round(before - low, 0) : null };
    });
  }

  async outageSummary() {
    const [list, cov] = await Promise.all([this.outages(), this.coverage()]);
    const n = this.now();
    const done = list.filter((o) => !o.ongoing);
    const byMonth = [];
    if (cov.since !== null) {
      for (let m = monthStart(cov.since); m <= n; m = monthStart(m, 1)) {
        const inside = list.filter((o) => o.start >= m && o.start < monthStart(m, 1));
        byMonth.push({ t: m, count: inside.length, minutes: sum(inside.map((o) => o.minutes)), coveredPct: Math.round(Energy.covered(cov, m, monthStart(m, 1), n) * 100) });
      }
    }
    // [weekday Monday first][six 4-hour slots] = number of cuts starting then
    const heatmap = Array.from({ length: 7 }, () => [0, 0, 0, 0, 0, 0]);
    for (const o of list) { const d = new Date(o.start); heatmap[(d.getDay() + 6) % 7][Math.floor(d.getHours() / 4)]++; }
    const total = sum(list.map((o) => o.minutes));
    const watched = cov.since === null ? 0 : (n - cov.since) * Energy.covered(cov, cov.since, n, n);
    const longest = list.reduce((a, o) => (!a || o.minutes > a.minutes ? o : a), null);
    return {
      dataSince: cov.since, gaps: cov.gaps,
      stats: {
        count: list.length, totalMinutes: total, longest,
        typicalMinutes: median(done.map((o) => o.minutes)),
        daysSinceLast: done.length ? Math.floor((n - done[0].end) / DAY) : null,
        uptimePct: watched > 0 ? round(100 - (total * MIN / watched) * 100, 2) : null,
      },
      ongoing: list.find((o) => o.ongoing) || null,
      last: done[0] || null,
      byMonth, heatmap, outages: list,
      note: "Times from the last 10 days are exact; older cuts are estimated from hourly voltage and are only accurate to the hour.",
    };
  }

  async outage(id) {
    const s = await this.outageSummary();
    // The id carries the start time; a cut that has aged from exact to hourly
    // starts at the top of its hour, so match on the hour.
    const t = Number(String(id).replace(/^cut-/, "")) * 1000;
    const o = s.outages.find((x) => x.id === id) || s.outages.find((x) => t >= hourStart(x.start) && t < (x.end ?? this.now()));
    if (!o) return null;
    const end = o.end ?? this.now();
    return {
      outage: o,
      typical: { minutes: s.stats.typicalMinutes, count: s.stats.count },
      geyser: { hadPower: false, note: "The geyser is on its own grid feed: it had no power during the cut and did not use the battery." },
      timeline: await this.timeline(hourStart(o.start) - 2 * HOUR, Math.min(hourStart(end) + 3 * HOUR, Math.max(this.now(), end))),
    };
  }

  // ---- shared-time timeline --------------------------------------------------
  // 5-minute statistics exist for about 10 days; older windows are hourly.
  async timeline(from, to) {
    const n = this.now();
    const end = Math.min(to, n);
    const fine = from >= n - 9 * DAY;
    const step = fine ? (end - from > 2 * DAY ? HOUR : 5 * MIN) : HOUR;
    const period = step === HOUR ? "hour" : "5minute";
    const e = this.e;
    const [st, cuts, cov] = await Promise.all([
      this.src.stats([e.soc, e.gridFrom, e.gridTo, e.battPower, e.pv, e.geyser, e.volts], period, from, end, ["mean", "min", "max"]),
      this.outages(), this.coverage(),
    ]);
    // Grid lane: data gaps first, then cuts on top, the rest is "on".
    const marks = [];
    for (const g of cov.gaps) marks.push([g.from, g.to, "nodata"]);
    if (cov.since === null) marks.push([from, end, "nodata"]);
    else if (from < cov.since) marks.push([from, cov.since, "nodata"]);
    for (const c of cuts) marks.push([c.start, c.precision === "hour" ? c.start + c.minutes * MIN : c.end ?? n, "cut"]);
    const edges = [...new Set([from, end, ...marks.flatMap(([a, b]) => [a, b]).filter((t) => t > from && t < end)])].sort((a, b) => a - b);
    const grid = [];
    for (let i = 0; i + 1 < edges.length; i++) {
      const mid = (edges[i] + edges[i + 1]) / 2;
      const inside = marks.filter(([a, b]) => mid >= a && mid < b).map((m) => m[2]);
      const state = inside.includes("cut") ? "cut" : inside.includes("nodata") ? "nodata" : "on";
      const last = grid[grid.length - 1];
      if (last && last.state === state) last.to = edges[i + 1]; else grid.push({ from: edges[i], to: edges[i + 1], state });
    }
    const by = (id) => new Map(st[id].map((r) => [r.t, r]));
    const [soc, gf, gt, bp, pv, gey] = [e.soc, e.gridFrom, e.gridTo, e.battPower, e.pv, e.geyser].map(by);
    const battery = []; const load = []; const geyser = []; const blocks = [];
    for (let t = Math.floor(from / step) * step; t < end; t += step) {
      const hole = Energy.covered(cov, t, t + step, n) === 0 && t < hourStart(n) - HOUR;
      const s = !hole && soc.get(t);
      battery.push(s ? [t, round(s.mean, 1), s.min, s.max] : [t, null, null, null]);
      const parts = [gf, gt, bp].map((m) => !hole && m.get(t));
      const w = parts.every((r) => r && r.mean !== null) ? Math.max(0, Math.round(parts[0].mean - parts[1].mean + parts[2].mean + (pv.get(t)?.mean ?? 0))) : null;
      load.push([t, w]);
      const g = !hole && gey.get(t);
      const gw = g && g.mean !== null ? Math.round(g.mean) : null;
      geyser.push([t, gw]);
      const heating = g && (period === "hour" ? g.max > HEATING_W : g.mean > HEATING_W);
      if (heating) {
        const last = blocks[blocks.length - 1];
        if (last && last.to === t) last.to = Math.min(t + step, end); else blocks.push({ from: t, to: Math.min(t + step, end) });
      }
    }
    return { from, to, now: n, stepMs: step, grid, battery, geyser: { power: geyser, heating: blocks, precision: period === "hour" ? "hour" : "5 minutes" }, load };
  }

  // ---- daily energy ----------------------------------------------------------
  // kWh and rand per local day for both grid feeds, newest last:
  // { t, coveredPct, partial, house, geyser, kwh, houseCost, geyserCost, cost }
  async days(count) {
    const n = this.now(); const e = this.e;
    const ids = [e.importToday, e.costToday, e.geyserKwh, e.geyserCost];
    const [daily, five, cov] = await Promise.all([
      this.src.daily(ids), this.src.stats(ids, "5minute", dayStart(n), n, ["change"]), this.coverage(),
    ]);
    const maps = ids.map((id) => new Map(daily[id].map((r) => [dayStart(r.t), r.change])));
    // Today so far: HA's day row lags by up to an hour.
    ids.forEach((id, i) => { if (five[id].length) maps[i].set(dayStart(n), sum(five[id].map((r) => r.change))); });
    const out = [];
    for (let k = count - 1; k >= 0; k--) {
      const t = dayStart(n, -k);
      const c = Energy.covered(cov, t, dayStart(t, 1), n);
      const [house, houseCost, geyser, geyserCost] = maps.map((m) => (c > 0 && m.has(t) && m.get(t) !== null ? round(Math.max(0, m.get(t))) : null));
      out.push({ t, coveredPct: Math.round(c * 100), partial: k === 0 || c < 0.9, house, geyser, kwh: add(house, geyser), houseCost, geyserCost, cost: add(houseCost, geyserCost) });
    }
    return out;
  }

  // Today so far against the same time of day on earlier days.
  async today() {
    const n = this.now(); const e = this.e;
    const ids = [e.importToday, e.costToday, e.geyserKwh, e.geyserCost];
    const [hours, days, cov] = await Promise.all([
      this.src.stats(ids, "hour", dayStart(n, -8), n, ["change"]), this.days(1), this.coverage(),
    ]);
    const elapsed = n - dayStart(n);
    const upTo = (id, back) => {
      const a = dayStart(n, -back); const b = a + elapsed;
      return sum(hours[id].filter((r) => r.t >= a && r.t < b).map((r) => Math.max(0, r.change) * Math.min(1, (b - r.t) / HOUR)));
    };
    const usable = (back) => { const a = dayStart(n, -back); return elapsed > 0 && Energy.covered(cov, a, a + elapsed, n) >= 0.9; };
    const at = (back) => ({ kwh: round(upTo(ids[0], back) + upTo(ids[2], back)), cost: round(upTo(ids[1], back) + upTo(ids[3], back)) });
    const good = [1, 2, 3, 4, 5, 6, 7].filter(usable);
    const today = days[0];
    const versus = (label, prev) => ({ label, ...prev, costDeltaPct: prev && today.cost !== null ? pct(today.cost, prev.cost) : null });
    return {
      ...today,
      compare: {
        lastWeek: usable(7) ? versus("the same day last week, to this time", at(7)) : null,
        average: good.length >= 4 ? versus(`the last ${good.length} days with data, to this time`, { kwh: round(sum(good.map((k) => at(k).kwh)) / good.length), cost: round(sum(good.map((k) => at(k).cost)) / good.length) }) : null,
      },
    };
  }

  // ---- tariff and the month ----------------------------------------------------
  tariff() {
    const s = this.src.state(this.e.tariff);
    const a = s?.attributes || {};
    if (!s || !Array.isArray(a.blocks)) return null;
    return {
      block: num(s.state), rate: num(a.rate), blocks: a.blocks.map((b) => ({ upto: b.upto ?? null, rate: b.rate })),
      monthlyKwh: num(a.monthly_kwh), usedInBlockKwh: num(a.used_in_block_kwh), leftInBlockKwh: num(a.left_in_block_kwh),
      progressPct: num(a.progress_pct), nextRate: num(a.next_rate), rateStep: num(a.rate_step),
    };
  }

  async cost() {
    const n = this.now();
    const span = Math.min(430, Math.round((dayStart(n) - monthStart(n, -12)) / DAY) + 1);
    const days = await this.days(span);
    const first = days.findIndex((d) => d.kwh !== null);
    const known = first < 0 ? [] : days.slice(first);
    const months = new Map();
    for (const d of known) {
      const key = monthStart(d.t);
      const m = months.get(key) || { t: key, kwh: 0, houseKwh: 0, geyserKwh: 0, house: 0, geyser: 0, total: 0, covered: 0, days: 0 };
      m.houseKwh += d.house ?? 0; m.geyserKwh += d.geyser ?? 0; m.kwh += d.kwh ?? 0;
      m.house += d.houseCost ?? 0; m.geyser += d.geyserCost ?? 0; m.total += d.cost ?? 0;
      m.covered += d.coveredPct; m.days += 1;
      months.set(key, m);
    }
    const byMonth = [...months.values()].map((m) => ({
      t: m.t, kwh: round(m.kwh, 1), houseKwh: round(m.houseKwh, 1), geyserKwh: round(m.geyserKwh, 1),
      house: round(m.house), geyser: round(m.geyser), total: round(m.total),
      coveredPct: Math.round(m.covered / Math.round((monthStart(m.t, 1) - m.t) / DAY)),
      partial: m.t === monthStart(n) || m.covered / m.days < 90,
    }));
    const start = monthStart(n);
    const inMonth = days.filter((d) => d.t >= start);
    const soFar = { kwh: round(sum(inMonth.map((d) => d.kwh)), 1), house: round(sum(inMonth.map((d) => d.houseCost))), geyser: round(sum(inMonth.map((d) => d.geyserCost))) };
    soFar.total = round(soFar.house + soFar.geyser);
    // Same number of days of last month, compared only if both are mostly there.
    const prevStart = monthStart(n, -1);
    // Completed days only: a few hours of today against a whole day reads as a big saving.
    const done = inMonth.filter((d) => d.t < dayStart(n));
    const prevDays = days.filter((d) => d.t >= prevStart && d.t < start).slice(0, done.length);
    const enough = (list) => list.length > 0 && sum(list.map((d) => d.coveredPct)) / list.length >= 70;
    const prevSame = enough(prevDays) && enough(done) ? round(sum(prevDays.map((d) => d.cost))) : null;
    const doneCost = round(sum(done.map((d) => d.cost)));
    const tariff = this.tariff();
    const recent = days.filter((d) => d.t < dayStart(n) && d.coveredPct >= 90 && d.kwh !== null).slice(-30);
    const perDay = recent.length >= 5 ? sum(recent.map((d) => d.kwh)) / recent.length : null;
    let projected = null; let nextBlock = null;
    if (tariff && perDay !== null) {
      const used = tariff.monthlyKwh ?? soFar.kwh;
      const remaining = (monthStart(n, 1) - n) / DAY;
      const kwh = used + perDay * remaining;
      projected = {
        kwh: round(kwh, 0), cost: round(soFar.total + priceKwh(tariff.blocks, kwh) - priceKwh(tariff.blocks, used), 0),
        basis: `estimate: ${round(perDay, 1)} kWh a day, the average of the last ${recent.length} full days with data, priced through the tariff blocks (energy charge only)`,
      };
      if (tariff.leftInBlockKwh !== null && tariff.nextRate !== null && perDay > 0) {
        const t = n + (tariff.leftInBlockKwh / perDay) * DAY;
        nextBlock = { t: t < monthStart(n, 1) ? dayStart(t) : null, rate: tariff.nextRate, estimate: true };
      }
    }
    const last = byMonth.find((m) => m.t === prevStart) || null;
    return {
      currency: "ZAR",
      month: { t: start, soFar, days: inMonth, projected, previousSameDays: prevSame, deltaPct: prevSame === null ? null : pct(doneCost, prevSame), lastMonth: last },
      byMonth, tariff, nextBlock,
    };
  }

  // ---- runtime -------------------------------------------------------------
  runtime() {
    const g = buildGlance(this.src.states, this.panel, this.now());
    const soc = g.batteryPct; const reserve = this.panel.battery_reserve_pct ?? 10;
    const calc = (loadW) => {
      const min = soc === null ? null : outageRuntimeMin({ soc, ah: this.src.value(this.e.battAh), volts: this.src.value(this.e.battVolts), loadW, reservePct: reserve, capacityWh: this.panel.battery_kwh ? this.panel.battery_kwh * 1000 : undefined });
      return { loadW, minutes: min, until: min === null ? null : this.now() + min * MIN };
    };
    return {
      onGrid: g.onGrid, batteryPct: soc, reservePct: reserve, capacityKwh: this.panel.battery_kwh ?? null,
      now: g.loadW === null ? null : calc(g.loadW),
      whatIf: soc === null ? [] : [300, 600, 1200, 2000].map(calc),
      assumption: `Counts from ${soc === null ? "the current charge" : `${soc}%`} down to a ${reserve}% reserve at a steady load. The geyser is on its own grid feed and is not part of it.`,
    };
  }

  // ---- battery ---------------------------------------------------------------
  async battery(count = 30) {
    const n = this.now(); const e = this.e;
    const [hours, daily, cov] = await Promise.all([
      this.src.stats([e.soc], "hour", dayStart(n, -count + 1), n, ["min", "max"]),
      this.src.daily([e.chargeToday, e.dischargeToday]), this.coverage(),
    ]);
    const maps = [e.chargeToday, e.dischargeToday].map((id) => new Map(daily[id].map((r) => [dayStart(r.t), r.change])));
    const days = [];
    for (let k = count - 1; k >= 0; k--) {
      const t = dayStart(n, -k);
      const rows = hours[e.soc].filter((r) => r.t >= t && r.t < dayStart(t, 1) && r.min !== null);
      const low = rows.reduce((a, r) => (!a || r.min < a.min ? r : a), null);
      const c = Energy.covered(cov, t, dayStart(t, 1), n);
      days.push({
        t, lowPct: low?.min ?? null, lowAt: low?.t ?? null, highPct: rows.length ? Math.max(...rows.map((r) => r.max)) : null,
        chargedKwh: c > 0 ? round(maps[0].get(t) ?? null) : null, dischargedKwh: c > 0 ? round(maps[1].get(t) ?? null) : null,
        partial: k === 0 || c < 0.9,
      });
    }
    const power = this.src.value(e.battPower);
    const discharged = sum(days.map((d) => d.dischargedKwh));
    return {
      now: {
        t: n, pct: this.src.value(e.soc), powerW: power,
        flow: power === null ? null : power > 20 ? "discharging" : power < -20 ? "charging" : "idle",
        tempC: this.src.value(e.battTemp), volts: this.src.value(e.battVolts), capacityAh: this.src.value(e.battAh),
        cellMinC: this.src.value(e.cellMin), cellMaxC: this.src.value(e.cellMax),
        chargeAllowed: onOff(this.src.state(e.chargeAllowed)), dischargeAllowed: onOff(this.src.state(e.dischargeAllowed)),
      },
      runtime: this.runtime(),
      days,
      cycles: this.panel.battery_kwh ? { days: count, value: round(discharged / this.panel.battery_kwh, 1), note: "equivalent full cycles, from energy discharged" } : null,
      reference: { lowPct: 20, hotC: 40 },
    };
  }

  // ---- geyser ------------------------------------------------------------------
  async geyser(count = 30) {
    const n = this.now(); const e = this.e;
    const [days, hours, log, cov] = await Promise.all([
      this.days(count),
      this.src.stats([e.geyser], "hour", dayStart(n, -count + 1), n, ["mean", "max"]),
      this.geyserLog().catch(() => []), this.coverage(),
    ]);
    // Rows inside a data gap are old readings carried forward: drop them.
    const rows = hours[e.geyser].filter((r) => r.max !== null && !cov.gaps.some((g) => r.t >= g.from && r.t < g.to));
    const rated = Math.max(HEATING_W, median(rows.filter((r) => r.max > HEATING_W).map((r) => r.max)) ?? 2000);
    // Minutes of heating in an hour, from how far the mean is below the peak.
    const minutes = (r) => (r.max > HEATING_W ? Math.min(60, (60 * r.mean) / Math.max(r.max, rated)) : 0);
    const per = days.map((d) => {
      const inside = rows.filter((r) => dayStart(r.t) === d.t);
      return { t: d.t, kwh: d.geyser, cost: d.geyserCost, heatingMin: d.coveredPct === 0 ? null : Math.round(sum(inside.map(minutes))), partial: d.partial };
    });
    const withData = new Set(rows.map((r) => dayStart(r.t))).size;
    const usualHours = Array.from({ length: 24 }, (_, h) => (withData ? round(rows.filter((r) => new Date(r.t).getHours() === h && r.max > HEATING_W).length / withData, 2) : 0));
    const last = [...rows].reverse().find((r) => r.max > HEATING_W);
    const grid = this.src.state(e.grid)?.state;
    const sched = this.src.state(e.geyserSchedule);
    const timer = this.src.state(e.geyserTimer);
    const sw = this.src.state(e.geyserSwitch);
    const rate = this.tariff()?.rate ?? this.src.value(e.rate);
    return {
      now: {
        t: n, on: sw?.state === "on", available: !!sw && sw.state !== "unavailable",
        hasPower: grid === "off" ? false : grid === "on" ? true : null,
        powerW: grid === "off" ? 0 : this.src.value(e.geyser),
        timer: timer ? { state: timer.state, finishesAt: Date.parse(timer.attributes?.finishes_at) || null } : null,
        nextScheduled: Date.parse(sched?.attributes?.next_event) || null, scheduleOn: sched?.state === "on",
        lastHeatedHour: last?.t ?? null,
      },
      boost: rate === null || rate === undefined ? null : { minutes: 60, kwh: round(rated / 1000, 1), cost: round((rated / 1000) * rate), estimate: true },
      days: per, usualHours, log,
      note: "The geyser has its own grid feed. It does not use the battery and has no power in a power cut.",
    };
  }

  // Switch on/off with what caused it (never who).
  async geyserLog() {
    const log = await this.src.logbook([this.e.geyserSwitch, "script.toggle_geyser"]);
    const causes = log.filter((x) => x.entity_id === "script.toggle_geyser" && x.context_domain === "automation");
    return log.filter((x) => x.entity_id === this.e.geyserSwitch && (x.state === "on" || x.state === "off")).map((x) => {
      const c = [...causes].reverse().find((k) => k.t <= x.t + 1000 && x.t - k.t < 2 * MIN);
      const own = x.context_domain === "automation" ? x.context_name : c?.context_name;
      return { t: x.t, on: x.state === "on", by: own && !PRESENCE.test(String(own)) ? String(own) : null };
    }).sort((a, b) => b.t - a.t);
  }

  // ---- highlights ----------------------------------------------------------
  // Plain sentences with this-against-previous numbers. Only periods with data
  // on both sides are compared; otherwise the sentence is left out.
  async highlights() {
    const n = this.now();
    const [days, sumry, cost, batt] = await Promise.all([this.days(15), this.outageSummary(), this.cost(), this.battery(14)]);
    const out = [];
    const full = days.slice(0, -1); // complete days only
    const a = full.slice(-7); const b = full.slice(-14, -7);
    const ok = (l) => l.filter((d) => d.coveredPct >= 90 && d.cost !== null).length === 7;
    const compare = (id, item, label, unit, cur, prev, period, previousPeriod) => {
      const d = pct(cur, prev);
      const word = d === null ? "" : Math.abs(d) < 3 ? "about the same as" : `${Math.abs(Math.round(d))}% ${d > 0 ? "more" : "less"} than`;
      if (word) out.push({ id, item, text: `${label} ${word} ${previousPeriod}.`, current: { label: period, value: round(cur), unit }, previous: { label: previousPeriod, value: round(prev), unit }, deltaPct: d, better: d === null || Math.abs(d) < 3 ? null : d < 0 });
    };
    if (ok(a) && ok(b)) {
      compare("week-cost", "series:total", "Electricity in the last 7 days cost", "R", sum(a.map((d) => d.cost)), sum(b.map((d) => d.cost)), "last 7 days", "the 7 days before");
      compare("week-geyser", "geyser", "The geyser used", "kWh", sum(a.map((d) => d.geyser)), sum(b.map((d) => d.geyser)), "last 7 days", "the 7 days before");
    }
    const months = cost.byMonth.filter((m) => m.t < monthStart(n) && m.coveredPct >= 70);
    if (!out.length && months.length >= 2) {
      const [p, c] = months.slice(-2);
      const name = (t) => new Date(t).toLocaleString("en-GB", { month: "long" });
      compare("month-cost", "cost", `Electricity in ${name(c.t)} cost`, "R", c.total, p.total, name(c.t), name(p.t));
      const holes = [p, c].filter((m) => m.coveredPct < 95);
      if (out.length && holes.length) out.at(-1).text += ` Some days have no data (${holes.map((m) => `${name(m.t)}: ${m.coveredPct}% covered`).join(", ")}).`;
    }
    const low = (l) => l.filter((d) => d.lowPct !== null && !d.partial).map((d) => d.lowPct);
    const la = low(batt.days.slice(-8, -1)); const lb = low(batt.days.slice(0, -8));
    if (la.length >= 5 && lb.length >= 3) {
      const [x, y] = [Math.min(...la), Math.min(...lb)];
      out.push({ id: "week-battery", item: "battery", text: `The battery's lowest point in the last 7 days was ${x}%.`, current: { label: "last 7 days", value: x, unit: "%" }, previous: { label: "the week before", value: y, unit: "%" }, deltaPct: pct(x, y), better: x === y ? null : x > y });
    }
    const month = sumry.byMonth.at(-1); const prev = sumry.byMonth.at(-2);
    if (month && prev && month.coveredPct >= 70 && prev.coveredPct >= 70) {
      out.push({ id: "month-cuts", item: "grid", text: month.count ? `${month.count} power ${month.count === 1 ? "cut" : "cuts"} so far this month.` : "No power cuts so far this month.", current: { label: "this month", value: month.count, unit: "cuts" }, previous: { label: "last month", value: prev.count, unit: "cuts" }, deltaPct: null, better: month.count === prev.count ? null : month.count < prev.count });
    }
    if (sumry.last) out.push({ id: "last-cut", item: `outage:${sumry.last.id}`, text: "Last power cut.", outage: sumry.last });
    return out;
  }
}

const add = (a, b) => (a === null && b === null ? null : round((a ?? 0) + (b ?? 0)));
const onOff = (s) => (s?.state === "on" ? true : s?.state === "off" ? false : null);
export const pct = (cur, prev) => (Number.isFinite(cur) && Number.isFinite(prev) && prev > 0 ? round((cur / prev - 1) * 100, 1) : null);
export function median(a) {
  if (!a.length) return null;
  const s = [...a].sort((x, y) => x - y);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
}
export function priceKwh(blocks, kwh) {
  let cost = 0; let from = 0;
  for (const b of blocks) {
    const upto = b.upto ?? Infinity;
    cost += Math.max(0, Math.min(kwh, upto) - from) * b.rate;
    from = upto;
    if (kwh <= upto) break;
  }
  return cost;
}
