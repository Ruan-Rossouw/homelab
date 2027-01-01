// One screen for every other thing: its facts, history, events and actions.
// Driven by /api/items/{id}; a few kinds add a card of their own.
import { esc } from "../core/dom.js";
import { use, peek, post, refresh } from "../core/api.js";
import { clock, when, dayShort, dayNum, num, val, cap, ymd, dur, size } from "../core/format.js";
import { link, itemLink } from "../core/router.js";
import { row, rows, card, tag, value, kpis, note, pad, pending, missing, empty, btn, usage } from "../ui/parts.js";
import { chart } from "../ui/charts.js";
import { toast, confirmBox } from "../ui/dialog.js";
import { activityRow } from "./common.js";
import { chartSpec, seriesPath } from "./metric.js";

export const itemPath = (id) => `/api/items/${encodeURIComponent(id)}`;
const STATE = {
  up: ["good", "check", "Up"], down: ["bad", "warn", "Down"], passed: ["good", "check", "Healthy"], failing: ["bad", "warn", "Failing"],
  running: ["good", "check", "Running"], unhealthy: ["bad", "warn", "Unhealthy"], exited: ["bad", "warn", "Stopped"], restarting: ["warn", "warn", "Restarting"], paused: ["warn", "warn", "Paused"], created: ["warn", "warn", "Created"],
  ok: ["good", "check", "OK"], failed: ["bad", "warn", "Failed"], stale: ["warn", "warn", "Overdue"], warning: ["warn", "warn", "Found something"], unknown: ["", "info", "Unknown"],
  on: ["good", "check", "On"], off: ["", "info", "Off"],
};
export const stateTag = (s) => (s ? tag(...(STATE[s] || ["", "info", cap(s)])) : "");

// A "Last events" card that can page back.
const pages = new Map();
export function eventsCard(id, title = "Recent events", none = "No events recorded.") {
  const base = `${itemPath(id)}/events?limit=12`;
  const e = use(base, 60000);
  if (!e.data) return e.error ? "" : card(title, '<div class="body">Loading…</div>', { cls: "wide" });
  let list = [...e.data.events]; let next = e.data.next;
  for (let i = 0; i < (pages.get(id) || 0) && next; i++) {
    const more = use(`${base}&before=${next}`, 600000).data;
    if (!more) break;
    list = list.concat(more.events); next = more.next;
  }
  return card(title, (list.length ? rows(list.map((x) => activityRow(x, { self: true }))) : `<div class="body">${esc(none)}</div>`) + (next ? `<div class="body">${btn("more-events", "Load older", { data: { id } })}</div>` : ""), { cls: "wide" });
}
export const moreEvents = (id) => { pages.set(id, (pages.get(id) || 0) + 1); refresh((k) => k === "none"); };

function trend(itemId, s) {
  const path = seriesPath(s.id, "24h"); const d = use(path).data;
  const to = link("system", "metric", s.id);
  const title = `${s.label}, 24 hours`;
  if (!d) return card(title, '<div class="body"><div class="skel"></div></div>', { to, more: "History", cls: "half" });
  const sum = d.summary; const v = (x) => val(x, d.unit);
  return card(title, `<div class="body">${d.points.some((p) => p[1] !== null) ? chart(`t-${s.id}`, chartSpec(s.id, d)) : '<p class="nodata">No data in the last 24 hours.</p>'}<p class="note">Lowest ${esc(v(sum.min))} · average ${esc(v(sum.avg))} · highest ${esc(v(sum.max))}</p></div>`, { to, more: "History", cls: "half" });
}

const factRows = (facts) => rows(facts.filter((f) => f.value !== null && f.value !== undefined && f.value !== "").map((f) => row({ key: f.label, to: f.itemId ? itemLink(f.itemId) : null, title: f.label, val: f.unit === "time" ? when(f.value) : val(f.value, f.unit) })));

function actionButtons(d) {
  if (!d.actions.length) return "";
  return `<div class="tools">${d.actions.map((a) => btn("item-action", a.label, { cls: a.id === "stop" ? "danger" : a.id === "run" || a.id === "start" ? "primary" : "", data: { item: d.id, action: a.id } })).join("")}</div>`;
}

const DONE = { start: "starting", stop: "stopping", restart: "restarting" };
export function runAction(itemId, actionId) {
  const d = peek(itemPath(itemId));
  const a = d?.actions.find((x) => x.id === actionId);
  if (!a) return;
  const go = async () => {
    if (DONE[a.id]) toast(`${d.title}: ${DONE[a.id]}…`);
    try {
      await post(a.url, a.body);
      toast(DONE[a.id] ? `${d.title}: ${a.id} sent` : `${d.title}: done`);
    } catch (e) { if (e.status !== 401) toast(e.message, true); }
    setTimeout(() => refresh((k) => k.startsWith("/api/")), 1200);
  };
  if (!a.confirm && a.id !== "off") return go();
  const what = { restart: "It will be briefly unavailable.", stop: "It will stop until you start it again.", off: "It will stop running until you turn it on again.", run: "It does exactly what it does at home." };
  return confirmBox(`${a.label} ${d.title}?`, what[a.id] || "This takes effect at once.", a.label, go, a.id === "stop" || a.id === "off");
}

