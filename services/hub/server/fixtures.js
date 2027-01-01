// Canned Home Assistant data for tests and screenshots (HUB_FIXTURES=1).
// A scenario is chosen per request with ?scenario=name, so one running hub
// can show every state. Nothing here is real data.
import { readFileSync, readdirSync } from "node:fs";

const dir = new URL("../fixtures/", import.meta.url);
const scenarios = {};
for (const f of readdirSync(dir)) if (f.endsWith(".json")) scenarios[f.replace(/\.json$/, "")] = JSON.parse(readFileSync(new URL(f, dir), "utf8"));

export const scenarioNames = () => Object.keys(scenarios);
export function scenario(name) {
  const s = scenarios[name] || scenarios["on-grid"];
  const stamp = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { entity_id: k, attributes: {}, last_changed: new Date(Date.now() - (v.ago_min ?? 90) * 60000).toISOString(), ...v }]));
  return { states: stamp(s.states), machines: s.machines };
}

// ---- canned data for the app: features and the screens' API -----------------
// The screens' API runs the real code against stand-in sources (a pretend Home
// Assistant, Prometheus and Docker), so fixtures and production cannot drift
// apart in shape. Everything is a function of the fixture clock
// (HUB_FIXTURE_NOW if set, else the real time).
// Extra scenarios: "empty" (a hub with no data at all), "error" (every source
// fails) and "data-gap" (a hole in the last day).
import { config } from "./config.js";
import { Calendars } from "./calendar.js";
import { Weather } from "./weather.js";
import { Lists, buildListCall } from "./lists.js";
import { listControls, buildControlCalls } from "./controls.js";
import { createApi } from "./api.js";
import { entities } from "./entities.js";
import { PROTECTED_CONTAINERS } from "./policy.js";
import { MIN, dayStart, ymd } from "./time.js";

const feat = (n) => JSON.parse(readFileSync(new URL(`features/${n}.json`, dir), "utf8"));
const FEAT = { states: feat("states"), lists: feat("lists"), events: feat("events") };
export const fixtureNow = () => config.fixtureNow ?? Date.now();
const at = (ms, plus, hhmm) => { const [h, m] = hhmm.split(":").map(Number); const d = new Date(dayStart(ms, plus)); d.setHours(h, m); return d.getTime(); };
const pseudo = (n) => { let x = (Math.floor(n) * 2654435761) >>> 0; x = ((x ^ (x >>> 15)) * 2246822519) >>> 0; return ((x ^ (x >>> 13)) >>> 0) / 4294967296; };


function fakeStates(now) {
  const out = {};
  for (const [id, v] of Object.entries(FEAT.states)) {
    const a = { ...v.attributes };
    if (a.finishes_in_min !== undefined) { a.finishes_at = new Date(now + a.finishes_in_min * MIN).toISOString(); delete a.finishes_in_min; }
    if (a.last_triggered_ago_min !== undefined) { a.last_triggered = new Date(now - a.last_triggered_ago_min * MIN).toISOString(); delete a.last_triggered_ago_min; }
    out[id] = { entity_id: id, state: v.state, attributes: a };
  }
  return out;
}

function forecasts(now) {
  const top = Math.ceil(now / 3600000) * 3600000;
  const hourly = Array.from({ length: 48 }, (_, i) => {
    const t = top + i * 3600000; const h = new Date(t).getHours();
    const temp = 20 + 6 * Math.sin(((h - 9) / 24) * 2 * Math.PI);
    const rain = h >= 14 && h <= 18 ? 45 + (i % 3) * 10 : 5 + (i % 4) * 5;
    const condition = h < 6 || h >= 19 ? "clear-night" : rain > 40 ? "rainy" : h > 10 ? "partlycloudy" : "sunny";
    return { datetime: new Date(t).toISOString(), temperature: Math.round(temp * 10) / 10, condition, precipitation_probability: rain };
  });
  const conds = ["partlycloudy", "rainy", "sunny", "sunny", "cloudy", "lightning-rainy", "sunny"];
  const daily = conds.map((condition, i) => ({
    datetime: new Date(dayStart(now, i)).toISOString(), temperature: 26 + (i % 3) - (condition === "rainy" ? 3 : 0), templow: 14 + (i % 4),
    condition, precipitation_probability: condition.includes("rain") ? 70 : condition === "cloudy" ? 30 : 5 + i,
  }));
  return { hourly, daily };
}

