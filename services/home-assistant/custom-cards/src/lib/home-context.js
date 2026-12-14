// What deserves a place on the home screen right now. Pure functions (no DOM,
// no hass), unit-tested in home-context.test.js.
//
// The home screen used to show every tile all the time. Now it shows the
// clock, the weather and at most a few "focus" cards, picked by how much each
// matters at this moment: rain on the way, today's forecast in the morning, a
// low battery, someone arriving, the geyser heating, things due today.
// Everything else stays one tap away in a quiet row of chips.

const WET_STATES = new Set(["rainy", "pouring", "lightning-rainy", "lightning", "hail", "snowy-rainy", "snowy"]);

const HOUR = 3600000;

// Hourly forecast rows are { datetime, condition, precipitation (mm), temperature }.
// A row is wet when it carries real rain; the condition label is only used
// when the provider gives no amount.
export function isWetRow(row) {
  const mm = Number(row?.precipitation);
  if (Number.isFinite(mm)) return mm >= 0.3;
  return WET_STATES.has(row?.condition);
}

export function isWetState(state) {
  return WET_STATES.has(state);
}

function rows(list) {
  return (Array.isArray(list) ? list : [])
    .map((r) => ({ ...r, t: Date.parse(r?.datetime) }))
    .filter((r) => Number.isFinite(r.t))
    .sort((a, b) => a.t - b.t);
}

// Rain over the next `horizonH` hours.
//   { state: "now", until: Date|null, mm }   it is wet now; `until` = first dry hour (null: not within the horizon)
//   { state: "soon", at: Date, endsAt: Date|null, inMin, mm }   dry now, wet later
//   null                                      nothing to report
export function rainOutlook({ hourly, now, currentState, horizonH = 12 }) {
  const nowMs = now.getTime();
  const list = rows(hourly).filter((r) => r.t + HOUR > nowMs && r.t < nowMs + horizonH * HOUR);
  if (!list.length) {
    return isWetState(currentState) ? { state: "now", until: null, mm: 0 } : null;
  }
  const covering = list.find((r) => r.t <= nowMs);
  const wetNow = covering ? isWetRow(covering) || isWetState(currentState) : isWetState(currentState);
  const sumRun = (from) => {
    let mm = 0, i = from;
    while (i < list.length && isWetRow(list[i])) { mm += Number(list[i].precipitation) || 0; i++; }
    return { mm, end: i };
  };
  if (wetNow) {
    const start = covering ? list.indexOf(covering) : 0;
    const run = sumRun(start);
    const dry = list[run.end];
    return { state: "now", until: dry && dry.t > nowMs ? new Date(dry.t) : null, mm: run.mm };
  }
  const idx = list.findIndex((r) => isWetRow(r));
  if (idx < 0) return null;
  const at = Math.max(list[idx].t, nowMs);
  const run = sumRun(idx);
  const dry = list[run.end];
  return { state: "soon", at: new Date(at), endsAt: dry ? new Date(dry.t) : null, inMin: Math.max(0, Math.round((at - nowMs) / 60000)), mm: run.mm };
}

const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// High/low/condition for a calendar day (offset 0 = today, 1 = tomorrow).
export function dayOutlook(daily, now, offset = 0) {
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12);
  const row = rows(daily).find((r) => sameDay(new Date(r.t), target));
  if (!row) return null;
  const hi = Number(row.temperature), lo = Number(row.templow);
  return {
    high: Number.isFinite(hi) ? Math.round(hi) : null,
    low: Number.isFinite(lo) ? Math.round(lo) : null,
    condition: row.condition || "",
    mm: Number.isFinite(Number(row.precipitation)) ? Number(row.precipitation) : null,
    uv: Number.isFinite(Number(row.uv_index)) ? Number(row.uv_index) : null,
    wind: Number.isFinite(Number(row.wind_speed)) ? Number(row.wind_speed) : null,
  };
}

export function uvLabel(uv) {
  if (!Number.isFinite(uv)) return "";
  return uv >= 11 ? "extreme" : uv >= 8 ? "very high" : uv >= 6 ? "high" : uv >= 3 ? "moderate" : "low";
}