const CRUMB = { machine: "Machine", disk: "Disk", container: "Container", job: "Job", automation: "Automation", script: "Script" };
export function item(id) {
  const path = itemPath(id); const e = use(path, 30000); const d = e.data;
  const kind = id.split(":")[0];
  const crumb = CRUMB[kind] || "Item";
  if (!d) return { title: id.split(":").at(-1), crumb, body: pending(e, path) };
  const n = d.now;
  let head = ""; let big = ""; let unit = "";
  if (kind === "machine") { head = "Processor now"; big = num(n.value); unit = "% CPU"; } else if (kind === "disk") { head = "Used"; big = num(n.value); unit = "%"; } else if (kind === "container") { head = "Memory in use"; big = n.value === null ? "–" : num(n.value, 0); unit = n.value === null ? "" : "MB"; } else if (kind === "job" && d.data.timed === false) { head = "Status"; big = d.data.state === "failed" ? "Failing" : "No failures"; } else if (kind === "job") { head = d.data.lastRunLabel; big = n.value ? when(n.value) : "Never"; } else { head = kind === "script" ? "Last run" : "Last ran"; big = n?.value ? when(n.value) : "–"; }
  let body = value(head, big, { unit, lead: d.summary, tags: stateTag(n?.state), cls: unit ? "wide" : "wide words" });
  if (kind === "job" && d.data.timed === false) body += note("This job only reports whether it failed, not when it ran.");
  if (d.actions.length) body += pad(actionButtons(d) + (kind === "container" && d.data.protected === true || (kind === "container" && d.data.state === "running" && !d.actions.some((a) => a.id === "stop")) ? '<p class="note">Protected: the app can restart this but not stop it.</p>' : ""), "wide", "actions");

  if (kind === "job" && d.data.days) {
    const words = { ok: d.data.timed === false ? "No failure" : "Succeeded", failed: "Failed", none: "No run", nodata: "No data" };
    body += card("Last 14 days", `<div class="body"><ul class="days14">${d.data.days.map((x) => `<li><a href="${link("power", "day", ymd(x.t))}" class="d-${esc(x.status)}" aria-label="${dayShort(x.t)}: ${esc(words[x.status] || x.status)}"><i aria-hidden="true">${x.status === "failed" ? "✕" : x.status === "ok" ? "✓" : ""}</i><span>${new Date(x.t).getDate()}</span></a></li>`).join("")}</ul><div class="legend"><span><i style="background:var(--good)"></i>${words.ok} ✓</span><span><i style="background:var(--bad)"></i>Failed ✕</span><span><i style="background:var(--sunk)"></i>No run or no data</span></div></div>`, { cls: "wide" });
    if (d.data.runs?.length) body += card("Recent runs", rows(d.data.runs.slice(0, 10).map((t) => row({ key: t, to: link("power", "day", ymd(t)), icon: "clock", title: when(t) }))), { cls: "half" });
  }
  for (const s of d.series) body += trend(d.id, s);
  const facts = d.data?.timed === false ? d.facts.filter((f) => f.unit !== "time") : d.facts;
  if (facts.length) body += card("Details", factRows(facts), { cls: d.series.length ? "half" : "wide" });

  if (kind === "machine" && d.data.downtime) {
    const down = d.data.downtime;
    const periods = [...(down.periods || []).map((p) => ({ t: p.from, title: p.state === "down" ? "Not answering" : "No data", sub: `${when(p.from)} · ${dur((p.to - p.from) / 60000)}${p.ongoing ? " so far" : ""}` })), ...(down.startups || []).map((t) => ({ t, title: "Started up", sub: when(t) }))].sort((a, b) => b.t - a.t);
    body += card("Uptime", periods.length ? rows(periods.map((p) => row({ key: `${p.t}-${p.title}`, to: link("power", "day", ymd(p.t)), icon: "server", title: p.title, sub: p.sub }))) : '<div class="body">No downtime in the data kept.</div>', { cls: "half" });
  }
  if (kind === "machine" && d.data.containers?.length) body += card("Containers", rows(d.data.containers.map((c) => row({ key: c.name, to: link("system", "container", c.host, c.name), icon: "box", title: c.name, sub: c.status, extra: stateTag(c.health === "unhealthy" ? "unhealthy" : c.state), val: c.memMb === undefined || c.memMb === null ? null : `${num(c.memMb, 0)} MB` }))), { cls: "wide" });
  if (kind === "disk" && d.data.volumes?.length) body += card("Volumes", rows(d.data.volumes.map((v) => `<li data-key="${esc(v.mount)}"><div class="row"><span class="t"><b>${esc(v.mount)}</b><small>${esc(v.fstype)} · ${esc(size(v.freeBytes))} free of ${esc(size(v.sizeBytes))}</small>${usage(v.usedPct)}</span><span class="v">${esc(val(v.usedPct, "%"))}</span></div></li>`)), { cls: "wide" });
  if (kind === "container") {
    if (d.data.restarts?.length) body += card("Restarts", rows(d.data.restarts.slice(0, 12).map((r) => row({ key: r.t, to: link("power", "day", ymd(r.t)), icon: "box", title: when(r.t), val: num(r.count), valsub: "restarts" }))), { cls: "half" });
  }
  if (d.related?.length) body += card("Related", rows(d.related.map((r) => row({ key: r.id, to: itemLink(r.id), title: r.title, sub: cap(r.id.split(":")[0]) }))), { cls: "half" });
  if (d.events) body += eventsCard(d.id, kind === "automation" || kind === "script" ? "Run history" : "Recent events", kind === "automation" || kind === "script" ? "Has not run in the history kept." : "No events recorded.");
  body += note(d.note);
  if (kind === "automation" || kind === "script") body += note(`In Home Assistant: ${kind}.${id.split(":")[1]}`);
  return { title: d.title, crumb, body };
}
