// The building blocks every screen is made of. Titles, values and labels are
// escaped here; `extra`, `body` and `lead` are markup built by the caller.
import { esc } from "../core/dom.js";
import { icon, chev } from "../core/icons.js";

// An icon takes the colour its subject has in the charts. `tone` overrides it;
// "" leaves it plain.
const TONES = { bolt: "grid", plug: "grid", batt: "batt", flame: "geyser", home: "load", coin: "money" };
const inner = ({ icon: ic, tone = TONES[ic], lead, title, sub, extra = "", val, valsub }) =>
  `${lead || (ic ? `<span class="tile-ic${tone ? ` tone-${tone}` : ""}">${icon(ic)}</span>` : "")}<span class="t"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span>${extra}${val !== undefined && val !== null ? `<span class="v">${esc(val)}${valsub ? `<small>${esc(valsub)}</small>` : ""}</span>` : ""}`;
// A chevron always means more data; a row with nowhere to go has none.
export const row = (o) => `<li${o.key ? ` data-key="${esc(o.key)}"` : ""}>${o.to ? `<a class="row" href="${o.to}">${inner(o)}${chev}</a>` : `<div class="row">${inner(o)}</div>`}${o.after || ""}</li>`;
// A row that opens something and also has a control beside it.
export const splitRow = (o, control) => `<li class="split"${o.key ? ` data-key="${esc(o.key)}"` : ""}>${o.to ? `<a class="row" href="${o.to}">${inner(o)}${chev}</a>` : `<div class="row">${inner(o)}</div>`}${control}</li>`;
export const rows = (list, label) => `<ul class="rows"${label ? ` aria-label="${esc(label)}"` : ""}>${list.join("")}</ul>`;
export const card = (title, body, { to, more = "All", cls = "" } = {}) =>
  `<section class="card ${cls}" data-key="card-${esc(title)}">${to ? `<a class="head" href="${to}"><h2>${esc(title)}</h2><span>${esc(more)}${chev}</span></a>` : `<div class="head"><h2>${esc(title)}</h2></div>`}${body}</section>`;
export const tag = (cls, ic, text) => `<span class="tag ${cls}">${ic ? icon(ic) : ""}${esc(text)}</span>`;
// pct: change against `label`; worse: true when more is bad, false when more is good.
export function delta(pct, label, worse) {
  if (pct === null || pct === undefined) return tag("", "", "No comparison yet");
  const p = Math.round(pct);
  if (!p) return tag("", "", `Same as ${label}`);
  const cls = worse === undefined || worse === null ? "" : p > 0 === worse ? "warn" : "good";
  return tag(cls, p > 0 ? "up" : "down", `${Math.abs(p)}% ${p > 0 ? "more" : "less"} than ${label}`);
}
export const value = (label, n, { unit = "", lead = "", tags = "", cls = "wide" } = {}) =>
  `<div class="value ${cls}" data-key="value"><p>${esc(label)}</p><div class="n">${esc(n)}${unit ? `<em>${esc(unit)}</em>` : ""}</div>${lead ? `<p class="lead-line">${esc(lead)}</p>` : ""}${tags}</div>`;
export const kpis = (list, cls = "wide") =>
  `<div class="kpis ${cls}" data-key="kpis-${esc(list[0]?.[0])}">${list.map(([k, v, s, to]) => {
    const body = `<small>${esc(k)}${to ? " ›" : ""}</small><b>${esc(v)}</b><span>${esc(s || "")}</span>`;
    return to ? `<a href="${to}">${body}</a>` : `<div>${body}</div>`;
  }).join("")}</div>`;
export const note = (text) => (text ? `<p class="note wide">${esc(text)}</p>` : "");
export const pad = (body, cls = "wide", key = "") => `<section class="card pad ${cls}"${key ? ` data-key="${esc(key)}"` : ""}>${body}</section>`;
export const btn = (act, label, { cls = "", data = {}, ic, disabled, pressed, aria } = {}) =>
  `<button type="button" class="btn ${cls}" data-act="${act}"${Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")}${disabled ? " disabled" : ""}${pressed === undefined ? "" : ` aria-pressed="${pressed}"`}${aria ? ` aria-label="${esc(aria)}"` : ""}>${ic ? icon(ic) : ""}${esc(label)}</button>`;
export const toggle = (on, label, act, { data = {}, disabled } = {}) =>
  `<button type="button" class="switch" role="switch" aria-checked="${!!on}" aria-label="${esc(label)}" data-act="${act}"${Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join("")}${disabled ? " disabled" : ""}><i></i></button>`;
export const empty = (text, cls = "wide") => `<div class="card pad ${cls}"><p>${esc(text)}</p></div>`;
export const skeleton = (n = 3) => `<div class="wide stack" data-key="skeleton" role="status" aria-label="Loading">${'<div class="skel" aria-hidden="true"></div>'.repeat(n)}</div>`;
export const retry = (message, path) => `<div class="card pad wide retry" data-key="retry-${esc(path)}" role="alert"><p>${esc(message)}</p>${btn("retry", "Try again", { data: { path } })}</div>`;
// What to show while (or instead of) an answer.
export const pending = (e, path) => (e.error ? retry(e.error.message, path) : skeleton());
// Sections of a combined answer that failed on their own.
export const missing = (list, path) => (list?.length ? retry(`Could not load: ${list.map((s) => s.replace(/([A-Z])/g, " $1").toLowerCase()).join(", ")}.`, path) : "");
export const meter = (pct, reserve = 10) => {
  const on = Math.round((pct ?? 0) / 5); const res = Math.round(reserve / 5);
  return `<div class="meter" aria-hidden="true">${Array.from({ length: 20 }, (_, i) => `<i class="${i < on ? "on" : ""} ${i < res ? "res" : ""}"></i>`).join("")}</div>`;
};
export const usage = (pct) => `<div class="usage" aria-hidden="true"><i style="width:${Math.max(0, Math.min(100, Number(pct) || 0))}%"></i></div>`;
export function spark(values, color) {
  const have = (values || []).filter((v) => v !== null && v !== undefined);
  if (have.length < 2) return "";
  const mx = Math.max(...have); const mn = Math.min(...have);
  let p = ""; let pen = false;
  values.forEach((v, i) => {
    if (v === null || v === undefined) { pen = false; return; }
    p += `${pen ? "L" : "M"}${((i * 64) / (values.length - 1)).toFixed(1)} ${(26 - ((v - mn) / (mx - mn || 1)) * 24).toFixed(1)}`; pen = true;
  });
  return `<svg class="spark" viewBox="0 0 64 28" aria-hidden="true"><path d="${p}" fill="none" stroke="var(--c-${color})" stroke-width="1.8"/></svg>`;
}
