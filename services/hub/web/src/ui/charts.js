// Hand-written SVG, drawn at the element's real width. A screen calls chart()
// or tape() to leave a placeholder; draw() fills every placeholder after the
// page has been patched, and only when its data or width changed.
import { esc } from "../core/dom.js";
import { clock, dayShort, dayNum, val, money, num, MONTHS, ymd, dur } from "../core/format.js";
import { link } from "../core/router.js";

const specs = new Map();
export const resetCharts = () => specs.clear();
function place(id, spec, label, height) {
  specs.set(id, spec);
  return `<div class="plot" data-static data-key="plot-${esc(id)}" data-chart="${esc(id)}" tabindex="0" role="img" aria-label="${esc(label)}. Use the left and right arrows to read values${spec.day ? ", Enter to open the day" : ""}." style="height:${height}px"></div>`;
}
export const chart = (id, spec) => place(id, spec, spec.label, 190);
export const tape = (id, timeline, label) => place(id, { type: "tape", tl: timeline, day: true }, label, 192);
export const heat = (id, grid) => place(id, { type: "heat", grid }, "Power cut start times by weekday and time of day", 190);

export const TAPE_LEGEND = '<div class="legend"><span><i style="background:var(--c-grid)"></i>Grid on</span><span><i class="hatch cut"></i>Power cut</span><span><i style="background:var(--c-batt)"></i>Battery %</span><span><i style="background:var(--c-geyser)"></i>Geyser heating</span><span><i style="background:var(--c-load)"></i>House load</span><span><i class="hatch"></i>No data</span></div>';

const DEFS = '<defs><pattern id="hz" width="5" height="5" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><line y2="5" stroke="var(--ink3)" stroke-width="1.4"/></pattern><pattern id="cz" width="6" height="6" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><rect width="6" height="6" fill="var(--cut)"/><line y2="6" stroke="#3a2204" stroke-width="2.4"/></pattern></defs>';
const nice = (v) => { const p = 10 ** Math.floor(Math.log10(v || 1)); return [1, 1.5, 2, 3, 4, 5, 6, 8, 10].map((x) => x * p).find((x) => x >= v) ?? v; };
const line = (x1, x2, y) => `<line x1="${x1}" x2="${x2}" y1="${y}" y2="${y}" stroke="var(--grid)"/>`;
const text = (x, y, s, anchor = "start") => `<text x="${x.toFixed(1)}" y="${y}" text-anchor="${anchor}">${esc(s)}</text>`;

function drawTape({ tl }, w) {
  const L = 52; const pw = w - L - 2; const span = tl.to - tl.from || 1;
  const X = (t) => L + ((Math.max(tl.from, Math.min(tl.to, t)) - tl.from) / span) * pw;
  let svg = text(0, 17, "Grid") + text(0, 60, "Battery") + text(0, 112, "Geyser") + text(0, 150, "Load") + [34, 80, 122, 164].map((y) => line(L, w, y)).join("");
  const holes = [];
  for (const s of tl.grid) {
    const x = X(s.from); const wd = Math.max(0, X(s.to) - x);
    if (s.state === "nodata") { holes.push(s); svg += `<rect x="${x}" y="2" width="${wd}" height="162" fill="url(#hz)" opacity=".5"/>`; } else if (s.state === "cut") svg += `<rect x="${x}" y="2" width="${Math.max(3, wd)}" height="24" fill="url(#cz)"/>`;
    else svg += `<rect x="${x}" y="5" width="${wd}" height="18" fill="var(--c-grid)"/>`;
  }
  const holed = (t) => holes.some((h) => t >= h.from && t < h.to);
  const maxLoad = Math.max(500, ...tl.load.map((r) => r[1] ?? 0));
  const path = (list, y) => { let p = ""; let pen = false; for (const r of list) { if (r[1] === null || holed(r[0])) { pen = false; continue; } p += `${pen ? "L" : "M"}${X(r[0]).toFixed(1)} ${y(r[1]).toFixed(1)}`; pen = true; } return p; };
  svg += `<path d="${path(tl.battery, (v) => 78 - v * 0.42)}" fill="none" stroke="var(--c-batt)" stroke-width="2.2" stroke-linejoin="round"/>`;
  svg += `<path d="${path(tl.load, (v) => 162 - (v / maxLoad) * 34)}" fill="none" stroke="var(--c-load)" stroke-width="1.8" stroke-linejoin="round"/>`;
  for (const b of tl.geyser.heating) svg += `<rect x="${X(b.from)}" y="92" width="${Math.max(2, X(b.to) - X(b.from) - 1)}" height="26" rx="3" fill="var(--c-geyser)"/>`;
  const every = w < 420 ? 4 : 6;
  for (let i = 0; i <= every; i++) { const t = tl.from + (span * i) / every; svg += text(X(t), 184, clock(t), i === 0 ? "start" : i === every ? "end" : "middle"); }
  const at = (list, t) => list.find((r) => r[0] === t)?.[1] ?? null;
  const pts = tl.battery.map((r) => {
    const t = r[0]; const state = tl.grid.find((s) => t >= s.from && t < s.to)?.state;
    const load = at(tl.load, t); const geyser = at(tl.geyser.power, t);
    return { x: X(t), t, html: state === "nodata" || holed(t) ? `<b>No data</b>${esc(dayShort(t))} ${clock(t)}` : `<b>${clock(t)}${state === "cut" ? " · Power cut" : ""}</b>Battery ${r[1] === null ? "–" : `${num(r[1], 0)}%`} · Load ${load === null ? "–" : `${num(load, 0)} W`}<br>Geyser ${geyser > 500 ? `${num(geyser, 0)} W` : "off"}` };
  });
  return { svg, pts, go: (p) => link("power", "day", ymd(p.t)), bottom: 166 };
}

