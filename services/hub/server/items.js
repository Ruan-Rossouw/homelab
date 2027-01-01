// Everything that can be pressed, in one shape:
//   { id, kind, title, summary, now, facts, related, series, actions, events, note, data }
// Ids are the hub's own names (battery, machine:mac, container:mac:jellyfin,
// list:todo.todo), so a request never names a Home Assistant service.
import { num } from "./time.js";
import { MACHINE_SERIES, CONTAINER_SERIES, HOUSE_SERIES, HOUSE_RANGES, PROM_RANGES } from "./series.js";
import { listControls } from "./controls.js";
import { machineName } from "./system.js";
import { triggerKind } from "./activity.js";
import { PRESENCE, isInverterEntity, PROTECTED_CONTAINERS, LIST_ENTITIES } from "./policy.js";
import { bad } from "./validate.js";

export const ITEM_ID = /^[\w.:-]{1,120}$/;

const fact = (label, value, unit = null, itemId = null) => ({ label, value, unit, itemId });
const seriesRef = (id, label, unit, kind, ranges) => ({ id, label, unit, kind, ranges, url: `/api/series/${id}` });
const house = (...ids) => ids.map((id) => seriesRef(id, HOUSE_SERIES[id].label, HOUSE_SERIES[id].unit, HOUSE_SERIES[id].kind, HOUSE_RANGES));
const COVERAGE_NOTE = "From Home Assistant's long-term statistics. Holes in the data are shown as holes.";

export class Items {
  constructor({ src, e, energy, system, activity, features, now }) { Object.assign(this, { src, e, energy, system, activity, features, now }); }

  // ---- the index (also what search uses) -------------------------------------
  async list(kind = null) {
    const src = this.src; const e = this.e; const missing = [];
    const out = [];
    const add = (id, k, title, value = null, unit = null, state = null, extra = {}) => out.push({ id, kind: k, title, value, unit, state, ...extra });
    const part = async (name, f) => { try { await f(); } catch { missing.push(name); } };
    const on = src.state(e.grid)?.state;
    add("grid", "energy", "Grid", src.value(e.volts), "V", on === "on" ? "on" : on === "off" ? "cut" : "unknown");
    add("battery", "energy", "Battery", src.value(e.soc), "%");
    add("geyser", "energy", "Geyser", on === "off" ? 0 : src.value(e.geyser), "W", src.state(e.geyserSwitch)?.state || "unknown");
    add("runtime", "energy", "Battery runtime", this.energy.runtime().now?.minutes ?? null, "min");
    add("tariff", "energy", "Tariff block", this.energy.tariff()?.block ?? null);
    add("cost", "energy", "Cost this month");
    add("inverter", "equipment", "Inverter", src.value(e.internal), "°C", src.state(e.inverterState)?.state || null);
    add("solar", "equipment", "Solar", src.value(e.pvTotal), "kWh", "lifetime");
    add("weather", "weather", "Weather", num(src.state(e.weather)?.attributes?.temperature), "°C", src.state(e.weather)?.state || null);
    for (const [id, d] of Object.entries(HOUSE_SERIES)) add(`series:${id}`, "metric", d.label, null, d.unit);

    // 30-day sparklines; null where there is no data
    await part("sparks", async () => {
      const days = await this.energy.days(30);
      const soc = await src.daily([e.soc]);
      const byDay = new Map(soc[e.soc].map((r) => [new Date(r.t).toDateString(), r.min]));
      const spark = {
        battery: [days.map((d) => byDay.get(new Date(d.t).toDateString()) ?? null), "lowest % per day"],
        geyser: [days.map((d) => d.geyser), "kWh per day"],
        cost: [days.map((d) => d.cost), "R per day"],
        grid: [days.map((d) => d.house), "kWh per day"],
      };
      for (const i of out) if (spark[i.id]) [i.spark, i.sparkLabel] = spark[i.id];
    });
    await part("controls", async () => {
      const c = listControls(src.states, this.now());
      for (const p of c.music) add(`player:${p.id.split(".")[1]}`, "player", p.name, null, null, p.state);
      for (const s of c.scripts) add(`script:${s.id.split(".")[1]}`, "script", s.name);
      for (const a of c.automations) add(`automation:${a.id.split(".")[1]}`, "automation", a.name, null, null, a.on ? "on" : "off", { locked: a.locked });
    });
    await part("lists", async () => {
      for (const l of (await this.features.lists()).lists) add(`list:${l.id}`, "list", l.name, l.items.filter((i) => i.status !== "completed").length, "open");
    });
    await part("machines", async () => {
      for (const m of await this.system.machineStats()) add(`machine:${m.name}`, "machine", machineName(m.name), m.cpuPct, "% CPU", m.up ? "up" : "down");
    });
    await part("disks", async () => { for (const d of await this.system.disks()) add(`disk:${d.id}`, "disk", d.title, d.usedPct, "% used", d.smart); });
    await part("containers", async () => {
      for (const c of await this.system.containerList()) if (!c.error) add(`container:${c.host}:${c.name}`, "container", c.name, c.memMb ?? null, "MB", c.health === "unhealthy" ? "unhealthy" : c.state, { host: c.host });
    });
    await part("jobs", async () => { for (const j of await this.system.jobs()) add(`job:${j.id}`, "job", j.title, j.lastRun, "time", j.state); });
    return { items: kind ? out.filter((i) => i.kind === kind) : out, missing };
  }

