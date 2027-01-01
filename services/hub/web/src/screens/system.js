// System: what needs attention, machines, disks, jobs, containers, the event
// log and settings.
import { esc } from "../core/dom.js";
import { use, status } from "../core/api.js";
import { clock, when, midWhen, num, val, dur, size, plural } from "../core/format.js";
import { link, withQuery, itemLink } from "../core/router.js";
import { row, rows, card, tag, note, pad, pending, missing, empty, btn, usage, value } from "../ui/parts.js";
import { attentionRow, activityRow } from "./common.js";
import { stateTag } from "./item.js";

const SYSTEM = "/api/system";
const bad = (c) => !!c.error || c.state !== "running" || c.health === "unhealthy";

const containerRow = (c) => (c.error ? row({ key: `err-${c.host}`, icon: "warn", title: `${c.host}: Docker did not answer`, sub: c.error })
  : row({ key: `${c.host}-${c.name}`, to: link("system", "container", c.host, c.name), icon: "box", title: c.name, sub: [c.host === "dell" ? "Dell" : c.host === "mac" ? "Mac" : c.host, c.cpuPct !== undefined && c.cpuPct !== null ? `CPU ${num(c.cpuPct)}%` : null, c.memMb !== undefined && c.memMb !== null ? `${num(c.memMb, 0)} MB` : c.status].filter(Boolean).join(" · "), extra: stateTag(c.health === "unhealthy" ? "unhealthy" : c.state) }));
const sorted = (list) => [...list].sort((a, b) => bad(b) - bad(a) || String(a.name || "").localeCompare(String(b.name || "")));

export function system() {
  const e = use(SYSTEM, 30000); const s = e.data;
  const a = use("/api/attention", 60000).data;
  if (!s) return { title: "System", crumb: "Machines and services", body: pending(e, SYSTEM) };
  let body = missing(s.missing, SYSTEM);
  const mine = (a?.items || []).filter((x) => /^(machine|disk|job|container):/.test(x.item));
  if (a) body += card("Needs attention", mine.length ? rows(mine.slice(0, 4).map(attentionRow)) : '<div class="body">Nothing here needs attention.</div>', { to: link("today", "attention"), more: "All" });
  if (s.machines) body += card("Machines", rows(s.machines.map((m) => row({ key: m.name, to: link("system", "machine", m.name), icon: "server", tone: "sys", title: m.name === "dell" ? "Dell" : m.name === "mac" ? "Mac" : m.name, sub: m.up ? `CPU ${num(m.cpuPct)}% · memory ${num(m.memUsedPct, 0)}% · ${num(m.tempC, 0)} °C · up ${dur(m.uptimeS / 60)}` : "Not answering", extra: stateTag(m.up ? "up" : "down") }))));
  if (s.disks) body += card("Disks", rows(s.disks.map((d) => row({ key: d.id, to: link("system", "disk", d.id), icon: "disk", tone: "sys", title: d.title, sub: [d.usedPct === null ? null : `${num(d.usedPct, 0)}% of ${size(d.sizeBytes)}`, d.tempC === null ? null : `${num(d.tempC, 0)} °C`, d.daysToFull ? `full in ~${d.daysToFull} days` : null].filter(Boolean).join(" · "), extra: d.smart ? stateTag(d.smart) : "" }))));
  if (s.jobs) body += card("Backups and jobs", rows(s.jobs.map((j) => row({ key: j.id, to: link("system", "job", j.id), icon: "clock", title: j.title, sub: j.lastRun ? `${j.lastRunLabel} ${midWhen(j.lastRun)}` : j.timed === false ? "Run times are not recorded" : "No run recorded", extra: stateTag(j.state) }))));
  if (s.containers) {
    const list = sorted(s.containers);
    const n = list.filter(bad).length;
    body += card("Containers", rows(list.slice(0, Math.max(4, n)).map(containerRow)), { to: link("system", "containers"), more: `All ${list.length}` });
  }
  if (s.machines) body += card("Graphs", rows(s.machines.flatMap((m) => [["cpu", "CPU"], ["memory", "memory"], ["disk", "system disk"], ["load", "load"], ["temp", "temperature"], ["netin", "network in"], ["netout", "network out"]].map(([k, l]) => row({ key: `${m.name}-${k}`, to: link("system", "metric", `machine:${m.name}:${k}`), icon: "server", title: `${m.name === "dell" ? "Dell" : "Mac"} ${l}` })))), { cls: "more-graphs" });
  body += card("More", rows([
    row({ to: link("system", "activity"), icon: "clock", title: "Activity", sub: "What happened, and when" }),
    row({ to: link("system", "uptime"), icon: "up", title: "Service uptime", sub: "Not connected yet" }),
    row({ to: link("system", "settings"), icon: "gear", title: "Settings", sub: "Appearance and sign out" }),
  ]));
  return { title: "System", crumb: s.machines ? `${plural(s.machines.length, "machine")} · ${plural(s.containers?.length || 0, "container")}` : "Machines and services", body };
}