function rawEvents(cal, now) {
  return FEAT.events.filter((e) => e.cal === cal).map((e) => {
    if (e.allDay) {
      const iso = (p) => ymd(dayStart(now, p));
      return { summary: e.title, start: { date: iso(e.day) }, end: { date: iso((e.endDay ?? e.day) + 1) } };
    }
    return { summary: e.title, location: e.location, description: e.description, start: { dateTime: new Date(at(now, e.day, e.from)).toISOString() }, end: { dateTime: new Date(at(now, e.day, e.to)).toISOString() } };
  });
}

function fakeHa(now) {
  const states = fakeStates(now);
  const lists = Object.fromEntries(Object.entries(FEAT.lists).map(([id, items]) => [id, items.map((i) => ({
    uid: i.uid, summary: i.summary, status: i.status, description: i.description,
    completed: i.status === "completed" ? new Date(at(now, -2, "17:00")).toISOString() : undefined,
    due: i.dueDays === null ? null : i.dueTime ? new Date(at(now, i.dueDays, i.dueTime)).toISOString() : ymd(dayStart(now, i.dueDays)),
  }))]));
  const fc = forecasts(now);
  return {
    states,
    callWS: async (m) => ({ items: lists[m.entity_id] || [] }),
    subscribeOnce: async (m) => ({ forecast: fc[m.forecast_type] || [] }),
  };
}

function calendarFetch(now) {
  return async (url) => {
    const cal = decodeURIComponent(new URL(url).pathname.split("/").pop());
    return { ok: true, json: async () => rawEvents(cal, now) };
  };
}

const bell = (h, mid, width) => Math.exp(-(((h - mid) / width) ** 2));

// ---- the feature routes, same method names as the real ones ------------------
const known = (name) => (["empty", "error", "data-gap"].includes(name) || scenarios[name] ? name : "on-grid");
const featureCache = new Map();

export function fixtureFeatures(panel, machineSpecs, name) {
  const kind = known(name);
  if (featureCache.has(kind)) return featureCache.get(kind);
  const now = fixtureNow;
  const env = () => {
    const n = now(); const ha = fakeHa(n);
    if (kind === "empty") { ha.callWS = async () => ({ items: [] }); ha.subscribeOnce = async () => ({ forecast: [] }); }
    if (kind === "error") { const fail = async () => { throw new Error("fixture failure"); }; ha.callWS = fail; ha.subscribeOnce = fail; }
    return { n, ha };
  };
  const events = (n) => (kind === "empty" ? async () => ({ ok: true, json: async () => [] }) : kind === "error" ? async () => ({ ok: false, status: 500 }) : calendarFetch(n));
  const f = {
    weather: async () => { const { n, ha } = env(); return new Weather({ ha, entity: "weather.forecast_home" }).get(n); },
    calendar: async (days, from = null) => { const { n, ha } = env(); return new Calendars({ ha, haUrl: "http://fixture", token: "", fetchImpl: events(n) }).get(days, n, from); },
    lists: async () => new Lists({ ha: env().ha }).get(),
    listAct: async (entity, action, body) => { buildListCall(entity, action, body); return { ok: true, fixture: true }; },
    controls: () => { const n = now(); return listControls(fakeStates(n), n); },
    controlAct: async (kind_, body) => { buildControlCalls(kind_, body, fakeStates(now())); return { ok: true, fixture: true }; },
  };
  featureCache.set(kind, f);
  return f;
}

// ---- the pretend house -------------------------------------------------------
// Dates are fixed, and make sense with the pinned clock (24 Dec 2026 10:00).
const H = 3600000; const DAYMS = 86400000;
const on = (m, d, h = 0, mi = 0) => new Date(2026, m - 1, d, h, mi).getTime();
const DATA_FROM = on(8, 3); const GEYSER_FROM = on(8, 25);
const RAW_DAYS = 10;
const GAPS = [[on(11, 7, 6), on(11, 8, 9)], [on(12, 18, 5), on(12, 18, 9)]];
// [start, minutes]
const CUTS = [[on(8, 6, 14), 95], [on(9, 29, 18), 960], [on(10, 1, 17), 140], [on(10, 21, 9), 55], [on(11, 13, 18), 90], [on(11, 24, 7), 45], [on(12, 9, 16, 10), 65], [on(12, 17, 22), 300], [on(12, 22, 18, 20), 45]];
const RATE = 3.9;

