// Power: grid and cuts, battery, runtime, money, single days and equipment.
import { esc } from "../core/dom.js";
import { use } from "../core/api.js";
import { clock, when, dayShort, dayLong, dayNum, monthName, MONTHS, LMONTHS, num, money, dur, val, cap, ymd, parseYmd, startOfDay } from "../core/format.js";
import { link, itemLink } from "../core/router.js";
import { icon, chev } from "../core/icons.js";
import { row, rows, card, tag, delta, value, kpis, note, pad, pending, missing, empty, spark, usage } from "../ui/parts.js";
import { chart, heat, bucketLabels } from "../ui/charts.js";
import { deck, tapeCard, cutLength, activityRow } from "./common.js";
import { chartSpec, seriesPath, colorOf } from "./metric.js";

const items = () => use("/api/items", 120000);

export function power() {
  const t = use("/api/today"); const d = t.data;
  const it = items().data?.items || [];
  const by = Object.fromEntries(it.map((i) => [i.id, i]));
  const o = use("/api/outages", 120000).data;
  const b = use("/api/battery", 120000).data;
  const cost = use("/api/cost", 120000).data;
  const sp = (id, c) => (by[id]?.spark ? spark(by[id].spark, c) : "");
  const cut = d?.grid.state === "cut";
  const yday = b?.days?.at(-2);
  let body = d ? deck(d) : pending(t, "/api/today");
  body += card("Grid", rows([
    row({ to: link("power", "grid"), icon: "plug", title: "Power cuts", sub: o ? `${num(o.stats.count)} on record${o.last ? ` · last ${dayShort(o.last.start)}` : ""}` : "History and outages", val: d ? (cut ? "Off" : d.grid.state === "on" ? "On" : "?") : "", valsub: "now" }),
    row({ to: link("power", "gridw"), icon: "bolt", title: "Grid power", sub: "House feed", val: d ? val(d.flows.gridW, "W") : "" }),
    row({ to: link("power", "volts"), icon: "bolt", title: "Grid voltage", sub: "Hourly, with lowest and highest", val: by.grid ? val(cut ? 0 : by.grid.value, "V") : "", extra: sp("grid", "grid") }),
  ]), { cls: "tone-grid" });
  body += card("Battery", rows([
    row({ to: link("power", "battery"), icon: "batt", title: "Battery", sub: "Charge, health and facts", val: d ? val(d.glance.batteryPct, "%") : "", extra: sp("battery", "batt") }),
    row({ to: link("power", "runtime"), icon: "clock", tone: "batt", title: "Runtime", sub: "What if the load were different", val: d ? dur(d.runtime.now?.minutes) : "" }),
    row({ to: link("power", "charge"), icon: "up", tone: "batt", title: "Charged", sub: "Per day", val: yday ? val(yday.chargedKwh, "kWh") : "", valsub: "yesterday" }),
    row({ to: link("power", "discharge"), icon: "down", tone: "batt", title: "Discharged", sub: "Per day", val: yday ? val(yday.dischargedKwh, "kWh") : "", valsub: "yesterday" }),
    row({ to: link("power", "temp"), icon: "info", tone: "batt", title: "Temperature", sub: "Trend and 40 °C line", val: b ? val(b.now.tempC, "°C") : "" }),
    row({ to: link("power", "soc"), icon: "batt", title: "Charge history", sub: "24 hours to months" }),
    row({ to: link("power", "battw"), icon: "bolt", tone: "batt", title: "Battery power", sub: "In and out" }),
  ]), { cls: "tone-batt" });
  body += card("Money", rows([
    row({ to: link("power", "total"), icon: "coin", title: "Total cost", sub: "House and geyser feeds", val: d?.cost ? money(d.cost.cost) : "", valsub: "today", extra: sp("cost", "money") }),
    row({ to: link("power", "cost-month"), icon: "coin", title: "This month", sub: cost?.month.projected ? `Projected ${money(cost.month.projected.cost)} (estimate)` : "So far", val: cost ? money(cost.month.soFar.total) : "", valsub: "so far" }),
    row({ to: link("power", "tariff"), icon: "list", tone: "money", title: "Tariff block", sub: cost?.tariff ? `${num(cost.tariff.leftInBlockKwh, 0)} kWh to the next block` : "Prices per block", val: cost?.tariff ? `Block ${cost.tariff.block}` : "", valsub: cost?.tariff ? `R${num(cost.tariff.rate, 2)} a kWh` : "" }),
    row({ to: link("power", "cost"), icon: "home", tone: "money", title: "House feed cost", sub: "Per day and month" }),
    row({ to: link("power", "gcost"), icon: "flame", title: "Geyser cost", sub: "Per day and month" }),
  ]), { cls: "tone-money" });
  body += card("Use", rows([
    row({ to: link("power", "load"), icon: "home", title: "House load", sub: "Peaks and base load", val: d ? val(d.glance.loadW, "W") : "" }),
    row({ to: link("power", "kwh"), icon: "plug", title: "Grid energy", sub: "Both feeds" }),
    row({ to: link("power", "import"), icon: "plug", title: "House feed energy", sub: "Through the inverter", extra: sp("grid", "grid") }),
    row({ to: link("power", "gkwh"), icon: "flame", title: "Geyser energy", sub: "Separate feed", extra: sp("geyser", "geyser") }),
    row({ to: link("power", "geyser"), icon: "flame", title: "Geyser power", sub: "When it heated", val: d ? (d.geyser.hasPower === false ? "No power" : val(d.flows.geyserW, "W")) : "" }),
  ]), { cls: "tone-load" });
  body += card("Equipment", rows([
    row({ to: link("power", "inverter"), icon: "server", title: "Inverter health", sub: by.inverter?.state || "Temperatures and faults", val: by.inverter ? val(by.inverter.value, "°C") : "" }),
    row({ to: link("power", "solar"), icon: "sun", title: "Solar", sub: "Production", val: by.solar ? val(by.solar.value, "kWh") : "", valsub: by.solar ? "lifetime" : "" }),
  ]));
  return { title: "Power", crumb: "Grid, battery, cost", body };
}