function drawSeries(s, w) {
  const L = 40; const pw = w - L - 4; const y0 = 166; const ht = 152; const n = s.points.length;
  const bar = s.type === "bar";
  const all = s.points.flatMap((p) => [p.v, p.hi, s.compare ? p.prev : null]).filter((v) => v !== null && v !== undefined);
  const lows = s.points.flatMap((p) => [p.v, p.lo]).filter((v) => v !== null && v !== undefined);
  let min = 0; let max;
  if (s.unit === "%") max = 100;
  else if (!bar && (s.unit === "V" || s.unit === "°C") && lows.length) { min = Math.floor((Math.min(...lows) - 2) / 5) * 5; max = Math.ceil((Math.max(...all, s.ref?.value ?? min) + 2) / 5) * 5; } else {
    min = Math.min(0, ...lows); min = min < 0 ? -nice(-min) : 0;
    max = nice(Math.max(...all, s.ref?.value ?? 0, 1));
  }
  const step = bar ? pw / n : pw / Math.max(1, n - 1);
  const X = (i) => (bar ? L + i * step + step / 2 : L + i * step);
  const Y = (v) => y0 - ((v - min) / (max - min || 1)) * ht;
  const axis = (v) => (s.unit === "R" ? `R${num(v, v % 1 ? 1 : 0)}` : Math.abs(max - min) >= 2000 ? `${num(v / 1000, 1)}k` : num(v, v % 1 ? 1 : 0));
  let svg = [0, 0.5, 1].map((f) => { const v = min + (max - min) * f; return line(L, w, Y(v)) + text(0, Y(v) + 4, axis(v)); }).join("");
  // holes: hatch every stretch of missing buckets
  for (let i = 0; i < n; i++) {
    if (s.points[i].v !== null) continue;
    let j = i; while (j + 1 < n && s.points[j + 1].v === null) j++;
    const x = bar ? L + i * step : Math.max(L, X(i) - step / 2); const x2 = bar ? L + (j + 1) * step : Math.min(w - 4, X(j) + step / 2);
    svg += `<rect x="${x}" y="14" width="${Math.max(1, x2 - x)}" height="152" fill="url(#hz)" opacity=".45"/>`;
    i = j;
  }
  if (bar) {
    const bw = Math.min(34, Math.max(2, step - 2));
    s.points.forEach((p, i) => {
      if (p.v !== null && p.v !== 0) {
        const y = Y(p.v); const base = Y(0); const h = Math.abs(base - y); const r = Math.min(4, bw / 2, h);
        const top = Math.min(y, base);
        svg += `<path d="M${X(i) - bw / 2} ${base}V${top + r}q0 -${r} ${r} -${r}h${bw - 2 * r}q${r} 0 ${r} ${r}V${base}z" fill="var(--c-${s.color})"${p.partial ? ` fill-opacity=".45" stroke="var(--c-${s.color})" stroke-dasharray="3 2"` : ""}/>`;
      }
      if (s.compare && p.prev !== null && p.prev !== undefined) svg += `<rect x="${X(i) - bw / 2 - 1}" y="${Y(p.prev) - 1.5}" width="${bw + 2}" height="3" fill="var(--ink)" stroke="var(--card)" stroke-width=".8"/>`;
    });
  } else {
    const path = (k) => { let d = ""; let pen = false; s.points.forEach((p, i) => { if (p[k] === null || p[k] === undefined) { pen = false; return; } d += `${pen ? "L" : "M"}${X(i).toFixed(1)} ${Y(p[k]).toFixed(1)}`; pen = true; }); return d; };
    let seg = [];
    const flush = () => {
      if (seg.length > 1) svg += `<path d="M${seg.map((i) => `${X(i).toFixed(1)} ${Y(s.points[i].hi).toFixed(1)}`).join("L")}L${[...seg].reverse().map((i) => `${X(i).toFixed(1)} ${Y(s.points[i].lo).toFixed(1)}`).join("L")}Z" fill="var(--c-${s.color})" opacity=".18"/>`;
      seg = [];
    };
    s.points.forEach((p, i) => (p.v !== null && p.hi !== null && p.hi !== undefined ? seg.push(i) : flush()));
    flush();
    if (s.compare) svg += `<path d="${path("prev")}" fill="none" stroke="var(--ink)" stroke-width="1.2" stroke-dasharray="4 3" opacity=".7"/>`;
    svg += `<path d="${path("v")}" fill="none" stroke="var(--c-${s.color})" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
    // a lone sample has no line to draw: give it a dot
    s.points.forEach((p, i) => { if (p.v !== null && s.points[i - 1]?.v === null && (s.points[i + 1]?.v ?? null) === null) svg += `<circle cx="${X(i)}" cy="${Y(p.v)}" r="3" fill="var(--c-${s.color})"/>`; });
  }
  if (s.ref && s.ref.value >= min && s.ref.value <= max) svg += `<line x1="${L}" x2="${w}" y1="${Y(s.ref.value)}" y2="${Y(s.ref.value)}" stroke="var(--bad)" stroke-dasharray="5 4"/>` + text(w - 2, Y(s.ref.value) - 5, s.ref.label, "end");
  const every = Math.max(1, Math.ceil(n / (w < 420 ? 4 : 7)));
  s.points.forEach((p, i) => { if (!((n - 1 - i) % every)) svg += text(Math.min(w - 2, Math.max(L, X(i))), 185, p.label, i === n - 1 ? "end" : i * step < 20 ? "start" : "middle"); });
  const fmt = (v) => (v === null || v === undefined ? "No data" : s.unit === "R" ? money(v) : val(v, s.unit));
  const pts = s.points.map((p, i) => ({ x: X(i), t: p.t, html: `<b>${esc(fmt(p.v))}</b>${esc(p.long)}${p.partial ? " (incomplete)" : ""}${p.lo !== null && p.lo !== undefined && p.hi !== p.lo ? `<br>${esc(fmt(p.lo))} to ${esc(fmt(p.hi))}` : ""}${s.compare && p.prev !== null && p.prev !== undefined ? `<br>Before: ${esc(fmt(p.prev))}` : ""}` }));
  return { svg, pts, go: s.day ? (p) => link("power", "day", ymd(p.t)) : null, bottom: 166 };
}

function drawHeat({ grid }, w) {
  const L = 36; const cw = (w - L) / 6; const pts = []; let svg = "";
  const max = Math.max(1, ...grid.flat());
  ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].forEach((name, r) => {
    svg += text(0, r * 24 + 16, name);
    for (let h = 0; h < 6; h++) {
      const v = grid[r]?.[h] || 0; const level = v ? Math.max(1, Math.round((v / max) * 4)) : 0;
      svg += `<rect x="${L + h * cw + 1}" y="${r * 24 + 1}" width="${cw - 2}" height="22" rx="4" fill="var(--h${level})"/>`;
      pts.push({ x: L + h * cw + cw / 2, y: r * 24 + 12, html: `<b>${v} power cut${v === 1 ? "" : "s"}</b>${name} ${String(h * 4).padStart(2, "0")}:00 to ${String(h * 4 + 4).padStart(2, "0")}:00` });
    }
  });
  for (let h = 0; h < 6; h++) svg += text(L + h * cw + 2, 186, `${String(h * 4).padStart(2, "0")}h`);
  return { svg, pts, bottom: 168 };
}

const KINDS = { tape: drawTape, heat: drawHeat, bar: drawSeries, line: drawSeries };

export function draw() {
  for (const el of document.querySelectorAll("[data-chart]")) {
    const spec = specs.get(el.getAttribute("data-chart"));
    const w = Math.floor(el.clientWidth);
    if (!spec || !w) continue;
    const sig = `${w}|${JSON.stringify(spec)}`;
    if (el._sig === sig) continue;
    el._sig = sig;
    const h = parseInt(el.style.height, 10);
    const c = KINDS[spec.type](spec, w);
    el.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true">${DEFS}${c.svg}<line class="x" y1="0" y2="${c.bottom}" stroke="var(--ink)" stroke-width="1" visibility="hidden"/></svg><div class="tip" aria-live="polite"></div>`;
    wire(el, c, w);
  }
}