const two = (n) => String(n).padStart(2, "0");
export const clock = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`;

export function fmtIn(min) {
  if (min < 60) return `${Math.max(1, min)} min`;
  const h = Math.floor(min / 60), m = min % 60;
  return m >= 10 && h < 3 ? `${h} h ${m} min` : `${h} h`;
}

// A part of the day, for greetings and for deciding what is relevant.
export function dayPart(now, morning = { start: 6, end: 10 }) {
  const h = now.getHours() + now.getMinutes() / 60;
  if (h >= morning.start && h < morning.end) return "morning";
  if (h >= 17 && h < 22) return "evening";
  if (h >= 22 || h < 5) return "night";
  return "day";
}

// ctx:
//   now, part                 Date, dayPart()
//   today, tomorrow           dayOutlook() results
//   rain                      rainOutlook() result
//   power   { soc, flowW, gridOn, pvW, tariffPct, tariffLeftKwh }   flowW: + discharging, - charging
//   geyser  { heating, watts, left }
//   todos   { overdue, today }
//   arrivals [{ name, minutesAgo }]
//   limit   number of cards (default 3)
// Returns cards, most important first:
//   { id, kind, tone: "info"|"warn"|"alert", icon, kicker, title, sub, act?, score }
export function homeFocus(ctx) {
  const { now, part, today, tomorrow, rain, power = {}, geyser = {}, todos = {}, arrivals = [], extra = [], limit = 3 } = ctx;
  const out = [];
  const add = (c) => out.push(c);

  const mmText = (mm) => `${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm`;
  if (rain) {
    if (rain.state === "now") {
      add({ id: "rain", kind: "weather", tone: "warn", icon: "rainy", kicker: "Heads up", score: 94,
        title: "Raining now",
        sub: rain.until ? `Easing around ${clock(rain.until)}` : "Rain for the next few hours" });
    } else if (rain.inMin <= 12 * 60) {
      // Soon: say how long; later: say when. The amount and when it stops.
      const bits = [];
      if (rain.mm >= 0.5) bits.push(`about ${mmText(rain.mm)}`);
      if (rain.endsAt) bits.push(`easing ${clock(rain.endsAt)}`);
      add({ id: "rain", kind: "weather", tone: "warn", icon: "rainy", kicker: "Heads up",
        score: 92 - Math.min(14, Math.round(rain.inMin / 35)),
        title: rain.inMin <= 5 ? "Rain starting now" : rain.inMin <= 90 ? `Rain in ${fmtIn(rain.inMin)}` : `Rain around ${clock(rain.at)}`,
        sub: bits.length ? bits.join(" · ") : `From ${clock(rain.at)}` });
    }
  }

  // No "today" card: the header already shows today's high and low, and the
  // rain and heat cards say what matters about the day.

  if (today && today.high != null && today.high >= 35 && (part === "morning" || part === "day")) {
    const uv = today.uv != null && today.uv >= 8 ? `UV ${Math.round(today.uv)} (${uvLabel(today.uv)}) · ` : "";
    add({ id: "heat", kind: "weather", tone: "warn", icon: "sunny", kicker: "Heads up", score: 74,
      title: "Hot day", sub: `${uv}stay hydrated` });
  } else if (today && today.low != null && today.low <= 4 && (part === "morning" || part === "evening")) {
    add({ id: "cold", kind: "weather", tone: "warn", icon: "clear-night", kicker: "Heads up", score: 74,
      title: "Cold night", sub: "Frost possible" });
  }

  if (tomorrow && part === "evening") {
    const bits = [];
    if (tomorrow.low != null) bits.push(`low ${tomorrow.low}°`);
    if (tomorrow.mm != null && tomorrow.mm >= 1) bits.push(`${tomorrow.mm < 10 ? tomorrow.mm.toFixed(1) : Math.round(tomorrow.mm)} mm rain`);
    add({ id: "tomorrow", kind: "weather", tone: "info", icon: tomorrow.condition || "sunny", kicker: "Tomorrow", score: 64,
      title: tomorrow.high != null ? `${tomorrow.high}° high` : "Tomorrow", sub: bits.join(" · ") });
  }

  for (const a of arrivals) {
    if (a.minutesAgo <= 15) {
      add({ id: `arrived:${a.name}`, kind: "people", tone: "info", icon: "home", kicker: "Arrived", score: 88,
        title: `${a.name} is home`, sub: a.minutesAgo < 1 ? "Just now" : `${a.minutesAgo} min ago` });
    }
  }

  if (Number.isFinite(power.soc) && power.soc < 30 && power.gridOn !== false && power.flowW > 30) {
    add({ id: "battery-low", kind: "power", tone: "alert", icon: "battery", kicker: "Power", score: 96, act: "power",
      title: `Battery ${Math.round(power.soc)}%`, sub: "Running low and discharging" });
  }
  if (Number.isFinite(power.tariffPct) && power.tariffPct >= 90 && Number.isFinite(power.tariffLeftKwh)) {
    add({ id: "tariff", kind: "power", tone: "warn", icon: "bolt", kicker: "Power", score: 66, act: "power",
      title: `${Math.max(0, Math.round(power.tariffLeftKwh))} kWh to the next block`, sub: "After that every unit costs more" });
  }
  if (Number.isFinite(power.pvW) && power.pvW >= 2000 && Number.isFinite(power.soc) && power.soc >= 95 && !(power.flowW > 30)) {
    add({ id: "solar", kind: "power", tone: "info", icon: "sunny", kicker: "Solar", score: 52, act: "power",
      title: `${(power.pvW / 1000).toFixed(1)} kW from the sun`, sub: "Battery is full: a good time for heavy loads" });
  }

  if (geyser.heating) {
    add({ id: "geyser", kind: "geyser", tone: "info", icon: "flame", kicker: "Geyser", score: 58, act: "geyser",
      title: `Heating, ${(geyser.watts / 1000).toFixed(1)} kW`, sub: geyser.left || "Until it reaches temperature" });
  } else if (geyser.left) {
    add({ id: "geyser", kind: "geyser", tone: "info", icon: "flame", kicker: "Geyser", score: 56, act: "geyser",
      title: "Timer running", sub: geyser.left });
  }

  const { overdue = 0, today: due = 0 } = todos;
  if (overdue > 0) {
    add({ id: "todo", kind: "todo", tone: "warn", icon: "check", kicker: "To do", score: 72, act: "list:todo",
      title: `${overdue} overdue`, sub: due > 0 ? `and ${due} due today` : "Needs your attention" });
  } else if (due > 0) {
    add({ id: "todo", kind: "todo", tone: "info", icon: "check", kicker: "To do", score: part === "night" ? 20 : 62, act: "list:todo",
      title: due === 1 ? "1 thing today" : `${due} things today`, sub: "Tap to see the list" });
  }

  for (const c of extra) add(c); // cards built elsewhere (the calendar)

  return out.sort((a, b) => b.score - a.score).slice(0, limit);
}

// People who became "home" within the last `windowMin` minutes. `people` are
// person states ({ state, last_changed, attributes.friendly_name }). Skips the
// first load after a restart, when last_changed is just the restart time, only
// by the caller's window being short.
export function recentArrivals(people, nowMs, windowMin = 15) {
  const out = [];
  for (const p of people) {
    if (!p || p.state !== "home") continue;
    const since = Date.parse(p.last_changed);
    if (!Number.isFinite(since)) continue;
    const minutesAgo = Math.floor((nowMs - since) / 60000);
    if (minutesAgo >= 0 && minutesAgo <= windowMin) {
      out.push({ name: String(p.attributes?.friendly_name ?? "").split(" ")[0] || "Someone", minutesAgo });
    }
  }
  return out;
}

// The next few hours for the strip on tall screens: { label, temp, condition,
// mm, wet }. Starts at the hour that contains `now` (labelled "Now"), every
// `stepH` hours.
export function hourStrip(hourly, now, count = 6, stepH = 2) {
  const nowMs = now.getTime();
  const list = rows(hourly).filter((r) => r.t + HOUR > nowMs);
  const out = [];
  for (let i = 0; i < list.length && out.length < count; i += stepH) {
    const r = list[i];
    const t = Number(r.temperature);
    out.push({
      label: r.t <= nowMs ? "Now" : clock(new Date(r.t)),
      temp: Number.isFinite(t) ? Math.round(t) : null,
      condition: r.condition || "",
      mm: Number.isFinite(Number(r.precipitation)) ? Number(r.precipitation) : 0,
      wet: isWetRow(r),
    });
  }
  return out;
}
