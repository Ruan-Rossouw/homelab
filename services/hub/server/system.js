// Machines, disks, containers, backup/scan/audit jobs, downtime, and the
// "needs attention" list. From Prometheus (homelab_* metrics come from the
// host-health, backup and scan scripts) and the Docker guard. Security jobs
// report counts only: no addresses, domains or report text.
import { MIN, HOUR, DAY, dayStart, round } from "./time.js";
import { bad } from "./validate.js";

const DOWNTIME_STEP = 300;
const JOB_DAYS = 14;
// Downtime and restarts look back this far (graphs go further; see series.js).
const HISTORY_DAYS = 15;

// Each job: which metric says it failed, which holds its last run, and counts.
const JOBS = [
  { id: "backup", title: "Backup", on: "mac", failed: "homelab_backup_failed", success: "homelab_backup_last_success_timestamp_seconds", staleH: 36 },
  { id: "backrest", title: "Backrest backup", on: "dell", success: "homelab_backrest_last_success_timestamp_seconds", staleH: 36, counts: { "Errors in 7 days": "homelab_backrest_errors_last_7d" } },
  { id: "vps-backup", title: "VPS backup pull", on: "mac", ok: "homelab_vps_pull_backup_success", success: "homelab_vps_pull_backup_last_success_timestamp_seconds", staleH: 36 },
  { id: "restore-test", title: "Restore test", on: "mac", failed: "homelab_restore_test_failed", success: "homelab_restore_test_last_success_timestamp_seconds", staleH: 40 * 24 },
  { id: "deploy-mac", title: "Auto-deploy (Mac)", on: "mac", failed: "homelab_deploy_failed" },
  { id: "deploy-dell", title: "Auto-deploy (Dell)", on: "dell", failed: "homelab_deploy_failed" },
  { id: "health-mac", title: "Host health check (Mac)", on: "mac", run: "homelab_host_health_last_run_timestamp_seconds", staleH: 2 },
  { id: "health-dell", title: "Host health check (Dell)", on: "dell", run: "homelab_host_health_last_run_timestamp_seconds", staleH: 2 },
  { id: "security-scan", title: "Security scan", on: "mac", run: "homelab_scan_last_run_timestamp_seconds", staleH: 9 * 24, counts: { "Exposure checks failing": "homelab_scan_exposure_failures", "Critical fixable": "homelab_scan_critical_fixable", "High fixable": "homelab_scan_high_fixable" }, warn: ["homelab_scan_exposure_failures", "homelab_scan_critical_fixable"] },
  { id: "access-audit", title: "Access audit", on: "mac", run: "homelab_audit_last_run_timestamp_seconds", staleH: 9 * 24, counts: { "Requests in 24 h": "homelab_audit_requests_24h", "Blocked in 24 h": "homelab_audit_blocked_4xx_24h", "CrowdSec alerts": "homelab_audit_crowdsec_alerts_24h", "Logins in 24 h": "homelab_audit_logins_24h", "New login sources": "homelab_audit_new_login_sources", "Suspicious successes": "homelab_audit_suspicious_success", "Unexpected SSH": "homelab_audit_unexpected_ssh" }, warn: ["homelab_audit_suspicious_success", "homelab_audit_unexpected_ssh"] },
];

// The 14-day blocks need only these series, not every homelab_ metric.
const JOB_RANGE = `{__name__=~"${[...new Set(JOBS.flatMap((j) => [j.failed, j.ok, j.success, j.run]).filter(Boolean))].join("|")}"}`;

const NAMES = { mac: "Mac", dell: "Dell" };
export const machineName = (n) => NAMES[n] || n;

export class System {
  constructor({ src, docker, machines, watcher, now }) {
    Object.assign(this, { src, docker, now });
    // The machine Prometheus runs on: while it is cut off, it cannot tell
    // whether the others are up.
    this.watcher = watcher;
    this.machines = machines; // { name: ip }
    this.byIp = Object.fromEntries(Object.entries(machines).map(([n, ip]) => [ip, n]));
  }