export function containers({ filter }) {
  const e = use(SYSTEM, 30000); const s = e.data;
  if (!s?.containers) return { title: "Containers", crumb: "System", body: pending(e, SYSTEM) };
  const q = filter.trim().toLowerCase();
  const list = sorted(s.containers).filter((c) => !q || `${c.name} ${c.host} ${c.image} ${c.state} ${c.health || ""}`.toLowerCase().includes(q));
  let body = `<div class="wide" data-key="filter"><label class="sr" for="search">Search containers</label><input id="search" data-filter type="search" placeholder="Search containers" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(filter)}"></div>`;
  for (const host of [...new Set(list.map((c) => c.host))].sort()) {
    const here = list.filter((c) => c.host === host);
    body += card(`${host === "dell" ? "Dell" : host === "mac" ? "Mac" : host} · ${here.length}`, rows(here.map(containerRow)), { cls: "wide" });
  }
  if (!list.length) body += empty(q ? `No containers match “${filter}”.` : "No containers to show.");
  return { title: "Containers", crumb: "System", body };
}

const TYPES = [["", "Everything"], ["cut", "Power cuts"], ["geyser", "Geyser"], ["automation", "Automations"], ["restart", "Restarts"], ["job", "Jobs"], ["job-failed", "Job failures"], ["machine-down", "Machines down"]];
let older = 0;
export const moreActivity = () => { older++; };
export function activity({ r }) {
  const type = r.q.get("type") || "";
  const base = `/api/activity?limit=40${type ? `&type=${encodeURIComponent(type)}` : ""}`;
  const e = use(base); const d = e.data;
  const chips = `<div class="chips wide" role="group" aria-label="Show">${TYPES.map(([k, l]) => `<a class="chip" data-replace href="${withQuery({ type: k || null })}"${type === k ? ' aria-current="true"' : ""}>${l}</a>`).join("")}</div>`;
  if (!d) return { title: "Activity", crumb: "System", body: chips + pending(e, base) };
  let list = [...d.events]; let next = d.next;
  for (let i = 0; i < older && next; i++) {
    const more = use(`${base}&before=${next}`, 600000).data;
    if (!more) break;
    list = list.concat(more.events); next = more.next;
  }
  let body = chips + missing(d.missing, base);
  const days = new Map();
  for (const x of list) { const k = new Date(x.t).toDateString(); if (!days.has(k)) days.set(k, []); days.get(k).push(x); }
  for (const evs of days.values()) body += card(when(evs[0].t).replace(/ \d\d:\d\d$/, ""), rows(evs.map((x) => activityRow(x))), { cls: "wide" });
  if (!list.length) body += empty("Nothing recorded.");
  if (next) body += `<div class="wide">${btn("more-activity", "Load older")}</div>`;
  body += note("Events reach back about 10 days; power cuts come from long-term records.");
  return { title: "Activity", crumb: "System", body };
}

export function uptime() {
  return { title: "Service uptime", crumb: "System", body: empty("Not connected yet. The hub needs read-only access to Uptime Kuma before it can show response times and incidents.") };
}

export const theme = () => { try { return localStorage.getItem("hub-theme") || "auto"; } catch { return "auto"; } };
export function settings() {
  let body = card("Appearance", `<div class="body"><div class="seg" role="group" aria-label="Theme">${["auto", "light", "dark"].map((t) => `<button type="button" data-act="theme" data-v="${t}" aria-pressed="${theme() === t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</div></div>`, { cls: "wide" });
  body += card("This device", `<div class="body"><p class="prose">You are signed in with the admin token. Signing out removes it from this device.</p><div class="tools">${btn("refresh", "Refresh everything")}${btn("sign-out", "Sign out", { cls: "danger", ic: "lock" })}</div></div>`, { cls: "wide" });
  body += note(status.updated ? `Last updated ${clock(status.updated)}.` : "");
  return { title: "Settings", crumb: "System", body };
}