function house(kind, now) {
  const cuts = CUTS.map(([from, m]) => ({ from, to: from + m * MIN }));
  const sc = scenario(kind);
  const grid = sc.states["binary_sensor.luxpower_inverter_grid_grid_connected"];
  if (grid?.state === "off") cuts.push({ from: Date.parse(grid.last_changed) + (now - Date.now()), to: Infinity });
  const gaps = kind === "data-gap" ? [...GAPS, [now - 8 * H, now - 5 * H]] : GAPS;
  const inGap = (t) => t < DATA_FROM || gaps.some(([a, b]) => t >= a && t < b);
  const cutShare = (t, len) => Math.min(1, cuts.reduce((a, c) => a + Math.max(0, Math.min(t + len, c.to) - Math.max(t, c.from)), 0) / len);
  // values of one slot [t, t + len)
  const slot = (t, len) => {
    const d = new Date(t); const h = d.getHours(); const day = Math.floor((t - d.getTimezoneOffset() * MIN) / DAYMS);
    const off = cutShare(t, len);
    const load = Math.round(300 + 420 * bell(h, 7, 1.2) + 720 * bell(h, 19, 1.8) + 110 * pseudo(t / 600000));
    const heating = (h === 5 || (h === 17 && pseudo(day * 3) > 0.35)) && off === 0;
    const geyser = heating ? Math.round(1700 + 300 * pseudo(day + h)) : 0;
    const charge = off === 0 && h >= 1 && h < 4 ? 600 : 0;
    const batt = off > 0 ? Math.round(load * off) : h >= 18 && h < 22 ? 250 : -charge;
    const from = off >= 1 ? 0 : Math.round((load + charge - Math.max(0, batt)) * (1 - off));
    const soc = Math.round(Math.max(12, (off > 0 ? 62 - 20 * off : h >= 18 && h < 22 ? 96 - (h - 17) * 7 : h < 4 ? 70 + h * 7 : 97) - 5 * pseudo(day)));
    return {
      off, load, geyser, batt, from, soc,
      volts: Math.round((1 - off) * (231 + 5 * Math.sin(t / 5.4e6)) * 10) / 10,
      temp: Math.round((27 + 6 * bell(h, 16, 4) + 3 * pseudo(day + 2)) * 10) / 10,
    };
  };
  return { slot, inGap, cuts, cutShare };
}

// Home Assistant's statistics for the ids in entities.js.
function fakeStatistics(kind, now, e) {
  const { slot, inGap } = house(kind, now);
  const energy = { // kWh or rand in one slot, from its mean watts
    [e.importToday]: (v, k) => v.from * k, [e.costToday]: (v, k) => v.from * k * RATE,
    [e.geyserKwh]: (v, k) => v.geyser * k, [e.geyserCost]: (v, k) => v.geyser * k * RATE,
    [e.chargeToday]: (v, k) => Math.max(0, -v.batt) * k, [e.dischargeToday]: (v, k) => Math.max(0, v.batt) * k,
  };
  const level = {
    [e.volts]: (v) => [v.volts, v.off > 0 ? 0 : v.volts - 3, v.off >= 1 ? 0 : 236],
    [e.soc]: (v) => [v.soc, Math.max(0, v.soc - 3), Math.min(100, v.soc + 3)],
    [e.gridFrom]: (v) => [v.from, Math.round(v.from * 0.6), Math.round(v.from * 1.7)],
    [e.gridTo]: () => [0, 0, 0], [e.pv]: () => [0, 0, 0],
    [e.battPower]: (v) => [v.batt, v.batt - 80, v.batt + 140],
    [e.geyser]: (v) => [v.geyser, 0, v.geyser ? 2300 : 0],
    [e.battTemp]: (v) => [v.temp, v.temp - 1, v.temp + 1],
    [e.radiator]: (v) => [v.temp + 3, v.temp + 1, v.temp + 6],
  };
  const sinceOf = (id) => (id === e.geyserKwh || id === e.geyserCost ? GEYSER_FROM : DATA_FROM);
  return (msg) => {
    const len = { "5minute": 5 * MIN, hour: H, day: H, month: H }[msg.period];
    let from = Math.max(Date.parse(msg.start_time), DATA_FROM);
    if (msg.period === "5minute") from = Math.max(from, now - RAW_DAYS * DAYMS);
    const to = Math.min(Date.parse(msg.end_time), now);
    const out = {};
    for (const id of msg.statistic_ids) {
      const rows = [];
      for (let t = Math.ceil(Math.max(from, sinceOf(id)) / len) * len; t + len <= to; t += len) {
        if (inGap(t)) continue;
        const v = slot(t, len);
        const row = { start: t, mean: null, min: null, max: null, change: null, state: null };
        if (energy[id]) row.change = Math.round(energy[id](v, len / H / 1000) * 1000) / 1000;
        else if (level[id]) [row.mean, row.min, row.max] = level[id](v);
        else continue;
        const key = msg.period === "day" ? dayStart(t) : null;
        const last = rows[rows.length - 1];
        if (key !== null && last && last.start === key) {
          if (row.change !== null) last.change = Math.round((last.change + row.change) * 1000) / 1000;
          else { last.n++; last.mean += (row.mean - last.mean) / last.n; last.min = Math.min(last.min, row.min); last.max = Math.max(last.max, row.max); }
        } else rows.push(key === null ? row : { ...row, start: key, n: 1 });
      }
      out[id] = rows.map(({ n, ...r }) => r);
    }
    return out;
  };
}

