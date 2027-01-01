// Pieces several screens share.
import { esc } from "../core/dom.js";
import { icon, chev, wxIcon, wxName } from "../core/icons.js";
import { clock, when, dayShort, num, dur, val, cap, ymd } from "../core/format.js";
import { link, itemLink } from "../core/router.js";
import { row, rows, card, tag, meter } from "../ui/parts.js";
import { tape, TAPE_LEGEND } from "../ui/charts.js";

export const cutLength = (o) => `${o.precision === "hour" ? "about " : ""}${dur(o.minutes)}`;

// The instrument panel that states grid and battery. d: /api/today (signed in)
// or {glance} alone (signed out: no links, no flow tiles).
export function deck(d, { full = false, links = true } = {}) {
  const g = d.glance; const grid = d.grid?.state ?? (g.onGrid === null ? "unknown" : g.onGrid ? "on" : "cut");
  const cut = grid === "cut";
  const since = d.grid?.since ?? (g.sinceMs === null ? null : g.now - g.sinceMs);
  const rt = d.runtime?.now; const reserve = d.runtime?.reservePct ?? 10;
  const until = rt?.until ?? (g.runtimeMin === null ? null : g.now + g.runtimeMin * 60000);
  const minutes = rt?.minutes ?? g.runtimeMin;
  const pct = g.batteryPct;
  const w = (to, body, cls) => (links && to ? `<a class="${cls}" href="${to}">${body}</a>` : `<div class="${cls}">${body}</div>`);
  const stateWord = cut ? "Power cut" : grid === "on" ? "On the grid" : "Grid unknown";
  const stateNote = cut ? (since ? `since ${clock(since)}, ${dur((g.now - since) / 60000)}` : "") : `as of ${clock(g.now)}`;
  const ongoing = d.lastCut?.ongoing ? link("power", "outage", d.lastCut.id) : link("power", "grid");
  let kicker; let big; let small = "";
  if (cut && until) { kicker = "Battery lasts until about"; big = clock(until); } else if (!cut && until) { kicker = "If the power cut now, battery lasts"; big = dur(minutes); small = `until ${clock(until)}`; } else { kicker = "Battery"; big = pct === null ? "–" : `${num(pct, 0)}%`; }
  const watts = d.flows?.batteryW;
  const doing = cut ? (minutes !== null && minutes !== undefined ? `${dur(minutes)} left` : "supplying the house") : watts !== undefined && watts !== null && Math.abs(watts) >= 20 ? `${watts < 0 ? "charging" : "supplying"} ${num(Math.abs(watts), 0)} W` : g.charging ? "charging" : "";
  const load = g.loadW === null || g.loadW === undefined ? "" : `at ${num(g.loadW, 0)} W now${until ? `, to ${num(reserve)}%` : ""}`;
  let out = `<section class="deck wide span2 ${cut ? "cut" : ""} ${grid === "unknown" ? "unknown" : ""} ${full ? "" : "compact"}" data-key="deck" aria-label="Power status">`;
  out += w(ongoing, `<i aria-hidden="true"></i><strong id="title">${stateWord}</strong><span>${esc(stateNote)}${links ? " ›" : ""}</span>`, "state");
  out += w(link("power", "runtime"), `<div class="kicker">${kicker}</div><div class="big">${esc(big)}${small ? ` <em>${esc(small)}</em>` : ""}</div>`, "lead");
  out += w(link("power", "battery"), `${meter(pct, reserve)}<div class="sub"><span><strong>Battery ${pct === null ? "–" : `${num(pct, 0)}%`}</strong>${doing ? ` · ${esc(doing)}` : ""}</span><span>${esc(load)}</span></div>`, "lead");
  if (full && links && d.flows) {
    const f = d.flows;
    const signed = f.batteryW === null ? "–" : `${f.batteryW < 0 ? "+" : f.batteryW > 0 ? "−" : ""}${num(Math.abs(f.batteryW), 0)}`;
    const tiles = [
      [link("power", "gridw"), "Grid", cut ? "0" : num(f.gridW, 0), "W", "grid"],
      [link("power", "load"), "House", num(f.loadW, 0), "W", "load"],
      [link("control", "geyser"), "Geyser", d.geyser?.hasPower === false ? "No power" : num(f.geyserW, 0), d.geyser?.hasPower === false ? "" : "W", "geyser"],
      [link("power", "soc"), "Battery", signed, "W", "batt"],
    ];
    out += `<div class="flow">${tiles.map(([to, n, v, u, tone]) => `<a class="tone-${tone}" href="${to}"><small>${n} ›</small><b class="${u ? "" : "words"}">${esc(v)}<em>${u}</em></b></a>`).join("")}</div>`;
  }
  if (cut && links) out += `<a class="alert" href="${link("control", "geyser")}">${icon("flame")}<span>The geyser is on its own grid feed: it has <b>no power</b> during the cut and does not use the battery.</span></a>`;
  if (full && d.lastCut && !d.lastCut.ongoing && links) out += `<a class="lastcut" href="${link("power", "outage", d.lastCut.id)}">Last cut ${esc(dayShort(d.lastCut.start))}, ${esc(cutLength(d.lastCut))} ›</a>`;
  return `${out}</section>`;
}