export function grid() {
  const path = "/api/outages"; const e = use(path); const o = e.data;
  if (!o) return { title: "Grid and power cuts", crumb: "Power", body: pending(e, path) };
  const today = use("/api/today").data;
  const state = today?.grid.state;
  const s = o.stats;
  let lead = o.ongoing ? `Power cut since ${clock(o.ongoing.start)} (${dur(o.ongoing.minutes)}).` : o.last ? `Last cut was ${dayLong(o.last.start)}, ${cutLength(o.last)}.` : "No power cuts on record.";
  let body = value("Grid now", state === "cut" || o.ongoing ? "Off" : state === "unknown" ? "Unknown" : "On", { lead, tags: state === "cut" ? tag("bad", "warn", "Power cut") : state === "on" ? tag("good", "check", "On the grid") : "" });
  body += kpis([
    ["Power cuts", num(s.count), o.dataSince ? `since ${dayShort(o.dataSince)}` : "no history yet"],
    ["Time without power", dur(s.totalMinutes), "all cuts"],
    ["Longest", s.longest ? dur(s.longest.minutes) : "–", s.longest ? dayShort(s.longest.start) : "", s.longest ? link("power", "outage", s.longest.id) : null],
    ["Grid available", val(s.uptimePct, "%"), s.count ? `typical cut ${dur(s.typicalMinutes)}` : ""],
  ]);
  if (o.byMonth?.length) body += card("Hours without power per month", `<div class="body">${chart("cut-months", { type: "bar", unit: "h", color: "geyser", label: "Hours without power per month", points: o.byMonth.map((m) => ({ t: m.t, v: Math.round((m.minutes / 60) * 10) / 10, partial: m.coveredPct < 90, label: MONTHS[new Date(m.t).getMonth()], long: `${monthName(m.t)}: ${m.count} cut${m.count === 1 ? "" : "s"}` })) })}</div>`, { cls: "half" });
  if (o.heatmap) body += card("When they start", `<div class="body">${heat("cut-heat", o.heatmap)}<p class="note">Darker means more power cuts began in that slot.</p></div>`, { cls: "half" });
  body += card("Every power cut", o.outages.length ? rows(o.outages.map((c) => row({ key: c.id, to: link("power", "outage", c.id), icon: "plug", title: `${dayShort(c.start)}, ${c.precision === "hour" ? "about " : ""}${clock(c.start)}`, sub: c.ongoing ? "Still out" : `Back ${c.precision === "hour" ? "about " : ""}${clock(c.end)}${c.batteryLowPct !== null ? ` · battery fell to ${num(c.batteryLowPct, 0)}%` : ""}`, val: cutLength(c) }))) : '<div class="body">None recorded.</div>', { cls: "wide" });
  body += card("More", rows([
    row({ to: link("power", "volts"), icon: "bolt", title: "Grid voltage", sub: "History" }),
    row({ to: link("power", "gridw"), icon: "bolt", title: "Grid power", sub: "History" }),
  ]), { cls: "wide" });
  body += note([o.note, o.gaps?.length ? `Data is missing for ${o.gaps.length > 4 ? `${o.gaps.length} spells, most recently ` : ""}${o.gaps.slice(-4).map((g) => (ymd(g.from) === ymd(g.to) ? dayShort(g.from) : `${dayNum(g.from)} to ${dayNum(g.to)}`)).join(", ")}.` : ""].filter(Boolean).join(" "));
  return { title: "Grid and power cuts", crumb: "Power", body };
}