  host(metric) { return this.byIp[String(metric.instance || "").split(":")[0]] || null; }

  // ---- machines --------------------------------------------------------------
  machineStats() { return this.src.cache.get("machines", 10000, () => this.docker.stats()); }
  containerList() { return this.src.cache.get("containers", 10000, () => this.docker.containers()); }
  // Forget the cached list after a start, stop or restart.
  changed() { this.src.cache.map.delete("containers"); }

  async downtime() {
    const n = this.now();
    const [up, boot] = await Promise.all([
      this.src.promRange('up{job="node-exporter"}', n - HISTORY_DAYS * DAY, n, DOWNTIME_STEP),
      this.src.promRange("node_boot_time_seconds", n - HISTORY_DAYS * DAY, n, 900),
    ]);
    const out = {};
    for (const name of Object.keys(this.machines)) {
      const values = up.find((s) => this.host(s.metric) === name)?.values || [];
      const periods = [];
      let upCount = 0;
      for (let i = 0; i < values.length; i++) {
        const [t, v] = values[i];
        if (v === 1) upCount++;
        const prev = values[i - 1];
        const last = periods.at(-1);
        // no samples at all: Prometheus itself was not recording
        if (prev && t - prev[0] > 2 * DOWNTIME_STEP * 1000) periods.push({ from: prev[0] + DOWNTIME_STEP * 1000, to: t, state: "nodata" });
        if (v === 0) {
          if (last && last.state === "down" && prev && last.to === prev[0] + DOWNTIME_STEP * 1000) { last.to = t + DOWNTIME_STEP * 1000; last.samples++; } else periods.push({ from: t, to: t + DOWNTIME_STEP * 1000, state: "down", samples: 1 });
        }
      }
      const boots = [...new Set((boot.find((s) => this.host(s.metric) === name)?.values || []).map((v) => Math.round(v[1] / 60) * 60000))].sort((a, b) => b - a);
      periods.forEach((p) => { p.to = Math.min(p.to, n); });
      out[name] = {
        coverageFrom: values[0]?.[0] ?? null,
        upCount,
        periods: periods.map((p) => ({ ...p, ongoing: p.to >= n })).reverse(),
        // start-up times inside the window (from the boot time metric)
        startups: boots.filter((t) => t > n - HISTORY_DAYS * DAY),
      };
    }
    const blind = out[this.watcher]?.periods.filter((p) => p.state === "down") || [];
    for (const [name, d] of Object.entries(out)) {
      if (name === this.watcher) continue;
      for (const p of d.periods) {
        const overlap = blind.reduce((a, b) => a + Math.max(0, Math.min(p.to, b.to) - Math.max(p.from, b.from)), 0);
        if (p.state === "down" && overlap > 0.5 * (p.to - p.from)) p.state = "nodata";
      }
    }
    // Up as a share of the samples that say something: time nobody could see is
    // not time down.
    for (const d of Object.values(out)) {
      const downCount = d.periods.reduce((a, p) => a + (p.state === "down" ? p.samples : 0), 0);
      d.upPct = d.upCount + downCount ? round((100 * d.upCount) / (d.upCount + downCount), 2) : null;
      delete d.upCount;
      for (const p of d.periods) delete p.samples;
    }
    return out;
  }

