// Today: the answer first, then the last day, what needs attention and the
// rest. Also the signed-out view, the sign-in form and the weather screens.
import { esc } from "../core/dom.js";
import { use, peek } from "../core/api.js";
import { icon, chev, wxIcon, wxName } from "../core/icons.js";
import { clock, when, midWhen, dayShort, dayLong, num, money, cap, ymd, val } from "../core/format.js";
import { link, itemLink } from "../core/router.js";
import { row, rows, card, delta, value, kpis, note, pending, missing, empty, usage } from "../ui/parts.js";
import { chart } from "../ui/charts.js";
import { deck, tapeCard, attentionRow, eventRow, weatherRow, stat, cutLength } from "./common.js";
import { controls, geyserRow } from "./controls.js";

const LAST = "hub-last-glance";
const lastGlance = () => { try { return JSON.parse(localStorage.getItem(LAST) || "null"); } catch { return null; } };
export const remember = (g) => { try { localStorage.setItem(LAST, JSON.stringify(g)); } catch { /* private mode */ } };
export const staleBanner = () => '<button type="button" class="wide banner" id="stale" data-act="refresh">Can\'t reach the house right now. Showing the last thing we knew. Tap to retry.</button>';

export function signInForm(what, error) {
  return `<section class="card pad wide signin" data-key="signin"><h2>${icon("lock")}Sign in</h2><p>Enter the admin token to see ${esc(what)}.</p>
  <form id="login-form" novalidate><label for="tk" class="sr">Admin token</label><input class="field" id="tk" name="token" type="password" placeholder="Admin token" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="go" required>
  ${error ? `<p class="error" id="login-error" role="alert">${esc(error)}</p>` : ""}<button class="btn primary" id="login-submit" type="submit">Sign in</button></form></section>`;
}

export function publicToday({ canSignIn, error }) {
  const e = use("/api/glance", 30000); const w = use("/api/weather", 300000);
  if (e.data) remember(e.data);
  const g = e.data || lastGlance();
  let body = "";
  if (e.error && g) body += staleBanner();
  body += g ? deck({ glance: g }, { links: false }) : pending(e, "/api/glance");
  if (w.data?.available) body += card("Weather", rows([weatherRow(w.data)]), { cls: "" });
  if (canSignIn) body += signInForm("history, costs and controls", error);
  return { title: "Today", crumb: "Signed out", body };
}

export function today() {
  const e = use("/api/today"); const d = e.data; const c = controls().data;
  if (!d) {
    const g = lastGlance();
    return { title: "Today", crumb: dayLong(Date.now()), body: e.error && g ? staleBanner() + deck({ glance: g }) : pending(e, "/api/today") };
  }
  remember(d.glance);
  let body = e.error ? staleBanner() : d.glance.stale ? '<div class="wide banner" id="stale">The inverter is not reporting the grid, so the answer below may be out of date.</div>' : "";
  body += deck(d, { full: true });
  body += missing(d.missing, "/api/today");
  if (d.timeline) body += tapeCard("today", d.timeline, "Last 24 hours", link("power", "day", ymd(d.t)));

  const att = d.attention;
  if (att) body += card("Needs attention", att.items.length ? rows(att.items.slice(0, 3).map(attentionRow)) : `<div class="body">${att.missing.length ? "Could not check everything." : "Nothing needs attention."}</div>`, { to: link("today", "attention"), more: att.items.length ? `All ${att.items.length}` : "Open", cls: "att" });

  let stack = "";
  if (d.cost) {
    const lw = d.cost.compare?.lastWeek;
    const parts = stat("Today", money(d.cost.cost), delta(lw?.costDeltaPct, `last ${dayShort(d.t).slice(0, 3)}`, true), link("power", "total"))
      + (d.month ? stat(new Date(d.month.t).toLocaleString("en", { month: "long" }), money(d.month.soFar.total), delta(d.month.deltaPct, "same days last month", true), link("power", "cost-month")) : "");
    stack += `<div class="duo">${parts}</div>`;
  }
  const next = d.geyser?.hasPower === false ? "" : peek("/api/geyser")?.now?.nextScheduled;
  stack += `<section class="card">${rows([geyserRow(c, { next: next ? midWhen(next) : "" })])}</section>`;
  if (d.weather?.available) stack += `<section class="card">${rows([weatherRow(d.weather)])}</section>`;
  body += `<div class="stack" data-key="stack">${stack}</div>`;

  if (d.highlights?.length) body += card("Highlights", rows(d.highlights.map(highlight)), { cls: "" });
  body += card("Up next", d.nextEvents?.length ? rows(d.nextEvents.map((x) => eventRow(x))) : '<div class="body">Nothing planned in the next two weeks.</div>', { to: link("plan"), more: "Plan" });
  return { title: "Today", crumb: dayLong(d.t), body };
}