export function outage({ args }) {
  const path = `/api/outages/${encodeURIComponent(args[0] || "")}`; const e = use(path); const d = e.data;
  if (!d) return { title: "Power cut", crumb: "Grid", body: pending(e, path) };
  const o = d.outage; const about = o.precision === "hour" ? "about " : "";
  let body = value(o.ongoing ? "Out for" : "Lasted", cutLength(o), { lead: `${dayLong(o.start)}, ${about}${clock(o.start)} to ${o.ongoing ? "now" : `${about}${clock(o.end)}`}`, tags: o.precision === "hour" ? tag("", "info", "Accurate to the hour only") : "" });
  body += kpis([
    ["Battery at lowest", val(o.batteryLowPct, "%"), `started at ${val(o.batteryStartPct, "%")}`, link("power", "battery")],
    ["Battery used", val(o.batteryUsedPct, "%"), "of capacity", link("power", "soc")],
    ["Geyser", "No power", "own grid feed", link("control", "geyser")],
    ["Against usual", d.typical?.minutes ? (o.minutes > d.typical.minutes * 1.15 ? "Longer" : o.minutes < d.typical.minutes * 0.85 ? "Shorter" : "About usual") : "–", d.typical?.minutes ? `typical is ${dur(d.typical.minutes)}` : "", link("power", "grid")],
  ]);
  if (d.timeline) body += tapeCard(`cut-${o.id}`, d.timeline, "Around the power cut", link("power", "day", ymd(o.start)));
  body += note(d.geyser?.note);
  return { title: `Power cut, ${dayShort(o.start)}`, crumb: "Grid", body };
}