  // ---- disks -----------------------------------------------------------------
  async disks() {
    return this.src.cache.get("disks", MIN, async () => {
      const real = 'fstype=~"ext4|xfs|btrfs|ntfs3|ntfs|exfat|fuseblk"';
      const [size, avail, week, dev, status, temp, hours, capacity] = await Promise.all([
        this.src.promNow(`node_filesystem_size_bytes{${real}}`),
        this.src.promNow(`node_filesystem_avail_bytes{${real}}`),
        this.src.promNow(`deriv(node_filesystem_avail_bytes{${real}}[7d])`),
        this.src.promNow("smartctl_device"),
        this.src.promNow("smartctl_device_smart_status"),
        this.src.promNow('smartctl_device_temperature{temperature_type="current"}'),
        this.src.promNow("smartctl_device_power_on_seconds"),
        this.src.promNow("smartctl_device_capacity_bytes"),
      ]);
      const key = (m) => `${m.instance}|${m.mountpoint}`;
      const map = (list, f) => new Map(list.map((r) => [f(r.metric), Number(r.value[1])]));
      const free = map(avail, key); const slope = map(week, key);
      const volumes = size.filter((r) => Number(r.value[1]) > 0 && this.host(r.metric)).map((r) => {
        const m = r.metric; const total = Number(r.value[1]); const left = free.get(key(m)); const s = slope.get(key(m));
        const days = s < 0 ? Math.round(left / -s / 86400) : null;
        return {
          host: this.host(m), device: String(m.device).replace("/dev/", ""), mount: m.mountpoint, fstype: m.fstype,
          sizeBytes: total, freeBytes: left ?? null, usedPct: left === undefined ? null : round((1 - left / total) * 100, 1),
          daysToFull: days !== null && days < 3650 ? days : null,
        };
      });
      const dk = (m) => `${m.instance}|${m.device}`;
      const st = map(status, dk); const tp = map(temp, dk); const on = map(hours, dk); const cap = map(capacity, dk);
      const out = dev.filter((r) => this.host(r.metric)).map((r) => {
        const m = r.metric; const host = this.host(m);
        const mine = volumes.filter((v) => v.host === host && v.device.startsWith(m.device));
        return {
          id: `${host}-${m.device}`, host, device: m.device, model: m.model_name || null,
          title: mine[0] ? `${machineName(host)} ${mine[0].mount === "/" ? "system disk" : mine[0].mount}` : `${machineName(host)} ${m.device}`,
          smart: st.has(dk(m)) ? (st.get(dk(m)) === 1 ? "passed" : "failing") : null,
          tempC: tp.get(dk(m)) ?? null, powerOnHours: on.has(dk(m)) ? Math.round(on.get(dk(m)) / 3600) : null,
          sizeBytes: cap.get(dk(m)) ?? null, volumes: mine,
        };
      });
      // Volumes on disks without SMART data (the Mac's).
      for (const v of volumes) {
        if (out.some((d) => d.volumes.includes(v))) continue;
        const id = `${v.host}-${v.device.replace(/[^\w]/g, "")}`;
        const same = out.find((d) => d.id === id);
        if (same) same.volumes.push(v);
        else out.push({ id, host: v.host, device: v.device, model: null, title: `${machineName(v.host)} ${v.mount === "/" ? "system disk" : v.mount}`, smart: null, tempC: null, powerOnHours: null, sizeBytes: v.sizeBytes, volumes: [v] });
      }
      // A boot partition on its own is not a disk worth listing.
      return out.map((d) => {
        const main = [...d.volumes].sort((a, b) => b.sizeBytes - a.sizeBytes)[0];
        return { ...d, usedPct: main?.usedPct ?? null, freeBytes: main?.freeBytes ?? null, daysToFull: main?.daysToFull ?? null, mount: main?.mount ?? null };
      }).sort((a, b) => a.id.localeCompare(b.id));
    });
  }

  // The PromQL behind /api/series/disk:<id>:<used|temp>.
  async diskQuery(id, what) {
    const d = (await this.disks()).find((x) => x.id === id);
    if (!d) return null;
    const i = `${this.machines[d.host].replace(/\./g, "\\\\.")}(:.*)?`;
    if (what === "temp") return { label: "Disk temperature", unit: "°C", query: `max(smartctl_device_temperature{temperature_type="current",instance=~"${i}",device="${d.device.replace(/[^\w]/g, "")}"})` };
    const sel = `instance=~"${i}",mountpoint="${String(d.mount).replace(/[\\"]/g, "\\$&")}"`;
    return { label: `Used on ${d.mount}`, unit: "%", query: `max((1 - node_filesystem_avail_bytes{${sel}} / node_filesystem_size_bytes{${sel}}) * 100)` };
  }

