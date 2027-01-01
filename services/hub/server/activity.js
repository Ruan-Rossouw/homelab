// The "needs attention" list and the activity feed. The feed is built from an
// allowlist: power cuts, the geyser, automations, machines, containers and
// jobs. No people and no places: automations about someone arriving or
// leaving are left out, and logbook text is never passed through.
import { MIN, HOUR, DAY } from "./time.js";
import { isInverterEntity, PRESENCE } from "./policy.js";
import { machineName } from "./system.js";

const QUIET = /^automation\.(wall_panel_|.*_verify_|remember_)/;

export function feedAutomations(states) {
  return Object.keys(states).filter((id) => id.startsWith("automation.") && !isInverterEntity(id)
    && !QUIET.test(id) && !PRESENCE.test(`${id} ${states[id].attributes?.friendly_name || ""}`)).sort();
}

// What started a run, as a category. The logbook's own text can name people
// and places, so it is only read, never shown.
export function triggerKind(source = "") {
  if (/person|zone|device_tracker/.test(source)) return null;
  if (/schedule\./.test(source)) return "on schedule";
  if (/timer/.test(source)) return "by the timer";
  if (/time/.test(source)) return "at a set time";
  return source ? "by a change in the house" : null;
}

const STOPPED = { exited: "has stopped", dead: "has stopped", created: "has not started" };
const fmtMin = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`);

export class Activity {
  constructor({ src, e, energy, system, overdue, now }) { Object.assign(this, { src, e, energy, system, overdue, now }); }

  async events() {
    return this.src.cache.get("activity", 30000, async () => {
      const autos = feedAutomations(this.src.states);
      const names = Object.fromEntries(autos.map((id) => [id, this.src.states[id].attributes?.friendly_name || id]));
      const missing = [];
      const part = (name, p) => p.catch(() => { missing.push(name); return null; });
      const [cuts, geyser, log, down, restarts, jobs] = await Promise.all([
        part("outages", this.energy.outages()),
        part("geyser", this.energy.geyserLog()),
        part("automations", autos.length ? this.src.logbook(autos) : Promise.resolve([])),
        part("machines", this.system.downtime()),
        part("containers", this.system.restarts()),
        part("jobs", this.system.jobs()),
      ]);
      const out = [];
      const add = (at, type, title, detail, item, severity = "info", extra = {}, t = Math.floor(at)) => out.push({ id: `${type}-${Math.floor(t / 1000)}-${item}`, t, type, title, detail, item, severity, ...extra });
      for (const o of cuts || []) {
        add(o.start, "cut", "Power cut started", o.precision === "hour" ? "time is to the hour" : null, `outage:${o.id}`, "bad");
        if (!o.ongoing) add(o.end, "restored", "Power came back", `after ${o.precision === "hour" ? "about " : ""}${fmtMin(o.minutes)}`, `outage:${o.id}`, "good", { durationMs: o.minutes * MIN });
      }
      for (const g of geyser || []) add(g.t, "geyser", g.on ? "Geyser switched on" : "Geyser switched off", g.by, "geyser");
      for (const x of log || []) {
        if (!names[x.entity_id] || !x.message || x.state !== undefined) continue;
        add(x.t, "automation", names[x.entity_id], ["ran", triggerKind(x.source)].filter(Boolean).join(" "), `automation:${x.entity_id.slice(11)}`, /alert_/.test(x.entity_id) ? "warn" : "info");
      }
      for (const [name, d] of Object.entries(down || {})) {
        for (const p of d.periods) {
          if (p.state !== "down") continue;
          add(p.from, "machine-down", `${machineName(name)} stopped answering`, null, `machine:${name}`, "bad");
          if (!p.ongoing) add(p.to, "machine-up", `${machineName(name)} answering again`, `after ${fmtMin(Math.round((p.to - p.from) / MIN))}`, `machine:${name}`, "good", { durationMs: p.to - p.from });
        }
        for (const t of d.startups) add(t, "startup", `${machineName(name)} started up`, null, `machine:${name}`);
      }
      for (const r of restarts || []) add(r.t, "restart", `${r.name} restarted`, `${machineName(r.host)}${r.count > 1 ? `, ${r.count} times` : ""}`, `container:${r.host}:${r.name}`, "warn");
      for (const j of jobs || []) {
        // The health checks run every few minutes; their runs are not news.
        if (!j.id.startsWith("health-")) for (const t of j.runs) add(t, "job", `${j.title} ${j.lastRunLabel === "Last run" ? "ran" : "succeeded"}`, null, `job:${j.id}`, "good");
        for (const d of j.days) if (d.status === "failed") add(d.t, "job-failed", `${j.title} failed`, "some time that day", `job:${j.id}`, "bad");
      }
      return { events: out.sort((a, b) => b.t - a.t), missing };
    });
  }

  async page({ before = null, limit = 50, item = null, type = null } = {}) {
    const { events, missing } = await this.events();
    const list = events.filter((x) => (before === null || x.t < before) && (!item || x.item === item || (item === "grid" && x.item.startsWith("outage:"))) && (!type || x.type === type));
    const page = list.slice(0, limit);
    return { events: page, next: list.length > limit ? page.at(-1).t : null, missing };
  }

  // ---- needs attention -------------------------------------------------------
  async attention() {
    const n = this.now(); const src = this.src; const e = this.e;
    const out = []; const missing = [];
    const add = (id, severity, title, detail, item, since = null) => out.push({ id, severity, title, detail, item, since });
    const part = async (name, f) => { try { await f(); } catch { missing.push(name); } };

    await part("house", async () => {
      const grid = src.state(e.grid);
      if (!grid || grid.state === "unavailable" || grid.state === "unknown") add("grid-unknown", "warn", "Grid state unknown", "The inverter is not reporting.", "grid");
      else if (grid.state === "off") add("grid-off", "bad", "Power cut", `Battery at ${src.value(e.soc) ?? "?"}%`, "grid", Date.parse(grid.last_changed) || null);
      const soc = src.value(e.soc);
      if (soc !== null && soc < 25) add("battery-low", "bad", "Battery low", `${soc}% left`, "battery");
      for (const [id, key] of [["fault", "faultText"], ["warning", "warningText"]]) {
        const v = src.state(e[key])?.state;
        if (v && !/^(no (faults|warnings)|unknown|unavailable|none|ok)$/i.test(v)) add(`inverter-${id}`, id === "fault" ? "bad" : "warn", `Inverter ${id}`, String(v).slice(0, 120), "inverter");
      }
      const sw = src.state(e.geyserSwitch);
      const on = Date.parse(sw?.last_changed);
      if (sw?.state === "on" && grid?.state !== "off" && n - on > 3 * HOUR) add("geyser-long", "warn", "Geyser on for a long time", `on for ${fmtMin(Math.round((n - on) / MIN))}`, "geyser", on);
    });

    await part("machines", async () => {
      for (const m of await this.system.machineStats()) {
        const who = machineName(m.name); const item = `machine:${m.name}`;
        if (!m.up) add(`down-${m.name}`, "bad", `${who} is not answering`, null, item);
        if (m.tempC >= 90) add(`hot-${m.name}`, "warn", `${who} is running hot`, `${Math.round(m.tempC)} °C`, item);
        if (m.memUsedPct >= 92) add(`memory-${m.name}`, "warn", `${who} memory almost full`, `${Math.round(m.memUsedPct)}% used`, item);
      }
    });

    await part("disks", async () => {
      for (const d of await this.system.disks()) {
        const item = `disk:${d.id}`;
        if (d.smart === "failing") add(`smart-${d.id}`, "bad", `${d.title}: disk health check failing`, d.model, item);
        if (d.usedPct >= 85) add(`full-${d.id}`, d.usedPct >= 95 ? "bad" : "warn", `${d.title} is ${Math.round(d.usedPct)}% full`, d.daysToFull ? `about ${d.daysToFull} days left at the current rate (estimate)` : null, item);
        else if (d.daysToFull !== null && d.daysToFull < 30) add(`filling-${d.id}`, "warn", `${d.title} is filling up`, `about ${d.daysToFull} days left at the current rate (estimate)`, item);
      }
    });

    await part("jobs", async () => {
      for (const j of await this.system.jobs()) {
        const item = `job:${j.id}`;
        const ago = j.lastRun ? Math.floor((n - j.lastRun) / HOUR) : null;
        const when = ago === null ? null : `${j.lastRunLabel}: ${ago < 48 ? `${ago} hours` : `${Math.floor(ago / 24)} days`} ago`;
        if (j.state === "failed") add(`job-${j.id}`, "bad", `${j.title} failed`, when, item);
        if (j.state === "stale") add(`job-${j.id}`, "warn", `${j.title} has not run lately`, when, item);
        if (j.state === "warning") add(`job-${j.id}`, "warn", `${j.title} found something`, j.counts.filter((c) => c.value > 0 && /failing|Critical|Suspicious|Unexpected/.test(c.label)).map((c) => `${c.label}: ${c.value}`).join(", "), item);
      }
    });

    await part("hosts", async () => {
      for (const [h, f] of Object.entries(await this.system.flags())) {
        const who = machineName(h); const item = `machine:${h}`;
        if (f.homelab_systemd_failed_units > 0) add(`units-${h}`, "warn", `${who}: ${f.homelab_systemd_failed_units} failed service(s)`, null, item);
        if (f.homelab_disk_errors_last_hour > 0) add(`diskerr-${h}`, "bad", `${who}: disk errors in the last hour`, null, item);
        const key = f.homelab_tailscale_key_expiry_timestamp_seconds * 1000;
        if (key && key - n < 30 * DAY) add(`tailscale-${h}`, "warn", `${who}: Tailscale key expires soon`, `in ${Math.max(0, Math.floor((key - n) / DAY))} days`, item);
        if (f.homelab_restart_required > 0) add(`startup-${h}`, "info", `${who} needs a restart to finish updates`, null, item);
        if (f.homelab_apt_upgradable_packages > 0) add(`apt-${h}`, "info", `${who}: ${f.homelab_apt_upgradable_packages} package updates waiting`, null, item);
        if (f.homelab_vps_containers_not_running > 0) add("vps-containers", "bad", "VPS: containers not running", `${f.homelab_vps_containers_not_running}`, item);
        if (f.homelab_vps_failed_units > 0) add("vps-units", "warn", "VPS: failed services", `${f.homelab_vps_failed_units}`, item);
        if (f.homelab_vps_disk_used_percent >= 85) add("vps-disk", "warn", `VPS disk is ${f.homelab_vps_disk_used_percent}% full`, null, item);
        if (f.homelab_vps_restart_required > 0) add("vps-startup", "info", "VPS needs a restart to finish updates", null, item);
      }
    });

    await part("containers", async () => {
      for (const c of await this.system.containerList()) {
        if (c.error) { add(`docker-${c.host}`, "warn", `${machineName(c.host)}: Docker did not answer`, null, `machine:${c.host}`); continue; }
        const item = `container:${c.host}:${c.name}`;
        if (c.health === "unhealthy") add(`unhealthy-${c.host}-${c.name}`, "bad", `${c.name} is unhealthy`, machineName(c.host), item);
        // One that ended cleanly days ago was stopped on purpose.
        else if (c.state !== "running") add(`stopped-${c.host}-${c.name}`, /^Exited \(0\) .*(days?|weeks?|months?|years?) ago/.test(c.status) ? "info" : "warn", `${c.name} ${STOPPED[c.state] || `is ${c.state}`}`, c.status, item);
      }
    });

    await part("lists", async () => {
      const over = await this.overdue();
      if (over.count) add("overdue", "info", `${over.count} overdue ${over.count === 1 ? "item" : "items"}`, over.names.slice(0, 3).join(", "), `list:${over.list}`);
    });

    await part("data", async () => {
      const cov = await this.energy.coverage();
      const recent = cov.gaps.filter((g) => g.to > n - 7 * DAY);
      const hours = recent.reduce((a, g) => a + (g.to - Math.max(g.from, n - 7 * DAY)) / HOUR, 0);
      if (hours >= 2) add("data-gap", "info", "Gap in the house data", `${Math.round(hours)} hours missing in the last 7 days`, "grid", recent.at(-1).from);
    });

    const rank = { bad: 0, warn: 1, info: 2 };
    out.sort((a, b) => rank[a.severity] - rank[b.severity]);
    return { t: n, count: out.filter((x) => x.severity !== "info").length, items: out, missing };
  }
}