function fixtureStates(kind, now, e) {
  if (kind === "empty") return {};
  const s = (state, attributes = {}, ago = 90) => ({ state: String(state), attributes, last_changed: new Date(now - ago * MIN).toISOString() });
  const cur = house(kind, now).slot(now, 5 * MIN);
  const extra = {
    "sensor.tshwane_tariff_block": s(2, { rate: 4.3622, blocks: [{ upto: 100, rate: 3.7274 }, { upto: 400, rate: 4.3622 }, { upto: 650, rate: 4.7525 }, { upto: null, rate: 5.1234 }], monthly_kwh: 312.4, used_in_block_kwh: 212.4, left_in_block_kwh: 87.6, progress_pct: 71, next_rate: 4.7525, rate_step: 0.3903 }),
    [e.rate]: s(4.3622), [e.faultText]: s("No Faults"), [e.warningText]: s("No Warnings"), [e.inverterState]: s("Grid Supplying Load"), [e.inputType]: s("Grid"),
    [e.internal]: s(36), [e.radiator]: s(34), [e.radiator2]: s(38), [e.runningTime]: s(135551974), [e.pvTotal]: s(8797.5), [e.freq]: s(50.02),
    [e.cellMin]: s(29.5), [e.cellMax]: s(30.5), [e.chargeAllowed]: s("on"), [e.dischargeAllowed]: s("on"), [e.battTemp]: s(cur.temp),
    [e.geyserSchedule]: s("off", { next_event: new Date(dayStart(now) + 17 * H).toISOString() }),
    [e.sun]: s("above_horizon", { next_rising: new Date(dayStart(now, 1) + 5.3 * H).toISOString(), next_setting: new Date(dayStart(now) + 19 * H).toISOString() }),
  };
  const out = { ...extra };
  const sc = scenario(kind).states;
  for (const [id, v] of Object.entries(sc)) out[id] = { ...v, last_changed: new Date(Date.parse(v.last_changed) + (now - Date.now())).toISOString() };
  const feats = fakeStates(now);
  for (const [id, v] of Object.entries(feats)) out[id] = { last_changed: new Date(now - 90 * MIN).toISOString(), ...v };
  Object.assign(out[e.weather].attributes, { dew_point: 12.1, wind_bearing: 320, cloud_coverage: 40, uv_index: 7 });
  out["sensor.tshwane_tariff_block"] = extra["sensor.tshwane_tariff_block"];
  for (const [id, v] of Object.entries(out)) v.entity_id = id;
  return out;
}