  // ---- jobs ------------------------------------------------------------------
  _homelabRange() {
    const n = this.now();
    return this.src.promRange(JOB_RANGE, n - JOB_DAYS * DAY, n, 900);
  }

  async jobs() {
    const n = this.now();
    const [now, range] = await Promise.all([this.src.promNow('{__name__=~"homelab_.*"}'), this._homelabRange()]);
    return JOBS.filter((j) => this.machines[j.on]).map((j) => {
      const find = (list, name) => list.find((r) => r.metric.__name__ === name && this.host(r.metric) === j.on);
      const value = (name) => { const r = name && find(now, name); return r ? Number(r.value[1]) : null; };
      const stamp = value(j.success) ?? value(j.run);
      const lastRun = stamp ? stamp * 1000 : null;
      let failedNow = null;
      if (j.failed) failedNow = value(j.failed) === null ? null : value(j.failed) > 0;
      if (j.ok) failedNow = value(j.ok) === null ? null : value(j.ok) === 0;
      const stale = j.staleH && lastRun !== null && n - lastRun > j.staleH * HOUR;
      const warn = (j.warn || []).some((m) => value(m) > 0);
      const known = failedNow !== null || lastRun !== null;
      const state = !known ? "unknown" : failedNow ? "failed" : stale ? "stale" : warn ? "warning" : "ok";
      // one block per day, oldest first
      const flag = j.failed || j.ok; const stampName = j.success || j.run;
      const flags = flag ? find(range, flag)?.values || [] : [];
      const stamps = stampName ? find(range, stampName)?.values || [] : [];
      const runs = [...new Set(stamps.map((v) => v[1] * 1000))].filter((t) => t > n - JOB_DAYS * DAY).sort((a, b) => b - a);
      const days = [];
      for (let k = JOB_DAYS - 1; k >= 0; k--) {
        const a = dayStart(n, -k); const b = dayStart(a, 1);
        // A success that day clears what was left over from the run before it.
        const ran = j.success ? runs.findLast((t) => t >= a && t < b) : undefined; // newest first: the day's earliest
        const f = flags.filter(([t]) => t >= a && t < b && (ran === undefined || t >= ran + 2 * MIN));
        const seen = f.length || stamps.some(([t]) => t >= a && t < b);
        let status = "nodata";
        if (seen) status = f.some(([, v]) => (j.ok ? v === 0 : v > 0)) ? "failed" : flag || ran !== undefined || runs.some((t) => t >= a && t < b) ? "ok" : "none";
        days.push({ t: a, status });
      }
      return {
        id: j.id, title: j.title, host: j.on, state, lastRun, lastRunLabel: j.success ? "Last success" : "Last run",
        staleAfterHours: j.staleH || null, timed: !!stampName,
        counts: Object.entries(j.counts || {}).map(([label, m]) => ({ label, value: value(m) })).filter((c) => c.value !== null),
        days, runs: runs.slice(0, 30),
      };
    }).filter((j) => j.state !== "unknown");
  }

  // ---- restarts ----------------------------------------------------------------
  async restarts() {
    const n = this.now();
    // evaluated at each local midnight and once for today
    const res = await this.src.promRange('changes(container_start_time_seconds{name!=""}[1h]) > 0', n - HISTORY_DAYS * DAY, n, 3600);
    const out = [];
    for (const s of res) {
      const host = this.host(s.metric);
      if (!host) continue;
      for (const [t, v] of s.values) out.push({ t, host, name: s.metric.name, count: Math.round(v) });
    }
    return out.sort((a, b) => b.t - a.t);
  }

  // ---- host facts for the attention list -------------------------------------
  async flags() {
    const res = await this.src.promNow('{__name__=~"homelab_.*"}');
    const out = {};
    for (const r of res) { const h = this.host(r.metric); if (h) (out[h] ||= {})[r.metric.__name__] = Number(r.value[1]); }
    return out;
  }
}

export const checkMachine = (machines, name) => { if (!Object.hasOwn(machines, name)) throw bad("unknown machine", 404); return name; };
