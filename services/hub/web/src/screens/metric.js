// One screen for every number with a history: ranges, paging, the period
// before, a table, CSV and the facts about it.
import { esc, enc } from "../core/dom.js";
import { use, peek } from "../core/api.js";
import { icon } from "../core/icons.js";
import { clock, dayNum, dayShort, monthName, MONTHS, val, money, num, ymd, when } from "../core/format.js";
import { link, withQuery, itemLink } from "../core/router.js";
import { card, delta, tag, value, kpis, note, pad, rows, row, pending, btn } from "../ui/parts.js";
import { chart, bucketLabels } from "../ui/charts.js";

const COLOR = { total: "money", cost: "money", gcost: "geyser", kwh: "grid", import: "grid", gkwh: "geyser", charge: "batt", discharge: "batt", soc: "batt", temp: "geyser", battw: "batt", load: "load", gridw: "grid", volts: "grid", geyser: "geyser", invtemp: "geyser" };
const WORSE = { total: true, cost: true, gcost: true, kwh: true, import: true, gkwh: true };
const RELATED = {
  total: ["cost", "gcost", "tariff"], cost: ["total", "import", "tariff"], gcost: ["gkwh", "total", "tariff"], kwh: ["import", "gkwh", "total"], import: ["cost", "gkwh", "load"], gkwh: ["geyser", "gcost", "total"],
  charge: ["soc", "discharge"], discharge: ["soc", "charge"], soc: ["charge", "discharge", "temp", "runtime"], temp: ["soc", "inverter"], battw: ["soc", "load"], load: ["import", "runtime", "geyser"], gridw: ["import", "volts", "grid"], volts: ["grid", "gridw"], geyser: ["gkwh", "gcost"], invtemp: ["inverter", "volts"],
};
const NAMES = { total: "Total cost", cost: "House feed cost", gcost: "Geyser cost", kwh: "Grid energy", import: "House feed energy", gkwh: "Geyser energy", charge: "Battery charged", discharge: "Battery discharged", soc: "Battery charge", temp: "Battery temperature", battw: "Battery power", load: "House load", gridw: "Grid power", volts: "Grid voltage", geyser: "Geyser power", invtemp: "Inverter temperature", tariff: "Tariff block", runtime: "Runtime what-if", inverter: "Inverter health", grid: "Power cuts" };
export const colorOf = (id) => COLOR[id] || "sys";
const SUBJECT = { tariff: "money", runtime: "batt", grid: "grid", inverter: "" };
const RANGE = { "24h": "24 h", "7d": "7 days", "30d": "30 days", "90d": "90 days", "12m": "Months" };
const LAST = { "24h": "last 24 hours", "7d": "last 7 days", "30d": "last 30 days", "90d": "last 90 days", "12m": "last 12 months" };
const BEFORE = { "24h": "the 24 h before", "7d": "the 7 days before", "30d": "the 30 days before", "90d": "the 90 days before", "12m": "the 12 months before" };

export const seriesPath = (id, range, offset = 0) => `/api/series/${enc(id)}?range=${range}${offset ? `&offset=${offset}` : ""}`;
export const defaultRange = (id) => (["total", "cost", "gcost", "kwh", "import", "gkwh", "charge", "discharge"].includes(id) ? "7d" : "24h");

function points(d) {
  const partial = new Set(d.partial);
  const bucket = d.bucket || (d.range === "24h" ? "5m" : "long");
  return d.points.map((p, i) => {
    const l = bucketLabels(p[0], bucket);
    return { t: p[0], v: p[1], lo: p[2] ?? null, hi: p[3] ?? null, prev: d.previous?.points[i] ?? null, partial: partial.has(p[0]), label: l.label, long: l.long };
  });
}
export const chartSpec = (id, d, { compare = false, label } = {}) => ({
  type: d.kind === "bar" ? "bar" : "line", unit: d.unit, color: colorOf(id), ref: d.reference, compare: compare && !!d.previous,
  day: d.bucket === "day", label: label || d.label, points: points(d),
});

function span(d) {
  if (d.bucket === "month") return `${monthName(d.from).slice(0, 3)} ${new Date(d.from).getFullYear()} – ${monthName(d.to - 86400000).slice(0, 3)} ${new Date(d.to - 86400000).getFullYear()}`;
  if (d.bucket === "day") return `${dayNum(d.from)} – ${dayNum(d.to - 1)}`;
  return d.range === "24h" ? `${dayShort(d.from)} ${clock(d.from)} – ${dayShort(d.to)} ${clock(d.to)}` : `${dayNum(d.from)} – ${dayNum(d.to)}`;
}