// A sentence with this period against the one before, as two bars.
function highlight(h) {
  if (!h.current || !h.previous) {
    const o = h.outage;
    return row({ key: h.id, to: itemLink(h.item), title: h.text, sub: o ? `${dayShort(o.start)}, ${cutLength(o)}` : "" });
  }
  const max = Math.max(Math.abs(h.current.value), Math.abs(h.previous.value), 1);
  const bar = (p, cls) => `<span class="hl-bar ${cls}"><span>${esc(cap(p.label))}</span>${usage((100 * Math.abs(p.value)) / max)}<b>${esc(val(p.value, p.unit))}</b></span>`;
  return `<li data-key="${esc(h.id)}"><a class="row highlight" href="${itemLink(h.item)}"><span class="t"><b>${esc(h.text)}</b>${bar(h.current, "now")}${bar(h.previous, "before")}</span>${chev}</a></li>`;
}

export function attention() {
  const e = use("/api/attention"); const d = e.data;
  if (!d) return { title: "Needs attention", crumb: "Today", body: pending(e, "/api/attention") };
  return { title: "Needs attention", crumb: "Today", body: missing(d.missing, "/api/attention") + (d.items.length ? `<section class="card wide">${rows(d.items.map(attentionRow))}</section>` : empty("Nothing needs attention.")) + note("Worked out from the grid, battery, disks, backups, containers and lists. An item leaves when its cause clears. The badge clears once you have looked.") };
}

// ---- weather ---------------------------------------------------------------
export function weather({ args, signedIn }) {
  const path = "/api/weather";
  const e = use(path, 300000); const w = e.data;
  if (!w) return { title: "Weather", crumb: "Today", body: pending(e, path) };
  if (!w.available) return { title: "Weather", crumb: "Today", body: empty("No weather right now.") };
  if (args[0]) return weatherDay(w, Number(args[0]));
  const now = w.updatedAt || Date.now();
  let body = value(`Outside now, as of ${clock(now)}`, num(w.tempC, 0), { unit: "°C", lead: w.label || wxName(w.condition) });
  body += kpis([["Feels like", val(w.feelsC, "°C")], ["Humidity", val(w.humidityPct, "%")], ["Wind", val(w.windKph, "km/h")], ["Pressure", val(w.pressureHpa, "hPa")]]);
  if (w.hourly?.length) {
    body += card("Next 24 hours", `<div class="body">${chart("wx-hours", { type: "line", unit: "°C", color: "geyser", label: "Forecast temperature, next 24 hours", points: w.hourly.map((h) => ({ t: h.t, v: h.tempC, label: clock(h.t), long: `${when(h.t)} · ${wxName(h.condition)}${h.rainPct ? ` · ${num(h.rainPct)}% rain` : ""}` })) })}</div>`, { cls: "wide" });
    body += card("Hour by hour", `<ul class="hours" tabindex="0" aria-label="Hourly forecast">${w.hourly.map((h) => `<li><span>${clock(h.t)}</span>${wxIcon(h.condition)}<b>${num(h.tempC, 0)}°</b><small>${h.rainPct >= 10 ? `${num(h.rainPct)}%` : "&nbsp;"}</small><span class="sr">${esc(wxName(h.condition))}</span></li>`).join("")}</ul>`, { cls: "wide" });
  }
  if (w.daily?.length) body += card("The week", rows(w.daily.map((x, i) => row({ key: x.t, to: link("today", "weather", x.t), lead: `<span class="tile-ic">${wxIcon(x.condition)}</span>`, title: i === 0 ? "Today" : dayShort(x.t), sub: `${wxName(x.condition)}${x.rainPct >= 10 ? ` · ${num(x.rainPct)}% rain` : ""}`, val: `${num(x.hiC, 0)}°`, valsub: `low ${num(x.loC, 0)}°` }))), { cls: "wide" });
  const more = signedIn ? use("/api/items/weather", 300000).data : null;
  const extra = more?.facts?.filter((f) => ["Dew point", "UV index", "Cloud", "Sunrise", "Sunset", "Wind direction"].includes(f.label) && f.value !== null) || [];
  if (extra.length) body += kpis(extra.map((f) => [f.label, val(f.value, f.unit)]));
  body += note("A forecast from Home Assistant. Past weather is not kept.");
  return { title: "Weather", crumb: "Today", body };
}
function weatherDay(w, t) {
  const day = w.daily?.find((x) => x.t === t);
  if (!day) return { title: "Weather", crumb: "Weather", body: empty("That day is no longer in the forecast.") };
  const hours = (w.hourly || []).filter((h) => ymd(h.t) === ymd(t));
  let body = value("Forecast", `${num(day.hiC, 0)}° / ${num(day.loC, 0)}°`, { lead: `${wxName(day.condition)}. Chance of rain ${val(day.rainPct, "%")}.` });
  body += hours.length ? card("Hours", rows(hours.map((h) => row({ key: h.t, lead: `<span class="tile-ic">${wxIcon(h.condition)}</span>`, title: clock(h.t), sub: `${wxName(h.condition)}${h.rainPct ? ` · ${num(h.rainPct)}% rain` : ""}`, val: `${num(h.tempC, 0)}°` }))), { cls: "wide" }) : empty("Hourly detail covers the next 24 hours only.");
  return { title: dayLong(t), crumb: "Weather", body };
}