function fakeSourcesHa(kind, now, panel) {
  const e = entities(panel);
  const states = fixtureStates(kind, now, e);
  const { cuts } = house(kind, now);
  const stats = fakeStatistics(kind, now, e);
  const fail = () => { throw Object.assign(new Error("fixture failure"), { status: 502 }); };
  const from = now - RAW_DAYS * DAYMS;
  const request = async (msg) => {
    if (kind === "error") fail();
    if (kind === "empty") return msg.type === "logbook/get_events" ? [] : {};
    if (msg.type === "recorder/statistics_during_period") return stats(msg);
    const out = [];
    const add = (t, o) => { if (t >= from && t <= now && msg.entity_ids.includes(o.entity_id)) out.push({ when: t / 1000, ...o }); };
    for (let d = dayStart(from); d <= now; d = dayStart(d, 1)) {
      const by = (name) => ({ context_domain: "automation", context_name: name });
      for (const [h, state, auto] of [[5, "on", "Geyser Schedule Started - Toggle On"], [6, "off", "Geyser Schedule Ended - Toggle Off"]]) {
        add(d + h * H, { entity_id: "script.toggle_geyser", state: "on", ...by(auto) });
        add(d + h * H + 5000, { entity_id: e.geyserSwitch, state, ...by(auto) });
        const id = `automation.${auto.toLowerCase().replace(/[^a-z]+/g, "_")}`;
        add(d + h * H, { entity_id: id, name: auto, message: "triggered by state of schedule.geyser_schedule", source: "state of schedule.geyser_schedule" });
      }
      add(d + 9 * H, { entity_id: "automation.printer_keep_alive_print", name: "Printer - keep-alive print", message: "triggered by time", source: "time" });
      add(d + 7.5 * H, { entity_id: "script.music_play_where_it_was", state: "on" });
    }
    for (const c of cuts) add(c.from + 20000, { entity_id: "automation.alert_power_cut", name: "Alert: power cut", message: "triggered by state of binary_sensor grid", source: "state of binary_sensor.grid" });
    return out.sort((a, b) => a.when - b.when);
  };
  const rest = async (path) => {
    if (kind === "error") fail();
    if (kind === "empty") return [];
    const id = new URL(path, "http://x").searchParams.get("filter_entity_id");
    const row = (t, state, attributes) => ({ entity_id: id, state, last_changed: new Date(t).toISOString(), ...(attributes ? { attributes } : {}) });
    if (id.startsWith("media_player.")) {
      return [[["Blue in Green", "Miles Davis", 26], ["Weightless", "Marconi Union", 5], ["So What", "Miles Davis", 2]].map(([t, a, h]) => row(now - h * H, "playing", { media_title: t, media_artist: a }))];
    }
    const rows = [row(from, cuts.some((c) => from >= c.from && from < c.to) ? "off" : "on")];
    for (const c of cuts) {
      if (c.from > from && c.from <= now) rows.push(row(c.from, "off"));
      if (c.to > from && c.to <= now) rows.push(row(c.to, "on"));
    }
    return [rows.sort((a, b) => a.last_changed.localeCompare(b.last_changed))];
  };
  return { states, ready: true, request, rest };
}

// ---- pretend Prometheus and Docker ---------------------------------------------
const IP = { mac: "192.168.68.114", dell: "192.168.68.110" };
const MAC_DOWN = [on(12, 15, 19, 40), on(12, 15, 21, 10)];
const PROM_GAP = [on(12, 18, 5, 30), on(12, 18, 9, 30)];