// The live reading, for the few series that have one: history is for charts.
function liveValue(id) {
  const t = peek("/api/today"); if (!t) return null;
  const v = { soc: t.glance.batteryPct, load: t.glance.loadW, gridw: t.flows.gridW, geyser: t.flows.geyserW, battw: t.flows.batteryW }[id];
  return v === undefined || v === null ? null : { v, t: t.t };
}

export function metric(id, r, crumb) {
  const q = r.q;
  const known = id.includes(":") ? ["24h", "7d", "30d", "90d"] : ["24h", "7d", "30d", "12m"];
  const range = known.includes(q.get("r")) ? q.get("r") : defaultRange(id);
  const offset = Math.max(0, parseInt(q.get("o"), 10) || 0);
  const compare = q.get("c") !== "0"; const table = q.get("t") === "1";
  const path = seriesPath(id, range, offset);
  const e = use(path); const d = e.data;
  const fallback = NAMES[id] || "History";
  const seg = `<nav class="seg" aria-label="Range">${known.map((k) => `<a href="${withQuery({ r: k, o: null })}" data-replace${k === range ? ' aria-current="true"' : ""}>${RANGE[k]}</a>`).join("")}</nav>`;
  if (!d) return { title: fallback, crumb, body: pad(seg) + pending(e, path) };

  const bar = d.kind === "bar"; const s = d.summary;
  const fmt = (v) => (v === null || v === undefined ? "–" : d.unit === "R" ? money(v) : val(v, d.unit));
  const parts = (v) => (v === null || v === undefined ? ["–", ""] : d.unit === "R" ? [money(v), ""] : [num(v), d.unit]);
  const prevName = offset ? "the period before" : BEFORE[range];
  let label; let head; const live = !offset ? liveValue(id) : null;
  if (bar) { head = s.total; label = offset ? `Total, ${span(d)}` : `Total, ${LAST[range]}`; } else if (live) { head = live.v; label = `Now, as of ${clock(live.t)}`; } else if (!offset) { head = s.latest; label = "Latest reading"; } else { head = s.avg; label = `Average, ${span(d)}`; }
  const [hv, hu] = parts(head);
  const c = d.comparison;
  const deltaTag = !c ? "" : c.deltaPct === null ? tag("", "info", d.previous ? "Not enough matching data to compare" : "No earlier data to compare") : delta(c.deltaPct, prevName, WORSE[id]);
  let body = value(label, hv, { unit: hu, tags: deltaTag });

  const hasData = d.points.some((p) => p[1] !== null);
  // Prometheus only sends the period before when there is data in it.
  const canBack = d.bucketMs ? !!d.previous : d.coverage.from !== null && d.from > d.coverage.from && (range !== "12m" || !!d.previous);
  const pager = `<div class="pager">${canBack ? `<a class="ib" href="${withQuery({ o: offset + 1 })}" data-replace aria-label="Earlier">${icon("back")}</a>` : `<span class="ib off" aria-hidden="true">${icon("back")}</span>`}<span>${esc(span(d))}</span>${offset ? `<a class="ib" href="${withQuery({ o: offset - 1 || null })}" data-replace aria-label="Later">${icon("chev")}</a>` : `<span class="ib off" aria-hidden="true">${icon("chev")}</span>`}</div>`;
  const pts = points(d);
  let view;
  if (!hasData) view = '<p class="nodata">No data for this period.</p>';
  else if (table) {
    const showPrev = compare && d.previous;
    const dayOf = (p) => (d.bucket === "month" ? esc(p.long) : `<a href="${link("power", "day", ymd(p.t))}">${esc(p.long)}</a>`);
    view = `<div class="scroll" tabindex="0" role="region" aria-label="Table of values"><table><thead><tr><th scope="col">When</th><th scope="col">${bar ? esc(d.unit) : "Average"}</th>${bar ? "" : '<th scope="col">Low</th><th scope="col">High</th>'}${showPrev ? '<th scope="col">Before</th>' : ""}</tr></thead><tbody>${pts.slice().reverse().map((p) => `<tr><th scope="row">${id.includes(":") ? esc(p.long) : dayOf(p)}</th><td>${p.v === null ? "No data" : esc(fmt(p.v))}${p.partial && p.v !== null ? " *" : ""}</td>${bar ? "" : `<td>${esc(fmt(p.lo))}</td><td>${esc(fmt(p.hi))}</td>`}${showPrev ? `<td>${esc(fmt(p.prev))}</td>` : ""}</tr>`).join("")}</tbody></table></div>${d.partial.length ? '<p class="note">* incomplete</p>' : ""}`;
  } else view = chart(`m-${id}`, chartSpec(id, d, { compare, label: `${d.label}, ${span(d)}` }));
  const legend = !hasData || table ? "" : `<div class="legend"><span><i style="background:var(--c-${colorOf(id)})"></i>${bar ? "This period" : "Average"}</span>${compare && d.previous ? '<span><i class="prev"></i>Previous period</span>' : ""}${pts.some((p) => p.hi !== null && p.hi !== p.lo) ? `<span><i style="background:var(--c-${colorOf(id)});opacity:.25"></i>Lowest to highest</span>` : ""}${pts.some((p) => p.v === null) ? '<span><i class="hatch"></i>No data</span>' : ""}</div>`;
  const tools = `<div class="tools">${d.previous ? `<a class="btn" role="button" href="${withQuery({ c: compare ? "0" : null })}" data-replace aria-pressed="${compare}">Compare</a>` : ""}<a class="btn" role="button" href="${withQuery({ t: table ? null : "1" })}" data-replace aria-pressed="${table}">Table</a>${hasData ? btn("csv", "Export CSV", { data: { path } }) : ""}</div>`;
  body += `<section class="card pad wide" data-key="chart">${seg}${pager}${view}${legend}${tools}</section>`;

  const at = (t) => (t ? (bar && d.bucket !== "1h" ? bucketLabels(t, d.bucket).long : when(t)) : "");
  const per = d.bucket === "month" ? "month" : d.bucket === "day" ? "day" : "hour";
  const have = d.points.filter((p) => p[1] !== null).length;
  body += kpis([
    [bar ? `Average per ${per}` : "Average", fmt(s.avg), ""],
    bar ? ["Previous period", fmt(d.previous?.summary.total), d.previous ? "all of it" : "no data"] : ["Lowest", fmt(s.min), at(s.minAt)],
    ["Highest", fmt(s.max), at(s.maxAt)],
    ["Coverage", `${d.coverage.pct}%`, `${have} of ${d.points.length} ${d.bucket === "month" ? "months" : d.bucket === "day" ? "days" : "readings"}`],
  ], "half");
  const rel = (RELATED[id] || []).map((x) => row({ key: x, to: ["tariff", "runtime", "inverter", "grid"].includes(x) ? itemLink(x) : link("power", x), icon: x === "tariff" ? "list" : x === "runtime" ? "clock" : x === "inverter" ? "server" : "bolt", tone: SUBJECT[x] ?? COLOR[x], title: NAMES[x] }));
  if (rel.length) body += card("Related", rows(rel), { cls: "half" });
  if (id.includes(":")) {
    const [kind, a, b] = id.split(":");
    const owner = kind === "container" ? `container:${a}:${b}` : `${kind}:${a}`;
    body += card("Related", rows([row({ to: itemLink(owner), icon: kind === "disk" ? "disk" : kind === "container" ? "box" : "server", title: kind === "container" ? b : kind === "machine" ? a.replace(/^./, (c) => c.toUpperCase()) : "This disk", sub: `The ${kind} this belongs to` })]), { cls: "half" });
  }
  // Prometheus only knows where this window's data starts, which is the real
  // start only when nothing comes before it.
  const started = d.coverage.from && (!d.bucketMs || (!offset && !d.previous && d.coverage.from > d.from + 2 * d.bucketMs));
  const since = started ? `Data since ${dayShort(d.coverage.from)} ${new Date(d.coverage.from).getFullYear()}.` : "";
  body += note([d.note, `From ${d.coverage.source}.`, since, d.comparison?.deltaPct !== null && d.comparison ? `Compared on the ${d.comparison.basis}.` : ""].filter(Boolean).join(" "));
  const title = id.startsWith("container:") ? `${id.split(":")[2]} ${d.label.toLowerCase()}` : id.startsWith("machine:") ? `${id.split(":")[1] === "dell" ? "Dell" : "Mac"} ${d.label}` : NAMES[id] || d.label;
  return { title, crumb, body };
}

// What is on screen, as a file.
export function csv(path) {
  const d = peek(path); if (!d) return;
  const prev = d.previous?.points;
  const iso = (t) => { const x = new Date(t); return `${ymd(t)} ${clock(x)}`; };
  const head = ["when", `${d.label} (${d.unit || "value"})`, ...(d.kind === "line" ? ["lowest", "highest"] : []), ...(prev ? ["previous period"] : []), "incomplete"];
  const partial = new Set(d.partial);
  const lines = d.points.map((p, i) => [iso(p[0]), p[1], ...(d.kind === "line" ? [p[2], p[3]] : []), ...(prev ? [prev[i]] : []), partial.has(p[0]) ? "yes" : ""]);
  const text = [head, ...lines].map((r) => r.map((v) => (v === null || v === undefined ? "" : /[",\n]/.test(v) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url; a.download = `${d.id.replace(/[^\w.-]/g, "-")}-${d.range}.csv`; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