export const tapeCard = (id, timeline, title, to) =>
  card(title, `<div class="body">${tape(id, timeline, `${title}: grid, battery, geyser and house load`)}${TAPE_LEGEND}</div>`, { to, more: "Open day", cls: "wide span2" });

const SEV = { bad: ["bad", "warn", "Act"], warn: ["warn", "warn", "Check"], info: ["", "info", "Note"], good: ["good", "check", "Fine"] };
export const severity = (s) => tag(...(SEV[s] || SEV.info));
// The VPS has no screen of its own, so its rows lead nowhere.
export const attentionRow = (a) => row({ key: a.id, to: a.id.startsWith("vps-") ? null : itemLink(a.item), lead: severity(a.severity), title: a.title, sub: a.detail || (a.since ? `since ${when(a.since)}` : "") });

export const eventLink = (e) => link("plan", "event", ymd(e.start), e.id);
export function eventRow(e, calendars = []) {
  const cal = calendars.find((c) => c.id === e.calendar)?.name ?? cap(String(e.calendar).replace(/^calendar\./, ""));
  return row({ key: `${e.id}-${e.start}`, to: eventLink(e), icon: "cal", title: e.title, sub: [dayShort(e.start), e.allDay ? "all day" : clock(e.start), cal].join(" · ") });
}

const ICONS = { cut: "plug", restored: "plug", geyser: "flame", automation: "toggle", "machine-down": "server", "machine-up": "server", startup: "server", restart: "box", job: "check", "job-failed": "warn", played: "music", script: "play" };
export const activityRow = (e, { self = false } = {}) =>
  row({ key: e.id, to: self ? null : itemLink(e.item), icon: ICONS[e.type] || "clock", title: e.title, sub: [when(e.t), e.detail].filter(Boolean).join(" · "), extra: e.severity === "bad" ? tag("bad", "warn", "Problem") : "" });

export function weatherRow(w) {
  if (!w?.available) return "";
  const today = w.daily?.[0];
  const rain = (w.hourly || []).find((h) => h.rainPct >= 40);
  const sub = [today ? `High ${num(today.hiC, 0)}°, low ${num(today.loC, 0)}°` : "", rain ? `rain ${num(rain.rainPct)}% from ${clock(rain.t)}` : ""].filter(Boolean).join(" · ");
  return row({ key: "weather", to: link("today", "weather"), lead: `<span class="tile-ic">${wxIcon(w.condition)}</span>`, title: `${num(w.tempC, 0)} °C, ${(w.label || wxName(w.condition)).toLowerCase()}`, sub });
}
export const stat = (title, big, foot, to) => `<a class="stat" href="${to}"><h3>${esc(title)} ${chev}</h3><b>${esc(big)}</b><small>${foot}</small></a>`;