// Hover or first tap reads a value; click, second tap or Enter opens it.
function wire(el, c, w) {
  const tip = el.querySelector(".tip"); const x = el.querySelector(".x");
  let cur = -1; let armed = -1; let by = "";
  const show = (i) => {
    const p = c.pts[i]; if (!p) return;
    cur = i; x.setAttribute("x1", p.x); x.setAttribute("x2", p.x); x.setAttribute("visibility", "visible");
    tip.innerHTML = p.html + (c.go ? "<br><small>Press again to open the day</small>" : ""); tip.style.display = "block";
    tip.style.left = `${Math.max(0, Math.min(w - tip.offsetWidth, p.x - tip.offsetWidth / 2))}px`;
    tip.style.top = p.y !== undefined ? `${p.y - 60}px` : "-8px";
  };
  const hide = () => { tip.style.display = "none"; x.setAttribute("visibility", "hidden"); armed = -1; };
  const near = (e) => {
    const r = el.getBoundingClientRect(); const px = e.clientX - r.left; const py = e.clientY - r.top;
    let best = 0; let dist = 1e9;
    c.pts.forEach((p, i) => { const d = Math.abs(p.x - px) + (p.y !== undefined ? Math.abs(p.y - py) * 3 : 0); if (d < dist) { dist = d; best = i; } });
    return best;
  };
  const open = () => { if (c.go && c.pts[cur]) { const to = c.go(c.pts[cur]); if (location.hash !== to) location.hash = to; } };
  el.onpointermove = (e) => show(near(e));
  el.onpointerdown = (e) => { by = e.pointerType; };
  el.onpointerleave = (e) => { if (e.pointerType !== "touch" && by !== "touch") hide(); };
  el.onclick = (e) => { const i = near(e); const touch = by === "touch" || e.pointerType === "touch"; show(i); if (!touch || armed === i) open(); armed = i; };
  el.onblur = hide;
  el.onkeydown = (e) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); show(Math.max(0, Math.min(c.pts.length - 1, cur < 0 ? c.pts.length - 1 : cur + (e.key === "ArrowRight" ? 1 : -1)))); } else if (e.key === "Enter") open(); else if (e.key === "Escape") hide();
  };
}

// Axis and reading labels for a bucket start.
export function bucketLabels(t, bucket) {
  const d = new Date(t);
  if (bucket === "month") return { label: MONTHS[d.getMonth()], long: `${MONTHS[d.getMonth()]} ${d.getFullYear()}` };
  if (bucket === "day") return { label: dayNum(t), long: dayShort(t) };
  return { label: bucket === "long" ? dayNum(t) : clock(t), long: `${dayShort(t)} ${clock(t)}` };
}
export { dur };