  // ---- one item ----------------------------------------------------------------
  async get(id) {
    const [kind, ...rest] = String(id).split(":");
    const src = this.src; const e = this.e; const n = this.now();
    const make = (o) => ({ id, kind, summary: null, now: null, facts: [], related: [], series: [], actions: [], note: null, data: null, events: { url: `/api/items/${id}/events` }, ...o });
    const now = (value, unit, state = null, since = null, t = n) => ({ t, value, unit, state, since });
    const related = (...ids) => ids.map(([rid, title]) => ({ id: rid, title }));
    const nope = () => { throw bad("unknown item", 404); };

    if (!rest.length) {
      if (kind === "grid") {
        const s = await this.energy.outageSummary();
        const on = src.state(e.grid)?.state;
        return make({
          kind: "energy", title: "Grid",
          summary: on === "off" ? "The power is out." : on === "on" ? "The house is on the grid." : "The inverter is not saying whether the grid is on.",
          now: now(src.value(e.volts), "V", on === "on" ? "on" : on === "off" ? "cut" : "unknown", Date.parse(src.state(e.grid)?.last_changed) || null),
          facts: [fact("Frequency", src.value(e.freq), "Hz"), fact("From grid", src.value(e.gridFrom), "W", "series:gridw"), fact("Power cuts on record", s.stats.count), fact("Days since the last cut", s.stats.daysSinceLast, "days")],
          related: related(["battery", "Battery"], ["cost", "Cost"]), series: house("volts", "gridw", "kwh", "total"), data: s, note: s.note,
        });
      }
      if (kind === "battery") {
        const b = await this.energy.battery();
        return make({
          kind: "energy", title: "Battery",
          summary: b.now.flow === "charging" ? "The battery is charging." : b.now.flow === "discharging" ? "The battery is supplying the house." : "The battery is resting.",
          now: now(b.now.pct, "%", b.now.flow),
          facts: [fact("Power", b.now.powerW, "W", "series:battw"), fact("Temperature", b.now.tempC, "°C", "series:temp"), fact("Voltage", b.now.volts, "V"), fact("Capacity", b.now.capacityAh, "Ah")],
          related: related(["runtime", "Runtime"], ["grid", "Grid"]), series: house("soc", "charge", "discharge", "temp", "battw"), data: b, note: COVERAGE_NOTE,
        });
      }
      if (kind === "geyser") {
        const g = await this.energy.geyser();
        return make({
          kind: "energy", title: "Geyser",
          summary: g.now.hasPower === false ? "The geyser has no power: it is on its own grid feed." : g.now.on ? "The geyser is switched on." : "The geyser is off.",
          now: now(g.now.powerW, "W", g.now.on ? "on" : "off", Date.parse(src.state(e.geyserSwitch)?.last_changed) || null),
          facts: [fact("Next scheduled run", g.now.nextScheduled, "time"), fact("Last heated", g.now.lastHeatedHour, "time")],
          related: related(["cost", "Cost"]), series: house("geyser", "gkwh", "gcost"),
          actions: g.now.hasPower === false ? [] : [{ id: g.now.on ? "off" : "on", label: g.now.on ? "Turn off" : "Turn on", url: "/api/controls/geyser", body: { on: !g.now.on } }],
          data: g, note: g.note,
        });
      }
      if (kind === "runtime") {
        const r = this.energy.runtime();
        const m = r.now?.minutes;
        return make({
          kind: "energy", title: "Battery runtime",
          summary: m == null ? "No estimate right now." : `${r.onGrid === false ? "The battery should last" : "If the power cut now, the battery would last"} about ${Math.floor(m / 60)} h ${m % 60} min.`,
          now: now(m ?? null, "min"), related: related(["battery", "Battery"]), series: house("load", "soc"), data: r, note: r.assumption,
        });
      }
      if (kind === "tariff" || kind === "cost") {
        const c = await this.energy.cost();
        const isTariff = kind === "tariff";
        return make({
          kind: "energy", title: isTariff ? "Tariff block" : "Cost this month",
          summary: isTariff ? (c.tariff ? `Block ${c.tariff.block}: R${c.tariff.rate} a kWh.` : "The tariff is not available.") : `R${Math.round(c.month.soFar.total)} so far this month, both grid feeds.`,
          now: now(isTariff ? c.tariff?.block ?? null : c.month.soFar.total, isTariff ? "block" : "R"),
          related: related(isTariff ? ["cost", "Cost"] : ["tariff", "Tariff"]), series: house("total", "cost", "gcost", "kwh"), data: c,
          note: "Two grid feeds: the house (inverter) and the geyser. Projections are estimates.",
        });
      }
      if (kind === "inverter") {
        return make({
          kind: "equipment", title: "Inverter", summary: src.state(e.faultText)?.state === "No Faults" ? "No faults reported." : "See the fault text.",
          now: now(src.value(e.internal), "°C", src.state(e.inverterState)?.state || null),
          facts: [fact("Faults", src.state(e.faultText)?.state ?? null), fact("Warnings", src.state(e.warningText)?.state ?? null), fact("Radiator", src.value(e.radiator), "°C", "series:invtemp"), fact("Radiator 2", src.value(e.radiator2), "°C"), fact("Input", src.state(e.inputType)?.state ?? null), fact("Running time", src.value(e.runningTime) === null ? null : Math.round(src.value(e.runningTime) / 3600), "h")],
          series: house("invtemp", "volts"), events: null, note: "Read only: the app never writes to the inverter.",
        });
      }
      if (kind === "solar") {
        const d = await src.daily([e.pv]);
        const producing = d[e.pv].slice(-30).some((r) => r.max > 20);
        return make({ kind: "equipment", title: "Solar", summary: producing ? "Solar is producing." : "No solar production in the last 30 days of data.", now: now(src.value(e.pv), "W", producing ? "producing" : "none"), facts: [fact("Lifetime total", src.value(e.pvTotal), "kWh")], events: null, data: { producing } });
      }
      if (kind === "weather") {
        const w = await this.features.weather();
        const a = src.state(e.weather)?.attributes || {}; const sun = src.state(e.sun)?.attributes || {};
        return make({
          kind: "weather", title: "Weather", summary: w.available ? `${w.label}, ${Math.round(w.tempC)}°.` : "No weather right now.",
          now: w.available ? now(w.tempC, "°C", w.condition, null, w.updatedAt) : null,
          facts: [fact("Feels like", w.feelsC ?? null, "°C"), fact("Humidity", w.humidityPct ?? null, "%"), fact("Dew point", num(a.dew_point), "°C"), fact("Wind", w.windKph ?? null, "km/h"), fact("Wind direction", num(a.wind_bearing), "°"), fact("Cloud", num(a.cloud_coverage), "%"), fact("UV index", num(a.uv_index)), fact("Pressure", w.pressureHpa ?? null, "hPa"), fact("Sunrise", Date.parse(sun.next_rising) || null, "time"), fact("Sunset", Date.parse(sun.next_setting) || null, "time")],
          events: null, data: w,
        });
      }
      nope();
    }

    const key = rest.join(":");
    if (kind === "series" && Object.hasOwn(HOUSE_SERIES, key)) {
      const d = HOUSE_SERIES[key];
      return make({ kind: "metric", title: d.label, series: house(key), events: null, note: d.note || COVERAGE_NOTE });
    }
    if (kind === "outage" && rest.length === 1) {
      const o = (await this.energy.outage(key)) || nope();
      return make({ title: "Power cut", now: null, events: null, data: o });
    }
    if (kind === "machine") {
      const m = (await this.system.machineStats()).find((x) => x.name === key) || nope();
      const [down, containers, disks, jobs] = await Promise.all([this.system.downtime().catch(() => ({})), this.system.containerList().catch(() => []), this.system.disks().catch(() => []), this.system.jobs().catch(() => [])]);
      const d = down[key] || null;
      return make({
        title: machineName(key), summary: m.up ? `${machineName(key)} is up.` : `${machineName(key)} is not answering.`,
        now: now(m.cpuPct, "% CPU", m.up ? "up" : "down", m.uptimeS ? n - m.uptimeS * 1000 : null),
        facts: [fact("Memory used", m.memUsedPct, "%"), fact("Memory", m.memTotalGb, "GB"), fact("System disk used", m.diskUsedPct, "%"), fact("Free", m.diskFreeGb, "GB"), fact("CPU temperature", m.tempC, "°C"), fact("Load", m.load1), fact("Laptop battery", m.batteryPct ?? null, "%"), fact("On mains", m.onAc ?? null), fact("Up over the data kept", d?.upPct ?? null, "%")],
        related: [...disks.filter((x) => x.host === key).map((x) => ({ id: `disk:${x.id}`, title: x.title })), ...jobs.filter((j) => j.host === key).map((j) => ({ id: `job:${j.id}`, title: j.title }))],
        series: Object.entries(MACHINE_SERIES).map(([k, s]) => seriesRef(`machine:${key}:${k}`, s.label, s.unit, "line", PROM_RANGES)),
        data: { downtime: d, containers: containers.filter((c) => c.host === key && !c.error) }, note: "Uptime covers the last 15 days; graphs go back up to 90.",
      });
    }
    if (kind === "disk") {
      const d = (await this.system.disks()).find((x) => x.id === key) || nope();
      return make({
        title: d.title, summary: d.smart === "failing" ? "The disk's own health check is failing." : d.usedPct === null ? null : `${Math.round(d.usedPct)}% full${d.smart === "passed" ? ", health check passes" : ""}.`,
        now: now(d.usedPct, "% used", d.smart),
        facts: [fact("Model", d.model), fact("Size", d.sizeBytes, "bytes"), fact("Free", d.freeBytes, "bytes"), fact("Temperature", d.tempC, "°C"), fact("Powered on", d.powerOnHours, "h"), fact("Days until full (estimate)", d.daysToFull, "days"), fact("Machine", machineName(d.host), null, `machine:${d.host}`)],
        series: [seriesRef(`disk:${d.id}:used`, "Used", "%", "line", PROM_RANGES), ...(d.tempC !== null ? [seriesRef(`disk:${d.id}:temp`, "Temperature", "°C", "line", PROM_RANGES)] : [])],
        events: null, data: d, note: "Days until full extends the last week's trend: an estimate.",
      });
    }
    if (kind === "container" && rest.length === 2) {
      const [host, name] = rest;
      const c = (await this.system.containerList()).find((x) => x.host === host && x.name === name) || nope();
      const restarts = (await this.system.restarts().catch(() => [])).filter((r) => r.host === host && r.name === name);
      const acts = c.state === "running" ? ["restart", ...(PROTECTED_CONTAINERS.has(name) ? [] : ["stop"])] : ["start"];
      return make({
        title: name, summary: c.health === "unhealthy" ? "Running, but its health check fails." : c.state === "running" ? "Running." : `Not running (${c.state}).`,
        now: now(c.memMb ?? null, "MB", c.health === "unhealthy" ? "unhealthy" : c.state),
        facts: [fact("Status", c.status), fact("Health", c.health), fact("CPU", c.cpuPct ?? null, "%"), fact("Memory", c.memMb ?? null, "MB"), fact("Image", c.image), fact("Version", c.version ?? null), fact("Created", c.created ?? null, "time"), fact("Ports", c.ports?.join(", ") || null), fact("Machine", machineName(host), null, `machine:${host}`)],
        series: Object.entries(CONTAINER_SERIES).map(([k, s]) => seriesRef(`container:${host}:${name}:${k}`, s.label, s.unit, "line", PROM_RANGES)),
        actions: acts.map((a) => ({ id: a, label: a[0].toUpperCase() + a.slice(1), url: `/api/containers/${host}/${name}/${a}`, body: {}, confirm: a !== "start" })),
        data: { ...c, restarts },
      });
    }
    if (kind === "job") {
      const j = (await this.system.jobs()).find((x) => x.id === key) || nope();
      const words = { ok: "Fine.", failed: "Failed.", stale: "Has not run lately.", warning: "Ran, and found something.", unknown: "No information." };
      return make({
        title: j.title, summary: words[j.state], now: now(j.lastRun, "time", j.state),
        facts: [fact(j.lastRunLabel, j.lastRun, "time"), ...j.counts.map((c) => fact(c.label, c.value)), fact("Machine", machineName(j.host), null, `machine:${j.host}`)],
        data: j, note: "Daily blocks cover the last 14 days. Reports stay on the server: only counts are shown.",
      });
    }
    if (kind === "list") {
      if (!LIST_ENTITIES.includes(key)) nope();
      const l = (await this.features.lists()).lists.find((x) => x.id === key) || nope();
      const open = l.items.filter((i) => i.status !== "completed");
      const over = open.filter((i) => i.due !== null && i.due < n);
      return make({ title: l.name, summary: `${open.length} open${over.length ? `, ${over.length} overdue` : ""}.`, now: now(open.length, "open"), facts: [fact("Overdue", over.length), fact("Done", l.items.length - open.length)], events: null, data: l });
    }
    if (kind === "automation" || kind === "script" || kind === "player") {
      const c = listControls(src.states, n);
      if (kind === "player") {
        const p = c.music.find((x) => x.id === `media_player.${key}`) || nope();
        const act = p.state === "playing" ? "pause" : "play";
        return make({
          title: p.name, summary: p.title ? `${p.state === "playing" ? "Playing" : "Paused on"} ${p.title}${p.artist ? `, ${p.artist}` : ""}.` : "Nothing playing.",
          now: now(p.volume, "volume", p.state),
          actions: [{ id: act, label: act === "play" ? "Play" : "Pause", url: "/api/controls/music", body: { player: p.id, action: act } }],
          data: p,
        });
      }
      const list = kind === "script" ? c.scripts : c.automations;
      const a = list.find((x) => x.id === `${kind}.${key}`) || nope();
      const ran = Date.parse(src.state(a.id)?.attributes?.last_triggered) || null;
      const presence = PRESENCE.test(`${a.id} ${a.name}`);
      return make({
        title: a.name, summary: kind === "script" ? "A script you can run." : `${a.on ? "On" : "Off"}${a.locked ? ", locked in the app" : ""}.`,
        now: now(presence ? null : ran, "time", kind === "script" ? src.state(a.id)?.state ?? null : a.on ? "on" : "off"),
        facts: [fact("Last ran", presence ? null : ran, "time")],
        actions: kind === "script" ? [{ id: "run", label: "Run", url: "/api/controls/script", body: { id: a.id }, confirm: true }]
          : a.locked ? [] : [{ id: a.on ? "off" : "on", label: a.on ? "Turn off" : "Turn on", url: "/api/controls/automation", body: { id: a.id, on: !a.on } }],
        events: presence ? null : { url: `/api/items/${id}/events` },
        note: presence ? "Run history is not shown: it would say when people come and go." : "Run history covers about 10 days.",
      });
    }
    return nope();
  }