export function battery() {
  const path = "/api/battery"; const e = use(path); const b = e.data;
  if (!b) return { title: "Battery", crumb: "Power", body: pending(e, path) };
  const n = b.now; const rt = b.runtime?.now;
  const flow = n.flow === "charging" ? `Charging at ${num(Math.abs(n.powerW), 0)} W` : n.flow === "discharging" ? `Supplying ${num(Math.abs(n.powerW), 0)} W` : "Resting";
  let body = value(flow, num(n.pct, 0), { unit: "%", lead: rt?.until ? (b.runtime.onGrid === false ? `Lasts until about ${clock(rt.until)}.` : `If the power cut now it would last until about ${clock(rt.until)}.`) : "", tags: `${tag("", "", val(n.tempC, "°C"))} ${n.dischargeAllowed === false ? tag("bad", "warn", "Discharge blocked") : ""} ${n.chargeAllowed === false ? tag("warn", "warn", "Charging blocked") : ""}` });
  const tl = use("/api/timeline?hours=24").data;
  if (tl) body += tapeCard("batt-tape", tl, "Last 24 hours", link("power", "day", ymd(tl.to)));
  if (b.days?.length) {
    body += card("Lowest point each day", `<div class="body">${chart("batt-low", { type: "line", unit: "%", color: "batt", day: true, ref: { value: b.reference.lowPct, label: "low" }, label: "Lowest battery charge per day, 30 days", points: b.days.map((x) => ({ t: x.t, v: x.lowPct, partial: x.partial, ...bucketLabels(x.t, "day") })) })}</div>`, { cls: "wide", to: link("power", "soc"), more: "History" });
    body += card("Energy in and out", `<div class="body">${chart("batt-out", { type: "bar", unit: "kWh", color: "batt", day: true, compare: false, label: "Energy taken from the battery per day", points: b.days.map((x) => ({ t: x.t, v: x.dischargedKwh, partial: x.partial, ...bucketLabels(x.t, "day") })) })}<p class="note">Bars show what was taken out each day.</p></div>`, { cls: "wide", to: link("power", "discharge"), more: "History" });
  }
  body += card("More", rows([
    row({ to: link("power", "soc"), icon: "batt", title: "Charge history", sub: "24 hours to months" }),
    row({ to: link("power", "charge"), icon: "up", tone: "batt", title: "Charged per day" }),
    row({ to: link("power", "discharge"), icon: "down", tone: "batt", title: "Discharged per day" }),
    row({ to: link("power", "temp"), icon: "info", tone: "batt", title: "Temperature" }),
    row({ to: link("power", "battw"), icon: "bolt", tone: "batt", title: "Power in and out" }),
    row({ to: link("power", "runtime"), icon: "clock", tone: "batt", title: "Runtime what-if" }),
  ]), { cls: "half" });
  body += kpis([
    [`Cycles, ${b.cycles.days} days`, num(b.cycles.value), "full-cycle equivalent", link("power", "discharge")],
    ["Capacity", val(n.capacityAh, "Ah"), "as reported"],
    ["Voltage", val(n.volts, "V"), "now"],
    ["Cells", n.cellMinC === null || n.cellMinC === undefined ? "–" : `${num(n.cellMinC, 0)}–${num(n.cellMaxC, 0)} °C`, "coolest and warmest", link("power", "temp")],
  ], "half");
  body += note(b.runtime?.assumption);
  return { title: "Battery", crumb: "Power", body };
}

export function runtime() {
  const path = "/api/runtime"; const e = use(path); const r = e.data;
  if (!r) return { title: "Runtime", crumb: "Battery", body: pending(e, path) };
  const now = r.now;
  let body = value(`Down to the ${num(r.reservePct)}% reserve, at the load now`, dur(now?.minutes), { lead: now?.until ? (r.onGrid === false ? `Until about ${clock(now.until)}.` : `If the power cut now, until about ${clock(now.until)}.`) : "No estimate right now.", tags: tag("", "info", "Estimate") });
  if (r.whatIf?.length) body += card("What if the load were", rows((r.whatIf || []).map((w) => row({ key: w.loadW, icon: "home", title: val(w.loadW, "W"), sub: w.until ? `until about ${clock(w.until)}` : "", val: dur(w.minutes) }))), { cls: "wide" });
  body += kpis([["Battery now", val(r.batteryPct, "%"), "", link("power", "battery")], ["Load now", val(now?.loadW, "W"), "", link("power", "load")], ["Usable size", val(r.capacityKwh, "kWh"), "whole battery"], ["Reserve", val(r.reservePct, "%"), "kept back"]]);
  body += note(r.assumption);
  return { title: "Runtime", crumb: "Battery", body };
}

