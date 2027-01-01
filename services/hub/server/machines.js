// Machine and container stats from Prometheus, container state and actions
// from each machine's Docker proxy. Docker is only ever reached through a
// proxy that itself refuses everything but list/start/stop/restart.
import { PROTECTED_CONTAINERS } from "./policy.js";

export class Machines {
  constructor({ prometheusUrl, dockerHosts, dockerTokens = [], machines, fetchImpl = fetch, now = Date.now }) {
    this.now = now;
    this.prom = prometheusUrl.replace(/\/$/, "");
    this.docker = Object.fromEntries(dockerHosts.map((s) => s.split("=")).map(([n, u]) => [n, u.replace(/\/$/, "")]));
    this.tokens = Object.fromEntries(dockerTokens.map((s) => [s.slice(0, s.indexOf("=")), s.slice(s.indexOf("=") + 1)]));
    this.machines = machines.map((s) => s.split("=")).map(([name, ip]) => ({ name, ip }));
    this.f = fetchImpl;
  }

  _dockerInit(host, init = {}) {
    const t = this.tokens[host];
    return { ...init, headers: t ? { Authorization: `Bearer ${t}` } : {} };
  }

  async _q(query) {
    const r = await this.f(`${this.prom}/api/v1/query?query=${encodeURIComponent(query)}`, { signal: AbortSignal.timeout(8000) });
    const j = await r.json();
    if (j.status !== "success") throw new Error("prometheus query failed");
    return j.data.result;
  }

  async _byInstance(query) {
    const out = {};
    try { for (const r of await this._q(query)) out[r.metric.instance.split(":")[0]] = Number(r.value[1]); } catch { /* leave empty */ }
    return out;
  }

  async stats() {
    const [cpu, memTotal, memAvail, diskTotal, diskFree, load, boot, temp, up, battery, ac] = await Promise.all([
      this._byInstance('100 - avg by (instance) (rate(node_cpu_seconds_total{mode="idle"}[2m])) * 100'),
      this._byInstance("node_memory_MemTotal_bytes"),
      this._byInstance("node_memory_MemAvailable_bytes"),
      this._byInstance('node_filesystem_size_bytes{mountpoint="/"}'),
      this._byInstance('node_filesystem_avail_bytes{mountpoint="/"}'),
      this._byInstance("node_load1"),
      this._byInstance("node_boot_time_seconds"),
      this._byInstance('max by (instance) (node_hwmon_temp_celsius{chip=~".*coretemp.*"})'),
      this._byInstance('up{job="node-exporter"}'),
      this._byInstance("max by (instance) (node_power_supply_capacity)"),
      this._byInstance("max by (instance) (node_power_supply_online)"),
    ]);
    const now = this.now() / 1000;
    return this.machines.map(({ name, ip }) => ({
      name, ip,
      up: up[ip] === 1,
      cpuPct: round(cpu[ip]), load1: round(load[ip], 2),
      memUsedPct: memTotal[ip] ? round((1 - memAvail[ip] / memTotal[ip]) * 100) : null,
      memTotalGb: memTotal[ip] ? round(memTotal[ip] / 1e9, 1) : null,
      diskUsedPct: diskTotal[ip] ? round((1 - diskFree[ip] / diskTotal[ip]) * 100) : null,
      diskFreeGb: diskFree[ip] ? round(diskFree[ip] / 1e9, 0) : null,
      tempC: round(temp[ip]),
      uptimeS: boot[ip] ? Math.round(now - boot[ip]) : null,
      batteryPct: round(battery[ip], 0),
      onAc: ac[ip] === undefined ? null : ac[ip] === 1,
    }));
  }

  async containerUsage() {
    const [cpu, mem] = await Promise.all([
      this._q('sum by (instance, name) (rate(container_cpu_usage_seconds_total{name!=""}[2m])) * 100'),
      this._q('sum by (instance, name) (container_memory_working_set_bytes{name!=""})'),
    ].map((p) => p.catch(() => [])));
    const key = (r) => `${r.metric.instance.split(":")[0]}/${r.metric.name}`;
    const u = {};
    for (const r of cpu) (u[key(r)] ||= {}).cpuPct = round(Number(r.value[1]));
    for (const r of mem) (u[key(r)] ||= {}).memMb = round(Number(r.value[1]) / 1e6, 0);
    return u;
  }

  async containers() {
    const usage = await this.containerUsage();
    const ipOf = Object.fromEntries(this.machines.map((m) => [m.name, m.ip]));
    const out = [];
    await Promise.all(Object.entries(this.docker).map(async ([host, url]) => {
      try {
        const r = await this.f(`${url}/containers/json?all=1`, this._dockerInit(host, { signal: AbortSignal.timeout(8000) }));
        for (const c of await r.json()) {
          const name = (c.Names[0] || "").replace(/^\//, "");
          out.push({
            host, name, image: c.Image, state: c.State, status: c.Status,
            health: /\(unhealthy\)/.test(c.Status) ? "unhealthy" : /\(healthy\)/.test(c.Status) ? "healthy" : null,
            protected: PROTECTED_CONTAINERS.has(name),
            created: c.Created ? c.Created * 1000 : null,
            version: c.Labels?.["org.opencontainers.image.version"] || null,
            ports: [...new Set((c.Ports || []).map((p) => p.PublicPort).filter(Boolean))].sort((a, b) => a - b),
            ...(usage[`${ipOf[host]}/${name}`] || {}),
          });
        }
      } catch (e) {
        out.push({ host, error: "Docker on this machine did not answer" });
      }
    }));
    return out;
  }

  async act(host, name, action) {
    const url = this.docker[host];
    if (!url) throw Object.assign(new Error("unknown machine"), { status: 404 });
    if (PROTECTED_CONTAINERS.has(name) && action !== "restart") throw Object.assign(new Error("protected container"), { status: 403 });
    // Only act on a container that really is in the list, never on a made-up name.
    const list = await (await this.f(`${url}/containers/json?all=1`, this._dockerInit(host, { signal: AbortSignal.timeout(8000) }))).json();
    if (!list.some((c) => (c.Names[0] || "") === `/${name}`)) throw Object.assign(new Error("no such container"), { status: 404 });
    const r = await this.f(`${url}/containers/${encodeURIComponent(name)}/${action}`, this._dockerInit(host, { method: "POST", signal: AbortSignal.timeout(30000) }));
    if (!r.ok && r.status !== 304) throw Object.assign(new Error(`docker said ${r.status}`), { status: 502 });
    return { ok: true };
  }
}

function round(v, d = 1) { return Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null; }