function fakeProm(kind, now) {
  const inst = (h) => `${IP[h]}:9100`;
  const row = (metric, value) => ({ metric, value: [now / 1000, String(value)] });
  const homelab = (t) => {
    const day = (k) => Math.floor((dayStart(t, k) + 2 * H) / 1000);
    const lastDay = t >= dayStart(t) + 2 * H ? day(0) : day(-1);
    const mac = {
      backup_failed: t >= on(12, 19, 2) && t < on(12, 20, 2) ? 1 : 0, backup_last_success_timestamp_seconds: t >= on(12, 19, 2) && t < on(12, 20, 2) ? on(12, 18, 2) / 1000 : lastDay,
      restore_test_failed: 0, restore_test_last_success_timestamp_seconds: on(12, 13, 3) / 1000, vps_pull_backup_success: 1, vps_pull_backup_last_success_timestamp_seconds: lastDay,
      deploy_failed: 0, host_health_last_run_timestamp_seconds: Math.floor(t / 900000) * 900, scan_last_run_timestamp_seconds: on(12, 20, 4) / 1000, scan_exposure_failures: 18, scan_critical_fixable: 0, scan_high_fixable: 0,
      audit_last_run_timestamp_seconds: on(12, 20, 5) / 1000, audit_requests_24h: 13970, audit_blocked_4xx_24h: 2645, audit_crowdsec_alerts_24h: 50, audit_logins_24h: 1, audit_new_login_sources: 1, audit_suspicious_success: 0, audit_unexpected_ssh: 0,
      containers_not_running: 0, systemd_failed_units: 0, disk_errors_last_hour: 0, restart_required: 0, apt_upgradable_packages: 4, tailscale_key_expiry_timestamp_seconds: on(12, 30) / 1000 + 365 * 86400,
      vps_disk_used_percent: 25, vps_containers_not_running: 0, vps_failed_units: 0, vps_restart_required: 1,
    };
    const dell = {
      backrest_last_success_timestamp_seconds: lastDay, backrest_errors_last_7d: 0, deploy_failed: 0, host_health_last_run_timestamp_seconds: Math.floor(t / 900000) * 900,
      containers_not_running: 1, systemd_failed_units: 1, disk_errors_last_hour: 0, restart_required: 0, apt_upgradable_packages: 0, tailscale_key_expiry_timestamp_seconds: on(12, 24) / 1000 + 19 * 86400,
    };
    return Object.entries({ mac, dell }).flatMap(([h, m]) => Object.entries(m).map(([k, v]) => ({ metric: { __name__: `homelab_${k}`, instance: inst(h) }, v })));
  };
  const disks = [["sda", "WDC WD10SPZX-75Z10T2", "/", 982e9, 0.41, 46], ["sdb", "WDC WD20SDRW-11VUUS0", "/DATA/Media", 2000e9, 0.87, 39], ["sdc", "WDC WD10SMZW-11Y0TS0", "/DATA/Backup", 1000e9, 0.55, 39]];
  const volumes = [...disks.map((d) => ["dell", ...d]), ["mac", "sda", null, "/", 245e9, 0.48, null]];
  const instant = (q) => {
    const labels = (h, dev, mount) => ({ instance: inst(h), device: `/dev/${dev}${h === "mac" || dev === "sda" ? 2 : 1}`, mountpoint: mount, fstype: "ext4" });
    if (q.startsWith("{__name__")) return homelab(now).map((x) => row(x.metric, x.v));
    if (q.startsWith("node_filesystem_size")) return volumes.map(([h, dev, , mount, size]) => row(labels(h, dev, mount), size));
    if (q.startsWith("node_filesystem_avail")) return volumes.map(([h, dev, , mount, size, used]) => row(labels(h, dev, mount), size * (1 - used)));
    if (q.startsWith("deriv(")) return volumes.map(([h, dev, , mount]) => row(labels(h, dev, mount), mount === "/DATA/Media" ? -60000 : 100));
    const dm = (dev) => ({ instance: inst("dell"), device: dev });
    if (q === "smartctl_device") return disks.map(([dev, model]) => row({ ...dm(dev), model_name: model }, 1));
    if (q.startsWith("smartctl_device_smart_status")) return disks.map(([dev]) => row(dm(dev), 1));
    if (q.startsWith("smartctl_device_temperature")) return disks.map(([dev, , , , , temp]) => row(dm(dev), temp));
    if (q.startsWith("smartctl_device_power_on")) return disks.map(([dev], i) => row(dm(dev), [33321600, 13899600, 47790000][i]));
    if (q.startsWith("smartctl_device_capacity")) return disks.map(([dev, , , size]) => row(dm(dev), size));
    return [];
  };
  const level = (q, t, host) => {
    const h = new Date(t).getHours(); const n = pseudo(t / 300000 + (host === "dell" ? 11 : 3));
    const name = /name="([^"]+)"/.exec(q)?.[1];
    const seed = name ? [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 17 : 0;
    if (q.includes("container_cpu")) return 1 + seed / 6 + 2 * bell(h, 3, 2) + 3 * n;
    if (q.includes("container_memory")) return 120 + seed * 15 + 5 * n;
    if (q.includes("node_cpu")) return 8 + 14 * bell(h, 20, 3) + 6 * n;
    if (q.includes("MemAvailable")) return 55 + 5 * n;
    if (q.includes("smartctl")) return 39 + 3 * bell(h, 15, 4) + n;
    if (q.includes("node_filesystem")) return 55 + (t - on(12, 1)) / DAYMS * 0.2;
    if (q.includes("node_load1")) return 0.4 + 0.9 * bell(h, 20, 3) + 0.3 * n;
    if (q.includes("coretemp")) return 55 + 12 * bell(h, 20, 3) + 5 * n;
    return 2 + 20 * bell(h, 20, 2) + 3 * n;
  };
  const range = (q, start, end, step) => {
    const times = [];
    for (let t = Math.max(start, Math.ceil((now - 15 * DAYMS) / step) * step); t <= Math.min(end, now); t += step) if (t < PROM_GAP[0] || t >= PROM_GAP[1]) times.push(t);
    const series = (metric, f, list = times) => ({ metric, values: list.map((t) => [t / 1000, String(f(t))]) });
    const down = (t) => t >= MAC_DOWN[0] && t < MAC_DOWN[1];
    if (q.startsWith("up{")) return Object.keys(IP).map((h) => series({ instance: inst(h) }, (t) => (h === "mac" && down(t) ? 0 : 1)));
    if (q === "node_boot_time_seconds") return Object.keys(IP).map((h) => series({ instance: inst(h) }, (t) => (h === "mac" && t >= MAC_DOWN[1] ? MAC_DOWN[1] / 1000 : on(12, 2, 8) / 1000)));
    if (q.startsWith("{__name__")) {
      const byKey = new Map();
      for (const t of times) for (const x of homelab(t)) {
        const key = `${x.metric.__name__}|${x.metric.instance}`;
        if (!byKey.has(key)) byKey.set(key, { metric: x.metric, values: [] });
        byKey.get(key).values.push([t / 1000, String(x.v)]);
      }
      return [...byKey.values()];
    }
    if (q.startsWith("changes(")) return [["dell", "sonarr", on(12, 21, 3), 1], ["mac", "hub", on(12, 23, 14), 2]].map(([h, name, t, v]) => series({ instance: `${IP[h]}:8080`, name }, () => v, [Math.floor(t / step) * step]));
    const fn = /^(avg|min|max)_over_time/.exec(q)?.[1];
    const host = q.includes("192\\\\.168\\\\.68\\\\.110") ? "dell" : "mac";
    const list = host === "mac" && !q.includes("container_") ? times.filter((t) => !down(t)) : times;
    return [series({}, (t) => Math.round(level(q, t, host) * (fn === "min" ? 0.85 : fn === "max" ? 1.25 : 1) * 100) / 100, list)];
  };
  return async (url) => {
    if (kind === "error") throw new Error("fixture failure");
    const u = new URL(url); const q = u.searchParams.get("query");
    let result = [];
    if (kind !== "empty") {
      result = u.pathname.endsWith("query_range")
        ? range(q, Number(u.searchParams.get("start")) * 1000, Number(u.searchParams.get("end")) * 1000, Number(u.searchParams.get("step")) * 1000)
        : instant(q);
    }
    return { json: async () => ({ status: "success", data: { result } }) };
  };
}