export function tariff() {
  const path = "/api/cost"; const e = use(path); const c = e.data;
  if (!c) return { title: "Tariff block", crumb: "Power", body: pending(e, path) };
  const t = c.tariff;
  if (!t) return { title: "Tariff block", crumb: "Power", body: empty("The tariff is not available right now.") };
  let body = value("Billing month so far", num(t.monthlyKwh), { unit: "kWh", lead: `Block ${t.block} at R${num(t.rate, 2)} a kWh. ${t.leftInBlockKwh !== null ? `${num(t.leftInBlockKwh)} kWh left${t.nextRate ? `, then R${num(t.nextRate, 2)}` : ""}.` : ""}`, tags: c.nextBlock?.t ? tag("", "clock", `Next block around ${dayShort(c.nextBlock.t)} (estimate)`) : "" });
  let from = 0;
  body += card("Price blocks", rows((t.blocks || []).map((b, i) => {
    const lo = from; const hi = b.upto; from = hi ?? from;
    const used = t.monthlyKwh >= (hi ?? Infinity) ? 100 : t.monthlyKwh <= lo ? 0 : ((t.monthlyKwh - lo) / ((hi ?? t.monthlyKwh) - lo)) * 100;
    return `<li data-key="b${i}"><div class="row"><span class="t"><b>Block ${i + 1} · ${hi ? `${num(lo ? lo + 1 : 0)} to ${num(hi)} kWh` : `over ${num(lo)} kWh`}</b><small>${used >= 100 ? "Used up" : used ? `${num(used, 0)}% used, you are here` : "Not reached"}</small>${usage(used)}</span><span class="v">R${num(b.rate, 2)}<small>a kWh</small></span></div></li>`;
  })), { cls: "wide" });
  body += kpis([["House feed", val(c.month.soFar.house === null ? null : c.month.soFar.house, "R"), "this month", link("power", "cost")], ["Geyser feed", money(c.month.soFar.geyser), "this month", link("power", "gcost")], ["Both feeds", val(c.month.soFar.kwh, "kWh"), "this month", link("power", "kwh")], ["This month", money(c.month.soFar.total), "so far", link("power", "cost-month")]]);
  body += note("Rates come from the municipal tariff sensors. Energy charge only.");
  return { title: "Tariff block", crumb: "Power", body };
}

export function costMonth() {
  const path = "/api/cost"; const e = use(path); const c = e.data;
  if (!c) return { title: "This month", crumb: "Power", body: pending(e, path) };
  const m = c.month;
  let body = value(`${monthName(m.t)} so far`, money(m.soFar.total), { lead: m.projected ? `Projected for the month: about ${money(m.projected.cost)} (estimate).` : "", tags: delta(m.deltaPct, "the same days last month", true) });
  if (m.days?.length) body += card("Day by day", `<div class="body">${chart("month-days", { type: "bar", unit: "R", color: "money", day: true, label: "Cost per day this month", points: m.days.map((x) => ({ t: x.t, v: x.cost, partial: x.partial, ...bucketLabels(x.t, "day") })) })}</div>`, { cls: "wide", to: link("power", "total"), more: "History" });
  if (c.byMonth?.length) {
    body += card("By month", `<div class="body">${chart("months", { type: "bar", unit: "R", color: "money", label: "Total cost per month", points: c.byMonth.map((x) => ({ t: x.t, v: x.total, partial: x.partial, label: MONTHS[new Date(x.t).getMonth()], long: `${LMONTHS[new Date(x.t).getMonth()]} ${new Date(x.t).getFullYear()}` })) })}</div>`, { cls: "wide" });
    body += card("Every month", rows(c.byMonth.slice().reverse().map((x) => row({ key: x.t, icon: "coin", title: `${LMONTHS[new Date(x.t).getMonth()]} ${new Date(x.t).getFullYear()}`, sub: `${num(x.kwh, 0)} kWh · house ${money(x.house)} · geyser ${money(x.geyser)}${x.coveredPct < 90 ? ` · ${x.coveredPct}% of the days` : ""}`, val: money(x.total), valsub: x.partial ? "so far" : "" }))), { cls: "wide" });
  }
  body += kpis([["House feed", money(m.soFar.house), "so far", link("power", "cost")], ["Geyser feed", money(m.soFar.geyser), "so far", link("power", "gcost")], ["Energy", val(m.soFar.kwh, "kWh"), "both feeds", link("power", "kwh")], ["Tariff block", c.tariff ? String(c.tariff.block) : "–", c.tariff ? `R${num(c.tariff.rate, 2)} a kWh` : "", link("power", "tariff")]]);
  body += note(m.projected?.basis ? `Projection: ${m.projected.basis}.` : "");
  return { title: `${monthName(m.t)} cost`, crumb: "Power", body };
}

