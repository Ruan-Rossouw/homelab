// The read API behind the app's screens (all admin). index.js has already
// checked the route table and the token; this maps a path to an answer.
import { Sources } from "./sources.js";
import { entities } from "./entities.js";
import { Energy } from "./energy.js";
import { Series } from "./series.js";
import { System } from "./system.js";
import { Activity } from "./activity.js";
import { Items, ITEM_ID } from "./items.js";
import { buildGlance } from "./glance.js";
import { MIN, HOUR, DAY, dayStart, parseYmd } from "./time.js";
import { bad } from "./validate.js";

// ha, fetchImpl and docker are real or canned; everything above them is shared.
export function createApi({ ha, panel, prometheusUrl, fetchImpl, docker, machineSpecs, features, now = Date.now }) {
  const src = new Sources({ ha, prometheusUrl, fetchImpl, now });
  const e = entities(panel);
  const machines = Object.fromEntries(machineSpecs.map((s) => s.split("=")));
  const energy = new Energy({ src, e, panel, now });
  const watcher = Object.keys(machines).find((m) => prometheusUrl.includes(machines[m])) || Object.keys(machines)[0];
  const system = new System({ src, docker, machines, watcher, now });
  const series = new Series({ src, energy, e, machines, disks: (id, what) => system.diskQuery(id, what), now });
  const overdue = async () => {
    const names = []; let list = null;
    for (const l of (await features.lists()).lists) {
      for (const i of l.items) if (i.status !== "completed" && i.due !== null && i.due < now()) { names.push(i.summary); list ??= l.id; }
    }
    return { count: names.length, names, list };
  };
  const activity = new Activity({ src, e, energy, system, overdue, now });
  const items = new Items({ src, e, energy, system, activity, features, now });

  // Sections of a combined screen fail on their own: the rest still answers.
  async function settle(parts) {
    const out = {}; const missing = [];
    await Promise.all(Object.entries(parts).map(async ([k, f]) => {
      try { out[k] = await f(); } catch { out[k] = null; missing.push(k); }
    }));
    return { ...out, missing: missing.sort() };
  }

  async function today() {
    const n = now();
    const g = buildGlance(src.states, panel, n);
    const rest = await settle({
      lastCut: async () => (await energy.outageSummary()).last,
      cost: () => energy.today(),
      month: async () => { const c = await energy.cost(); const { days, ...month } = c.month; return { ...month, tariff: c.tariff, nextBlock: c.nextBlock }; },
      timeline: () => energy.timeline(n - DAY, n),
      attention: () => activity.attention(),
      highlights: () => energy.highlights(),
      weather: () => features.weather(),
      nextEvents: async () => (await features.calendar(14)).events.filter((x) => x.end > n).slice(0, 3),
    });
    const cut = g.onGrid === false;
    return {
      t: n, grid: { state: g.onGrid === null ? "unknown" : cut ? "cut" : "on", since: g.sinceMs === null ? null : n - g.sinceMs },
      glance: g, runtime: energy.runtime(),
      flows: { gridW: cut ? 0 : src.value(e.gridFrom), loadW: g.loadW, batteryW: src.value(e.battPower), geyserW: cut ? 0 : src.value(e.geyser) },
      geyser: { on: src.state(e.geyserSwitch)?.state === "on", hasPower: g.onGrid },
      ...rest,
    };
  }

  async function day(ymd) {
    const from = parseYmd(ymd);
    if (from === null || from > now() || now() - from > 800 * DAY) throw bad("day must be a past date, YYYY-MM-DD");
    const to = dayStart(from, 1);
    const out = await settle({
      timeline: () => energy.timeline(from, to),
      energy: async () => (await energy.days(Math.round((dayStart(now()) - from) / DAY) + 1))[0],
      events: async () => (await activity.events()).events.filter((x) => x.t >= from && x.t < to),
    });
    const soc = (out.timeline?.battery || []).filter((r) => r[1] !== null);
    const low = soc.reduce((a, r) => (!a || r[2] < a[2] ? r : a), null);
    const cuts = (out.timeline?.grid || []).filter((s) => s.state === "cut");
    const en = out.energy;
    return {
      date: ymd, from, to, partial: to > now(),
      kpis: en && {
        kwh: en.house, cost: en.houseCost, geyserKwh: en.geyser, geyserCost: en.geyserCost, totalCost: en.cost,
        batteryLowPct: low ? low[2] : null, batteryLowAt: low ? low[0] : null,
        cutMinutes: out.timeline ? Math.round(cuts.reduce((a, s) => a + s.to - s.from, 0) / MIN) : null,
      },
      coveredPct: en?.coveredPct ?? null,
      previousDate: dayStart(from, -1), nextDate: to <= now() ? to : null,
      ...out,
    };
  }

  function paging(q) {
    const before = q.get("before"); const limit = q.get("limit") ?? "50";
    if (before !== null && !/^\d{1,14}$/.test(before)) throw bad("before must be a time in milliseconds");
    if (!/^\d{1,3}$/.test(limit) || Number(limit) < 1 || Number(limit) > 200) throw bad("limit must be 1 to 200");
    return { before: before === null ? null : Number(before), limit: Number(limit), type: q.get("type") };
  }

  // -> data, or undefined when the path is not one of these.
  async function handle(path, q) {
    const [, , a, b, c, ...more] = path.split("/");
    if (more.length) return undefined;
    const id = b === undefined ? null : b;
    if (id !== null && !ITEM_ID.test(id)) throw bad("bad id");
    if (a === "items") {
      if (!id) return items.list(q.get("kind"));
      if (!c) return items.get(id);
      return c === "events" ? items.events(id, paging(q)) : undefined;
    }
    if (c !== undefined) return undefined;
    if (a === "day" && id) return day(id);
    if (a === "series") return id ? series.get(id, { range: q.get("range") || undefined, offset: q.get("offset") ?? "0" }) : series.list();
    if (a === "outages") {
      if (!id) return energy.outageSummary();
      const o = await energy.outage(id);
      if (!o) throw bad("no such power cut", 404);
      return o;
    }
    if (id) return undefined;
    if (a === "today") return today();
    if (a === "attention") return activity.attention();
    if (a === "highlights") return { highlights: await energy.highlights() };
    if (a === "activity") return activity.page({ ...paging(q), item: q.get("item") });
    if (a === "timeline") {
      const hours = q.get("hours") ?? "24";
      if (!/^\d{1,3}$/.test(hours) || Number(hours) < 1 || Number(hours) > 168) throw bad("hours must be 1 to 168");
      return energy.timeline(now() - Number(hours) * HOUR, now());
    }
    if (a === "battery") return energy.battery();
    if (a === "geyser") return energy.geyser();
    if (a === "runtime") return energy.runtime();
    if (a === "cost") return energy.cost();
    if (a === "system") {
      return settle({
        machines: () => system.machineStats(),
        downtime: () => system.downtime(),
        disks: () => system.disks(),
        jobs: () => system.jobs(),
        containers: () => system.containerList(),
      });
    }
    return undefined;
  }

  return { handle, changed: () => system.changed(), machineStats: () => system.machineStats(), containerList: () => system.containerList() };
}