function fakeDocker(kind) {
  const m = scenario(kind).machines;
  const fail = () => { throw new Error("fixture failure"); };
  return {
    stats: async () => (kind === "error" ? fail() : kind === "empty" ? [] : m.machines.map((x) => ({ batteryPct: x.name === "mac" ? 76 : 100, onAc: true, ...x }))),
    containers: async () => (kind === "error" ? fail() : kind === "empty" ? [] : m.containers.map((c, i) => (c.error ? c : { protected: PROTECTED_CONTAINERS.has(c.name), created: on(12, 1, 12) + i * H, version: "1.2.3", ports: i % 2 ? [] : [8080 + i], ...c }))),
  };
}

const apiCache = new Map();
export function fixtureApi(panel, machineSpecs, name) {
  const kind = known(name);
  const now = fixtureNow();
  const key = `${kind}|${Math.floor(now / MIN)}`;
  if (apiCache.has(key)) return apiCache.get(key);
  const api = createApi({
    ha: fakeSourcesHa(kind, now, panel), panel, prometheusUrl: "http://prometheus.fixture", fetchImpl: fakeProm(kind, now),
    docker: fakeDocker(kind), machineSpecs, features: fixtureFeatures(panel, machineSpecs, kind), now: () => now,
  });
  apiCache.set(key, api);
  if (apiCache.size > 12) apiCache.delete(apiCache.keys().next().value);
  return api;
}