export function day({ args }) {
  const date = parseYmd(args[0]) !== null ? args[0] : ymd(Date.now());
  if (date > ymd(Date.now())) return { title: dayShort(parseYmd(date)), crumb: "One day", body: empty("That day has not happened yet.") };
  const path = `/api/day/${date}`; const e = use(path); const d = e.data;
  const t = parseYmd(date);
  if (!d) return { title: dayShort(t), crumb: "One day", body: pending(e, path) };
  let body = `<nav class="pager wide days" aria-label="Day"><a class="btn" data-replace href="${link("power", "day", ymd(d.previousDate))}">${icon("back")}${dayNum(d.previousDate)}</a>${d.nextDate ? `<a class="btn" data-replace href="${link("power", "day", ymd(d.nextDate))}">${dayNum(d.nextDate)}${icon("chev")}</a>` : '<span class="tag">Today, so far</span>'}</nav>`;
  body += missing(d.missing, path);
  if (d.timeline) body += tapeCard(`day-${date}`, d.timeline, "The day");
  const k = d.kpis;
  if (k) {
    const loads = (d.timeline?.load || []).filter((r) => r[1] !== null);
    const peak = loads.reduce((a, r) => (!a || r[1] > a[1] ? r : a), null);
    const cut = d.timeline?.grid.find((s) => s.state === "cut");
    body += kpis([
      ["Total cost", money(k.totalCost), `house ${money(k.cost)}`, link("power", "total")],
      ["From the grid", val(k.kwh, "kWh"), "house feed", link("power", "import")],
      ["Geyser", val(k.geyserKwh, "kWh"), money(k.geyserCost), link("power", "gkwh")],
      ["Lowest battery", val(k.batteryLowPct, "%"), k.batteryLowAt ? `at ${clock(k.batteryLowAt)}` : "", link("power", "soc")],
      ["Peak load", peak ? val(peak[1], "W") : "–", peak ? `at ${clock(peak[0])}` : "", link("power", "load")],
      ["Without power", k.cutMinutes === null || d.coveredPct === 0 ? "–" : k.cutMinutes ? dur(k.cutMinutes) : "None", cut ? `from ${clock(cut.from)}` : "", link("power", "grid")],
    ]);
  }
  if (d.coveredPct !== null && d.coveredPct < 95) body += note(`Data covers ${d.coveredPct}% of this day.`);
  if (d.events) body += card("What happened", d.events.length ? rows(d.events.map((x) => activityRow(x))) : '<div class="body">No events recorded. The event log goes back about 10 days.</div>', { cls: "wide" });
  body += card("Also that day", rows([row({ to: link("plan", "date", date), icon: "cal", title: "Calendar", sub: "What was planned" })]), { cls: "wide" });
  return { title: dayLong(t), crumb: "One day", body };
}

export function inverter() {
  const path = "/api/items/inverter"; const e = use(path); const d = e.data;
  if (!d) return { title: "Inverter health", crumb: "Power", body: pending(e, path) };
  const ok = d.facts.find((f) => f.label === "Faults")?.value === "No Faults";
  let body = value("Internal temperature", d.now?.value === null || d.now?.value === undefined ? "–" : num(d.now.value), { unit: "°C", lead: d.summary, tags: ok ? tag("good", "check", "No faults") : tag("warn", "warn", "Check the faults") });
  body += card("Readings", rows(d.facts.map((f) => row({ key: f.label, to: f.itemId ? itemLink(f.itemId) : null, title: f.label, val: val(f.value, f.unit) })).concat(d.now?.state ? [row({ title: "State", val: String(d.now.state) })] : [])), { cls: "wide" });
  for (const id of ["invtemp"]) {
    const sp = seriesPath(id, "7d"); const s = use(sp).data;
    if (s) body += card("Radiator temperature, 7 days", `<div class="body">${chart(`inv-${id}`, chartSpec(id, s))}</div>`, { cls: "wide", to: link("power", id), more: "History" });
  }
  body += note(d.note);
  return { title: "Inverter health", crumb: "Power", body };
}

export function solar() {
  const path = "/api/items/solar"; const e = use(path); const d = e.data;
  if (!d) return { title: "Solar", crumb: "Power", body: pending(e, path) };
  const producing = d.data?.producing;
  let body = value("Producing now", producing ? num(d.now?.value, 0) : "0", { unit: "W", lead: d.summary, tags: producing ? tag("good", "check", "Producing") : tag("warn", "warn", "Worth checking the panels or wiring") });
  body += kpis(d.facts.map((f) => [f.label, val(f.value, f.unit), "as the inverter counts it"]));
  body += note("Solar shows on Today again once there is production to show.");
  return { title: "Solar", crumb: "Power", body };
}