  // ---- one item's history of events -------------------------------------------
  async events(id, opts) {
    const [kind, key] = String(id).split(":");
    const page = (list) => {
      const older = list.filter((x) => opts.before === null || x.t < opts.before).sort((a, b) => b.t - a.t);
      const out = older.slice(0, opts.limit);
      return { events: out, next: older.length > opts.limit ? out.at(-1).t : null, missing: [] };
    };
    const ev = (t, type, title, detail) => ({ id: `${type}-${Math.floor(t / 1000)}-${id}`, t, type, title, detail, item: id, severity: "info" });
    if (kind === "automation" || kind === "script") {
      const full = `${kind}.${key}`;
      const s = this.src.state(full);
      if (!s || isInverterEntity(full) || PRESENCE.test(`${full} ${s.attributes?.friendly_name || ""}`)) throw bad("no history for this item", 404);
      const log = await this.src.logbook([full]);
      return page(log.filter((x) => x.entity_id === full && (kind === "automation" ? x.message && x.state === undefined : x.state === "on"))
        .map((x) => ev(x.t, kind, "Ran", triggerKind(x.source))));
    }
    if (kind === "player") {
      const full = `media_player.${key}`;
      if (!listControls(this.src.states, this.now()).music.some((p) => p.id === full)) throw bad("unknown item", 404);
      let last = null; const plays = [];
      for (const r of await this.src.history(full, 11, { attributes: true })) {
        const title = r.state === "playing" ? r.attributes?.media_title : null;
        if (!title || title === last) continue;
        last = title;
        plays.push(ev(r.t, "played", String(title).slice(0, 200), r.attributes.media_artist ? String(r.attributes.media_artist).slice(0, 200) : null));
      }
      return page(plays);
    }
    return this.activity.page({ ...opts, item: id });
  }
}
