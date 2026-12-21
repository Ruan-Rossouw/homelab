(() => {
  // src/lib/fluid-palette.js
  var DEFAULT_PALETTE = [
    [92, 52, 140],
    [168, 62, 116],
    [48, 86, 150],
    [196, 110, 70]
  ];
  function rgbToHsl(r, g, b) {
    r /= 255;
    g /= 255;
    b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h;
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    return [h / 6, s, l];
  }
  function hslToRgb(h, s, l) {
    if (s === 0) {
      const v = Math.round(l * 255);
      return [v, v, v];
    }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const f = (t) => {
      t = (t % 1 + 1) % 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255));
  }
  function tuneColor([r, g, b]) {
    const [h, s, l] = rgbToHsl(r, g, b);
    return hslToRgb(h, s < 0.08 ? s : Math.max(s, 0.55), Math.min(0.52, Math.max(0.26, l)));
  }
  function dist(a, b) {
    return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }
  function lumaSpread(data) {
    let sum = 0, sumSq = 0, n = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const y = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += y;
      sumSq += y * y;
      n++;
    }
    if (!n) return 0;
    const mean = sum / n;
    return Math.sqrt(Math.max(0, sumSq / n - mean * mean));
  }
  function extractPalette(data, count = 4) {
    if (lumaSpread(data) < 6) return null;
    const buckets = /* @__PURE__ */ new Map();
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      const key = data[i] >> 5 << 6 | data[i + 1] >> 5 << 3 | data[i + 2] >> 5;
      const e = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
      e.n++;
      e.r += data[i];
      e.g += data[i + 1];
      e.b += data[i + 2];
      buckets.set(key, e);
    }
    const ranked = [...buckets.values()].map((e) => {
      const rgb2 = [e.r / e.n, e.g / e.n, e.b / e.n];
      const [, s2, l2] = rgbToHsl(...rgb2);
      const extreme = l2 < 0.1 || l2 > 0.92 ? 0.15 : 1;
      return { rgb: rgb2, score: e.n * (0.25 + s2) * extreme };
    }).sort((a, b) => b.score - a.score);
    const picked = [];
    for (const { rgb: rgb2 } of ranked) {
      if (picked.every((p) => dist(p, rgb2) > 70)) picked.push(rgb2);
      if (picked.length === count) break;
    }
    const [h, s, l] = rgbToHsl(...picked[0] || DEFAULT_PALETTE[0]);
    for (let k = 1; picked.length < count; k++) {
      picked.push(hslToRgb(h + 0.08 * k * (k % 2 ? 1 : -1), Math.max(s, 0.4), l));
    }
    return picked.map(tuneColor);
  }
  var BLOBS = [
    { x: 0.22, y: 0.28, ax: 0.2, ay: 0.16, fx: 0.21, fy: 0.17, px: 0, py: 1.3, r: 0.6 },
    { x: 0.8, y: 0.22, ax: 0.18, ay: 0.2, fx: 0.16, fy: 0.23, px: 2.1, py: 0.4, r: 0.55 },
    { x: 0.3, y: 0.82, ax: 0.2, ay: 0.14, fx: 0.19, fy: 0.15, px: 4, py: 2.6, r: 0.58 },
    { x: 0.82, y: 0.78, ax: 0.16, ay: 0.18, fx: 0.14, fy: 0.2, px: 1.1, py: 3.7, r: 0.52 }
  ];
  function blobs(t) {
    return BLOBS.map((b) => ({
      x: b.x + b.ax * Math.sin(t * b.fx + b.px),
      y: b.y + b.ay * Math.cos(t * b.fy + b.py),
      r: b.r
    }));
  }
  function paletteFromText(text) {
    const t = String(text ?? "").trim().toLowerCase();
    if (!t) return DEFAULT_PALETTE;
    let h = 2166136261;
    for (let i = 0; i < t.length; i++) {
      h ^= t.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    const hue = h % 360 / 360;
    return [0, 0.11, -0.09, 0.22].map((o, i) => tuneColor(hslToRgb(hue + o, 0.55 + 0.08 * (i % 2), 0.34 - 0.03 * i)));
  }

  // src/lib/self-update.js
  var MIN_GAP_MS = 10 * 60 * 1e3;
  var RELOAD_SCENES = /* @__PURE__ */ new Set(["day", "morning", "away"]);
  function signature(text) {
    let h = 5381;
    for (let i = 0; i < text.length; i++) h = (h << 5) + h + text.charCodeAt(i) | 0;
    return `${text.length}:${(h >>> 0).toString(16)}`;
  }
  function shouldReload({ scene, loadedSig, serverSig, now, record }) {
    if (!serverSig || !loadedSig || serverSig === loadedSig) return false;
    if (!RELOAD_SCENES.has(scene)) return false;
    if (record?.failedSig === serverSig) return false;
    if (record?.t && now - record.t < MIN_GAP_MS) return false;
    return true;
  }
  function afterLoad(record, loadedSig) {
    if (record?.sig && record.sig !== loadedSig) return { ...record, failedSig: record.sig };
    return record || null;
  }

  // src/lib/sky.js
  var KEYS = [
    { e: -14, rise: ["#050b1a", "#0a1830", "#112747"], set: ["#050b1a", "#0a1830", "#112747"] },
    { e: -6, rise: ["#121f4a", "#363a6e", "#8a5878"], set: ["#101b44", "#32336a", "#7d4c6c"] },
    { e: 0, rise: ["#27386f", "#8b587c", "#d98a5c"], set: ["#23326a", "#7e4a78", "#d3703f"] },
    { e: 8, rise: ["#285894", "#5f80a8", "#c58862"], set: ["#254f89", "#6d729c", "#c78a58"] },
    { e: 25, rise: ["#184a88", "#276ba1", "#3f86ad"], set: ["#184a88", "#276ba1", "#3f86ad"] },
    { e: 55, rise: ["#123a76", "#1f609a", "#3679a6"], set: ["#123a76", "#1f609a", "#3679a6"] }
  ];
  var WEATHER = {
    sunny: null,
    "clear-night": null,
    partlycloudy: { c: "#60758b", a: 0.14 },
    cloudy: { c: "#566a7e", a: 0.34 },
    fog: { c: "#68788a", a: 0.4 },
    rainy: { c: "#3b4a5c", a: 0.5 },
    pouring: { c: "#2f3d4f", a: 0.58 },
    snowy: { c: "#7a8ea4", a: 0.32 },
    "snowy-rainy": { c: "#566a80", a: 0.42 },
    hail: { c: "#3b4a5c", a: 0.5 },
    lightning: { c: "#2d3849", a: 0.56 },
    "lightning-rainy": { c: "#2a3546", a: 0.6 },
    windy: { c: "#60758b", a: 0.12 },
    "windy-variant": { c: "#60758b", a: 0.16 },
    exceptional: { c: "#3b4a5c", a: 0.4 }
  };
  var hexToRgb = (h) => {
    const n = parseInt(h.slice(1), 16);
    return [n >> 16 & 255, n >> 8 & 255, n & 255];
  };
  var toHex = (rgb2) => `#${rgb2.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
  var mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  function skyStops(elevation, rising) {
    const e = Math.max(KEYS[0].e, Math.min(KEYS[KEYS.length - 1].e, elevation));
    let i = 0;
    while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
    const lo = KEYS[i], hi = KEYS[i + 1];
    const t = (e - lo.e) / (hi.e - lo.e);
    const side = rising ? "rise" : "set";
    return lo[side].map((c, k) => mix(hexToRgb(c), hexToRgb(hi[side][k]), t));
  }
  function skyPalette({ elevation, rising, weather }) {
    const el = Number(elevation);
    if (!Number.isFinite(el)) return null;
    const w = WEATHER[weather] || null;
    const stops = skyStops(el, rising !== false).map((rgb2) => w ? mix(rgb2, hexToRgb(w.c), w.a) : rgb2);
    const glowA = Math.max(0, 0.42 - Math.abs(el - 2) * 0.016) * (w ? 1 - w.a * 1.3 : 1);
    const glow = glowA > 0.02 ? {
      x: rising !== false ? 24 : 76,
      y: Math.max(52, 104 - Math.max(0, el) * 1.3),
      rgb: el < 12 ? [255, 168, 104] : [255, 226, 170],
      alpha: Math.min(0.45, glowA)
    } : null;
    const stars = el < -9 && (!w || w.a < 0.2);
    return { stops: stops.map(toHex), rgb: stops, glow, stars };
  }
  var STAR_SPOTS = [[12, 16, 1], [24, 38, 0.7], [37, 11, 0.9], [51, 27, 0.7], [63, 8, 1], [74, 33, 0.8], [86, 18, 0.9], [92, 44, 0.6], [6, 52, 0.6], [45, 47, 0.5]];
  function skyCss(p) {
    if (!p) return "";
    const layers = [];
    if (p.stars) {
      STAR_SPOTS.forEach(([x, y, a]) => layers.push(`radial-gradient(1.5px 1.5px at ${x}% ${y}%, rgba(255,255,255,${a}), rgba(255,255,255,0))`));
    }
    if (p.glow) {
      const [r, g, b] = p.glow.rgb;
      layers.push(`radial-gradient(ellipse 70% 60% at ${p.glow.x}% ${p.glow.y.toFixed(0)}%, rgba(${r},${g},${b},${p.glow.alpha.toFixed(2)}), rgba(${r},${g},${b},0) 72%)`);
    }
    layers.push(`linear-gradient(180deg, ${p.stops[0]} 0%, ${p.stops[1]} 55%, ${p.stops[2]} 100%)`);
    return layers.join(", ");
  }
  function skyKey({ elevation, rising, weather }) {
    const el = Number(elevation);
    return Number.isFinite(el) ? `${Math.round(el * 2) / 2}${rising === false ? "s" : "r"}${weather || ""}` : "";
  }

  // src/lib/todo.js
  function parseDue(due) {
    if (!due) return null;
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(due);
    const date = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(due);
    return Number.isNaN(date.getTime()) ? null : { date, allDay: !!day };
  }
  var startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  var pad = (n) => String(n).padStart(2, "0");
  function dueInfo(due, now) {
    const p = parseDue(due);
    if (!p) return { when: "none", label: "", at: Infinity };
    const days = Math.round((startOfDay(p.date) - startOfDay(now)) / 864e5);
    const time = p.allDay ? "" : `${pad(p.date.getHours())}:${pad(p.date.getMinutes())}`;
    const overdue = p.allDay ? days < 0 : p.date.getTime() < now.getTime();
    let day;
    if (days === 0) day = "Today";
    else if (days === 1) day = "Tomorrow";
    else if (days === -1) day = "Yesterday";
    else if (days > 1 && days < 7) day = p.date.toLocaleDateString("en-GB", { weekday: "long" });
    else day = p.date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    const when = overdue ? "overdue" : days === 0 ? "today" : "later";
    return { when, label: time ? `${day} ${time}` : day, at: p.date.getTime() };
  }
  var RANK = { overdue: 0, today: 1, later: 2, none: 3 };
  function openTodos(items, now) {
    return (items || []).filter((i) => i && i.status === "needs_action" && (i.summary || "").trim()).map((i, order) => ({ uid: i.uid, summary: i.summary.trim(), order, ...dueInfo(i.due, now) })).sort((a, b) => RANK[a.when] - RANK[b.when] || (a.at === b.at ? a.order - b.order : a.at - b.at));
  }
  function dueChoice(kind, now) {
    if (kind === "none") return null;
    const days = { today: 0, tomorrow: 1, week: 7 }[kind];
    if (days === void 0) return void 0;
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // src/lib/sheet-tint.js
  var mix2 = (c, k) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * k))));
  var rgb = (c) => `rgb(${c.join(",")})`;
  var rgba = (c, a) => `rgba(${c.join(",")},${a})`;
  var SHADOW = "0 30px 80px rgba(0,0,0,0.45), inset 0 0 0 1px rgba(255,255,255,0.14), inset 0 1px 0 rgba(255,255,255,0.22)";
  var SCENES = {
    day: [[11, 31, 58], [18, 58, 94], [27, 90, 115]],
    morning: [[58, 29, 63], [138, 62, 85], [224, 149, 90]],
    outage: [[26, 18, 8], [43, 29, 12], [58, 38, 16]]
  };
  function sheetTint(scene, palette, stops) {
    if (scene === "music" || scene === "browsing") {
      if (!palette || !palette.length) return null;
      const p = (i) => palette[i % palette.length];
      const stops2 = [mix2(p(0), 0.34), mix2(p(1), 0.46), mix2(p(2), 0.58)];
      return {
        bg: rgba(mix2(p(0), 0.42), 0.95),
        glass: rgba(mix2(p(0), 0.5), 0.6),
        // The same soft colour glows as the artwork's fluid background.
        full: `radial-gradient(circle at 88% 6%, ${rgba(mix2(p(1), 0.9), 0.5)} 0%, transparent 55%), radial-gradient(circle at 6% 96%, ${rgba(mix2(p(2), 0.9), 0.4)} 0%, transparent 55%), linear-gradient(160deg, ${rgb(stops2[0])} 0%, ${rgb(stops2[1])} 100%)`,
        dim: "rgba(0,0,0,0.28)",
        shadow: SHADOW
      };
    }
    const s = (scene === "day" || scene === "morning") && stops && stops.length === 3 ? stops.map((c) => c.map(Math.round)) : SCENES[scene];
    if (!s) return null;
    const g = scene === "morning" && !stops ? [s[0], mix2(s[1], 0.75), mix2(s[2], 0.5)] : s;
    return {
      bg: rgba(mix2(g[1], 0.55), 0.95),
      glass: rgba(mix2(g[1], 0.7), 0.62),
      full: `linear-gradient(160deg, ${rgb(g[0])} 0%, ${rgb(g[1])} 55%, ${rgb(g[2])} 100%)`,
      dim: "rgba(0,0,0,0.3)",
      shadow: SHADOW
    };
  }

  // src/lib/outputs.js
  var ACTIVE = /* @__PURE__ */ new Set(["playing", "paused", "buffering"]);
  function ownsPlayback(p) {
    return ACTIVE.has(p.state) && !!p.attributes?.active_queue;
  }
  function membersOf(entity) {
    const m = entity?.attributes?.group_members;
    return Array.isArray(m) ? m : [];
  }
  function leaderOf(players) {
    const list = players.filter((p) => p && p.state !== "unavailable");
    const grouped = list.find((p) => ownsPlayback(p) && membersOf(p).length > 1 && membersOf(p)[0] === p.entity_id);
    if (grouped) return grouped;
    return list.find(ownsPlayback) || null;
  }
  function playingElsewhere(outputs, states) {
    const players = outputs.map((o) => states[o.entity]).filter(Boolean);
    return !leaderOf(players) && players.some((p) => p.state === "playing");
  }
  function outputRows(outputs, states) {
    const players = outputs.map((o) => states[o.entity]).filter(Boolean);
    const leader = leaderOf(players);
    const inGroup = new Set(leader ? membersOf(leader).length ? membersOf(leader) : [leader.entity_id] : []);
    return outputs.map((o) => {
      const e = states[o.entity];
      return {
        entity: o.entity,
        name: o.name || e?.attributes?.friendly_name || o.entity,
        available: !!e && e.state !== "unavailable",
        on: inGroup.has(o.entity),
        canToggle: !!e && e.state !== "unavailable" && !!leader
      };
    });
  }
  function outputCall(outputs, states, target) {
    const rows2 = outputRows(outputs, states);
    const row = rows2.find((r) => r.entity === target);
    if (!row || !row.canToggle) return null;
    const leader = leaderOf(outputs.map((o) => states[o.entity]).filter(Boolean));
    if (row.on) return ["media_player", "unjoin", { entity_id: target }];
    return ["media_player", "join", { entity_id: leader.entity_id, group_members: [target] }];
  }
  function transferCall(outputs, sources, states, nowMs = Date.now()) {
    const src = sources.map((id) => states[id]).find((e) => e && e.state === "playing" && String(e.attributes?.media_title || "").trim());
    if (!src) return null;
    const outs = outputs.map((o) => states[o.entity]).filter((e) => e && e.state !== "unavailable");
    const target = outs.find((e) => e.state === "playing") || outs[0];
    if (!target) return null;
    const a = src.attributes;
    const title = String(a.media_title).trim();
    const artist = String(a.media_artist || "").trim();
    const data = { entity_id: target.entity_id, media_id: title, media_type: "track", enqueue: "replace" };
    if (artist) data.artist = artist;
    if (a.media_album_name) data.album = String(a.media_album_name).trim();
    let position = Number(a.media_position);
    if (Number.isFinite(position) && a.media_position_updated_at && src.state === "playing") {
      position += Math.max(0, (nowMs - new Date(a.media_position_updated_at).getTime()) / 1e3);
    }
    const info = { source: src.entity_id, target: target.entity_id, position: Number.isFinite(position) ? Math.round(position) : 0 };
    return [["music_assistant", "play_media", data], artist ? `${title} \u2013 ${artist}` : title, info];
  }
  function routeMusic(entity, outputs, states) {
    const players = outputs.map((o) => states[o.entity]).filter((e) => e && e.state !== "unavailable");
    if (!players.length) return entity;
    const leader = leaderOf(players);
    if (leader) return leader;
    if (entity && entity.state === "playing") return entity;
    return players.find((p) => p.attributes?.active_queue) || entity;
  }
  function leaderOfStates(outputs, states) {
    return leaderOf(outputs.map((o) => states[o.entity]).filter(Boolean));
  }

  // src/lib/fit.js
  var LAND_W = 1280;
  var LAND_H = 740;
  var PORT_W = 720;
  var PORT_H = 1100;
  var KIOSK_W_MIN = 1200;
  var KIOSK_W_MAX = 1400;
  var KIOSK_H_MIN = 700;
  var PORTRAIT_BELOW = 0.8;
  function computeFit(vw, vh) {
    if (!(vw > 0) || !(vh > 0)) return { scale: 1, width: vw, height: vh, narrow: false, identity: true };
    const portrait = vw / vh < PORTRAIT_BELOW;
    let scale = portrait ? Math.min(vw / PORT_W, vh / PORT_H) : Math.min(vw / LAND_W, vh / LAND_H);
    if (!portrait && vw >= KIOSK_W_MIN && vw <= KIOSK_W_MAX && vh >= KIOSK_H_MIN) scale = 1;
    const identity = Math.abs(scale - 1) < 5e-3;
    if (identity) scale = 1;
    return { scale, width: vw / scale, height: vh / scale, narrow: portrait, identity: identity && !portrait };
  }

  // src/lib/calendar.js
  var DAY = 864e5;
  var two = (n) => String(n).padStart(2, "0");
  var clock = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`;
  var startOfDay2 = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  function parseWhen(v) {
    if (typeof v !== "string") return null;
    const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
    if (day) return { date: new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])), allDay: true };
    const t = Date.parse(v);
    return Number.isFinite(t) ? { date: new Date(t), allDay: false } : null;
  }
  function cleanCalendarName(friendly, entityId = "") {
    const n = String(friendly || "").replace(/^\S+@\S+\s+/, "").replace(/\s+/g, " ").trim();
    if (n) return n;
    const id = String(entityId).replace(/^calendar\./, "").replace(/_/g, " ").trim();
    return id ? id.charAt(0).toUpperCase() + id.slice(1) : "Calendar";
  }
  function normalizeEvents(response, names = {}) {
    const out = [];
    const seen = /* @__PURE__ */ new Set();
    for (const [entity, body] of Object.entries(response || {})) {
      for (const e of body && body.events || []) {
        const s = parseWhen(e.start);
        let en = parseWhen(e.end);
        if (!s) continue;
        if (!en || en.date <= s.date) en = { date: new Date(s.date.getTime() + (s.allDay ? DAY : 36e5)), allDay: s.allDay };
        const title = String(e.summary || "").trim() || "Busy";
        const key = `${s.date.getTime()}|${en.date.getTime()}|${title.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          entity,
          calendar: names[entity] || cleanCalendarName("", entity),
          title,
          start: s.date,
          end: en.date,
          allDay: s.allDay,
          location: String(e.location || "").trim()
        });
      }
    }
    return out.sort((a, b) => a.start - b.start || Number(b.allDay) - Number(a.allDay) || a.title.localeCompare(b.title));
  }
  function onDay(ev, dayStart) {
    const next = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1);
    return ev.start < next && ev.end > dayStart;
  }
  function remaining(events, now) {
    return events.filter((e) => e.end > now);
  }
  function timeLabel(ev, dayStart) {
    if (ev.allDay) return "All day";
    const begins = ev.start >= dayStart;
    const next = new Date(dayStart.getFullYear(), dayStart.getMonth(), dayStart.getDate() + 1);
    const ends = ev.end <= next;
    if (begins && ends) return `${clock(ev.start)}\u2013${clock(ev.end)}`;
    if (begins) return `From ${clock(ev.start)}`;
    return ends ? `Until ${clock(ev.end)}` : "All day";
  }
  function dayLabel(dayStart, now) {
    const diff = Math.round((dayStart - startOfDay2(now)) / DAY);
    if (diff === 0) return "Today";
    if (diff === 1) return "Tomorrow";
    return dayStart.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short" });
  }
  function agenda(events, now, days = 7, keepToday = false) {
    const out = [];
    const today = startOfDay2(now);
    for (let i = 0; i < days; i++) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
      let list = events.filter((e) => onDay(e, d));
      if (i === 0) list = list.filter((e) => e.end > now);
      if (!list.length && !(i === 0 && keepToday)) continue;
      out.push({ day: d, label: dayLabel(d, now), events: list.map((e) => ({ ...e, when: timeLabel(e, d) })) });
    }
    return out;
  }
  function homeRows(events, now, max = 3, skip = null) {
    const rows2 = [];
    for (const g of agenda(events, now, 14)) {
      for (const e of g.events) {
        if (skip && e.start.getTime() === skip.start.getTime() && e.title === skip.title) continue;
        const isToday = g.label === "Today";
        rows2.push({ ...e, day: g.label, isToday, when: e.allDay ? "All day" : clock(e.start) });
        if (rows2.length >= max) return rows2;
      }
    }
    return rows2;
  }
  function shortDay(label, dayStart) {
    if (label === "Tomorrow") return "Tomorrow";
    return dayStart.toLocaleDateString("en-GB", { weekday: "short" });
  }
  function calendarCards(events, now, part) {
    const out = [];
    const nowMs = now.getTime();
    const timed = events.filter((e) => !e.allDay && e.end > now);
    const next = timed.find((e) => e.start > now);
    const live = timed.find((e) => e.start <= now);
    if (live) {
      out.push({
        id: `event-now:${live.title}`,
        kind: "calendar",
        tone: "info",
        icon: "calendar",
        kicker: "On now",
        score: 70,
        act: "calendar",
        title: live.title,
        sub: `Until ${clock(live.end)}${live.location ? " \xB7 " + live.location : ""}`,
        event: live
      });
    }
    let soonShown = false;
    if (next) {
      const inMin = Math.round((next.start.getTime() - nowMs) / 6e4);
      if (inMin <= 120) {
        soonShown = true;
        const when = inMin <= 1 ? "Starting now" : inMin < 60 ? `In ${inMin} min` : `In ${Math.floor(inMin / 60)} h${inMin % 60 >= 10 ? ` ${inMin % 60} min` : ""}`;
        out.push({
          id: `event-soon:${next.title}`,
          kind: "calendar",
          tone: inMin <= 30 ? "warn" : "info",
          icon: "calendar",
          kicker: when,
          score: inMin <= 15 ? 93 : inMin <= 60 ? 86 : 72,
          act: "calendar",
          title: next.title,
          sub: `${clock(next.start)}${next.location ? " \xB7 " + next.location : ""}`,
          event: next
        });
      }
    }
    if (part === "evening" || part === "night") {
      const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      const t0 = tomorrow.getTime();
      const early = timed.find((e) => e.start.getTime() >= t0 && e.start.getTime() < t0 + 11 * 36e5);
      if (early && !(soonShown && next === early)) {
        out.push({
          id: `event-tomorrow:${early.title}`,
          kind: "calendar",
          tone: "info",
          icon: "calendar",
          kicker: "Tomorrow",
          score: 68,
          act: "calendar",
          title: early.title,
          sub: `${clock(early.start)}${early.location ? " \xB7 " + early.location : ""}`,
          event: early
        });
      }
    }
    return out;
  }
  var ACCENTS = ["#7fd6c2", "#ffc857", "#8ab4ff", "#ff9a80", "#c9a7ff", "#9be58d", "#ff8fc0"];
  function accentFor(name) {
    let h = 0;
    for (const ch of String(name)) h = h * 31 + ch.charCodeAt(0) >>> 0;
    return ACCENTS[h % ACCENTS.length];
  }

  // src/lib/home-context.js
  var WET_STATES = /* @__PURE__ */ new Set(["rainy", "pouring", "lightning-rainy", "lightning", "hail", "snowy-rainy", "snowy"]);
  var HOUR = 36e5;
  function isWetRow(row) {
    const mm = Number(row?.precipitation);
    if (Number.isFinite(mm)) return mm >= 0.3;
    return WET_STATES.has(row?.condition);
  }
  function isWetState(state) {
    return WET_STATES.has(state);
  }
  function rows(list) {
    return (Array.isArray(list) ? list : []).map((r) => ({ ...r, t: Date.parse(r?.datetime) })).filter((r) => Number.isFinite(r.t)).sort((a, b) => a.t - b.t);
  }
  function rainOutlook({ hourly, now, currentState, horizonH = 12 }) {
    const nowMs = now.getTime();
    const list = rows(hourly).filter((r) => r.t + HOUR > nowMs && r.t < nowMs + horizonH * HOUR);
    if (!list.length) {
      return isWetState(currentState) ? { state: "now", until: null, mm: 0 } : null;
    }
    const covering = list.find((r) => r.t <= nowMs);
    const wetNow = covering ? isWetRow(covering) || isWetState(currentState) : isWetState(currentState);
    const sumRun = (from) => {
      let mm = 0, i = from;
      while (i < list.length && isWetRow(list[i])) {
        mm += Number(list[i].precipitation) || 0;
        i++;
      }
      return { mm, end: i };
    };
    if (wetNow) {
      const start = covering ? list.indexOf(covering) : 0;
      const run2 = sumRun(start);
      const dry2 = list[run2.end];
      return { state: "now", until: dry2 && dry2.t > nowMs ? new Date(dry2.t) : null, mm: run2.mm };
    }
    const idx = list.findIndex((r) => isWetRow(r));
    if (idx < 0) return null;
    const at = Math.max(list[idx].t, nowMs);
    const run = sumRun(idx);
    const dry = list[run.end];
    return { state: "soon", at: new Date(at), endsAt: dry ? new Date(dry.t) : null, inMin: Math.max(0, Math.round((at - nowMs) / 6e4)), mm: run.mm };
  }
  var sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  function dayOutlook(daily, now, offset = 0) {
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
      wind: Number.isFinite(Number(row.wind_speed)) ? Number(row.wind_speed) : null
    };
  }
  function uvLabel(uv) {
    if (!Number.isFinite(uv)) return "";
    return uv >= 11 ? "extreme" : uv >= 8 ? "very high" : uv >= 6 ? "high" : uv >= 3 ? "moderate" : "low";
  }
  var two2 = (n) => String(n).padStart(2, "0");
  var clock2 = (d) => `${two2(d.getHours())}:${two2(d.getMinutes())}`;
  function fmtIn(min) {
    if (min < 60) return `${Math.max(1, min)} min`;
    const h = Math.floor(min / 60), m = min % 60;
    return m >= 10 && h < 3 ? `${h} h ${m} min` : `${h} h`;
  }
  function dayPart(now, morning = { start: 6, end: 10 }) {
    const h = now.getHours() + now.getMinutes() / 60;
    if (h >= morning.start && h < morning.end) return "morning";
    if (h >= 17 && h < 22) return "evening";
    if (h >= 22 || h < 5) return "night";
    return "day";
  }
  function homeFocus(ctx) {
    const { now, part, today, tomorrow, rain, power = {}, geyser = {}, todos = {}, arrivals = [], extra = [], limit = 3 } = ctx;
    const out = [];
    const add = (c) => out.push(c);
    const mmText = (mm) => `${mm < 10 ? mm.toFixed(1) : Math.round(mm)} mm`;
    if (rain) {
      if (rain.state === "now") {
        add({
          id: "rain",
          kind: "weather",
          tone: "warn",
          icon: "rainy",
          kicker: "Heads up",
          score: 94,
          title: "Raining now",
          sub: rain.until ? `Easing around ${clock2(rain.until)}` : "Rain for the next few hours"
        });
      } else if (rain.inMin <= 12 * 60) {
        const bits = [];
        if (rain.mm >= 0.5) bits.push(`about ${mmText(rain.mm)}`);
        if (rain.endsAt) bits.push(`easing ${clock2(rain.endsAt)}`);
        add({
          id: "rain",
          kind: "weather",
          tone: "warn",
          icon: "rainy",
          kicker: "Heads up",
          score: 92 - Math.min(14, Math.round(rain.inMin / 35)),
          title: rain.inMin <= 5 ? "Rain starting now" : rain.inMin <= 90 ? `Rain in ${fmtIn(rain.inMin)}` : `Rain around ${clock2(rain.at)}`,
          sub: bits.length ? bits.join(" \xB7 ") : `From ${clock2(rain.at)}`
        });
      }
    }
    if (today && today.high != null && today.high >= 35 && (part === "morning" || part === "day")) {
      const uv = today.uv != null && today.uv >= 8 ? `UV ${Math.round(today.uv)} (${uvLabel(today.uv)}) \xB7 ` : "";
      add({
        id: "heat",
        kind: "weather",
        tone: "warn",
        icon: "sunny",
        kicker: "Heads up",
        score: 74,
        title: "Hot day",
        sub: `${uv}stay hydrated`
      });
    } else if (today && today.low != null && today.low <= 4 && (part === "morning" || part === "evening")) {
      add({
        id: "cold",
        kind: "weather",
        tone: "warn",
        icon: "clear-night",
        kicker: "Heads up",
        score: 74,
        title: "Cold night",
        sub: "Frost possible"
      });
    }
    if (tomorrow && part === "evening") {
      const bits = [];
      if (tomorrow.low != null) bits.push(`low ${tomorrow.low}\xB0`);
      if (tomorrow.mm != null && tomorrow.mm >= 1) bits.push(`${tomorrow.mm < 10 ? tomorrow.mm.toFixed(1) : Math.round(tomorrow.mm)} mm rain`);
      add({
        id: "tomorrow",
        kind: "weather",
        tone: "info",
        icon: tomorrow.condition || "sunny",
        kicker: "Tomorrow",
        score: 64,
        title: tomorrow.high != null ? `${tomorrow.high}\xB0 high` : "Tomorrow",
        sub: bits.join(" \xB7 ")
      });
    }
    for (const a of arrivals) {
      if (a.minutesAgo <= 15) {
        add({
          id: `arrived:${a.name}`,
          kind: "people",
          tone: "info",
          icon: "home",
          kicker: "Arrived",
          score: 88,
          title: `${a.name} is home`,
          sub: a.minutesAgo < 1 ? "Just now" : `${a.minutesAgo} min ago`
        });
      }
    }
    if (Number.isFinite(power.soc) && power.soc < 30 && power.gridOn !== false && power.flowW > 30) {
      add({
        id: "battery-low",
        kind: "power",
        tone: "alert",
        icon: "battery",
        kicker: "Power",
        score: 96,
        act: "power",
        title: `Battery ${Math.round(power.soc)}%`,
        sub: "Running low and discharging"
      });
    }
    if (Number.isFinite(power.tariffPct) && power.tariffPct >= 90 && Number.isFinite(power.tariffLeftKwh)) {
      add({
        id: "tariff",
        kind: "power",
        tone: "warn",
        icon: "bolt",
        kicker: "Power",
        score: 66,
        act: "power",
        title: `${Math.max(0, Math.round(power.tariffLeftKwh))} kWh to the next block`,
        sub: "After that every unit costs more"
      });
    }
    if (Number.isFinite(power.pvW) && power.pvW >= 2e3 && Number.isFinite(power.soc) && power.soc >= 95 && !(power.flowW > 30)) {
      add({
        id: "solar",
        kind: "power",
        tone: "info",
        icon: "sunny",
        kicker: "Solar",
        score: 52,
        act: "power",
        title: `${(power.pvW / 1e3).toFixed(1)} kW from the sun`,
        sub: "Battery is full: a good time for heavy loads"
      });
    }
    if (geyser.heating) {
      add({
        id: "geyser",
        kind: "geyser",
        tone: "info",
        icon: "flame",
        kicker: "Geyser",
        score: 58,
        act: "geyser",
        title: `Heating, ${(geyser.watts / 1e3).toFixed(1)} kW`,
        sub: geyser.left || "Until it reaches temperature"
      });
    } else if (geyser.left) {
      add({
        id: "geyser",
        kind: "geyser",
        tone: "info",
        icon: "flame",
        kicker: "Geyser",
        score: 56,
        act: "geyser",
        title: "Timer running",
        sub: geyser.left
      });
    }
    const { overdue = 0, today: due = 0 } = todos;
    if (overdue > 0) {
      add({
        id: "todo",
        kind: "todo",
        tone: "warn",
        icon: "check",
        kicker: "To do",
        score: 72,
        act: "list:todo",
        title: `${overdue} overdue`,
        sub: due > 0 ? `and ${due} due today` : "Needs your attention"
      });
    } else if (due > 0) {
      add({
        id: "todo",
        kind: "todo",
        tone: "info",
        icon: "check",
        kicker: "To do",
        score: part === "night" ? 20 : 62,
        act: "list:todo",
        title: due === 1 ? "1 thing today" : `${due} things today`,
        sub: "Tap to see the list"
      });
    }
    for (const c of extra) add(c);
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }
  function recentArrivals(people, nowMs, windowMin = 15) {
    const out = [];
    for (const p of people) {
      if (!p || p.state !== "home") continue;
      const since = Date.parse(p.last_changed);
      if (!Number.isFinite(since)) continue;
      const minutesAgo = Math.floor((nowMs - since) / 6e4);
      if (minutesAgo >= 0 && minutesAgo <= windowMin) {
        out.push({ name: String(p.attributes?.friendly_name ?? "").split(" ")[0] || "Someone", minutesAgo });
      }
    }
    return out;
  }
  function hourStrip(hourly, now, count = 6, stepH = 2) {
    const nowMs = now.getTime();
    const list = rows(hourly).filter((r) => r.t + HOUR > nowMs);
    const out = [];
    for (let i = 0; i < list.length && out.length < count; i += stepH) {
      const r = list[i];
      const t = Number(r.temperature);
      out.push({
        label: r.t <= nowMs ? "Now" : clock2(new Date(r.t)),
        temp: Number.isFinite(t) ? Math.round(t) : null,
        condition: r.condition || "",
        mm: Number.isFinite(Number(r.precipitation)) ? Number(r.precipitation) : 0,
        wet: isWetRow(r)
      });
    }
    return out;
  }

  // src/lib/panel-scene.js
  var VIDEO_TYPES = /* @__PURE__ */ new Set(["video", "movie", "tvshow", "episode", "tv_show"]);
  var MUSIC_TYPES = /* @__PURE__ */ new Set(["music", "track", "album", "playlist", "podcast"]);
  function parseClock(text) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(text ?? "").trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
  }
  function inWindow(now, start, end) {
    const s = parseClock(start);
    const e = parseClock(end);
    if (s === null || e === null || s === e) return false;
    const t = now.getHours() * 60 + now.getMinutes();
    return s < e ? t >= s && t < e : t >= s || t < e;
  }
  function mediaKind(entity) {
    if (!entity || entity.state !== "playing") return null;
    const type = String(entity.attributes?.media_content_type ?? "").toLowerCase();
    if (MUSIC_TYPES.has(type)) return "music";
    if (VIDEO_TYPES.has(type)) return "video";
    const app = String(entity.attributes?.app_name ?? "").toLowerCase();
    if (/music|spotify|podcast|tidal|deezer/.test(app)) return "music";
    return "video";
  }
  var ACTIVE_TV_STATES = /* @__PURE__ */ new Set(["playing", "paused", "idle", "buffering"]);
  var POWER_OFF_STATES = /* @__PURE__ */ new Set(["off", "standby", "unavailable", "unknown"]);
  function tvIsOff(tv, tvPower, now, timeoutMs) {
    if (tvPower && POWER_OFF_STATES.has(tvPower.state)) return true;
    if (!tv || !(timeoutMs > 0)) return false;
    if (tv.state !== "paused" && tv.state !== "idle") return false;
    const since = Date.parse(tv.last_changed);
    return Number.isFinite(since) && now.getTime() - since > timeoutMs;
  }
  var DEFAULT_BROWSING_TIMEOUT_MS = 15 * 60 * 1e3;
  var DEFAULT_MUSIC_LINGER_MS = 30 * 1e3;
  function recentlyPausedMusic(players, now, lingerMs) {
    if (!(lingerMs > 0)) return null;
    return players.find((e) => {
      if (!e || e.state !== "paused") return false;
      const type = String(e.attributes?.media_content_type ?? "").toLowerCase();
      const app = String(e.attributes?.app_name ?? "").toLowerCase();
      if (!(MUSIC_TYPES.has(type) || /music|spotify|podcast|tidal|deezer/.test(app))) return false;
      const since = Date.parse(e.last_changed);
      return Number.isFinite(since) && now.getTime() - since < lingerMs;
    }) || null;
  }
  function computeScene(input) {
    const {
      now,
      tv,
      music = [],
      people = [],
      sleep,
      morning,
      tvPower,
      browsingTimeoutMs = DEFAULT_BROWSING_TIMEOUT_MS,
      musicLingerMs = DEFAULT_MUSIC_LINGER_MS,
      grid
    } = input;
    const off = tvIsOff(tv, tvPower, now, browsingTimeoutMs);
    const tvKind = mediaKind(tv);
    if (tvKind === "video" && !(tvPower && POWER_OFF_STATES.has(tvPower.state))) {
      return { scene: "cinema", source: tv };
    }
    const musicSource = [tv, ...music].find((e) => mediaKind(e) === "music");
    if (musicSource) return { scene: "music", source: musicSource };
    const lingering = recentlyPausedMusic([tv, ...music], now, musicLingerMs);
    if (lingering) return { scene: "music", source: lingering };
    if (tv && (tv.state === "paused" || tv.state === "idle") && !off) {
      return { scene: "browsing", source: tv };
    }
    const tvActive = !!tv && ACTIVE_TV_STATES.has(tv.state) && !off;
    if (!tvActive && sleep && inWindow(now, sleep.start, sleep.end)) {
      return { scene: "sleep", source: null };
    }
    if (people.length > 0 && people.every((p) => p.state !== "home")) {
      return { scene: "away", source: null };
    }
    if (grid && grid.state === "off") {
      return { scene: "outage", source: null };
    }
    if (morning && inWindow(now, morning.start, morning.end)) {
      return { scene: "morning", source: null };
    }
    return { scene: "day", source: null };
  }
  var DEFAULT_HOLD_MS = {
    cinema: 5e3,
    music: 3e3,
    browsing: 8e3,
    sleep: 0,
    away: 3e4,
    outage: 5e3,
    morning: 0,
    day: 3e3
  };
  function stepScene(state, candidate, nowMs, hold = DEFAULT_HOLD_MS) {
    if (state.scene === null) {
      return { scene: candidate, candidate: null, candidateSince: 0 };
    }
    if (candidate === state.scene) {
      return { scene: state.scene, candidate: null, candidateSince: 0 };
    }
    const candidateSince = state.candidate === candidate ? state.candidateSince : nowMs;
    if (nowMs - candidateSince >= (hold[candidate] ?? 0)) {
      return { scene: candidate, candidate: null, candidateSince: 0 };
    }
    return { scene: state.scene, candidate, candidateSince };
  }
  function parseJellyfin(entity) {
    if (!entity || entity.state !== "playing" && entity.state !== "paused") return null;
    let d = entity.attributes?.data;
    if (typeof d === "string") {
      try {
        d = JSON.parse(d);
      } catch (e) {
        return null;
      }
    }
    if (!d || typeof d !== "object" || !d.title) return null;
    return d;
  }
  var norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  function matchesJellyfin(tv, jf) {
    if (!tv || !jf) return false;
    if (tv.state !== "playing" && tv.state !== "paused") return false;
    const t = norm(tv.attributes?.media_title);
    if (!t) return false;
    return t === norm(jf.title) || t === norm(jf.episode_title);
  }
  function sameText(a, b) {
    const x = norm(a);
    return x !== "" && x === norm(b);
  }
  function jellyfinFacts(jf) {
    const parts = [];
    if (jf.season != null) parts.push(`S${jf.season}`);
    if (jf.episode != null) parts.push(`E${jf.episode}`);
    if (jf.episode_title) parts.push(jf.episode_title);
    const chips = [];
    if (jf.year) chips.push(String(jf.year));
    if (jf.rating != null) chips.push(`\u2605 ${jf.rating}`);
    if (jf.runtime_min) chips.push(`${jf.runtime_min} min`);
    if (jf.official_rating) chips.push(jf.official_rating);
    if (Array.isArray(jf.genres) && jf.genres.length) chips.push(jf.genres.slice(0, 2).join(" \xB7 "));
    return { line: parts.join(" \xB7 "), chips };
  }
  var FEATURE = { PAUSE: 1, VOLUME_SET: 4, PREVIOUS: 16, NEXT: 32, VOLUME_STEP: 1024, PLAY: 16384 };
  function mediaControls(entity) {
    const f = Number(entity?.attributes?.supported_features) || 0;
    const has = (bit) => (f & bit) !== 0;
    const playPause = has(FEATURE.PAUSE) || has(FEATURE.PLAY);
    return {
      playPause,
      previous: has(FEATURE.PREVIOUS),
      next: has(FEATURE.NEXT),
      volume: has(FEATURE.VOLUME_STEP) || has(FEATURE.VOLUME_SET),
      any: playPause || has(FEATURE.PREVIOUS) || has(FEATURE.NEXT) || has(FEATURE.VOLUME_STEP) || has(FEATURE.VOLUME_SET)
    };
  }
  function controlCall(action, entity) {
    const id = entity?.entity_id;
    if (!id) return null;
    const c = mediaControls(entity);
    switch (action) {
      case "playpause":
        if (!c.playPause) return null;
        return ["media_player", entity.state === "playing" ? "media_pause" : "media_play", { entity_id: id }];
      case "previous":
        return c.previous ? ["media_player", "media_previous_track", { entity_id: id }] : null;
      case "next":
        return c.next ? ["media_player", "media_next_track", { entity_id: id }] : null;
      case "volume_up":
        return c.volume ? ["media_player", "volume_up", { entity_id: id }] : null;
      case "volume_down":
        return c.volume ? ["media_player", "volume_down", { entity_id: id }] : null;
      default:
        return null;
    }
  }
  function volumeCall(entity, delta) {
    const id = entity?.entity_id;
    if (!id) return null;
    const f = Number(entity.attributes?.supported_features) || 0;
    const cur = Number(entity.attributes?.volume_level);
    if ((f & FEATURE.VOLUME_SET) !== 0 && Number.isFinite(cur)) {
      const level = Math.max(0, Math.min(1, Math.round((cur + delta) * 100) / 100));
      return ["media_player", "volume_set", { entity_id: id, volume_level: level }];
    }
    if ((f & FEATURE.VOLUME_STEP) !== 0) return ["media_player", delta > 0 ? "volume_up" : "volume_down", { entity_id: id }];
    return null;
  }
  function asObject(v) {
    if (typeof v === "string") {
      try {
        v = JSON.parse(v);
      } catch (e) {
        return null;
      }
    }
    return v && typeof v === "object" ? v : null;
  }
  function jellyfinSource(sensor, tv) {
    if (!sensor || !tv || tv.state !== "paused") return null;
    const now = parseJellyfin(sensor);
    if (now && matchesJellyfin(tv, now)) return { data: now, from: "now" };
    const last = asObject(sensor.attributes?.last);
    if (last && last.title && matchesJellyfin(tv, last)) return { data: last, from: "last" };
    return null;
  }
  function jellyfinForTv(sensor, tv) {
    const hit = jellyfinSource(sensor, tv);
    return hit ? hit.data : null;
  }
  var DEFAULT_LAST_FILM_MS = 2 * 60 * 1e3;
  function carouselWanted(sensor, tv, nowMs, lastFilmMs = DEFAULT_LAST_FILM_MS) {
    if (!tv) return false;
    if (tv.state === "idle") return true;
    if (tv.state !== "paused") return false;
    const hit = jellyfinSource(sensor, tv);
    if (!hit || hit.from !== "last") return false;
    const since = Date.parse(sensor.last_changed);
    return Number.isFinite(since) && nowMs - since >= lastFilmMs;
  }
  function asList(v) {
    if (typeof v === "string") {
      try {
        v = JSON.parse(v);
      } catch (e) {
        return [];
      }
    }
    return Array.isArray(v) ? v.filter((i) => i && i.title && i.poster) : [];
  }
  function carouselItems(library, max = 14) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    const add = (items, label) => {
      for (const it of items) {
        const key = `${String(it.title).toLowerCase()}|${it.type || ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ ...it, label });
      }
    };
    add(asList(library?.attributes?.resume), "Continue watching");
    add(asList(library?.attributes?.recent), "Recently added");
    return out.slice(0, max);
  }
  function carouselPick(items, nowMs, stepMs = 15e3) {
    if (!items.length) return null;
    return items[Math.floor(nowMs / stepMs) % items.length];
  }
  function outageRuntimeMin({ soc, ah, volts, loadW, reservePct = 10, capacityWh }) {
    const cap = Number.isFinite(Number(capacityWh)) && Number(capacityWh) > 0 ? Number(capacityWh) : Number(ah) * Number(volts);
    const n = [soc, cap, loadW].map(Number);
    if (n.some((v) => !Number.isFinite(v)) || n[2] < 20) return null;
    const usableWh = n[1] * Math.max(0, n[0] - reservePct) / 100;
    return Math.round(usableWh / n[2] * 60);
  }
  function fmtMinutes(min) {
    if (!Number.isFinite(min) || min < 0) return "";
    const h = Math.floor(min / 60), m = min % 60;
    return h > 0 ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
  }

  // src/wall-panel-card.js
  var DEFAULT_BRIGHTNESS = {
    cinema: 0,
    sleep: 0,
    away: 0.12,
    outage: 0.3,
    music: 0.3,
    browsing: 0.2,
    morning: 0.5,
    day: 0.4
  };
  var STYLES = `
  :host { display: block; }
  .stage {
    position: fixed; inset: 0; z-index: 2147483000;
    overflow: hidden; color: #f4f6fa; touch-action: none;
    --ff: Roboto, "Noto Sans", sans-serif;
    font-family: var(--ff);
    -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-text-size-adjust: 100%;
    background: #000;
    -webkit-user-select: none; user-select: none; -webkit-touch-callout: none;
  }
  .stage button, .stage [data-act] { -webkit-tap-highlight-color: transparent; }
  .stage button:active, .stage .tap:active, .stage .tsec:active, .stage .mini:active, .stage .minibar:active, .stage .orb:active,
  .stage .badge[data-act]:active { opacity: 0.7; }
  .layer { position: absolute; inset: 0; }
  .bg-day { background: linear-gradient(160deg, #0b1f3a 0%, #123a5e 55%, #1b5a73 100%); }
  .bg-morning { background: linear-gradient(160deg, #3a1d3f 0%, #8a3e55 50%, #e0955a 100%); }
  .bg-away { background: #05070b; }
  .bg-outage { background: linear-gradient(160deg, #1a1208 0%, #2b1d0c 60%, #3a2610 100%); }
  .outage { display: flex; flex-direction: column; height: 100%; }
  .outage .oh { display: flex; justify-content: space-between; align-items: baseline; }
  .outage .otitle { font-size: 40px; font-weight: 300; color: #ffc857; letter-spacing: 1px; }
  .outage .osince { font-size: 28px; opacity: 0.7; }
  .outage .obig { display: flex; align-items: baseline; gap: 28px; margin-top: 30px; }
  .outage .opct { font-size: 190px; font-weight: 200; line-height: 1; font-variant-numeric: tabular-nums; }
  .outage .opct small { font-size: 60px; opacity: 0.7; margin-left: 6px; }
  .outage .orun { font-size: 44px; font-weight: 300; }
  .outage .orun span { display: block; font-size: 24px; opacity: 0.6; letter-spacing: 2px; text-transform: uppercase; margin-bottom: 4px; }
  .outage .bar { height: 14px; margin-top: 24px; }
  .outage .row { margin-right: 230px; }
  .bg-art { background: #080a10; }
  .bg-art canvas { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0.85; }
  .bg-art .veil { position: absolute; inset: 0; background: rgba(0, 0, 0, 0.38); }
  .bg-art canvas.fluid { opacity: 1; }
  .bg-art .veil.light { background: rgba(0, 0, 0, 0.14); }
  .bg-art .veil.dim { background: rgba(0, 0, 0, 0.26); }
  .content { position: absolute; inset: 0; padding: 56px 72px; display: flex; flex-direction: column; }

  .clock { font-weight: 200; letter-spacing: -2px; line-height: 1; font-variant-numeric: tabular-nums; }
  .clock.hero { font-size: 250px; margin-top: 20px; }
  .clock.small { font-size: 72px; letter-spacing: 0; opacity: 0.85; }
  .date { font-size: 34px; font-weight: 300; opacity: 0.8; margin-top: 8px; letter-spacing: 1px; }
  .greeting { font-size: 40px; font-weight: 300; opacity: 0.9; margin-bottom: 4px; }

  .row { display: flex; gap: 24px; margin-top: auto; }
  .tile {
    flex: 1; background: rgba(255, 255, 255, 0.09); border-radius: 28px;
    padding: 26px 30px; min-width: 0;
  }
  .tile .label { font-size: 22px; opacity: 0.65; text-transform: uppercase; letter-spacing: 2px; }
  .tile .value { font-size: 58px; font-weight: 300; margin-top: 6px; white-space: nowrap; }
  .tile .value small { font-size: 26px; opacity: 0.7; margin-left: 6px; font-weight: 300; }
  .tile .sub { font-size: 24px; opacity: 0.7; margin-top: 4px; }
  .bar { height: 10px; border-radius: 5px; background: rgba(255, 255, 255, 0.15); margin-top: 14px; overflow: hidden; }
  .bar > i { display: block; height: 100%; border-radius: 5px; background: var(--accent, #7fd6c2); }
  .dot { display: inline-block; width: 14px; height: 14px; border-radius: 50%; margin-right: 10px; background: #5fdc8c; vertical-align: middle; }
  .dot.warn { background: #ff9f43; box-shadow: 0 0 12px #ff9f43; }
  .dot.off { background: #666; }
  .top { display: flex; justify-content: space-between; align-items: flex-start; }
  .tl { min-width: 0; }
  .wx { text-align: right; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .wx:active { opacity: 0.75; }
  .wx .wxmain { display: flex; align-items: center; justify-content: flex-end; gap: 16px; }
  .wx .wxi { width: 92px; height: 92px; flex: none; }
  .wx .temp { font-size: 96px; font-weight: 200; line-height: 1; }
  .wx .cond { font-size: 30px; opacity: 0.8; margin-top: 6px; }
  .wx .range { font-size: 26px; opacity: 0.6; margin-top: 4px; font-variant-numeric: tabular-nums; }

  /* Home: what matters now (focus cards), then the quiet pill row. */
  .lower { margin-top: auto; display: flex; flex-direction: column; gap: 22px; }
  .lower .row { margin-top: 0; }
  .fcard { flex: 1 1 0; display: flex; align-items: center; gap: 22px; padding: 24px 28px; min-width: 0;
           border-radius: 28px; background: rgba(255, 255, 255, 0.09); -webkit-tap-highlight-color: transparent; }
  .fcard.tap { cursor: pointer; }
  .fcard.warn { background: rgba(255, 200, 87, 0.17); }
  .fcard.alert { background: rgba(255, 122, 89, 0.26); }
  .ficon { flex: none; width: 68px; height: 68px; border-radius: 50%; background: rgba(255, 255, 255, 0.12);
           display: flex; align-items: center; justify-content: center; color: #fff; }
  .ficon svg { width: 40px; height: 40px; }
  .fcard.warn .ficon { background: rgba(255, 200, 87, 0.26); }
  .fcard.alert .ficon { background: rgba(255, 122, 89, 0.34); }
  .ftxt { min-width: 0; }
  .fcard .kicker { font-size: 19px; letter-spacing: 2px; }
  .ftitle { font-size: 34px; font-weight: 300; line-height: 1.12; margin-top: 4px; }
  .fsub { font-size: 22px; opacity: 0.7; margin-top: 4px; }
  .row.focus .tile.mini { flex: 1.25; }
  .hours { display: none; }
  .sheet .hours { display: flex; justify-content: space-between; margin-top: 20px; padding: 14px 10px 10px; border-radius: 24px; background: rgba(255, 255, 255, 0.09); }
  .sheet .hr .wxi { width: 46px; height: 46px; }
  .sheet .days { margin-top: 14px; }
  .sheet .day { display: flex; align-items: center; gap: 20px; height: 58px; padding: 0 24px; margin-top: 8px; border-radius: 20px; background: rgba(255, 255, 255, 0.09); }
  .sheet .day .dn { flex: 1; font-size: 28px; font-weight: 300; }
  .sheet .day .wxi { width: 40px; height: 40px; flex: none; }
  .sheet .day .dm { width: 100px; text-align: right; font-size: 22px; color: #8ab4ff; }
  .sheet .day .dt { width: 120px; text-align: right; font-size: 30px; font-variant-numeric: tabular-nums; }
  .sheet .day .dt span { opacity: 0.5; margin-right: 14px; font-size: 26px; }
  .pills { display: flex; flex-wrap: wrap; gap: 12px; }
  .pill { border: 0; color: #fff; font-family: inherit; font-size: 24px; display: flex; align-items: center; gap: 10px;
          height: 56px; padding: 0 24px; border-radius: 28px; background: rgba(255, 255, 255, 0.09);
          touch-action: manipulation; cursor: pointer; -webkit-tap-highlight-color: transparent; white-space: nowrap; }
  .pill .ps { opacity: 0.62; }
  .pill .dot { margin: 0; width: 12px; height: 12px; }

  .media { display: flex; align-items: center; gap: 72px; height: 100%; }
  .art { flex: none; border-radius: 26px; background-size: cover; background-position: center;
         box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55); background-color: rgba(255,255,255,0.08); }
  .media.square .art { width: 420px; height: 420px; }
  .media.poster .art { width: 400px; height: 600px; }
  .media.wide .art { width: 560px; height: 315px; }
  .media.wide .title { font-size: 56px; }
  .media.none .art { display: none; }
  .media.none .title { font-size: 76px; }
  .media.none .meta { max-width: 980px; }
  .meta { min-width: 0; flex: 1; }
  .kicker { font-size: 24px; letter-spacing: 3px; text-transform: uppercase; opacity: 0.65; }
  .title { font-size: 66px; font-weight: 300; line-height: 1.08; margin-top: 12px;
           display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .artist { font-size: 38px; opacity: 0.85; margin-top: 14px; font-weight: 300; }
  .album { font-size: 28px; opacity: 0.6; margin-top: 8px; }
  .progress { margin-top: 36px; }
  .progress .bar { height: 8px; }
  .progress .times { display: flex; justify-content: space-between; font-size: 22px; opacity: 0.6; margin-top: 10px; }
  .media.desc .title { font-size: 60px; -webkit-line-clamp: 2; }
  .media.desc .progress { margin-top: 26px; }
  .chips { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 22px; }
  .chip { padding: 6px 16px; border-radius: 18px; background: rgba(255, 255, 255, 0.12); font-size: 22px; letter-spacing: 0.5px; }
  .overview { font-size: 26px; line-height: 1.35; opacity: 0.8; margin-top: 22px;
              display: -webkit-box; -webkit-line-clamp: 6; -webkit-box-orient: vertical; overflow: hidden; }
  .content.fade { animation: wpfade 0.9s ease; }
  @keyframes wpfade { from { opacity: 0; } to { opacity: 1; } }
  .controls { display: flex; align-items: center; gap: 20px; margin-top: 28px; }
  .ctl { width: 76px; height: 76px; border-radius: 50%; border: 0; padding: 0; color: #fff;
         background: rgba(255, 255, 255, 0.14); display: flex; align-items: center; justify-content: center;
         touch-action: manipulation; cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .ctl svg { width: 34px; height: 34px; fill: currentColor; }
  .ctl.big { width: 96px; height: 96px; background: rgba(255, 255, 255, 0.26); }
  .ctl.big svg { width: 44px; height: 44px; }
  .ctl.small { width: 62px; height: 62px; }
  .ctl.small svg { width: 26px; height: 26px; }
  .ctl.wide { width: auto; border-radius: 48px; padding: 0 34px 0 26px; gap: 14px; font: 500 28px var(--ff); }
  .ctl.pressed { transform: scale(0.92); background: rgba(255, 255, 255, 0.4); }
  .vol { display: flex; align-items: center; gap: 12px; margin-left: 22px; padding-left: 28px;
         border-left: 2px solid rgba(255, 255, 255, 0.16); font-size: 26px; opacity: 0.95; }
  .vol span { min-width: 64px; text-align: center; font-variant-numeric: tabular-nums; }
  .badge { display: inline-block; margin-top: 26px; padding: 8px 20px; border-radius: 22px;
           background: rgba(255,255,255,0.14); font-size: 24px; letter-spacing: 1px; }
  .badge[data-act] { cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .badge[data-act]::after { content: "\u203A"; margin-left: 12px; opacity: 0.6; }
  .sheet .sprow { display: flex; align-items: center; gap: 18px; margin-top: 26px; padding-top: 22px; border-top: 2px solid rgba(255,255,255,0.1); }
  .sheet .sstate + .sprow { border-top: 0; padding-top: 0; }
  .sheet .sptxt { flex: 1; min-width: 0; }
  .sheet .spname { font-size: 30px; line-height: 1.15; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  .sheet .spstate { font-size: 22px; opacity: 0.65; margin-top: 4px; }
  .sheet .spvol { display: flex; align-items: center; gap: 10px; font-size: 26px; font-variant-numeric: tabular-nums; }
  .sheet .spvol span { min-width: 70px; text-align: center; }
  .sheet .spbtn { width: 76px; height: 76px; border-radius: 50%; border: 0; color: #fff; background: rgba(255,255,255,0.12); display: flex; align-items: center; justify-content: center; touch-action: manipulation; }
  .sheet .spbtn.on { background: #e8833a; }
  .ctl.pressed, .sheet .spbtn.pressed { transform: scale(0.92); }
  .sheet .spbtn.small { width: 62px; height: 62px; }
  .sheet .spbtn svg { width: 34px; height: 34px; fill: currentColor; }
  .sheet .spbtn.small svg { width: 26px; height: 26px; }
  .corner { position: absolute; right: 72px; bottom: 44px; }
  .content, .dots, .homebtn, .sheet-bg .sheet { transform: translate(var(--sx, 0px), var(--sy, 0px)); transition: transform 4s ease-in-out; }
  .content.enter { animation: wpenter 0.9s cubic-bezier(.2,.7,.2,1); }
  @keyframes wpenter { from { opacity: 0; transform: scale(1.04); } to { opacity: 1; transform: none; } }
  .row .tile.power { flex: 1.3; }
  .row .tile.tap { cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .pwr-line { display: flex; align-items: baseline; gap: 18px; }
  .pwr-state { font-size: 24px; opacity: 0.8; }
  .pwr-meta { display: flex; justify-content: space-between; font-size: 22px; opacity: 0.7; margin-top: 10px; }
  .mini { flex: 1.5; display: flex; align-items: center; gap: 22px; padding: 18px 22px; cursor: pointer; }
  .mini .mart { flex: none; width: 112px; height: 112px; border-radius: 18px; background-size: cover; background-position: center;
                background-color: rgba(255,255,255,0.1); box-shadow: 0 8px 24px rgba(0,0,0,0.4); }
  .mini .mtxt { min-width: 0; flex: 1; }
  .mini .mtitle { font-size: 30px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .mini .mart-sub { font-size: 22px; opacity: 0.7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 2px; }
  .mini .mbtns { display: flex; gap: 12px; margin-top: 12px; }
  .mini .ctl { width: 58px; height: 58px; }
  .mini .ctl svg { width: 26px; height: 26px; }
  .mini.idle { opacity: 0.7; }
  .minibar { display: flex; align-items: center; gap: 22px; margin-top: 22px; padding: 12px 26px 12px 14px; border-radius: 44px;
             background: rgba(255,255,255,0.09); cursor: pointer; }
  .minibar .mart { width: 72px; height: 72px; border-radius: 50%; background-size: cover; background-position: center; background-color: rgba(255,255,255,0.1); flex: none; }
  .minibar .mtxt { flex: 1; min-width: 0; font-size: 28px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .minibar .mtxt span { opacity: 0.65; margin-left: 14px; font-size: 24px; }
  .minibar .ctl { width: 60px; height: 60px; }
  .minibar .ctl svg { width: 26px; height: 26px; }
  .minibar.idle { opacity: 0.65; }
  .orb { position: absolute; right: 72px; bottom: 210px; width: 132px; height: 132px; cursor: pointer; }
  .orb .mart { position: absolute; inset: 10px; border-radius: 50%; background-size: cover; background-position: center;
               background-color: rgba(255,255,255,0.12); box-shadow: 0 10px 30px rgba(0,0,0,0.45); }
  .orb svg.ring { position: absolute; inset: 0; width: 132px; height: 132px; transform: rotate(-90deg); }
  .orb.idle { opacity: 0.6; }
  .dots { position: absolute; left: 0; right: 0; bottom: 14px; display: flex; justify-content: center; gap: 14px; pointer-events: none; }
  .dots i { width: 10px; height: 10px; border-radius: 50%; background: rgba(255,255,255,0.28); }
  .dots i.on { background: rgba(255,255,255,0.85); }
  .sheet-bg { position: absolute; inset: 0; background: var(--sheet-dim, rgba(0,0,0,0.55)); display: flex; align-items: center; justify-content: center; z-index: 5;
              animation: wpfade 0.25s ease; }
  .sheet { width: 620px; padding: 40px 48px; border-radius: 36px; background: var(--sheet-bg, rgba(28,34,46,0.96)); box-shadow: var(--sheet-shadow, 0 30px 80px rgba(0,0,0,0.6)); }
  /* Where the browser can blur what is behind, the sheet is frosted glass. */
  @supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) {
    .sheet-bg:not(.full) { -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px); }
    .sheet:not(.wide) { background: var(--sheet-glass, var(--sheet-bg, rgba(28,34,46,0.96)));
                        -webkit-backdrop-filter: blur(26px) saturate(1.5); backdrop-filter: blur(26px) saturate(1.5); }
  }
  .sheet h2 { margin: 0; font-size: 40px; font-weight: 300; }
  .sheet .sstate { font-size: 26px; opacity: 0.75; margin-top: 8px; }
  .sheet .srow { display: flex; gap: 18px; margin-top: 30px; }
  .sheet .sbtn { flex: 1; height: 92px; border-radius: 28px; border: 0; color: #fff; font: 400 30px var(--ff);
                 background: rgba(255,255,255,0.12); touch-action: manipulation; }
  .sheet .sbtn.on { background: #e8833a; }
  .sheet .sbtn.sel { background: rgba(127,214,194,0.35); }
  /* Speakers: more rows than the other sheets, so tighter, and it scrolls rather than overflowing the frame. */
  .sheet.spk { max-height: 92%; overflow-y: auto; padding: 26px 34px; box-sizing: border-box; }
  .sheet.spk h2 { margin: 0; }
  .sheet.spk .srow { margin-top: 12px; gap: 12px; }
  .sheet.spk .sbtn { height: 64px; font-size: 26px; border-radius: 22px; }
  .sheet.spk .sstate { font-size: 21px; margin-top: 8px; }
  .sheet.spk .sprow { margin-top: 14px; padding-top: 14px; }
  .sheet.spk .spname { font-size: 26px; }
  .sheet.spk .sclose { margin-top: 14px; }
  .sheet.wide { width: 1080px; padding: 36px 44px; }
  .sheet.wide .phead { display: flex; justify-content: space-between; align-items: baseline; }
  .sheet.wide .pgrid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; margin-top: 26px; }
  .sheet.wide .pt { background: rgba(255,255,255,0.08); border-radius: 24px; padding: 20px 24px; min-width: 0; }
  .sheet.wide .pt .label { font-size: 20px; opacity: 0.6; text-transform: uppercase; letter-spacing: 2px; }
  .sheet.wide .pt .value { font-size: 52px; font-weight: 300; margin-top: 4px; white-space: nowrap; }
  .sheet.wide .pt .value small { font-size: 24px; opacity: 0.7; margin-left: 6px; }
  .sheet.wide .pt .sub { font-size: 22px; opacity: 0.7; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sheet.wide .pt .bar { margin-top: 12px; height: 8px; }
  .sheet.wide .pfoot { margin-top: 22px; font-size: 22px; opacity: 0.55; text-align: center; }
  .sheet.wide .pt.tap { cursor: pointer; position: relative; -webkit-tap-highlight-color: transparent; }
  .sheet.wide .pt.tap::after { content: "\u203A"; position: absolute; right: 20px; top: 12px; font-size: 34px; opacity: 0.35; }
  .sheet .dhead { display: flex; align-items: center; gap: 24px; }
  .sheet .dhead h2 { flex: 1; }
  .sheet .back { border: 0; background: rgba(255,255,255,0.1); color: #fff; font: 400 24px var(--ff);
                 padding: 10px 22px; border-radius: 22px; touch-action: manipulation; }
  .sheet .rng { display: flex; gap: 8px; }
  .sheet .rng button { border: 0; background: rgba(255,255,255,0.08); color: #fff; font: 400 22px var(--ff);
                       padding: 11px 22px; border-radius: 24px; touch-action: manipulation; }
  .sheet .rng button.sel { background: rgba(127,214,194,0.35); }
  .sheet .dbig { font-size: 78px; font-weight: 300; margin-top: 18px; }
  .sheet .dbig small { font-size: 26px; opacity: 0.65; margin-left: 12px; }
  .sheet svg.graph { width: 100%; height: 250px; margin-top: 10px; display: block; }
  .sheet .gx { display: flex; justify-content: space-between; font-size: 20px; opacity: 0.5; margin-top: 4px; }
  .sheet .gload { height: 250px; display: flex; align-items: center; justify-content: center; font-size: 26px; opacity: 0.5; }
  .sheet .sgrid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; margin-top: 18px; }
  .sheet .sgrid .pt { padding: 14px 18px; }
  .sheet .sgrid .pt .value { font-size: 38px; }
  .sheet-bg.full { background: var(--sheet-full, linear-gradient(160deg, #0b1f3a 0%, #123a5e 55%, #1b5a73 100%)); align-items: stretch; justify-content: stretch; animation: wpfade 0.35s ease; }
  .sheet-bg.full .sheet { width: auto; flex: 1; border-radius: 0; background: transparent; box-shadow: none; padding: 44px 72px 40px; display: flex; flex-direction: column; }
  .sheet-bg.full .sheet.wide { width: auto; padding: 44px 72px 40px; }
  .sheet-bg.full .pgrid { margin-top: 24px; gap: 18px; }
  .sheet-bg.full .pt { padding: 16px 22px; }
  .sheet-bg.full .pt.tariff { grid-column: 1 / -1; display: flex; align-items: center; gap: 36px; padding: 16px 26px; }
  .pt.tariff .tl { flex: none; }
  .pt.tariff .tl .value { font-size: 46px; }
  .pt.tariff .tr { flex: 1; min-width: 0; }
  .pt.tariff .tr .sub { font-size: 24px; opacity: 0.85; white-space: normal; }
  .pt.tariff .bar { margin-top: 12px; height: 10px; }
  .sheet-bg.full .pt { background: rgba(255,255,255,0.09); }
  .sheet-bg.full .sheet.wide .pt .value { font-size: 54px; }
  .sheet-bg.full svg.graph { height: 300px; }
  .sheet-bg.full .dbig { font-size: 92px; }
  .exitbtn { position: absolute; right: 12px; top: 12px; z-index: 4; width: 44px; height: 44px; border: 0; padding: 0; border-radius: 50%;
             color: #fff; background: rgba(255,255,255,0.1); opacity: 0.4; display: flex; align-items: center; justify-content: center;
             touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
  .exitbtn svg { width: 22px; height: 22px; fill: currentColor; }
  .stage.narrow .exitbtn { right: 8px; top: 8px; }
  .homebtn { position: absolute; left: 26px; top: 22px; z-index: 4; border: 0; padding: 0; color: #fff; background: rgba(255,255,255,0.1);
             width: 56px; height: 56px; border-radius: 50%; display: flex; align-items: center; justify-content: center; opacity: 0.55;
             touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
  .homebtn svg { width: 28px; height: 28px; fill: currentColor; }
  .homebtn.pill { width: auto; height: 48px; border-radius: 24px; padding: 0 22px 0 16px; gap: 10px; font: 400 22px var(--ff); }
  .homebtn.pill svg { width: 24px; height: 24px; }
  .sheet .sclose { margin-top: 26px; text-align: center; font-size: 22px; opacity: 0.5; }

  .todos { position: absolute; right: 72px; top: 214px; width: 400px; padding: 14px 26px 10px; border-radius: 28px;
           background: rgba(255,255,255,0.09); }
  .todos .tsec { cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .todos .tsec + .tsec { border-top: 1px solid rgba(255,255,255,0.16); margin-top: 4px; padding-top: 6px; }
  .todos .th { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 2px; }
  .todos .label { font-size: 22px; opacity: 0.65; text-transform: uppercase; letter-spacing: 2px; }
  .todos .th span { font-size: 22px; opacity: 0.55; }
  .todos .ti { display: flex; align-items: center; gap: 16px; height: 48px; }
  .todos.split .ti { height: 37px; }
  .todos.split .tt { font-size: 26px; }
  .todos.split .label { font-size: 20px; }
  .todos .ti i { flex: none; width: 18px; height: 18px; border-radius: 50%; border: 2px solid rgba(255,255,255,0.55); }
  .todos .ti.overdue i { border-color: #ff7a59; }
  .todos .ti.today i { border-color: #ffc857; }
  .todos .tt { flex: 1; min-width: 0; font-size: 28px; font-weight: 300; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .todos .td { flex: none; font-size: 20px; opacity: 0.65; }
  .todos .ti.overdue .td { color: #ff9a80; opacity: 1; }
  .todos .ti.today .td { color: #ffd27a; opacity: 1; }

  .tlist { margin-top: 22px; display: grid; grid-template-columns: 1fr; gap: 10px; align-content: start; }
  .tlist.two { grid-template-columns: 1fr 1fr; column-gap: 18px; }
  .trow { display: flex; align-items: center; gap: 8px; min-height: 76px; padding: 0 20px 0 6px; border-radius: 24px;
          background: rgba(255,255,255,0.09); min-width: 0; }
  .trow .tick { flex: none; width: 76px; height: 76px; border: 0; padding: 0; background: transparent; display: flex;
                align-items: center; justify-content: center; touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
  .trow .tick i { width: 36px; height: 36px; border-radius: 50%; border: 3px solid rgba(255,255,255,0.6); position: relative; }
  .trow.overdue .tick i { border-color: #ff7a59; }
  .trow.today .tick i { border-color: #ffc857; }
  .trow { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
  .sheet .edin { display: block; width: 100%; box-sizing: border-box; margin-top: 26px; padding: 22px 26px; border: 0; border-radius: 24px;
                 background: rgba(255,255,255,0.12); color: #fff; font: 300 40px Roboto, "Noto Sans", sans-serif; outline: 2px solid rgba(127,214,194,0.5); }
  .sheet .edin.bad { outline-color: #ff7a59; }
  .sheet .edlabel { margin-top: 26px; font-size: 22px; opacity: 0.65; }
  .sheet .rng.ed { margin-top: 10px; flex-wrap: wrap; }
  .trow .tt { flex: 1; min-width: 0; font-size: 30px; font-weight: 300; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .trow .td { flex: none; font-size: 22px; opacity: 0.65; }
  .trow.overdue .td { color: #ff9a80; opacity: 1; }
  .trow.today .td { color: #ffd27a; opacity: 1; }
  .trow.done .tt { text-decoration: line-through; opacity: 0.5; }
  .trow.done .tick i { border-color: #5fdc8c; background: #5fdc8c; }
  .trow.done .tick i::after { content: ""; position: absolute; left: 9px; top: 3px; width: 8px; height: 17px;
                              border: solid #10261a; border-width: 0 4px 4px 0; transform: rotate(45deg); }
  .trow .undo { flex: none; border: 0; background: rgba(255,255,255,0.16); color: #fff; font: 400 24px var(--ff);
                padding: 12px 24px; border-radius: 26px; touch-action: manipulation; }
  .tempty { margin-top: 140px; text-align: center; font-size: 40px; font-weight: 300; opacity: 0.7; }

  /* Portrait screens (phones, tablets held upright). Only ever applies to a
     stage the card marked .narrow (see lib/fit.js); the kiosk never is. The
     stage is laid out about 720px wide and scaled to the screen. */
  .stage.narrow .content { padding: 48px 40px 56px; }
  .stage.narrow .top > div:first-child { min-width: 0; }
  .stage.narrow .wx { flex: none; margin-left: 16px; }
  .stage.narrow .wx .temp { font-size: 60px; }
  .stage.narrow .wx .wxi { width: 58px; height: 58px; }
  .stage.narrow .wx .wxmain { gap: 8px; }
  .stage.narrow .wx .cond { font-size: 24px; }
  .stage.narrow .wx .range { font-size: 21px; }
  .stage.narrow .lower { gap: 16px; }
  .stage.narrow .sheet .hours { margin-top: 18px; padding: 14px 10px 10px; }
  .stage.narrow .sheet .day { height: 64px; padding: 0 18px; gap: 14px; }
  .stage.narrow .sheet .day .dn { font-size: 26px; }
  .stage.narrow .sheet .day .dm { width: 84px; font-size: 20px; }
  .stage.narrow .sheet .day .dt { width: 104px; font-size: 28px; }
  .stage.narrow .hours { display: flex; justify-content: space-between; margin-top: 36px; padding: 18px 12px 14px; border-radius: 28px; background: rgba(255, 255, 255, 0.09); }
  .hr { flex: 1; text-align: center; min-width: 0; }
  .hr .hl { font-size: 20px; opacity: 0.7; }
  .hr .wxi { width: 44px; height: 44px; margin: 6px 0 2px; }
  .hr .ht { font-size: 28px; font-weight: 300; }
  .hr .hm { font-size: 17px; color: #8ab4ff; height: 20px; margin-top: 2px; }
  .stage.narrow .fcard { flex: 1 1 100%; padding: 18px 22px; gap: 18px; }
  .stage.narrow .ficon { width: 60px; height: 60px; }
  .stage.narrow .ficon svg { width: 34px; height: 34px; }
  .stage.narrow .ftitle { font-size: 32px; }
  .stage.narrow .fsub { font-size: 21px; }
  .stage.narrow .pills { gap: 10px; }
  .stage.narrow .pill { height: calc(50px / var(--sc, 1)); padding: 0 calc(18px / var(--sc, 1)); font-size: calc(16px / var(--sc, 1)); border-radius: calc(25px / var(--sc, 1)); gap: calc(8px / var(--sc, 1)); }
  .stage.narrow.fitted .lower .row { margin-top: 0; }
  .stage.narrow .clock.hero { font-size: 170px; margin-top: 10px; letter-spacing: -4px; }
  .stage.narrow .clock.small { font-size: 56px; }
  .stage.narrow .date { font-size: 28px; }
  .stage.narrow .greeting { font-size: 30px; }
  .stage.narrow .todos { position: static; width: auto; margin-top: 24px; padding: 14px 24px 10px; }
  .stage.narrow .row { flex-wrap: wrap; gap: 14px; }
  .stage.narrow .row .tile { flex: 1 1 calc(50% - 7px); padding: 20px 24px; box-sizing: border-box; min-width: 0; }
  .stage.narrow .row .tile.power { flex: 1 1 100%; }
  .stage.stack .row .tile.mini { flex: 1 1 100%; }
  .stage.narrow .mini { padding: 14px 18px; gap: 16px; }
  .stage.narrow .mini .mart { width: 84px; height: 84px; border-radius: 14px; }
  .stage.narrow .mini .mtitle { font-size: 26px; }
  /* On tall portrait screens (phones) the mini player gets its own full-width row: artwork, text, then the buttons at the right. */
  .stage.stack .mini { gap: 22px; padding: 18px 24px; }
  .stage.stack .mini .mart { width: 104px; height: 104px; }
  .stage.stack .mini .mtxt { flex: 1; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) auto; column-gap: 18px; align-items: center; }
  .stage.stack .mini .mtxt > .label, .stage.stack .mini .mtxt > .mtitle, .stage.stack .mini .mtxt > .mart-sub { grid-column: 1; }
  .stage.stack .mini .mtxt > .mbtns { grid-column: 2; grid-row: 1 / span 3; margin: 0; }
  .stage.stack .mini .mtitle { font-size: 32px; }
  .stage.stack .mini .mart-sub { font-size: 24px; }
  .stage.narrow .tile .value { font-size: 52px; }
  .stage.narrow .corner { right: 40px; bottom: auto; top: 48px; }
  .stage.narrow .orb { right: 40px; }
  .stage.narrow .minibar { margin-top: 16px; }
  .stage.narrow .homebtn { left: 20px; top: 20px; }

  .stage.narrow .media { flex-direction: column; justify-content: center; gap: 28px; text-align: center; }
  .stage.narrow .media.square .art { width: 400px; height: 400px; }
  .stage.narrow .media.poster .art { width: 320px; height: 480px; }
  .stage.narrow .media.wide .art { width: 600px; height: 338px; }
  .stage.narrow .media .meta { flex: none; width: 100%; }
  .stage.narrow .title, .stage.narrow .media.desc .title, .stage.narrow .media.wide .title { font-size: 48px; }
  .stage.narrow .media.none .title { font-size: 56px; }
  .stage.narrow .artist { font-size: 30px; }
  .stage.narrow .album { font-size: 24px; }
  .stage.narrow .overview { font-size: 22px; -webkit-line-clamp: 4; }
  .stage.narrow .chips { justify-content: center; }
  .stage.narrow .progress { margin-top: 24px; }
  .stage.narrow .controls { justify-content: center; flex-wrap: wrap; margin-top: 20px; }
  .stage.narrow .vol { width: 100%; justify-content: center; margin: 6px 0 0; padding: 0; border-left: 0; }
  .stage.narrow .badge { margin-top: 18px; }
  /* The phone already shows the time in its status bar. */
  .stage.narrow .corner.clock.small { display: none; }

  .stage.narrow .outage .opct { font-size: 150px; }
  .stage.narrow .outage .opct small { font-size: 48px; }
  .stage.narrow .outage .oh { flex-direction: column; gap: 4px; }
  .stage.narrow .outage .otitle { font-size: 36px; }
  .stage.narrow .outage .osince { font-size: 24px; }
  .stage.narrow .outage .obig { flex-direction: column; align-items: flex-start; gap: 6px; }
  .stage.narrow .outage .orun { font-size: 36px; }
  .stage.narrow .outage .row { margin-right: 0; margin-top: 28px; }

  .stage.narrow .sheet-bg.full .sheet, .stage.narrow .sheet-bg.full .sheet.wide { padding: 28px 28px 32px; }
  .stage.narrow .sheet.wide .pgrid { grid-template-columns: 1fr 1fr; gap: 14px; }
  .stage.narrow .sheet-bg.full .sheet.wide .pt .value { font-size: 44px; }
  .stage.narrow .sheet-bg.full .pt.tariff { flex-direction: column; align-items: stretch; gap: 8px; }
  .stage.narrow .sheet .sgrid { grid-template-columns: 1fr 1fr; }
  .stage.narrow .sheet-bg.full .dbig { font-size: 72px; }
  .stage.narrow .sheet-bg.full svg.graph { height: 260px; }
  .stage.narrow .sheet .dhead { flex-wrap: wrap; gap: 14px; }
  .stage.narrow .sheet:not(.wide) { width: 600px; max-width: 92%; }
  .stage.narrow .tlist.two { grid-template-columns: 1fr; }
  .stage.narrow .trow .tt { font-size: 28px; }

  /* Fitted stages (any screen but the kiosk). --st/--sr/--sb/--sl are the
     device's safe-area insets (notch, status bar, home indicator, rounded
     corners) in the stage's own pixels; see _fit(). */
  .stage.fitted .content { padding: calc(56px + var(--st, 0px)) calc(72px + var(--sr, 0px)) calc(56px + var(--sb, 0px)) calc(72px + var(--sl, 0px)); }
  .stage.fitted .dots { bottom: calc(14px + var(--sb, 0px)); }
  .stage.fitted .homebtn { left: calc(26px + var(--sl, 0px)); top: calc(22px + var(--st, 0px)); }
  .stage.fitted .exitbtn { right: calc(12px + var(--sr, 0px)); top: calc(12px + var(--st, 0px)); }
  .stage.fitted .corner { right: calc(72px + var(--sr, 0px)); bottom: calc(44px + var(--sb, 0px)); }
  .stage.fitted .sheet-bg.full .sheet, .stage.fitted .sheet-bg.full .sheet.wide { padding-top: calc(44px + var(--st, 0px)); padding-bottom: calc(40px + var(--sb, 0px)); padding-left: calc(72px + var(--sl, 0px)); padding-right: calc(72px + var(--sr, 0px)); }

  /* Portrait: everything you touch lives at the bottom, within thumb reach,
     and the touch targets are big (the stage is scaled down, so a button
     needs to be about 100 stage px to be a comfortable 55 on screen). */
  .stage.narrow.fitted .content { padding: calc(40px + var(--st, 0px)) calc(40px + var(--sr, 0px)) calc(150px + var(--sb, 0px)) calc(40px + var(--sl, 0px)); justify-content: flex-start; }
  .stage.narrow.fitted .top { margin-top: 56px; }
  .stage.narrow.fitted .top + .todos, .stage.narrow.fitted .top + .row { margin-top: auto; }
  .stage.narrow.fitted .row { margin-top: 20px; }
  .stage.narrow.fitted .corner { top: calc(40px + var(--st, 0px)); bottom: auto; right: calc(40px + var(--sr, 0px)); }
  .stage.narrow.fitted .dots { bottom: calc(66px + var(--sb, 0px)); }
  /* Touch targets are sized in real screen pixels (--sc is the stage's scale), so
     they are about as big on a phone as on a tablet. */
  .stage.narrow.fitted .homebtn, .stage.narrow.fitted .exitbtn { top: auto; bottom: calc(28px + var(--sb, 0px)); width: calc(52px / var(--sc, 1)); height: calc(52px / var(--sc, 1)); opacity: 0.55; }
  .stage.narrow.fitted .homebtn { left: calc(28px + var(--sl, 0px)); }
  .stage.narrow.fitted .exitbtn { right: calc(28px + var(--sr, 0px)); }
  .stage.narrow.fitted .homebtn.pill { width: auto; height: calc(52px / var(--sc, 1)); border-radius: calc(26px / var(--sc, 1)); padding: 0 calc(20px / var(--sc, 1)) 0 calc(16px / var(--sc, 1)); font-size: calc(18px / var(--sc, 1)); }
  .stage.narrow.fitted .homebtn svg, .stage.narrow.fitted .exitbtn svg { width: calc(26px / var(--sc, 1)); height: calc(26px / var(--sc, 1)); }
  .stage.narrow .ctl { width: calc(58px / var(--sc, 1)); height: calc(58px / var(--sc, 1)); }
  .stage.narrow .ctl svg { width: calc(26px / var(--sc, 1)); height: calc(26px / var(--sc, 1)); }
  .stage.narrow .ctl.big { width: calc(76px / var(--sc, 1)); height: calc(76px / var(--sc, 1)); }
  .stage.narrow .ctl.big svg { width: calc(34px / var(--sc, 1)); height: calc(34px / var(--sc, 1)); }
  .stage.narrow .ctl.small { width: calc(52px / var(--sc, 1)); height: calc(52px / var(--sc, 1)); }
  .stage.narrow .ctl.small svg { width: calc(23px / var(--sc, 1)); height: calc(23px / var(--sc, 1)); }
  .stage.narrow .ctl.wide { width: auto; height: calc(58px / var(--sc, 1)); padding: 0 calc(28px / var(--sc, 1)) 0 calc(22px / var(--sc, 1)); font-size: calc(21px / var(--sc, 1)); }
  .stage.narrow .controls { gap: calc(16px / var(--sc, 1)); margin-top: 28px; }
  .stage.narrow .vol { gap: calc(12px / var(--sc, 1)); font-size: calc(19px / var(--sc, 1)); }
  .stage.narrow .vol span { min-width: calc(54px / var(--sc, 1)); }
  .stage.narrow .mini .ctl, .stage.narrow .minibar .ctl { width: calc(50px / var(--sc, 1)); height: calc(50px / var(--sc, 1)); }
  .stage.narrow .mini .ctl svg, .stage.narrow .minibar .ctl svg { width: calc(22px / var(--sc, 1)); height: calc(22px / var(--sc, 1)); }
  .stage.narrow .mini .mbtns { gap: calc(10px / var(--sc, 1)); margin-top: 8px; }
  .stage.narrow .sheet .sbtn { height: calc(66px / var(--sc, 1)); font-size: calc(21px / var(--sc, 1)); }
  .stage.narrow .sheet .rng button { font-size: calc(17px / var(--sc, 1)); padding: calc(13px / var(--sc, 1)) calc(22px / var(--sc, 1)); border-radius: calc(24px / var(--sc, 1)); }
  .stage.narrow .badge[data-act] { padding: calc(15px / var(--sc, 1)) 28px; }
  .stage.narrow .sheet-bg.full .dhead { margin-bottom: 22px; }
  .stage.narrow .sheet .sprow { flex-wrap: wrap; row-gap: calc(8px / var(--sc, 1)); }
  .stage.narrow .sheet .sptxt { flex: 1 1 100%; }
  .stage.narrow .sheet .spvol { gap: calc(8px / var(--sc, 1)); }
  .stage.narrow .sheet .spbtn { width: calc(52px / var(--sc, 1)); height: calc(52px / var(--sc, 1)); margin-left: auto; }
  .stage.narrow .sheet .spbtn svg { width: calc(24px / var(--sc, 1)); height: calc(24px / var(--sc, 1)); }
  .stage.narrow .sheet .spbtn.small { width: calc(48px / var(--sc, 1)); height: calc(48px / var(--sc, 1)); margin-left: 0; }
  .stage.narrow .sheet .spbtn.small svg { width: calc(22px / var(--sc, 1)); height: calc(22px / var(--sc, 1)); }
  .stage.narrow .trow { min-height: calc(56px / var(--sc, 1)); }
  .stage.narrow .trow .tick { width: calc(56px / var(--sc, 1)); height: calc(56px / var(--sc, 1)); }
  .stage.narrow .trow .undo { font-size: calc(18px / var(--sc, 1)); padding: calc(11px / var(--sc, 1)) calc(20px / var(--sc, 1)); }
  .stage.narrow .sheet-bg.full .sheet, .stage.narrow .sheet-bg.full .sheet.wide { padding-bottom: calc(calc(120px / var(--sc, 1)) + var(--sb, 0px)); }
  .stage.narrow.fitted .sheet-bg.full .sheet, .stage.narrow.fitted .sheet-bg.full .sheet.wide { padding-top: calc(28px + var(--st, 0px)); padding-left: calc(28px + var(--sl, 0px)); padding-right: calc(28px + var(--sr, 0px)); }
  .stage.narrow .sheet-bg.full .tlist, .stage.narrow .sheet-bg.full .pgrid { margin-top: auto; }
  .stage.narrow .sheet-bg.full .back { position: absolute; left: 50%; bottom: calc(28px + var(--sb, 0px)); transform: translateX(-50%); font-size: calc(20px / var(--sc, 1)); padding: calc(14px / var(--sc, 1)) calc(38px / var(--sc, 1)); border-radius: calc(30px / var(--sc, 1)); }

  /* Phone home: no big clock (iOS shows the time), a compact header right under
     the status bar, the hours, cards and pills grouped at the bottom. */
  .exitbtn .xl { display: none; }
  .stage.narrow .top .clock.hero { display: none; }
  .stage.narrow .top .greeting { font-size: 30px; opacity: 0.95; margin: 0 0 6px; }
  .stage.narrow .top .date { margin-top: 0; font-size: 26px; opacity: 0.7; letter-spacing: 0.5px; }
  .stage.narrow.fitted .content.scene-day, .stage.narrow.fitted .content.scene-morning { padding-top: calc(16px + var(--st, 0px)); }
  .stage.narrow.fitted .content.scene-day .top, .stage.narrow.fitted .content.scene-morning .top { margin-top: 0; }
  .stage.narrow .lower .hours { margin-top: 0; }
  .stage.narrow.fitted .exitbtn { width: auto; padding: 0 calc(20px / var(--sc, 1)) 0 calc(14px / var(--sc, 1)); gap: calc(6px / var(--sc, 1));
    border-radius: calc(26px / var(--sc, 1)); background: rgba(255, 255, 255, 0.18); opacity: 0.95; font: 500 calc(16px / var(--sc, 1)) var(--ff); }
  .stage.narrow.fitted .exitbtn .xl { display: inline; }
  .stage.narrow.fitted .exitbtn svg { width: calc(20px / var(--sc, 1)); height: calc(20px / var(--sc, 1)); }

  /* Calendar: "coming up" on the home screen and the calendar sheet. */
  .agenda { position: absolute; right: 72px; top: 262px; width: 430px; padding: 14px 26px 12px; border-radius: 28px;
            background: rgba(255, 255, 255, 0.09); cursor: pointer; -webkit-tap-highlight-color: transparent; }
  .agenda .label { font-size: 20px; opacity: 0.65; text-transform: uppercase; letter-spacing: 2px; margin-bottom: 2px; }
  .arow { display: flex; align-items: baseline; gap: 16px; height: 44px; align-items: center; }
  .arow .aw { flex: none; width: 76px; font-size: 24px; opacity: 0.7; font-variant-numeric: tabular-nums; }
  .arow .an { flex: 1; min-width: 0; font-size: 27px; font-weight: 300; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .arow .ad { flex: none; font-size: 20px; opacity: 0.55; }
  .agenda:active { transform: scale(0.98); opacity: 0.85; }
  .sheet-bg.full .sheet { min-width: 0; }
  .cal { margin-top: 22px; column-count: 2; column-gap: 32px; min-width: 0; width: 100%; }
  .cday { break-inside: avoid; margin-bottom: 18px; }
  .cdl { font-size: 22px; letter-spacing: 2px; text-transform: uppercase; opacity: 0.65; margin: 0 0 8px 4px; }
  .crow { display: flex; align-items: center; gap: 16px; padding: 12px 20px 12px 18px; margin-bottom: 8px; border-radius: 22px; background: rgba(255, 255, 255, 0.09); min-width: 0; }
  .crow i { flex: none; width: 10px; height: 38px; border-radius: 5px; }
  .crow .cw { flex: none; width: 150px; font-size: 24px; opacity: 0.8; font-variant-numeric: tabular-nums; }
  .crow .cm { min-width: 0; flex: 1; }
  .crow .ct { font-size: 28px; font-weight: 300; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .crow .cs { font-size: 20px; opacity: 0.55; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .cnone { font-size: 24px; opacity: 0.5; padding: 6px 6px 10px; }
  .stage.narrow .agenda { position: static; width: auto; margin-top: 22px; padding: 16px 24px 12px; }
  .stage.narrow .pill[data-act="open_music"] { display: none; }
  .stage.narrow .arow { height: 50px; }
  .stage.narrow .arow .aw { width: 84px; font-size: 22px; }
  .stage.narrow .arow .an { font-size: 26px; }
  .stage.narrow .cal { column-count: 1; margin-top: 18px; }
  .stage.narrow .crow { padding: 10px 16px 10px 14px; gap: 14px; }
  .stage.narrow .crow .cw { width: 124px; font-size: 21px; }
  .stage.narrow .crow .ct { font-size: 26px; }
  .stage.narrow .crow i { height: 34px; }

  /* iPhone and iPad (the only engines that know this property) get the system
     font, so the app reads as native there; everything else is unchanged. */
  @supports (-webkit-touch-callout: none) {
    .stage { --ff: -apple-system, "SF Pro Text", system-ui, sans-serif; }
  }

  /* Every tappable thing answers a touch the same way (iOS only shows :active
     when something listens for touches, which the stage does). */
  .pill, .fcard.tap, .tile.tap, .tile.mini, .pt.tap, .badge[data-act], .todos .tsec, .minibar, .orb, .sheet .sbtn, .sheet .back, .trow .tick {
    transition: transform 0.12s ease, opacity 0.12s ease; }
  .pill:active, .fcard.tap:active, .tile.tap:active, .tile.mini:active, .pt.tap:active, .badge[data-act]:active, .minibar:active, .orb:active,
  .sheet .sbtn:active, .sheet .back:active, .trow .tick:active { transform: scale(0.96); opacity: 0.8; }
  @media (prefers-reduced-motion: reduce) {
    .stage *, .stage { animation: none !important; transition: none !important; }
  }

  /* Sheets: one glass system. Phones get bottom sheets over the dimmed screen
     (you keep your place and a swipe-free way out: tap the dimmed part);
     the tablet keeps full pages, painted with the same sky as the home screen
     (see _syncSheet). Blur only where the GPU can afford it (not the kiosk). */
  @supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .stage.narrow.fitted .sheet-bg.full .sheet, .stage.narrow.fitted .sheet-bg.full .sheet.wide { -webkit-backdrop-filter: blur(28px) saturate(1.4); backdrop-filter: blur(28px) saturate(1.4); }
  }
  .stage.narrow .sheet-bg { align-items: flex-end; }
  .stage.narrow .sheet-bg:not(.full) .sheet, .stage.narrow .sheet:not(.wide) {
    width: 100%; max-width: 100%; box-sizing: border-box; border-radius: 36px 36px 0 0;
    padding: 20px 36px calc(36px + var(--sb, 0px)); animation: wpsheet 0.28s cubic-bezier(.2,.8,.2,1); }
  .stage.narrow .sheet::before { content: ""; display: block; width: 72px; height: 8px; border-radius: 4px; background: rgba(255, 255, 255, 0.28); margin: 0 auto 22px; }
  @keyframes wpsheet { from { transform: translateY(40px); opacity: 0; } to { transform: none; opacity: 1; } }
  .stage.narrow .sheet-bg.full { background: var(--sheet-dim, rgba(3, 8, 18, 0.5)); animation: wpfade 0.25s ease; }
  .stage.narrow.fitted .sheet-bg.full .sheet, .stage.narrow.fitted .sheet-bg.full .sheet.wide {
    flex: none; width: 100%; box-sizing: border-box; max-height: 88%; overflow: hidden;
    border-radius: 36px 36px 0 0; background: var(--sheet-glass, rgba(24, 34, 52, 0.78));
    padding: 20px calc(28px + var(--sr, 0px)) calc(32px + var(--sb, 0px)) calc(28px + var(--sl, 0px));
    animation: wpsheet 0.28s cubic-bezier(.2,.8,.2,1); }
  .stage.narrow .sheet-bg.full .tlist, .stage.narrow .sheet-bg.full .pgrid { margin-top: 20px; }
  .stage.narrow .sheet-bg.full .back { position: static; transform: none; order: 3; font-size: calc(16px / var(--sc, 1)); font-weight: 500; padding: calc(8px / var(--sc, 1)) calc(20px / var(--sc, 1)); border-radius: calc(20px / var(--sc, 1)); background: rgba(255, 255, 255, 0.14); }
  .stage.narrow .sheet-bg.full .dhead { flex-wrap: nowrap; gap: 14px; align-items: center; }
  .stage.narrow .sheet-bg.full .dhead h2 { font-size: 38px; flex: none; order: 1; }
  .stage.narrow .sheet-bg.full .sstate { font-size: 21px; opacity: 0.65; flex: 1; text-align: left; order: 2; min-width: 0; }
  .stage.narrow .sheet-bg.full .dhead .rng { order: 2; margin-left: auto; }
`;
  var TODO_SHEET_ROWS = 6;
  var TODO_UNDO_MS = 8e3;
  var WX_TEXT = {
    "clear-night": "Clear",
    cloudy: "Cloudy",
    exceptional: "Exceptional",
    fog: "Foggy",
    hail: "Hail",
    lightning: "Thunder",
    "lightning-rainy": "Thunderstorm",
    partlycloudy: "Partly cloudy",
    pouring: "Heavy rain",
    rainy: "Rain",
    snowy: "Snow",
    "snowy-rainy": "Sleet",
    sunny: "Sunny",
    windy: "Windy",
    "windy-variant": "Windy"
  };
  var esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  function fmtTime(d) {
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
  function fmtDate(d) {
    return d.toLocaleDateString(void 0, { weekday: "long", day: "numeric", month: "long" });
  }
  function fmtDuration(sec) {
    if (!Number.isFinite(sec) || sec < 0) return "";
    const s = Math.floor(sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor(s % 3600 / 60);
    const r = String(s % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
  }
  var socAccent = (pct) => pct < 25 ? "#ff7a59" : pct < 50 ? "#ffc857" : "#7fd6c2";
  function fmtMoney(entity) {
    const v = entity?.state;
    if (v == null || v === "" || !Number.isFinite(Number(v))) return "";
    const unit = entity.attributes?.unit_of_measurement;
    return `${unit === "ZAR" ? "R" : unit ? unit + " " : ""}${Number(v).toFixed(2)}`;
  }
  function firstName(person) {
    const n = person?.attributes?.friendly_name ?? "";
    return n.split(" ")[0];
  }
  function joinNames(names) {
    if (names.length <= 1) return names.join("");
    return `${names.slice(0, -1).join(", ")} & ${names[names.length - 1]}`;
  }
  var CLOUD = "M7 19a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 17.9 9.5 4.8 4.8 0 0 1 17.5 19z";
  var SUN = (cx, cy, r, len) => {
    const rays = Array.from({ length: 8 }, (_, i) => {
      const a = i * Math.PI / 4, x1 = cx + Math.cos(a) * (r + 1.6), y1 = cy + Math.sin(a) * (r + 1.6), x2 = cx + Math.cos(a) * (r + 1.6 + len), y2 = cy + Math.sin(a) * (r + 1.6 + len);
      return `M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}`;
    }).join("");
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#ffc857" stroke="none"/><path d="${rays}" stroke="#ffc857"/>`;
  };
  var drops = (n) => ["M8.5 20.5l-1 2", "M12.5 20.5l-1 2", "M16.5 20.5l-1 2", "M10.5 22.5l-.6 1.2", "M14.5 22.5l-.6 1.2"].slice(0, n).map((d) => `<path d="${d}" stroke="#8ab4ff"/>`).join("");
  var WXG = {
    sunny: () => SUN(12, 12, 4.2, 2.4),
    "clear-night": () => '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" fill="#dfe6ff" stroke="none"/>',
    partlycloudy: () => `${SUN(8, 8, 3, 1.8)}<path d="${CLOUD}" transform="translate(3 -1) scale(.82)" fill="rgba(255,255,255,.92)" stroke="none"/>`,
    cloudy: () => `<path d="${CLOUD}" fill="rgba(255,255,255,.9)" stroke="none"/>`,
    rainy: () => `<path d="${CLOUD}" transform="translate(0 -3)" fill="rgba(255,255,255,.9)" stroke="none"/>${drops(3)}`,
    pouring: () => `<path d="${CLOUD}" transform="translate(0 -3)" fill="rgba(255,255,255,.9)" stroke="none"/>${drops(5)}`,
    lightning: () => `<path d="${CLOUD}" transform="translate(0 -3)" fill="rgba(255,255,255,.85)" stroke="none"/><path d="M12.5 15l-2.5 4h3l-1.5 4" stroke="#ffc857"/>`,
    snowy: () => `<path d="${CLOUD}" transform="translate(0 -3)" fill="rgba(255,255,255,.9)" stroke="none"/><path d="M8.5 21h.01M12 22.5h.01M15.5 21h.01" stroke="#fff" stroke-width="2.2"/>`,
    fog: () => '<path d="M4 9h16M3 13h18M6 17h12" stroke="rgba(255,255,255,.8)"/>',
    windy: () => '<path d="M3 9h11a2.5 2.5 0 1 0-2.5-2.5M3 14h15a2.5 2.5 0 1 1-2.5 2.5M3 19h7" stroke="rgba(255,255,255,.85)"/>'
  };
  WXG["lightning-rainy"] = WXG.lightning;
  WXG.hail = WXG.pouring;
  WXG["snowy-rainy"] = WXG.snowy;
  WXG["windy-variant"] = WXG.windy;
  WXG.exceptional = WXG.cloudy;
  function wxIcon(state) {
    const g = (WXG[state] || WXG.cloudy)();
    return `<svg class="wxi" viewBox="0 0 24 24" fill="none" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${g}</svg>`;
  }
  var FOCUS_ICONS = {
    home: '<path d="M12 3 2 12h3v8h5v-6h4v6h5v-8h3z" fill="currentColor" stroke="none"/>',
    battery: '<rect x="3" y="7" width="16" height="10" rx="2" stroke="currentColor"/><path d="M21 10.5v3" stroke="currentColor"/><path d="M6 10v4" stroke="currentColor"/>',
    play: '<path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/>',
    calendar: '<rect x="4" y="5" width="16" height="15" rx="3" stroke="currentColor"/><path d="M4 10h16M9 3v4M15 3v4" stroke="currentColor"/>',
    bolt: '<path d="M13 2 5 13h6l-1 9 8-11h-6z" fill="currentColor" stroke="none"/>',
    flame: '<path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z" fill="currentColor" stroke="none"/>',
    check: '<circle cx="12" cy="12" r="9" stroke="currentColor"/><path d="m8 12.5 2.8 2.8L16 9.5" stroke="currentColor"/>'
  };
  function focusIcon(name) {
    if (FOCUS_ICONS[name]) return `<svg viewBox="0 0 24 24" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${FOCUS_ICONS[name]}</svg>`;
    return wxIcon(name);
  }
  var WallPanelCard = class extends HTMLElement {
    setConfig(config) {
      if (!config || !config.tv) {
        throw new Error("wall-panel-card: `tv` (a media_player entity) is required");
      }
      this._config = {
        music: [],
        people: [],
        sleep: { start: "22:30", end: "06:00" },
        morning: { start: "06:00", end: "10:00" },
        sleep_clock: false,
        browsing_timeout_min: 15,
        auto_update: true,
        auto_update_minutes: 5,
        last_film_minutes: 2,
        sky: true,
        sun: "sun.sun",
        pixel_shift: true,
        pixel_shift_minutes: 3,
        pixel_shift_px: 3,
        music_linger_seconds: 30,
        nav_return_minutes: 5,
        ...config,
        brightness: { ...DEFAULT_BRIGHTNESS, ...config.brightness || {} },
        hold_ms: { ...DEFAULT_HOLD_MS, ...config.hold_ms || {} }
      };
      if (!this.shadowRoot) {
        this.attachShadow({ mode: "open" });
        this.shadowRoot.innerHTML = `<style>${STYLES}</style><div class="stage"></div>`;
        this._stage = this.shadowRoot.querySelector(".stage");
        this._stage.addEventListener("click", (e) => this._onTap(e));
        this._initSwipe();
        this._initHold();
        this._onResize = () => this._fit();
        window.addEventListener("resize", this._onResize);
        this._onOrient = () => setTimeout(this._onResize, 350);
        window.addEventListener("orientationchange", this._onOrient);
        this._fit();
      }
      this._sceneState = { scene: null, candidate: null, candidateSince: 0 };
      this._manual = null;
      this._sheet = null;
      this._renderedKey = null;
      this._todoItems = {};
      this._todoDone = {};
      this._unwatchTodos();
      this._unwatchForecasts();
      this._shapes = {};
      this._palettes = {};
      this._artBlobs = {};
      this._artPending = {};
      this._artOrder = [];
    }
    set hass(hass) {
      this._hass = hass;
      this._initSelfUpdate();
      this._watchTodos();
      this._watchForecasts();
      this._loadCalendar();
      this._tick();
    }
    // The poster/artwork screens must never push their buttons off the screen,
    // whatever the film's description or title length. If the text column is
    // taller than the space it has, trim the description a line at a time (down
    // to two), then shrink the artwork where it sits above the text, then drop
    // the description. When everything already fits (the usual case) nothing at
    // all is changed.
    _fitMedia() {
      const media = this._stage && this._stage.querySelector(".media");
      if (!media) return;
      const meta = media.querySelector(".meta");
      const art = media.querySelector(".art");
      const ov = media.querySelector(".overview");
      if (!meta) return;
      if (ov) {
        ov.style.removeProperty("-webkit-line-clamp");
        ov.style.removeProperty("display");
      }
      if (art) {
        art.style.removeProperty("width");
        art.style.removeProperty("height");
      }
      const cs = getComputedStyle(media);
      const column = cs.flexDirection === "column";
      const gap = parseFloat(column ? cs.rowGap : cs.columnGap) || 0;
      const need = () => {
        const a = art && art.offsetParent !== null ? art.offsetHeight : 0;
        return column ? a + (a ? gap : 0) + meta.offsetHeight : Math.max(a, meta.offsetHeight);
      };
      const have = media.clientHeight;
      if (!have || need() <= have) return;
      let lines = ov ? Math.round(ov.offsetHeight / (parseFloat(getComputedStyle(ov).lineHeight) || 1)) : 0;
      for (let i = 0; i < 20 && need() > have; i++) {
        if (ov && lines > 2) {
          lines -= 1;
          ov.style.webkitLineClamp = String(lines);
        } else if (column && art && art.offsetHeight > 220) {
          const k = Math.max(220 / art.offsetHeight, 0.9);
          art.style.width = `${Math.round(art.offsetWidth * k)}px`;
          art.style.height = `${Math.round(art.offsetHeight * k)}px`;
        } else if (ov && ov.style.display !== "none") {
          ov.style.display = "none";
        } else break;
      }
    }
    // Fit the stage to the screen (see lib/fit.js). On the 1280x800 kiosk this
    // clears everything it might have set, so that screen renders as it always did.
    _fit() {
      const st = this._stage;
      if (!st) return;
      const f = computeFit(window.innerWidth, window.innerHeight);
      const changed = this._narrow !== f.narrow || f.narrow && this._logicalH !== f.height;
      this._scale = f.scale;
      this._narrow = f.narrow;
      this._logicalH = f.height;
      st.classList.toggle("narrow", f.narrow);
      st.classList.toggle("fitted", !f.identity);
      st.classList.toggle("stack", f.narrow && f.height >= 1400);
      if (f.identity) st.style.removeProperty("--sc");
      else st.style.setProperty("--sc", String(f.scale));
      this._applyInsets(f);
      if (changed && this._hass && this._renderedKey !== void 0 && (f.narrow || this._wasNarrow)) {
        this._renderedKey = null;
        this._sheetHtmlLast = null;
        this._tick();
      }
      this._wasNarrow = f.narrow;
      this._fitMedia();
      if (f.scale === 1) {
        ["left", "top", "right", "bottom", "width", "height", "transform", "transform-origin"].forEach((p) => st.style.removeProperty(p));
        return;
      }
      st.style.right = "auto";
      st.style.bottom = "auto";
      st.style.left = "0";
      st.style.top = "0";
      st.style.width = `${f.width}px`;
      st.style.height = `${f.height}px`;
      st.style.transformOrigin = "0 0";
      st.style.transform = `scale(${f.scale})`;
    }
    // The device's safe-area insets (notch, status bar, home indicator), in the
    // stage's own pixels. Measured through a throw-away element because env()
    // only works in CSS. Does nothing on the kiosk, so its DOM is untouched.
    _applyInsets(f) {
      const st = this._stage;
      const names = ["--st", "--sr", "--sb", "--sl"];
      if (f.identity) {
        names.forEach((n) => st.style.removeProperty(n));
        return;
      }
      if (!this._probe) {
        const d = document.createElement("div");
        d.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)";
        this.shadowRoot.appendChild(d);
        this._probe = d;
      }
      const cs = getComputedStyle(this._probe);
      [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].forEach((v, i) => {
        st.style.setProperty(names[i], `${((parseFloat(v) || 0) / f.scale).toFixed(1)}px`);
      });
    }
    connectedCallback() {
      if (this._onResize) {
        window.addEventListener("resize", this._onResize);
        window.addEventListener("orientationchange", this._onOrient);
        this._fit();
      }
      this._timer = setInterval(() => this._tick(), 15e3);
      this._shiftTimer = setInterval(() => this._shiftPixels(), 6e4);
      this._initSelfUpdate();
    }
    disconnectedCallback() {
      if (this._onResize) {
        window.removeEventListener("resize", this._onResize);
        window.removeEventListener("orientationchange", this._onOrient);
      }
      clearInterval(this._timer);
      clearTimeout(this._sheetTimer);
      clearInterval(this._shiftTimer);
      clearTimeout(this._holdTimer);
      clearInterval(this._updateTimer);
      this._updateTimer = null;
      this._updateStarted = false;
      this._unwatchTodos();
      this._unwatchForecasts();
      this._stopFluid();
    }
    getCardSize() {
      return 12;
    }
    // ---- Lists: to-dos and shopping ---------------------------------------------
    _lists() {
      const c = this._config || {};
      return [{ key: "todo", id: c.todo, title: "To do" }, { key: "shopping", id: c.shopping, title: "Shopping" }].filter((l) => l.id);
    }
    // An entity's state is only a count, so subscribe to the items themselves:
    // edits made elsewhere (a phone, the HA app) show up at once.
    _watchTodos() {
      const conn = this._hass?.connection;
      if (!conn?.subscribeMessage) return;
      this._todoSubs = this._todoSubs || {};
      this._todoRetryAt = this._todoRetryAt || {};
      for (const { id } of this._lists()) {
        if (this._todoSubs[id] || Date.now() < (this._todoRetryAt[id] || 0)) continue;
        const sub = conn.subscribeMessage((msg) => {
          this._todoItems[id] = msg?.items || [];
          this._renderedKey = null;
          this._tick();
        }, { type: "todo/item/subscribe", entity_id: id });
        this._todoSubs[id] = sub;
        sub.catch(() => {
          delete this._todoSubs[id];
          this._todoRetryAt[id] = Date.now() + 6e4;
        });
      }
    }
    _unwatchTodos() {
      const subs = Object.values(this._todoSubs || {});
      this._todoSubs = {};
      subs.forEach((sub) => sub.then((off) => off && off()).catch(() => {
      }));
    }
    _todos(id, now) {
      return openTodos(this._todoItems[id], now);
    }
    // ---- Forecast ---------------------------------------------------------------
    // Home Assistant no longer keeps the forecast in the weather entity's
    // attributes; the frontend subscribes to it. Hourly drives the rain warning,
    // daily drives "today" and "tomorrow". Both refresh themselves.
    _watchForecasts() {
      const id = this._config?.weather;
      const conn = this._hass?.connection;
      if (!id || !conn?.subscribeMessage) return;
      this._fc = this._fc || { hourly: [], daily: [] };
      this._fcSubs = this._fcSubs || {};
      this._fcRetryAt = this._fcRetryAt || {};
      for (const type of ["hourly", "daily"]) {
        if (this._fcSubs[type] || Date.now() < (this._fcRetryAt[type] || 0)) continue;
        const sub = conn.subscribeMessage((msg) => {
          this._fc[type] = msg?.forecast || [];
          this._renderedKey = null;
          this._tick();
        }, { type: "weather/subscribe_forecast", forecast_type: type, entity_id: id });
        this._fcSubs[type] = sub;
        sub.catch(() => {
          delete this._fcSubs[type];
          this._fcRetryAt[type] = Date.now() + 10 * 6e4;
        });
      }
    }
    // ---- Calendar ---------------------------------------------------------------
    // Every `calendar.*` entity is used (or the `calendars` list in the card
    // config; `calendar_hide` drops some, `calendar: false` turns it all off).
    // Events for today and the next two weeks come from the calendar.get_events
    // service, refreshed every 10 minutes and whenever a calendar's own "next
    // event" changes.
    _calendarIds() {
      const c = this._config || {};
      if (c.calendar === false || !this._hass) return [];
      const all = Array.isArray(c.calendars) && c.calendars.length ? c.calendars : Object.keys(this._hass.states || {}).filter((id) => id.indexOf("calendar.") === 0);
      const hide = new Set(c.calendar_hide || []);
      return all.filter((id) => !hide.has(id) && this._hass.states[id]);
    }
    _calendarOn() {
      return this._calendarIds().length > 0;
    }
    _loadCalendar(force) {
      const ids = this._calendarIds();
      if (!ids.length || this._calLoading) return;
      const now = Date.now();
      const sig = ids.map((id) => {
        const e = this._hass.states[id];
        return `${e.state}/${e.attributes?.start_time ?? ""}/${e.attributes?.message ?? ""}`;
      }).join("|");
      const cal = this._cal;
      const age = cal ? now - cal.t : Infinity;
      if (now < (this._calRetryAt || 0)) return;
      if (!force && cal && age < 10 * 6e4 && !(sig !== cal.sig && age > 3e4)) return;
      this._calLoading = true;
      const d0 = /* @__PURE__ */ new Date();
      d0.setHours(0, 0, 0, 0);
      const names = {};
      ids.forEach((id) => {
        names[id] = cleanCalendarName(this._hass.states[id].attributes?.friendly_name, id);
      });
      Promise.resolve(this._hass.callWS({
        type: "call_service",
        domain: "calendar",
        service: "get_events",
        return_response: true,
        service_data: { start_date_time: d0.toISOString(), end_date_time: new Date(d0.getTime() + 15 * 864e5).toISOString() },
        target: { entity_id: ids }
      })).then((r) => {
        this._cal = { t: Date.now(), sig, events: normalizeEvents(r?.response || r, names) };
        this._renderedKey = null;
        this._tick();
      }).catch(() => {
        this._calRetryAt = Date.now() + 2 * 6e4;
      }).then(() => {
        this._calLoading = false;
      });
    }
    _unwatchForecasts() {
      const subs = Object.values(this._fcSubs || {});
      this._fcSubs = {};
      subs.forEach((sub) => sub.then((off) => off && off()).catch(() => {
      }));
    }
    // One whole list. It does not scroll (swipes belong to page navigation), so
    // it shows as many as fit, most pressing first.
    _todoSheetHtml(key) {
      const list = this._lists().find((l) => l.key === key);
      if (!list) return "";
      const rows2 = this._todos(list.id, /* @__PURE__ */ new Date()).filter((t) => !this._todoDone[t.uid]);
      Object.values(this._todoDone).filter((d) => d.id === list.id).sort((a, b) => a.index - b.index).forEach((d) => rows2.splice(Math.min(d.index, rows2.length), 0, { ...d.item, done: true }));
      const max = this._narrow ? Math.max(4, Math.min(TODO_SHEET_ROWS * 2, Math.floor((this._logicalH - 420) / (56 / (this._scale || 1) + 10)))) : TODO_SHEET_ROWS * 2;
      const shown = rows2.slice(0, max);
      const open = rows2.filter((t) => !t.done).length;
      const row = (t) => `<div class="trow ${t.done ? "done" : t.when}" data-uid="${esc(t.uid)}">
      <button class="tick" data-act="${t.done ? "td_undo" : "td_done"}" data-uid="${esc(t.uid)}" aria-label="${t.done ? "Undo" : "Done"}"><i></i></button>
      <span class="tt">${esc(t.summary)}</span>${t.done ? `<button class="undo" data-act="td_undo" data-uid="${esc(t.uid)}">Undo</button>` : t.label ? `<span class="td">${esc(t.label)}</span>` : ""}</div>`;
      const overdue = rows2.filter((t) => !t.done && t.when === "overdue").length;
      return `<div class="sheet-bg full" data-act="${this._scrimAct()}"><div class="sheet wide" data-act="noop">
      <div class="dhead"><button class="back" data-act="g_close">${this._narrow ? "Done" : "\u2039 Home"}</button><h2>${list.title}</h2><div class="sstate">${open} open${overdue ? ` \xB7 ${overdue} overdue` : ""}</div></div>
      ${shown.length ? `<div class="tlist${shown.length > TODO_SHEET_ROWS ? " two" : ""}">${shown.map(row).join("")}</div>` : `<div class="tempty">All done</div>`}
      ${rows2.length > max ? `<div class="pfoot">+${rows2.length - max} more on your phone</div>` : ""}</div></div>`;
    }
    // Hold a reminder to rename it or move its date. Built from a snapshot taken
    // when it opens, so the text being typed is never replaced by a refresh.
    _todoEdit(key, uid) {
      const list = this._lists().find((l) => l.key === key);
      const item = list && (this._todoItems[list.id] || []).find((i) => i.uid === uid);
      if (!item || this._todoDone[uid]) return;
      const info = openTodos([item], /* @__PURE__ */ new Date())[0];
      this._edit = {
        key,
        id: list.id,
        uid,
        summary: item.summary || "",
        current: info && info.label,
        due: void 0,
        dated: key === "todo"
      };
      this._armSheet(12e4);
      this._syncSheet();
      const input = this._stage.querySelector(".edin");
      if (input) input.focus();
    }
    _todoEditHtml() {
      const e = this._edit;
      const list = this._lists().find((l) => l.key === e.key);
      const due = [["today", "Today"], ["tomorrow", "Tomorrow"], ["week", "In a week"], ["none", "No date"]].map(([k, l]) => `<button data-act="ed_due" data-due="${k}">${l}</button>`).join("");
      return `<div class="sheet-bg full" data-act="noop"><div class="sheet wide" data-act="noop">
      <div class="dhead"><button class="back" data-act="ed_cancel">\u2039 Back</button><h2>Edit</h2><div class="sstate">${esc(list ? list.title : "")}</div></div>
      <input class="edin" type="text" maxlength="200" autocomplete="off" autocapitalize="sentences" value="${esc(e.summary)}">
      ${e.dated ? `<div class="edlabel">Date${e.current ? ` \xB7 now ${esc(e.current)}` : ""}</div><div class="rng ed">${due}</div>` : ""}
      <div class="srow"><button class="sbtn" data-act="ed_cancel">Cancel</button><button class="sbtn on" data-act="ed_save">Save</button></div>
    </div></div>`;
    }
    _todoEditAct(act, el) {
      const e = this._edit;
      if (!e) return;
      this._armSheet(12e4);
      if (act === "ed_due") {
        const same = e.due !== void 0 && el.classList.contains("sel");
        e.due = same ? void 0 : el.dataset.due;
        this._stage.querySelectorAll('[data-act="ed_due"]').forEach((b) => b.classList.toggle("sel", !same && b === el));
        return;
      }
      if (act === "ed_save") {
        const input = this._stage.querySelector(".edin");
        const name = (input && input.value || "").trim();
        if (!name) {
          if (input) input.classList.add("bad");
          return;
        }
        const data = { entity_id: e.id, item: e.uid };
        if (name !== e.summary) data.rename = name;
        const due = typeof e.due === "string" ? dueChoice(e.due, /* @__PURE__ */ new Date()) : void 0;
        if (due !== void 0) data.due_date = due;
        if (data.rename || "due_date" in data) {
          this._todoItems[e.id] = (this._todoItems[e.id] || []).map((i) => i.uid === e.uid ? { ...i, summary: name, ..."due_date" in data ? { due: data.due_date || void 0 } : {} } : i);
          Promise.resolve(this._hass.callService("todo", "update_item", data)).catch(() => {
          });
        }
      }
      this._edit = null;
      this._armSheet(6e4);
      this._renderedKey = null;
      this._syncSheet();
      this._tick();
    }
    // Long press on a row of the full list (700 ms without moving).
    _initHold() {
      const st = this._stage;
      let timer = null, x0 = 0, y0 = 0;
      const clear = () => {
        clearTimeout(timer);
        timer = null;
      };
      const down = (e, pt) => {
        const row = e.target.closest && e.target.closest(".trow[data-uid]");
        if (!row || row.classList.contains("done") || e.target.closest(".tick, .undo")) return;
        x0 = pt.clientX;
        y0 = pt.clientY;
        clear();
        timer = setTimeout(() => {
          timer = null;
          const list = (this._sheet || "").indexOf("list:") === 0 ? this._sheet.slice(5) : null;
          if (list) this._todoEdit(list, row.dataset.uid);
        }, 700);
      };
      const move = (pt) => {
        if (timer && Math.hypot(pt.clientX - x0, pt.clientY - y0) > 12) clear();
      };
      st.addEventListener("touchstart", (e) => down(e, e.changedTouches[0]), { passive: true });
      st.addEventListener("touchmove", (e) => move(e.changedTouches[0]), { passive: true });
      st.addEventListener("touchend", clear, { passive: true });
      st.addEventListener("touchcancel", clear, { passive: true });
      st.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse") down(e, e);
      });
      st.addEventListener("pointermove", (e) => {
        if (e.pointerType === "mouse") move(e);
      });
      st.addEventListener("pointerup", clear);
      st.addEventListener("contextmenu", (e) => {
        if (e.target.closest && e.target.closest(".trow")) e.preventDefault();
      });
      st.addEventListener("input", () => {
        if (this._edit) this._armSheet(12e4);
      });
    }
    // Ticking completes the item straight away; the row stays for a few seconds
    // with an Undo, for a tap that was not meant.
    _todoTick(uid, undo) {
      const list = this._lists().find((l) => this._sheet === `list:${l.key}`);
      if (!list) return;
      this._armSheet(6e4);
      const id = list.id;
      const set = (status) => this._hass.callService("todo", "update_item", { entity_id: id, item: uid, status });
      const forget = () => {
        const d = this._todoDone[uid];
        if (d) clearTimeout(d.timer);
        delete this._todoDone[uid];
      };
      if (undo) {
        if (!this._todoDone[uid]) return;
        forget();
        this._todoItems[id] = (this._todoItems[id] || []).map((i) => i.uid === uid ? { ...i, status: "needs_action" } : i);
        Promise.resolve(set("needs_action")).catch(() => {
        });
      } else {
        const open = this._todos(id, /* @__PURE__ */ new Date()).filter((t) => !this._todoDone[t.uid]);
        const index = open.findIndex((t) => t.uid === uid);
        if (index < 0) return;
        this._todoDone[uid] = {
          id,
          item: open[index],
          index,
          timer: setTimeout(() => {
            forget();
            this._syncSheet();
          }, TODO_UNDO_MS)
        };
        Promise.resolve(set("completed")).catch(() => {
          forget();
          this._syncSheet();
        });
      }
      this._armSheet(6e4);
      this._renderedKey = null;
      this._tick();
    }
    // Burn-in / image-retention guard: nudge the static layout by a few pixels
    // every few minutes (slowly, so it is not noticeable). The backgrounds stay put.
    _shiftPixels() {
      const c = this._config;
      if (!c || !this._stage || c.pixel_shift === false) return;
      const every = Math.max(1, Number(c.pixel_shift_minutes) || 3);
      this._shiftTicks = (this._shiftTicks || 0) + 1;
      if (this._shiftTicks % every !== 0) return;
      const px = Number(c.pixel_shift_px) || 3;
      const steps = [[0, 0], [1, 1], [-1, 1], [1, -1], [-1, -1], [0, 1], [1, 0], [-1, 0]];
      this._shiftIdx = ((this._shiftIdx || 0) + 1) % steps.length;
      const [x, y] = steps[this._shiftIdx];
      this._stage.style.setProperty("--sx", `${x * px}px`);
      this._stage.style.setProperty("--sy", `${y * px}px`);
    }
    _entity(id) {
      return id ? this._hass?.states?.[id] : void 0;
    }
    _tick() {
      if (!this._config || !this._hass) return;
      const c = this._config;
      const now = /* @__PURE__ */ new Date();
      const { scene, source } = computeScene({
        now,
        tv: this._entity(c.tv),
        music: (c.music || []).map((id) => this._entity(id)).filter(Boolean),
        people: (c.people || []).map((id) => this._entity(id)).filter(Boolean),
        sleep: c.sleep,
        morning: c.morning,
        tvPower: this._entity(c.tv_power),
        grid: this._entity(c.grid),
        browsingTimeoutMs: Number(c.browsing_timeout_min) * 6e4,
        musicLingerMs: Number(c.music_linger_seconds) * 1e3
      });
      const nowMs = Date.now();
      this._sceneState = stepScene(this._sceneState, scene, nowMs, c.hold_ms);
      clearTimeout(this._holdTimer);
      const cand = this._sceneState.candidate;
      if (cand) {
        const wait = Math.max(50, c.hold_ms[cand] - (nowMs - this._sceneState.candidateSince) + 20);
        this._holdTimer = setTimeout(() => this._tick(), wait);
      }
      this._lastSources = this._lastSources || {};
      if (source) this._lastSources[scene] = source;
      const shown = this._shownScene();
      const autoSource = shown === scene ? source : this._lastSources[shown] || null;
      const manual = this._activeManual(shown);
      if (manual) {
        this._render(manual.scene, manual.scene === "music" ? this._musicSource() : this._entity(c.tv), now, { forceCar: manual.scene === "browsing", manual: true });
      } else {
        this._render(shown, autoSource, now);
      }
    }
    _shownScene() {
      const held = this._sceneState.scene;
      return this._appMode() && ["sleep", "away", "cinema"].includes(held) ? "day" : held;
    }
    // Anything that is not the kiosk app is used as an ordinary app.
    _appMode() {
      const v = this._config.app_mode;
      return v === true || v !== false && !window.KioskBridge;
    }
    // ---- Manual navigation ------------------------------------------------------
    // Three pages (home, music, movies), reached by swiping. A manual page ends
    // after `nav_return_minutes` without touch, or as soon as the automatic scene
    // changes (a film starts, the music stops, bedtime).
    _pageOf(scene) {
      return scene === "music" ? 1 : scene === "browsing" ? 2 : 0;
    }
    _activeManual(shown) {
      const m = this._manual;
      if (!m) return null;
      const navigable = ["day", "morning", "away", "music", "browsing"].includes(shown);
      if (Date.now() > m.until || !navigable || shown !== m.base) {
        this._manual = null;
        return null;
      }
      return m;
    }
    // Names of every player currently playing music (the Apple TV over AirPlay and
    // the HomePod can both be), so the music scene can show all of them.
    _musicPlayerNames() {
      const c = this._config;
      const ids = [c.tv, ...c.music || []].filter(Boolean);
      return ids.map((id) => this._entity(id)).filter((e) => mediaKind(e) === "music").map((e) => e.attributes?.friendly_name || e.entity_id);
    }
    _musicSource() {
      const players = (this._config.music || []).map((id) => this._entity(id)).filter(Boolean);
      const own = players.find((e) => e.state === "playing") || players.find((e) => e.state === "paused") || players[0] || null;
      return this._viaMa(own);
    }
    // Music buttons talk to Music Assistant whenever it can carry the music (see routeMusic).
    _viaMa(entity) {
      const outs = this._outputs();
      return outs.length ? routeMusic(entity, outs, this._hass.states) || entity : entity;
    }
    // Swipes arrive as touch events on the kiosk's old WebView (a horizontal drag
    // is otherwise taken over by the browser and the pointer stream is cancelled)
    // and as pointer events with a mouse; both feed one handler.
    _initSwipe() {
      let start = null;
      const down = (x, y) => {
        start = { x, y, t: Date.now() };
      };
      const up = (x, y) => {
        if (!start) return;
        const k = this._scale || 1;
        const dx = (x - start.x) / k, dy = (y - start.y) / k, dt = Date.now() - start.t;
        start = null;
        if (Math.abs(dx) > 80 && Math.abs(dx) > 1.6 * Math.abs(dy) && dt < 900 && Date.now() - (this._lastSwipe || 0) > 400) {
          this._lastSwipe = Date.now();
          this._navigate(dx < 0 ? 1 : -1);
        }
      };
      const st = this._stage;
      st.addEventListener("touchstart", (e) => {
        const t = e.changedTouches[0];
        down(t.clientX, t.clientY);
      }, { passive: true });
      st.addEventListener("touchend", (e) => {
        const t = e.changedTouches[0];
        up(t.clientX, t.clientY);
      }, { passive: true });
      st.addEventListener("touchcancel", () => {
        start = null;
      }, { passive: true });
      st.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse") down(e.clientX, e.clientY);
      });
      st.addEventListener("pointerup", (e) => {
        if (e.pointerType === "mouse") up(e.clientX, e.clientY);
      });
    }
    _navigate(dir) {
      if (!this._hass || this._config.navigation === false || this._sheet) return;
      const shown = this._shownScene();
      if (!["day", "morning", "away", "music", "browsing"].includes(shown)) return;
      const cur = this._manual ? this._pageOf(this._manual.scene) : this._pageOf(shown);
      const next = Math.max(0, Math.min(2, cur + dir));
      if (next === cur) return;
      this._manual = {
        scene: ["day", "music", "browsing"][next],
        base: shown,
        until: Date.now() + Number(this._config.nav_return_minutes) * 6e4
      };
      this._renderedKey = null;
      this._tick();
    }
    _touchNav() {
      if (this._manual) this._manual.until = Date.now() + Number(this._config.nav_return_minutes) * 6e4;
    }
    // Jellyfin's description and poster, only when it is clearly what the TV shows.
    _matchedJellyfin(tv) {
      const id = this._config.jellyfin;
      if (!id) return null;
      return jellyfinForTv(this._entity(id), tv);
    }
    // The idle carousel ("Continue watching", then "Recently added"): one item at
    // a time, stepped on a fixed clock. Null when the library sensor is not
    // configured or has nothing, so the screen falls back to the plain info layout.
    _carouselItem(now) {
      const id = this._config.jellyfin_library;
      if (!id) return null;
      const items = carouselItems(this._entity(id));
      const item = carouselPick(items, now.getTime());
      if (item && items.length > 1) {
        const next = carouselPick(items, now.getTime() + 15e3);
        if (next && next.poster) this._fetchArt(next.poster);
      }
      return item;
    }
    _artUrl(entity) {
      const pic = entity?.attributes?.entity_picture_local || entity?.attributes?.entity_picture;
      if (!pic) return "";
      return /^https?:/.test(pic) ? pic : this._hass.hassUrl ? this._hass.hassUrl(pic) : pic;
    }
    _setBacklight(scene) {
      const bridge = window.KioskBridge;
      if (!bridge || typeof bridge.setBrightness !== "function") return;
      if (this._lastBacklightScene === scene) return;
      this._lastBacklightScene = scene;
      try {
        bridge.setBrightness(this._config.brightness[scene] ?? 0.4);
      } catch (e) {
      }
    }
    _render(scene, source, now, opts = {}) {
      const c = this._config;
      const lastFilmMs = Number.isFinite(Number(this._config.last_film_minutes)) ? Number(this._config.last_film_minutes) * 6e4 : DEFAULT_LAST_FILM_MS;
      const wantCar = scene === "browsing" && (opts.forceCar || carouselWanted(this._entity(c.jellyfin), source, now.getTime(), lastFilmMs));
      const car = wantCar ? this._carouselItem(now) : null;
      const jf = scene === "browsing" && !car ? this._matchedJellyfin(source) : null;
      const art = car && car.poster || jf && jf.poster || this._artUrl(source);
      const progressBucket = Math.floor(now.getTime() / 15e3);
      const key = [
        scene,
        fmtTime(now),
        art,
        source?.state,
        source?.attributes?.media_title,
        source?.attributes?.volume_level,
        scene === "music" || scene === "browsing" ? progressBucket : 0,
        scene === "music" ? this._musicPlayerNames().join(",") : "",
        jf ? `${jf.title}|${jf.episode}|${(jf.overview || "").length}` : "",
        car ? `${car.label}|${car.title}` : "",
        this._summaryKey(),
        opts.manual ? "m" : "",
        this._skyFor(scene) ? skyKey(this._skyArgs()) : ""
      ].join("|");
      this._syncSheet();
      if (this._edit) return;
      if (key === this._renderedKey) return;
      this._renderedKey = key;
      this._currentArt = art;
      this._setBacklight(scene);
      const body = {
        cinema: () => "",
        sleep: () => c.sleep_clock ? this._clockOnly(now, true) : "",
        away: () => this._clockOnly(now, true),
        outage: () => this._outage(now),
        day: () => this._summary(now, false),
        morning: () => this._summary(now, true),
        music: () => this._nowPlaying(source, now, "music"),
        browsing: () => car ? this._carouselHtml(car, now) : this._nowPlaying(source, now, "browsing", jf)
      }[scene]();
      const layerFor = {
        day: "bg-day",
        morning: "bg-morning",
        away: "bg-away",
        outage: "bg-outage",
        music: "bg-art",
        browsing: "bg-art"
      }[scene];
      this._stopFluid();
      const carKey = car ? `${car.label}|${car.title}` : "";
      const fade = !!car && carKey !== this._lastCarKey;
      this._lastCarKey = carKey;
      const entering = this._lastShownScene != null && this._lastShownScene !== scene;
      this._lastShownScene = scene;
      const useFluid = scene === "music" || scene === "browsing";
      const fallback = scene === "music" ? DEFAULT_PALETTE : paletteFromText(car && car.title || jf && jf.title || source?.attributes?.media_title || "");
      if (!useFluid) this._fluidT0 = null;
      this._applySheetTint(scene, useFluid ? this._palettes[art] || fallback : null, this._skyFor(scene)?.rgb);
      const backdrop = useFluid ? `<canvas class="fluid" width="96" height="60"></canvas><div class="veil ${scene === "music" ? "light" : "dim"}"></div>` : "";
      this._stage.innerHTML = `
      <div class="layer ${this._skyFor(scene) ? "" : layerFor || ""} on"${this._skyFor(scene) ? ` style="background:${skyCss(this._skyFor(scene))}"` : ""}>${layerFor === "bg-art" ? backdrop : ""}</div>
      <div class="content scene-${scene}${entering ? " enter" : fade ? " fade" : ""}">${body}</div>${this._dotsHtml(scene)}${this._homeBtnHtml(scene)}${this._exitBtnHtml()}`;
      this._sheetHtmlLast = null;
      this._syncSheet();
      if (fade || entering) {
        const content = this._stage.querySelector(".content");
        setTimeout(() => {
          if (content) content.classList.remove("fade", "enter");
        }, 1200);
      }
      if (useFluid) this._startFluid(art, fallback);
      this._fitMedia();
      const artEl = this._stage.querySelector(".art");
      if (artEl && art) {
        const known = this._artBlobs[art];
        if (known !== void 0) artEl.style.backgroundImage = `url(${JSON.stringify(known || art)})`;
        this._fetchArt(art);
        if (!this._shapes[art]) this._learnShape(art);
      }
    }
    // Artwork comes in any shape (portrait poster, square cover, landscape
    // still), so size the frame from the real image, remembered per URL so the
    // 15 s re-render doesn't flicker the box.
    _learnShape(url) {
      const probe = new Image();
      probe.onload = () => {
        const r = probe.naturalWidth / (probe.naturalHeight || 1);
        this._shapes[url] = this._isBlank(probe) ? "none" : r > 1.25 ? "wide" : r < 0.8 ? "poster" : "square";
        const media = this._stage.querySelector(".media");
        if (media && this._currentArt === url) {
          media.classList.remove("square", "poster", "wide", "none");
          media.classList.add(this._shapes[url]);
        }
      };
      this._fetchArt(url).then((src) => {
        probe.src = src || url;
      });
    }
    // Some players hand over a placeholder (e.g. a plain white image) instead of
    // real artwork. Draw it tiny and measure the pixel variance: no detail means
    // no art, so show the text-only layout instead of a blank rectangle.
    _isBlank(img) {
      try {
        const c = document.createElement("canvas");
        c.width = 24;
        c.height = 24;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0, 24, 24);
        const d = ctx.getImageData(0, 0, 24, 24).data;
        let sum = 0, sumSq = 0;
        const n = d.length / 4;
        for (let i = 0; i < d.length; i += 4) {
          const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          sum += y;
          sumSq += y * y;
        }
        const mean = sum / n;
        return Math.sqrt(Math.max(0, sumSq / n - mean * mean)) < 6;
      } catch (e) {
        return false;
      }
    }
    // ---- Self-update ----------------------------------------------------------
    // The kiosk never reloads its page and HA lets browsers cache this file for
    // 31 days, so a new card on the server would never reach the panel. Compare
    // the running copy with the server's every few minutes; if they differ (and
    // the scene is calm, see lib/self-update.js) refresh the cached copy and
    // reload. `auto_update: false` turns it off.
    _initSelfUpdate() {
      if (this._updateStarted || !this._config || this._config.auto_update === false) return;
      const own = performance.getEntriesByType("resource").filter((e) => /wall-panel-card\.js/.test(e.name)).pop();
      if (!own) return;
      this._updateStarted = true;
      this._selfUrl = own.name;
      const base = own.name.split("?")[0];
      fetch(own.name).then((r) => r.text()).then((text) => {
        this._loadedSig = signature(text);
        this._announceLoaded();
        this._writeUpdateRecord(afterLoad(this._readUpdateRecord(), this._loadedSig));
      }).catch(() => {
      });
      const ms = Math.max(5e3, Number(this._config.auto_update_minutes) * 6e4 || 3e5);
      this._updateTimer = setInterval(() => this._checkForUpdate(base), ms);
    }
    // Tell Home Assistant which build this page is running, once per page load
    // (event `wall_panel_loaded`), so a deploy can be confirmed from the server:
    // listen for the event and see the tablet and phones report the new `sig`.
    _announceLoaded() {
      const hass = this._hass;
      if (!hass || !hass.callWS) return;
      const kiosk = !!window.KioskBridge;
      const size = `${window.innerWidth}x${window.innerHeight}`;
      const logbook = () => Promise.resolve(hass.callWS({
        type: "call_service",
        domain: "logbook",
        service: "log",
        service_data: { name: "Wall panel", message: `loaded build ${this._loadedSig} (${size}${kiosk ? ", kiosk" : ""})` }
      })).catch(() => {
      });
      try {
        Promise.resolve(hass.callWS({ type: "fire_event", event_type: "wall_panel_loaded", event_data: { sig: this._loadedSig, kiosk, size } })).catch(logbook);
      } catch (e) {
      }
    }
    _readUpdateRecord() {
      try {
        return JSON.parse(localStorage.getItem("wallPanelCard.update") || "null");
      } catch (e) {
        return null;
      }
    }
    _writeUpdateRecord(record) {
      try {
        localStorage.setItem("wallPanelCard.update", JSON.stringify(record));
      } catch (e) {
      }
    }
    async _checkForUpdate(base) {
      if (!this._loadedSig) return;
      try {
        const r = await fetch(`${base}?check=${Date.now()}`, { cache: "no-store" });
        if (!r.ok) return;
        const serverSig = signature(await r.text());
        const record = this._readUpdateRecord();
        const now = Date.now();
        if (!shouldReload({ scene: this._sceneState.scene, loadedSig: this._loadedSig, serverSig, now, record })) return;
        this._writeUpdateRecord({ ...record || {}, t: now, sig: serverSig });
        await fetch(this._selfUrl, { cache: "reload" });
        location.reload();
      } catch (e) {
      }
    }
    // ---- Music scene: Apple Music-style fluid background -------------------
    // Four soft colour blobs, taken from the artwork's own palette, drift slowly
    // on a tiny canvas (96x60) that CSS scales up, so the GPU does the smoothing
    // and the CPU only paints ~8 small frames a second.
    // Pop-up sheets take their colours from the screen behind them.
    _applySheetTint(scene, palette, skyRgb) {
      const t = sheetTint(scene, palette, skyRgb);
      const st = this._stage.style;
      const vars = { "--sheet-bg": "bg", "--sheet-glass": "glass", "--sheet-full": "full", "--sheet-dim": "dim", "--sheet-shadow": "shadow" };
      for (const [name, key] of Object.entries(vars)) {
        if (t) st.setProperty(name, t[key]);
        else st.removeProperty(name);
      }
    }
    _startFluid(url, fallback) {
      const canvas = this._stage.querySelector("canvas.fluid");
      if (!canvas) return;
      if (this._fluidT0 == null) this._fluidT0 = performance.now();
      const begin = (palette) => {
        if (!this._stage.contains(canvas)) return;
        this._applySheetTint(this._lastShownScene, palette, null);
        this._fluid = { canvas, palette };
        this._drawFluid();
        if (this._config.fluid !== false) {
          this._fluidTimer = setInterval(() => this._drawFluid(), 125);
        }
      };
      if (!url) return begin(fallback);
      if (this._palettes[url]) return begin(this._palettes[url]);
      this._drawFluidOnce(canvas, fallback);
      const img = new Image();
      img.onload = () => {
        const palette = this._paletteOf(img);
        if (palette) this._palettes[url] = palette;
        this._stopFluid();
        begin(palette || fallback);
      };
      img.onerror = () => begin(fallback);
      this._fetchArt(url).then((src) => {
        if (src) img.src = src;
        else begin(fallback);
      });
    }
    // Fetch artwork once, in CORS mode, and keep a same-origin blob copy. Showing
    // it and reading its colours then use that one copy: the page may only read
    // pixels of cross-origin art (Jellyfin posters) that was fetched with CORS,
    // and a plain no-CORS load for display would cache a copy that later CORS
    // reads cannot reuse. Resolves to the blob URL, or null if the fetch failed.
    _fetchArt(url) {
      if (this._artBlobs[url] !== void 0) return Promise.resolve(this._artBlobs[url]);
      if (this._artPending[url]) return this._artPending[url];
      this._artPending[url] = fetch(url, { mode: "cors" }).then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.blob();
      }).then((b) => {
        const blobUrl = URL.createObjectURL(b);
        this._artBlobs[url] = blobUrl;
        this._artOrder.push(url);
        while (this._artOrder.length > 5) {
          const old = this._artOrder.shift();
          URL.revokeObjectURL(this._artBlobs[old]);
          delete this._artBlobs[old];
        }
        this._showFetchedArt(url);
        return blobUrl;
      }).catch(() => {
        this._artBlobs[url] = null;
        this._showFetchedArt(url);
        return null;
      }).then((v) => {
        delete this._artPending[url];
        return v;
      });
      return this._artPending[url];
    }
    // Swap the on-screen artwork to its same-origin copy (looks identical).
    _showFetchedArt(url) {
      if (this._currentArt !== url || this._artBlobs[url] === void 0) return;
      const artEl = this._stage && this._stage.querySelector(".art");
      if (artEl) artEl.style.backgroundImage = `url(${JSON.stringify(this._artBlobs[url] || url)})`;
    }
    _paletteOf(img) {
      try {
        const c = document.createElement("canvas");
        c.width = 24;
        c.height = 24;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0, 24, 24);
        return extractPalette(ctx.getImageData(0, 0, 24, 24).data, 4);
      } catch (e) {
        return null;
      }
    }
    _stopFluid() {
      clearInterval(this._fluidTimer);
      this._fluidTimer = null;
      this._fluid = null;
    }
    _drawFluid() {
      if (!this._fluid) return;
      this._drawFluidOnce(this._fluid.canvas, this._fluid.palette);
    }
    _drawFluidOnce(canvas, palette) {
      const ctx = canvas.getContext("2d");
      const W = canvas.width, H = canvas.height;
      const t = (performance.now() - (this._fluidT0 ?? performance.now())) / 1e3;
      const base = palette[0].map((v) => Math.round(v * 0.3));
      ctx.fillStyle = `rgb(${base.join(",")})`;
      ctx.fillRect(0, 0, W, H);
      blobs(t).forEach((b, i) => {
        const c = palette[i % palette.length].join(",");
        const x = b.x * W, y = b.y * H, r = b.r * W;
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(${c},0.95)`);
        g.addColorStop(1, `rgba(${c},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      });
    }
    // Usable pack size in Wh from the `battery_kwh` card key (e.g. the Energy
    // dashboard's battery capacity); null when not set, so callers fall back to
    // amp-hours x volts.
    _capacityWh() {
      const k = Number(this._config.battery_kwh);
      return Number.isFinite(k) && k > 0 ? k * 1e3 : null;
    }
    // Power cut: how full the battery is, what is drawing from it, roughly how
    // long it will last, and what the grid has cost today so far. (The geyser is
    // never on the battery, so it is not part of this load.)
    _outage(now) {
      const c = this._config;
      const num = (id) => Number(this._entity(id)?.state);
      const soc = num(c.battery);
      let load = num(c.load_power);
      if (!(load > 0)) {
        const d = num(c.battery_power);
        if (d > 0) load = d;
      }
      const reserve = Number.isFinite(Number(c.battery_reserve_pct)) ? Number(c.battery_reserve_pct) : 10;
      const run = outageRuntimeMin({ soc, ah: num(c.battery_ah), volts: num(c.battery_volts), loadW: load, reservePct: reserve, capacityWh: this._capacityWh() });
      const grid = this._entity(c.grid);
      const since = grid && Date.parse(grid.last_changed);
      const out = Number.isFinite(since) ? fmtMinutes(Math.max(0, Math.round((now.getTime() - since) / 6e4))) : "";
      const pct = Number.isFinite(soc) ? Math.max(0, Math.min(100, soc)) : 0;
      const accent = socAccent(pct);
      const money = fmtMoney(this._entity(c.grid_cost));
      const tiles = [];
      if (Number.isFinite(load) && load > 0) {
        tiles.push(`<div class="tile"><div class="label">Using</div><div class="value">${load >= 1e3 ? (load / 1e3).toFixed(1) : Math.round(load)}<small>${load >= 1e3 ? "kW" : "W"}</small></div><div class="sub">from the battery</div></div>`);
      }
      if (money) tiles.push(`<div class="tile"><div class="label">Grid today</div><div class="value">${esc(money)}</div><div class="sub">so far</div></div>`);
      return `<div class="outage">
      <div class="oh"><div class="otitle">Power cut</div>${out ? `<div class="osince">out for ${esc(out)}</div>` : ""}</div>
      <div class="obig" style="--accent:${accent}">
        <div class="opct">${Math.round(pct)}<small>%</small></div>
        ${run != null ? `<div class="orun"><span>Battery lasts about</span>${esc(fmtMinutes(run))}</div>` : ""}
      </div>
      <div class="bar" style="--accent:${accent}"><i style="width:${pct}%"></i></div>
      ${tiles.length ? `<div class="row">${tiles.join("")}</div>` : ""}
    </div>
    <div class="corner clock small">${fmtTime(now)}</div>`;
    }
    // Sun height and weather for the sky background (home and morning screens).
    _skyArgs() {
      const sun = this._entity(this._config.sun);
      return { elevation: sun?.attributes?.elevation, rising: sun?.attributes?.rising, weather: this._entity(this._config.weather)?.state };
    }
    _skyFor(scene) {
      if (this._config.sky === false || scene !== "day" && scene !== "morning") return null;
      return skyPalette(this._skyArgs());
    }
    _clockOnly(now, small) {
      return `<div class="clock ${small ? "small" : "hero"}">${fmtTime(now)}</div>`;
    }
    _summaryKey() {
      const c = this._config;
      return [c.weather, c.battery, c.battery_power, c.tariff_block, c.grid_from, c.grid_to, c.pv_power, c.load_power, c.grid_cost, c.battery_ah, c.battery_volts, c.grid, c.geyser, c.geyser_switch, c.geyser_timer, ...c.music || [], ...c.people || [], c.tv, this._cal ? this._cal.t : ""].map((id) => {
        const e = this._entity(id);
        return e ? `${e.state}/${e.attributes?.temperature ?? ""}/${e.attributes?.media_title ?? ""}/${e.attributes?.finishes_at ?? ""}` : "";
      }).join(",");
    }
    // The home screen. Clock, date and weather are always there; below them only
    // what matters right now (see lib/home-context.js), then a quiet row of pills
    // for everything else. Nothing is lost: each pill opens its screen.
    _summary(now, morning) {
      const c = this._config;
      const home = (c.people || []).map((id) => this._entity(id)).filter((p) => p && p.state === "home").map(firstName).filter(Boolean);
      const hour = now.getHours();
      const salute = hour >= 17 ? "Good evening" : hour >= 12 ? "Good afternoon" : hour >= 5 || morning ? "Good morning" : "";
      const greeting = salute && home.length ? `${salute}, ${esc(joinNames(home))}` : salute;
      const wx = this._entity(c.weather);
      const fc = this._fc || { hourly: [], daily: [] };
      const today = dayOutlook(fc.daily, now, 0);
      const tomorrow = dayOutlook(fc.daily, now, 1);
      const temp = wx?.attributes?.temperature;
      const unit = wx?.attributes?.temperature_unit ?? "\xB0C";
      const cond = WX_TEXT[wx?.state] ?? (wx?.state ?? "");
      const range = today && today.high != null && today.low != null ? `<div class="range">H ${today.high}\xB0 \xB7 L ${today.low}\xB0</div>` : "";
      const weather = wx ? `<div class="wx tap" data-act="weather"><div class="wxmain">${wxIcon(wx.state)}<div class="temp">${temp != null ? Math.round(temp) : "\u2013"}<span>${esc(unit)}</span></div></div><div class="cond">${esc(cond)}</div>${range}</div>` : "";
      const num = (id) => {
        const v = Number(this._entity(id)?.state);
        return Number.isFinite(v) && this._entity(id)?.state !== "" ? v : null;
      };
      const grid = this._entity(c.grid);
      const tb = this._entity(c.tariff_block)?.attributes || {};
      const soc = num(c.battery);
      const flowW = num(c.battery_power);
      const g = this._geyserState();
      const counts = {};
      for (const l of this._lists()) {
        const items = this._todos(l.id, now);
        counts[l.key] = { open: items.length, overdue: items.filter((t) => t.when === "overdue").length, today: items.filter((t) => t.when === "today").length };
      }
      const tv = this._entity(c.tv);
      const watching = mediaKind(tv) === "video" ? tv : null;
      const musicLive = ["playing", "paused"].includes(this._musicSource()?.state);
      const mini = musicLive && this._miniPlayer() || {};
      const morningWin = c.morning ? { start: (parseClock(c.morning.start) ?? 360) / 60, end: (parseClock(c.morning.end) ?? 600) / 60 } : void 0;
      const part = dayPart(now, morningWin);
      const events = this._calendarOn() ? remaining(this._cal?.events || [], now) : [];
      const cards = homeFocus({
        now,
        part,
        today,
        tomorrow,
        extra: calendarCards(events, now, part),
        rain: rainOutlook({ hourly: fc.hourly, now, currentState: wx?.state }),
        power: { soc, flowW, gridOn: grid ? grid.state === "on" : null, pvW: num(c.pv_power), tariffPct: Number(tb.progress_pct), tariffLeftKwh: Number(tb.left_in_block_kwh) },
        geyser: { heating: g.heating, watts: g.watts, left: g.left },
        todos: { overdue: counts.todo?.overdue || 0, today: counts.todo?.today || 0 },
        arrivals: recentArrivals((c.people || []).map((id) => this._entity(id)), now.getTime()),
        limit: (mini.tile ? 2 : 3) - (watching ? 1 : 0)
      });
      const watchHtml = watching ? `<div class="fcard info"><div class="ficon">${focusIcon("play")}</div><div class="ftxt"><div class="kicker">Now watching</div><div class="ftitle">${esc(watching.attributes?.media_title || "TV")}</div><div class="fsub">${esc(watching.attributes?.media_series_title || watching.attributes?.app_name || "On the TV")}</div></div></div>` : "";
      const calSkip = (cards.find((k) => k.kind === "calendar") || {}).event || null;
      const agendaHtml = this._agendaHtml(events, now, calSkip);
      const cardHtml = watchHtml + cards.map((k) => {
        const act = k.act ? k.act.indexOf("list:") === 0 ? ` data-act="list" data-list="${k.act.slice(5)}"` : ` data-act="${k.act}"` : "";
        return `<div class="fcard ${k.tone}${k.act ? " tap" : ""}"${act}><div class="ficon">${focusIcon(k.icon)}</div>
        <div class="ftxt"><div class="kicker">${esc(k.kicker)}</div><div class="ftitle">${esc(k.title)}</div>${k.sub ? `<div class="fsub">${esc(k.sub)}</div>` : ""}</div></div>`;
      }).join("");
      const pill = (act, label, state, dot = "", extra = "") => `<button class="pill" data-act="${act}"${extra}>${dot ? `<span class="dot ${dot}"></span>` : ""}<span class="pl">${esc(label)}</span>${state ? `<span class="ps">${esc(state)}</span>` : ""}</button>`;
      const pills = [];
      if (soc != null) {
        const flow = flowW == null ? "" : flowW < -30 ? "charging" : flowW > 30 ? "discharging" : "";
        pills.push(pill("power", "Battery", `${Math.round(soc)}%${flow ? " \xB7 " + flow : ""}`, grid && grid.state !== "on" ? "warn" : soc < 25 ? "warn" : ""));
      } else if (grid) {
        pills.push(pill("power", "Grid", grid.state === "on" ? "on" : "off", grid.state === "on" ? "" : "warn"));
      }
      if (this._entity(c.geyser) && !Number.isNaN(Number(this._entity(c.geyser).state))) {
        pills.push(pill("geyser", "Geyser", g.heating ? "heating" : g.on ? "on" : "off", g.heating ? "warn" : g.on ? "" : "off"));
      }
      for (const l of this._lists()) {
        const n = counts[l.key]?.open || 0;
        if (n) pills.push(pill("list", l.title, String(n), "", ` data-list="${l.key}"`));
      }
      if (this._calendarOn() && this._cal) {
        const todayLeft = agenda(events, now, 1)[0];
        const n = todayLeft ? todayLeft.events.length : 0;
        const nextUp = n ? "" : agenda(events, now, 14)[0];
        pills.push(pill("calendar", "Calendar", n ? `${n} today` : nextUp ? shortDay(nextUp.label, nextUp.day) : "clear"));
      }
      if (!mini.tile && (c.music || []).length && c.mini_player !== false) pills.push(pill("open_music", "Music", "", ""));
      return `
      <div class="top">
        <div class="tl">${greeting ? `<div class="greeting">${greeting}</div>` : ""}<div class="clock hero">${fmtTime(now)}</div><div class="date">${esc(fmtDate(now))}</div></div>
        ${weather}
      </div>
      ${agendaHtml}
      <div class="lower">
        ${this._hoursHtml(fc.hourly, now)}
        ${cardHtml || mini.tile ? `<div class="row focus n${cards.length + (watching ? 1 : 0) + (mini.tile ? 1 : 0)}">${cardHtml}${mini.tile || ""}</div>` : ""}
        ${mini.floating || ""}${mini.after || ""}
        ${pills.length ? `<div class="pills">${pills.join("")}</div>` : ""}
      </div>`;
    }
    // Tap the weather: the next 24 hours and the coming days.
    _weatherSheetHtml() {
      const c = this._config, now = /* @__PURE__ */ new Date();
      const wx = this._entity(c.weather);
      const fc = this._fc || { hourly: [], daily: [] };
      const hours = hourStrip(fc.hourly, now, this._narrow ? 6 : 8, this._narrow ? 4 : 3);
      const unit = wx?.attributes?.temperature_unit ?? "\xB0C";
      const t = Number(wx?.attributes?.temperature);
      const rows2 = (Array.isArray(fc.daily) ? fc.daily : []).filter((d) => Date.parse(d.datetime) >= new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()).slice(0, 6);
      const dayName = (d, i) => {
        const dt = new Date(d.datetime), diff = Math.round((new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()) - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
        return diff === 0 ? "Today" : diff === 1 ? "Tomorrow" : dt.toLocaleDateString(void 0, { weekday: "long" });
      };
      const mm = (v) => Number(v) >= 0.5 ? `${Number(v) < 10 ? Number(v).toFixed(1) : Math.round(Number(v))} mm` : "";
      const days = rows2.map((d, i) => `<div class="day"><div class="dn">${esc(dayName(d, i))}</div>${wxIcon(d.condition)}<div class="dm">${mm(d.precipitation)}</div><div class="dt"><span>${Number.isFinite(Number(d.templow)) ? Math.round(d.templow) + "\xB0" : ""}</span>${Number.isFinite(Number(d.temperature)) ? Math.round(d.temperature) + "\xB0" : "\u2013"}</div></div>`).join("");
      const hrs = hours.length ? `<div class="hours">${hours.map((h) => `<div class="hr${h.wet ? " wet" : ""}"><div class="hl">${h.label}</div>${wxIcon(h.condition)}<div class="ht">${h.temp != null ? h.temp + "\xB0" : "\u2013"}</div><div class="hm">${h.wet ? (h.mm < 10 ? h.mm.toFixed(1) : Math.round(h.mm)) + " mm" : ""}</div></div>`).join("")}</div>` : "";
      return `<div class="sheet-bg full" data-act="${this._scrimAct()}"><div class="sheet wide" data-act="noop">
      <div class="dhead"><button class="back" data-act="g_close">${this._narrow ? "Done" : "\u2039 Home"}</button><h2>Weather</h2><div class="sstate">${Number.isFinite(t) ? Math.round(t) + esc(unit) + " \xB7 " : ""}${esc(WX_TEXT[wx?.state] ?? "")}</div></div>
      ${hrs}<div class="days">${days || '<div class="gload">No forecast yet</div>'}</div></div></div>`;
    }
    // "Coming up" on the home screen: today's remaining events, then the next
    // ones, a few rows at most. Top right on a landscape screen (where the old
    // list used to sit), under the header on a phone. Tap for the whole calendar.
    _agendaHtml(events, now, skip) {
      if (!events.length) return "";
      const max = this._narrow ? 3 : (this._logicalH || 800) >= 780 ? 3 : 2;
      const rows2 = homeRows(events, now, max, skip);
      if (!rows2.length) return "";
      const title = rows2.every((r) => r.isToday) ? "Today" : "Coming up";
      return `<div class="agenda tap" data-act="calendar"><div class="label">${title}</div>${rows2.map((r) => `<div class="arow"><span class="aw">${esc(r.when)}</span><span class="an">${esc(r.title)}</span>${r.isToday ? "" : `<span class="ad">${esc(shortDay(r.day, r.start))}</span>`}</div>`).join("")}</div>`;
    }
    // The whole calendar: the next two weeks by day. Does not scroll (swipes
    // belong to navigation), so it shows what fits and says how many more.
    _calendarSheetHtml() {
      this._loadCalendar(!this._cal || Date.now() - this._cal.t > 12e4);
      const now = /* @__PURE__ */ new Date();
      const events = remaining(this._cal?.events || [], now);
      const days = agenda(events, now, 14, true);
      const max = this._narrow ? (this._logicalH || 1500) >= 1400 ? 8 : 5 : 12;
      let left = max, hidden = 0;
      const groups = days.map((g) => {
        const shown = g.events.slice(0, Math.max(0, left));
        left -= shown.length;
        hidden += g.events.length - shown.length;
        return { ...g, events: shown, total: g.events.length };
      }).filter((g) => g.events.length || g.label === "Today" && g.total === 0);
      const total = days.reduce((n, g) => n + g.events.length, 0);
      const html = groups.map((g) => `<div class="cday"><div class="cdl">${esc(g.label)}</div>${g.events.length ? g.events.map((e) => `<div class="crow"><i style="background:${accentFor(e.calendar)}"></i><div class="cw">${esc(e.when)}</div><div class="cm"><div class="ct">${esc(e.title)}</div><div class="cs">${esc(e.calendar)}${e.location ? " \xB7 " + esc(e.location) : ""}</div></div></div>`).join("") : '<div class="cnone">Nothing on</div>'}</div>`).join("");
      return `<div class="sheet-bg full" data-act="${this._scrimAct()}"><div class="sheet wide" data-act="noop">
      <div class="dhead"><button class="back" data-act="g_close">${this._narrow ? "Done" : "\u2039 Home"}</button><h2>Calendar</h2><div class="sstate">${this._cal ? total ? `${total} coming up` : "All clear" : "Loading\u2026"}</div></div>
      ${this._cal && total === 0 && !groups.length ? '<div class="tempty">Nothing planned for two weeks</div>' : `<div class="cal">${html}</div>`}
      ${hidden ? `<div class="pfoot">+${hidden} more later</div>` : ""}</div></div>`;
    }
    // The next hours, for tall screens only (hidden by CSS on the landscape
    // layouts, which have no room). Wet hours get a rain amount.
    _hoursHtml(hourly, now) {
      const hours = hourStrip(hourly, now, 6, 2);
      if (hours.length < 3) return "";
      return `<div class="hours">${hours.map((h) => `<div class="hr${h.wet ? " wet" : ""}"><div class="hl">${h.label}</div>${wxIcon(h.condition)}<div class="ht">${h.temp != null ? h.temp + "\xB0" : "\u2013"}</div><div class="hm">${h.wet ? (h.mm < 10 ? h.mm.toFixed(1) : Math.round(h.mm)) + " mm" : ""}</div></div>`).join("")}</div>`;
    }
    // Geyser: power draw says whether it is heating; the switch says whether it is
    // allowed to; the timer (the one already configured in HA) says for how long.
    _geyserState() {
      const c = this._config;
      const watts = Number(this._entity(c.geyser)?.state) || 0;
      const sw = this._entity(c.geyser_switch);
      const on = sw ? sw.state === "on" : watts > 100;
      const heating = watts > 100;
      const timer = this._entity(c.geyser_timer);
      let left = "";
      if (timer && timer.state === "active") {
        const ms = Date.parse(timer.attributes?.finishes_at) - Date.now();
        if (Number.isFinite(ms) && ms > 0) {
          const m = Math.ceil(ms / 6e4);
          left = m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m left` : `${m} min left`;
        }
      }
      const sub = left || (heating ? "Heating" : on ? "On, not heating" : "Tap to control");
      return { watts, on, heating, timerActive: timer?.state === "active", left, sub, hasTimer: !!timer, hasSwitch: !!sw };
    }
    // Tapping the dimmed part behind a sheet closes it on a phone (a bottom
    // sheet); the tablet's pages have no dimmed part.
    _scrimAct() {
      return this._narrow ? "g_close" : "noop";
    }
    _sheetKey() {
      const g = this._geyserState();
      return `${g.on}|${g.heating}|${g.left}|${g.timerActive}`;
    }
    _sheetHtml() {
      if (this._edit && this._sheet === `list:${this._edit.key}`) return this._todoEditHtml();
      if (this._sheet.indexOf("list:") === 0) return this._todoSheetHtml(this._sheet.slice(5));
      if (typeof this._sheet === "string" && this._sheet.indexOf("power:") === 0) return this._powerDetailHtml(this._sheet.slice(6));
      if (this._sheet === "speakers") return this._speakersSheetHtml();
      if (this._sheet === "weather") return this._weatherSheetHtml();
      if (this._sheet === "calendar") return this._calendarSheetHtml();
      return this._sheet === "power" ? this._powerSheetHtml() : this._geyserSheetHtml();
    }
    _kw(w) {
      const n = Math.abs(Math.round(w));
      return n >= 1e3 ? `${(n / 1e3).toFixed(1)}<small>kW</small>` : `${n}<small>W</small>`;
    }
    // The wide Power screen: where the electricity is coming from and going to.
    _powerSheetHtml() {
      const c = this._config;
      const num = (id) => {
        const v = Number(this._entity(id)?.state);
        return Number.isFinite(v) ? v : null;
      };
      const soc = num(c.battery);
      const flow = num(c.battery_power);
      const gridIn = num(c.grid_from) ?? 0;
      const gridOut = num(c.grid_to) ?? 0;
      const pv = num(c.pv_power) ?? 0;
      const gridNet = gridIn - gridOut;
      const home = flow == null ? null : Math.max(0, gridNet + flow + pv);
      const volts = num(c.battery_volts), ah = num(c.battery_ah);
      const reserve = Number.isFinite(Number(c.battery_reserve_pct)) ? Number(c.battery_reserve_pct) : 10;
      let batLine = "Idle";
      if (flow != null && flow < -30) {
        const capWh = this._capacityWh() || (ah != null && volts != null ? ah * volts : null);
        const whLeft = capWh != null && soc != null ? capWh * (100 - soc) / 100 : null;
        const mins = whLeft != null ? Math.round(whLeft / Math.abs(flow) * 60) : null;
        batLine = mins != null && mins < 600 ? `Charging \xB7 full in ${fmtMinutes(mins)}` : `Charging ${Math.abs(Math.round(flow))} W`;
      } else if (flow != null && flow > 30) {
        const mins = outageRuntimeMin({ soc, ah, volts, loadW: flow, reservePct: reserve, capacityWh: this._capacityWh() });
        batLine = mins != null && mins < 6e3 ? `Discharging \xB7 ${fmtMinutes(mins)} left` : `Discharging ${Math.round(flow)} W`;
      }
      const gridOn = this._entity(c.grid)?.state !== "off";
      const g = this._geyserState();
      const money = fmtMoney(this._entity(c.grid_cost));
      const inK = num(c.grid_today_kwh), outK = num(c.grid_export_today_kwh), pvK = num(c.pv_today_kwh);
      const accent = soc == null ? "#7fd6c2" : socAccent(soc);
      const tile = (label, value, sub, act = "") => `<div class="pt${act ? " tap" : ""}"${act ? ` data-act="${act}"` : ""}><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${esc(sub)}</div></div>`;
      const tb = this._entity(c.tariff_block);
      let tariffHtml = "";
      if (tb && tb.state !== "unavailable" && tb.state !== "unknown") {
        const a = tb.attributes || {};
        const left = Number(a.left_in_block_kwh), pct = Number(a.progress_pct);
        const rate = Number(a.rate), next = Number(a.next_rate);
        const hasNext = Number.isFinite(left) && Number.isFinite(next) && Number.isFinite(rate);
        const used = Number.isFinite(Number(a.monthly_kwh)) ? ` \xB7 ${Number(a.monthly_kwh).toFixed(0)} kWh ${hasNext ? "used this month" : "this month"}` : "";
        const bar = Number.isFinite(pct) ? `<div class="bar" style="--accent:${pct >= 90 ? "#ff7a59" : pct >= 70 ? "#ffc857" : "#7fd6c2"}"><i style="width:${Math.max(0, Math.min(100, pct))}%"></i></div>` : "";
        tariffHtml = `<div class="pt tariff"><div class="tl"><div class="label">Tariff block</div><div class="value">${esc(tb.state)}${Number.isFinite(rate) ? `<small>R${rate.toFixed(2)}/kWh</small>` : ""}</div></div>
        <div class="tr"><div class="sub">${hasNext ? `<b>${left.toFixed(0)} kWh</b> until block ${Number(tb.state) + 1} (R${next.toFixed(2)}/kWh)${used}` : `Top block${Number.isFinite(rate) ? `: every extra kWh costs R${rate.toFixed(2)}` : ""}${used}`}</div>${bar}</div></div>`;
      }
      const foot = [
        volts != null ? `Battery ${volts.toFixed(1)} V` : "",
        num(c.battery_temp) != null ? `${Math.round(num(c.battery_temp))}\xB0C` : "",
        num(c.grid_volts) != null ? `Grid ${Math.round(num(c.grid_volts))} V` : ""
      ].filter(Boolean).join("  \xB7  ");
      return `<div class="sheet-bg full" data-act="${this._scrimAct()}"><div class="sheet wide" data-act="noop">
      <div class="dhead"><button class="back" data-act="g_close">${this._narrow ? "Done" : "\u2039 Home"}</button><h2>Power</h2><div class="sstate">${gridOn ? "Grid on" : "Power cut, running on battery"}</div></div>
      <div class="pgrid">
        <div class="pt tap" data-act="pd_battery" style="--accent:${accent}"><div class="label">Battery</div><div class="value">${soc != null ? Math.round(soc) : "\u2013"}<small>%</small></div><div class="bar"><i style="width:${soc ?? 0}%"></i></div><div class="sub" style="margin-top:10px">${esc(batLine)}</div></div>
        ${tile("Home using", home != null ? this._kw(home) : "\u2013", "right now", "pd_home")}
        ${tile("Grid", this._kw(gridNet), gridNet > 30 ? "importing" : gridNet < -30 ? "exporting" : "idle", "pd_grid")}
        ${tile("Solar", this._kw(pv), pvK != null ? `${pvK.toFixed(1)} kWh today` : pv > 30 ? "generating" : "not generating")}
        ${tile("Grid today", money ? esc(money) : inK != null ? inK.toFixed(1) + "<small>kWh</small>" : "\u2013", `${inK != null ? inK.toFixed(1) + " kWh in" : ""}${outK != null && outK > 0 ? " \xB7 " + outK.toFixed(1) + " out" : ""}`)}
        ${tile("Geyser", g.heating ? this._kw(g.watts) : g.on ? "On" : "Off", g.left || (g.heating ? "heating" : g.on ? "not heating" : "off"))}
        ${tariffHtml}
      </div>
      ${foot ? `<div class="pfoot">${esc(foot)}</div>` : ""}</div></div>`;
    }
    // ---- Power detail graphs --------------------------------------------------
    // Home Assistant keeps 5-minute averages, so a day is ~288 points: cheap to
    // fetch and draw even on this tablet. Cached for two minutes.
    _loadStats(hours) {
      const c = this._config;
      const ids = [c.battery, c.battery_power, c.grid_from, c.grid_to, c.pv_power].filter(Boolean);
      const cur = this._statsCache && this._statsCache[hours];
      if (cur && Date.now() - cur.t < 12e4) return cur.data;
      if (this._statsLoading || !ids.length) return cur ? cur.data : null;
      this._statsLoading = true;
      const now = Date.now();
      this._hass.callWS({
        type: "recorder/statistics_during_period",
        start_time: new Date(now - hours * 36e5).toISOString(),
        end_time: new Date(now).toISOString(),
        statistic_ids: ids,
        period: "5minute",
        types: ["mean"]
      }).then((r) => r, () => ({})).then((r) => {
        this._statsCache = this._statsCache || {};
        this._statsCache[hours] = { t: Date.now(), data: r, t0: now - hours * 36e5, n: hours * 12 };
        this._statsLoading = false;
        this._syncSheet();
      });
      return cur ? cur.data : null;
    }
    // One value per 5 minutes for the chosen graph, gaps filled with the last value.
    _graphSeries(kind, hours) {
      const entry = this._statsCache && this._statsCache[hours];
      if (!entry) return null;
      const c = this._config, d = entry.data || {};
      const col = (id) => {
        const out = new Array(entry.n).fill(null);
        (d[id] || []).forEach((p) => {
          const i = Math.round((p.start - entry.t0) / 3e5);
          if (i >= 0 && i < entry.n && Number.isFinite(p.mean)) out[i] = p.mean;
        });
        let last = null;
        for (let i = 0; i < out.length; i++) {
          if (out[i] == null) out[i] = last;
          else last = out[i];
        }
        return out;
      };
      const soc = col(c.battery), flow = col(c.battery_power), gin = col(c.grid_from), gout = col(c.grid_to), pv = col(c.pv_power);
      const v = [];
      for (let i = 0; i < entry.n; i++) {
        if (kind === "battery") v.push(soc[i]);
        else if (kind === "grid") v.push(gin[i] == null ? null : gin[i] - (gout[i] || 0));
        else v.push(gin[i] == null || flow[i] == null ? null : Math.max(0, gin[i] - (gout[i] || 0) + flow[i] + (pv[i] || 0)));
      }
      return { values: v, t0: entry.t0, hours };
    }
    _graphHtml(series, opt) {
      const vals = series.values;
      const ok = vals.filter((x) => x != null);
      if (ok.length < 3) return '<div class="gload">No history yet</div>';
      let lo = opt.min != null ? opt.min : Math.min(0, ...ok);
      let hi = opt.max != null ? opt.max : Math.max(1, ...ok) * 1.1;
      if (hi - lo < 1) hi = lo + 1;
      const W = 960, H = 240, n = vals.length;
      const X = (i) => i / (n - 1) * W, Y = (x) => H - (x - lo) / (hi - lo) * (H - 8) - 4;
      let line = "", first = -1, lastI = -1;
      vals.forEach((x, i) => {
        if (x == null) return;
        if (first < 0) first = i;
        lastI = i;
        line += `${line ? "L" : "M"}${X(i).toFixed(1)},${Y(x).toFixed(1)}`;
      });
      const area = `${line}L${X(lastI).toFixed(1)},${Y(lo)}L${X(first).toFixed(1)},${Y(lo)}Z`;
      const grid = [0.25, 0.5, 0.75].map((f) => `<line x1="0" x2="${W}" y1="${(H * f).toFixed(0)}" y2="${(H * f).toFixed(0)}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>`).join("");
      const zero = lo < 0 ? `<line x1="0" x2="${W}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" stroke="rgba(255,255,255,0.3)" stroke-width="1.5" stroke-dasharray="6 6"/>` : "";
      const lastV = vals[lastI];
      const ticks = [0, 1, 2, 3, 4].map((f) => fmtTime(new Date(series.t0 + series.hours * 36e5 * f / 4)));
      return `<svg class="graph" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
      <defs><linearGradient id="gfill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${opt.color}" stop-opacity="0.45"/><stop offset="1" stop-color="${opt.color}" stop-opacity="0.02"/></linearGradient></defs>
      ${grid}${zero}<path d="${area}" fill="url(#gfill)"/><path d="${line}" fill="none" stroke="${opt.color}" stroke-width="3" stroke-linejoin="round"/>
      <circle cx="${X(lastI).toFixed(1)}" cy="${Y(lastV).toFixed(1)}" r="6" fill="${opt.color}"/></svg>
      <div class="gx">${ticks.map((t) => `<span>${t}</span>`).join("")}</div>`;
    }
    _powerDetailHtml(kind) {
      const c = this._config;
      const hours = this._range || 24;
      this._loadStats(hours);
      const ser = this._graphSeries(kind, hours);
      const num = (id) => {
        const v = Number(this._entity(id)?.state);
        return Number.isFinite(v) ? v : null;
      };
      const stat = (vals, t0) => {
        const ok = vals.map((x, i) => [x, i]).filter((p) => p[0] != null);
        if (!ok.length) return null;
        let mx = ok[0], mn = ok[0], sum = 0;
        ok.forEach((p) => {
          if (p[0] > mx[0]) mx = p;
          if (p[0] < mn[0]) mn = p;
          sum += p[0];
        });
        const at = (p) => fmtTime(new Date(t0 + p[1] * 3e5));
        return { max: mx[0], maxAt: at(mx), min: mn[0], minAt: at(mn), avg: sum / ok.length };
      };
      const st = ser ? stat(ser.values, ser.t0) : null;
      const tile = (label, value, sub2) => `<div class="pt"><div class="label">${label}</div><div class="value">${value}</div><div class="sub">${esc(sub2 || "")}</div></div>`;
      const kwh = (id) => {
        const v = num(id);
        return v == null ? "\u2013" : `${v.toFixed(1)}<small>kWh</small>`;
      };
      const w = (x) => x == null ? "\u2013" : this._kw(x);
      let title = "", big = "", sub = "", tiles = "", opt = {};
      if (kind === "battery") {
        const soc = num(c.battery), flow = num(c.battery_power);
        title = "Battery";
        opt = { min: 0, max: 100, color: "#7fd6c2" };
        big = `${soc != null ? Math.round(soc) : "\u2013"}<small>%</small>`;
        sub = flow != null && flow < -30 ? `charging at ${Math.abs(Math.round(flow))} W` : flow != null && flow > 30 ? `discharging at ${Math.round(flow)} W` : "resting";
        tiles = tile("Lowest", st ? `${Math.round(st.min)}<small>%</small>` : "\u2013", st ? "at " + st.minAt : "") + tile("Highest", st ? `${Math.round(st.max)}<small>%</small>` : "\u2013", st ? "at " + st.maxAt : "") + tile("Charged today", kwh(c.battery_charge_today), "into the battery") + tile("Discharged today", kwh(c.battery_discharge_today), "out of the battery");
      } else if (kind === "grid") {
        const net = (num(c.grid_from) ?? 0) - (num(c.grid_to) ?? 0);
        title = "Grid";
        opt = { color: "#8ab4ff" };
        big = this._kw(net);
        sub = net > 30 ? "importing now" : net < -30 ? "exporting now" : "idle";
        const money = fmtMoney(this._entity(c.grid_cost)) || "\u2013";
        tiles = tile("Imported today", kwh(c.grid_today_kwh), "from the grid") + tile("Exported today", kwh(c.grid_export_today_kwh), "to the grid") + tile("Cost today", esc(money), "so far") + tile("Peak", st ? w(Math.max(0, st.max)) : "\u2013", st ? "at " + st.maxAt : "");
      } else {
        const flow = num(c.battery_power);
        const home = flow == null ? null : Math.max(0, (num(c.grid_from) ?? 0) - (num(c.grid_to) ?? 0) + flow + (num(c.pv_power) ?? 0));
        title = "Home";
        opt = { color: "#ffc857" };
        big = home != null ? this._kw(home) : "\u2013";
        sub = "using right now";
        tiles = tile("Peak", st ? w(st.max) : "\u2013", st ? "at " + st.maxAt : "") + tile("Average", st ? w(st.avg) : "\u2013", `over ${hours} h`) + tile("Lowest", st ? w(st.min) : "\u2013", st ? "at " + st.minAt : "") + tile("Geyser", this._geyserState().heating ? this._kw(this._geyserState().watts) : "Off", "right now");
      }
      return `<div class="sheet-bg full" data-act="${this._scrimAct()}"><div class="sheet wide" data-act="noop">
      <div class="dhead"><button class="back" data-act="pd_back">\u2039 Power</button><h2>${title}</h2>
        <div class="rng"><button class="${hours === 6 ? "sel" : ""}" data-act="pr_6">6 h</button><button class="${hours === 24 ? "sel" : ""}" data-act="pr_24">24 h</button></div></div>
      <div class="dbig">${big}<small>${esc(sub)}</small></div>
      ${ser ? this._graphHtml(ser, opt) : '<div class="gload">Loading history\u2026</div>'}
      <div class="sgrid">${tiles}</div></div></div>`;
    }
    // Every player that can carry the music: the Apple TV and the music list.
    _speakers() {
      const c = this._config;
      const outs = new Set(this._outputs().map((o) => o.entity));
      return [c.tv, ...c.music || []].filter((id) => id && !outs.has(id)).map((id) => this._entity(id)).filter((e) => e && e.state !== "unavailable");
    }
    // The Music Assistant players offered under "Play on": strings or { entity, name }.
    _outputs() {
      return (this._config.outputs || []).map((o) => typeof o === "string" ? { entity: o } : o).filter((o) => o && o.entity);
    }
    // Taking a speaker out of the group on the panel is deliberate, so remember the smaller group (`memory`).
    _rememberLeave(call, target) {
      const mem = this._config.memory;
      if (!mem || call[1] !== "unjoin") return;
      const lead = leaderOfStates(this._outputs(), this._hass.states);
      const rest = (lead?.attributes?.group_members || []).filter((m) => m !== target);
      this._call(["input_text", "set_value", { entity_id: mem, value: rest.length > 1 ? rest.join(",") : "" }]);
    }
    // What "Move to Music Assistant" would play: the track the speaker reports now.
    _transfer() {
      const c = this._config;
      const src = [...c.music || [], ...this._outputs().map((o) => o.entity)];
      return transferCall(this._outputs(), src, this._hass.states);
    }
    // Pause the speaker's own session first (otherwise it carries on with its next
    // song when Music Assistant lets go), start the track in Music Assistant, then
    // seek to where it had got to once Music Assistant is really playing.
    _runTransfer([call, , info]) {
      const t0 = Date.now();
      if (info.source) this._call(["media_player", "media_pause", { entity_id: info.source }]);
      setTimeout(() => {
        this._call(call);
        let tries = 0;
        const wait = () => {
          const e = this._hass.states[info.target];
          if (e && e.state === "playing" && e.attributes?.active_queue) {
            if (info.position > 3) {
              this._call(["media_player", "media_seek", { entity_id: info.target, seek_position: info.position + (Date.now() - t0) / 1e3 }]);
            }
            return;
          }
          if (++tries < 25) setTimeout(wait, 1e3);
        };
        setTimeout(wait, 2e3);
      }, 800);
    }
    _outputsHtml() {
      const outs = this._outputs();
      if (!outs.length) return "";
      const rows2 = outputRows(outs, this._hass.states);
      const any = rows2.some((r) => r.canToggle);
      const btns = rows2.map((r) => `<button class="sbtn ${r.on ? "sel" : ""}" ${r.canToggle ? "" : 'style="opacity:0.45"'} data-act="sp_out" data-ent="${esc(r.entity)}">${esc(r.name)}</button>`).join("");
      const xfer = !any && playingElsewhere(outs, this._hass.states) ? this._transfer() : null;
      const xbtn = xfer ? `<div class="srow"><button class="sbtn on" data-act="sp_xfer" data-ent="x">Move to Music Assistant</button></div><div class="sstate">${esc(xfer[1])}: resumes where it is, after a short gap</div>` : "";
      return `<div class="sstate">Play on</div><div class="srow">${btns}</div>${xbtn}${this._xfer ? `<div class="sstate">${esc(this._xfer)}</div>` : ""}
      ${any ? "" : `<div class="sstate">${playingElsewhere(outs, this._hass.states) ? "Playing from another app, so speakers can't be added" : "Start music in Music Assistant first"}</div>`}`;
    }
    // Tap the music badge: one row per player with its own play/pause and volume.
    _speakersSheetHtml() {
      const play = '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
      const pause = '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';
      const minus = '<svg viewBox="0 0 24 24"><path d="M5 11h14v2H5z"/></svg>';
      const plus = '<svg viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg>';
      const rows2 = this._speakers().map((e) => {
        const id = esc(e.entity_id);
        const ctl = mediaControls(e);
        const vol = Number(e.attributes?.volume_level);
        const playing = e.state === "playing";
        const state = playing ? "Playing" : e.state === "paused" ? "Paused" : "Not playing";
        const b = (act, icon, cls = "") => `<button class="spbtn ${cls}" data-act="${act}" data-ent="${id}">${icon}</button>`;
        return `<div class="sprow"><div class="sptxt"><div class="spname">${esc(e.attributes?.friendly_name || e.entity_id)}</div><div class="spstate">${state}</div></div>
        ${ctl.volume ? `<div class="spvol">${b("sp_vol_down", minus, "small")}<span>${Number.isFinite(vol) ? Math.round(vol * 100) + "%" : ""}</span>${b("sp_vol_up", plus, "small")}</div>` : ""}
        ${ctl.playPause ? b("sp_pp", playing ? pause : play, playing ? "on" : "") : ""}</div>`;
      }).join("");
      return `<div class="sheet-bg" data-act="g_close"><div class="sheet spk" data-act="noop">
      <h2>Speakers</h2>${this._outputsHtml()}<div class="sstate" style="margin-top:16px">Volume and play/pause</div>
      ${rows2}
      <div class="sclose">tap outside to close</div></div></div>`;
    }
    _geyserSheetHtml() {
      const g = this._geyserState();
      const timer = this._entity(this._config.geyser_timer);
      const dur = String(timer?.attributes?.duration || "1:00:00").split(":");
      const mins = Number(dur[0]) * 60 + Number(dur[1]);
      const durText = mins >= 60 && mins % 60 === 0 ? `${mins / 60} hour${mins === 60 ? "" : "s"}` : `${mins} min`;
      const status = g.heating ? `Heating, ${(g.watts / 1e3).toFixed(1)} kW` : g.on ? "On, not heating" : "Off";
      return `<div class="sheet-bg" data-act="g_close"><div class="sheet" data-act="noop">
      <h2>Geyser</h2><div class="sstate">${esc(status)}${g.left ? " \xB7 " + esc(g.left) : ""}</div>
      <div class="srow">
        <button class="sbtn ${g.on ? "on" : ""}" data-act="g_on">On</button>
        <button class="sbtn ${!g.on ? "sel" : ""}" data-act="g_off">Off</button>
      </div>
      ${g.hasTimer ? `<div class="srow">${g.timerActive ? `<button class="sbtn" data-act="g_cancel">Cancel timer</button>` : `<button class="sbtn" data-act="g_timer">Heat for ${esc(durText)}</button>`}</div>` : ""}
      <div class="sclose">tap outside to close</div></div></div>`;
    }
    // A faint way back to the home page from the music and movies screens.
    _homeBtnHtml(scene) {
      const style = this._config.home_button;
      if (style === false || style === "off" || !["music", "browsing"].includes(scene)) return "";
      const house = '<svg viewBox="0 0 24 24"><path d="M12 3 2 12h3v8h5v-6h4v6h5v-8h3z"/></svg>';
      return style === "pill" ? `<button class="homebtn pill" data-act="nav_home" aria-label="Home">${house}Home</button>` : `<button class="homebtn" data-act="nav_home" aria-label="Home">${house}</button>`;
    }
    // A way out of the full-screen takeover on a phone, tablet or computer.
    // The kiosk app exposes window.KioskBridge, so the kiosk never shows this
    // (`exit_button: true` forces it on, `false` off).
    _exitBtnHtml() {
      const v = this._config.exit_button;
      if (v === false || v !== true && window.KioskBridge) return "";
      return '<button class="exitbtn" data-act="exit" aria-label="Leave the wall panel"><svg viewBox="0 0 24 24"><path d="M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/></svg><span class="xl">Exit</span></button>';
    }
    // Navigate the way Home Assistant's own links do, without a page reload.
    _exit() {
      const path = this._config.exit_path || "/";
      window.history.pushState(null, "", path);
      window.dispatchEvent(new CustomEvent("location-changed"));
    }
    _dotsHtml(scene) {
      if (this._config.navigation === false || !["day", "morning", "away", "music", "browsing"].includes(scene)) return "";
      const i = this._pageOf(scene);
      return `<div class="dots">${[0, 1, 2].map((n) => `<i class="${n === i ? "on" : ""}"></i>`).join("")}</div>`;
    }
    // The always-there music tile on the home screen: artwork, title, play/pause
    // and next. Tapping the rest of the tile opens the music screen.
    _miniPlayer() {
      const c = this._config;
      if (!(c.music || []).length || c.mini_player === false) return "";
      const src = this._musicSource();
      if (!src) return "";
      const a = src.attributes || {};
      const live = src.state === "playing" || src.state === "paused";
      const art = live ? this._artUrl(src) : "";
      const ctl = mediaControls(src);
      const id = esc(src.entity_id);
      const icon = src.state === "playing" ? '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
      const next = '<svg viewBox="0 0 24 24"><path d="M6 5l9 7-9 7zM17 5h2v14h-2z"/></svg>';
      const btns = `${ctl.playPause ? `<button class="ctl" data-act="playpause" data-ent="${id}">${icon}</button>` : ""}${live && ctl.next ? `<button class="ctl" data-act="next" data-ent="${id}">${next}</button>` : ""}`;
      if (art) this._fetchArt(art);
      const known = art ? this._artBlobs[art] : void 0;
      const bg = art ? `style="background-image:url(${esc(JSON.stringify(known || art))})"` : "";
      const style = c.mini_style || "tile";
      const title = live ? a.media_title || "Playing" : "Nothing playing";
      const artist = live ? a.media_artist || "" : "";
      if (style === "bar") {
        return { after: `<div class="minibar${live ? "" : " idle"}" data-act="open_music"><div class="mart" ${bg}></div>
        <div class="mtxt">${esc(title)}${artist ? `<span>${esc(artist)}</span>` : ""}</div>${btns}</div>` };
      }
      if (style === "orb") {
        const dur = Number(a.media_duration), pos = Number(a.media_position);
        const frac = live && dur > 0 && Number.isFinite(pos) ? Math.max(0, Math.min(1, pos / dur)) : 0;
        const C = 2 * Math.PI * 62;
        return { floating: `<div class="orb${live ? "" : " idle"}" data-act="open_music"><div class="mart" ${bg}></div>
        <svg class="ring" viewBox="0 0 132 132"><circle cx="66" cy="66" r="62" fill="none" stroke="rgba(255,255,255,0.18)" stroke-width="4"/>
        <circle cx="66" cy="66" r="62" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-dasharray="${(C * frac).toFixed(1)} ${C.toFixed(1)}"/></svg></div>` };
      }
      return { tile: `<div class="tile mini${live ? "" : " idle"}" data-act="open_music"><div class="mart" ${bg}></div>
      <div class="mtxt"><div class="label">${src.state === "playing" ? "Playing" : src.state === "paused" ? "Paused" : "Music"}</div>
      <div class="mtitle">${esc(live ? a.media_title || "Playing" : "Nothing playing")}</div>
      <div class="mart-sub">${esc(live ? a.media_artist || "" : "")}</div>
      <div class="mbtns">${btns}</div></div></div>` };
    }
    _nowPlaying(source, now, kind, jf = null) {
      const a = source?.attributes || {};
      const isMusic = kind === "music";
      const art = isMusic && source && source.state !== "playing" && source.state !== "paused" ? "" : this._artUrl(source);
      const facts = jf ? jellyfinFacts(jf) : null;
      const idleMusic = isMusic && source && source.state !== "playing" && source.state !== "paused";
      const title = jf ? jf.title : idleMusic ? "Nothing playing" : a.media_title || (isMusic ? "Playing" : a.app_name || "Apple TV");
      const sub = idleMusic ? "" : facts ? facts.line : isMusic ? a.media_artist || "" : a.media_series_title || a.media_artist || a.app_name || "";
      const album = isMusic && !idleMusic && !sameText(a.media_album_name, a.media_artist) && !sameText(a.media_album_name, a.media_title) ? a.media_album_name || "" : "";
      const names = isMusic && source?.state === "playing" ? this._musicPlayerNames() : [];
      const where = isMusic ? names.length > 1 ? names.join(" + ") : source?.attributes?.friendly_name || "" : a.app_name || "";
      const dur = Number(a.media_duration);
      let pos = Number(a.media_position);
      if (Number.isFinite(pos) && source?.state === "playing" && a.media_position_updated_at) {
        pos += (now.getTime() - new Date(a.media_position_updated_at).getTime()) / 1e3;
      }
      const showBar = !idleMusic && Number.isFinite(dur) && dur > 0 && Number.isFinite(pos);
      const pct = showBar ? Math.max(0, Math.min(100, pos / dur * 100)) : 0;
      const kicker = isMusic ? source?.state === "paused" ? "Paused" : source?.state === "playing" ? "Now playing" : "Music" : source?.state === "paused" ? "Paused" : a.app_name || "Apple TV";
      const shape = !art ? "none" : this._shapes[art] || (isMusic ? "square" : "poster");
      return `
      <div class="media ${shape}${jf ? " desc" : ""}">
        <div class="art"></div>
        <div class="meta">
          <div class="kicker">${esc(kicker)}</div>
          <div class="title">${esc(title)}</div>
          ${sub ? `<div class="artist">${esc(sub)}</div>` : ""}
          ${album ? `<div class="album">${esc(album)}</div>` : ""}
          ${facts && facts.chips.length ? `<div class="chips">${facts.chips.map((c) => `<span class="chip">${esc(c)}</span>`).join("")}</div>` : ""}
          ${jf && jf.overview ? `<div class="overview">${esc(jf.overview)}</div>` : ""}
          ${showBar ? `<div class="progress"><div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div><div class="times"><span>${fmtDuration(pos)}</span><span>${fmtDuration(dur)}</span></div></div>` : ""}
          ${this._controlsHtml(source, isMusic)}
          ${where ? `<div class="badge"${isMusic && (this._speakers().length || this._outputs().length) ? ' data-act="speakers"' : ""}>${esc(where)}</div>` : ""}
        </div>
      </div>
      <div class="corner clock small">${fmtTime(now)}</div>`;
    }
    // One carousel item: the same poster-and-details layout as the paused info
    // screen, labelled "Continue watching" or "Recently added", with a progress
    // bar for items that are partly watched.
    _carouselHtml(item, now) {
      const facts = jellyfinFacts(item);
      const pct = Number(item.progress_pct);
      const bar = Number.isFinite(pct) && pct > 0 ? `<div class="progress"><div class="bar"><i style="width:${Math.min(100, pct)}%"></i></div><div class="times"><span>${Math.round(pct)}% watched</span></div></div>` : "";
      return `
      <div class="media poster desc">
        <div class="art"></div>
        <div class="meta">
          <div class="kicker">${esc(item.label)}</div>
          <div class="title">${esc(item.title)}</div>
          ${facts.line ? `<div class="artist">${esc(facts.line)}</div>` : ""}
          ${facts.chips.length ? `<div class="chips">${facts.chips.map((c) => `<span class="chip">${esc(c)}</span>`).join("")}</div>` : ""}
          ${item.overview ? `<div class="overview">${esc(item.overview)}</div>` : ""}
          ${bar}
        </div>
      </div>
      <div class="corner clock small">${fmtTime(now)}</div>`;
    }
    // ---- Touch controls ------------------------------------------------------
    // Big circular buttons on the music scene (previous / play-pause / next and
    // volume) and a single Resume button on the paused info screen. Only what the
    // player supports is shown (see mediaControls); taps are handled by one
    // delegated listener on the stage, so the 15 s re-render cannot drop them.
    _controlsHtml(source, isMusic) {
      if (this._config.touch_controls === false || !source) return "";
      const c = mediaControls(source);
      const id = esc(source.entity_id || "");
      const btn = (act, icon, cls = "", label = "") => `<button class="ctl ${cls}" data-act="${act}" data-ent="${id}" aria-label="${act}">${icon}${label}</button>`;
      const ICON = {
        play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>',
        pause: '<svg viewBox="0 0 24 24"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
        next: '<svg viewBox="0 0 24 24"><path d="M6 5l9 7-9 7zM17 5h2v14h-2z"/></svg>',
        prev: '<svg viewBox="0 0 24 24"><path d="M18 5l-9 7 9 7zM5 5h2v14H5z"/></svg>',
        minus: '<svg viewBox="0 0 24 24"><path d="M5 11h14v2H5z"/></svg>',
        plus: '<svg viewBox="0 0 24 24"><path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/></svg>'
      };
      if (isMusic) {
        if (!c.any) return "";
        const playing = source.state === "playing";
        const vol = Number(source.attributes?.volume_level);
        return `<div class="controls">
        ${c.previous ? btn("previous", ICON.prev) : ""}
        ${c.playPause ? btn("playpause", playing ? ICON.pause : ICON.play, "big") : ""}
        ${c.next ? btn("next", ICON.next) : ""}
        ${c.volume ? `<div class="vol">${btn("volume_down", ICON.minus, "small")}<span>${Number.isFinite(vol) ? Math.round(vol * 100) + "%" : ""}</span>${btn("volume_up", ICON.plus, "small")}</div>` : ""}
      </div>`;
      }
      if (source.state === "paused" && c.playPause) {
        return `<div class="controls">${btn("playpause", ICON.play, "wide", "Resume")}</div>`;
      }
      return "";
    }
    _onTap(e) {
      const el = e.target.closest && e.target.closest("[data-act]");
      if (!el || !this._hass) return;
      const now = Date.now();
      if (now - (this._lastTap || 0) < 350) return;
      this._lastTap = now;
      this._touchNav();
      const act = el.dataset.act;
      if (act === "noop") return;
      if (act === "exit") return this._exit();
      if (act === "speakers") return this._openSheet("speakers");
      if (act.indexOf("sp_") === 0) {
        this._press(el);
        return this._speakerAction(act, this._hass.states[el.dataset.ent]);
      }
      if (act === "geyser") return this._openSheet("geyser");
      if (act === "weather") return this._openSheet("weather");
      if (act === "calendar") return this._openSheet("calendar");
      if (act === "power") return this._openSheet("power");
      if (act === "list") return this._openSheet(`list:${el.dataset.list}`);
      if (act === "td_done" || act === "td_undo") return this._todoTick(el.dataset.uid, act === "td_undo");
      if (act.indexOf("pd_") === 0) {
        this._sheet = act === "pd_back" ? "power" : "power:" + act.slice(3);
        this._armSheet(6e4);
        return this._syncSheet();
      }
      if (act.indexOf("pr_") === 0) {
        this._range = Number(act.slice(3));
        this._armSheet(6e4);
        return this._syncSheet();
      }
      if (act.indexOf("ed_") === 0) return this._todoEditAct(act, el);
      if (act === "g_close") return this._closeSheet();
      if (act.startsWith("g_")) return this._geyserAction(act);
      if (act === "nav_home") {
        const base = this._shownScene();
        this._manual = base === "day" || base === "morning" || base === "away" ? null : { scene: "day", base, until: Date.now() + Number(this._config.nav_return_minutes) * 6e4 };
        this._renderedKey = null;
        return this._tick();
      }
      if (act === "open_music") {
        this._manual = {
          scene: "music",
          base: this._shownScene(),
          until: Date.now() + Number(this._config.nav_return_minutes) * 6e4
        };
        this._renderedKey = null;
        return this._tick();
      }
      const entity = this._hass.states[el.dataset.ent];
      const call = this._playCall(act, entity) || controlCall(act, entity);
      if (!call) return;
      this._press(el);
      this._call(call);
    }
    // Play on a Music Assistant player that isn't playing: run the resume script,
    // which also puts the speakers back as they were last time (`resume_script`).
    _playCall(act, entity) {
      const script = this._config.resume_script;
      if (!script || act !== "playpause" || !entity || entity.state === "playing") return null;
      if (!this._outputs().some((o) => o.entity === entity.entity_id)) return null;
      return ["script", "turn_on", { entity_id: script }];
    }
    // Brief press feedback. The button may be rebuilt before the timer fires; removing the class from a detached node is harmless.
    _press(el) {
      el.classList.add("pressed");
      setTimeout(() => el.classList.remove("pressed"), 180);
    }
    // A refused or failed service call is not worth an unhandled rejection: the next state update shows what really happened.
    _call(call) {
      try {
        Promise.resolve(this._hass.callService(call[0], call[1], call[2])).catch(() => {
        });
      } catch (e) {
      }
    }
    _speakerAction(act, entity) {
      if (entity && (act === "sp_pp" || act.indexOf("sp_vol") === 0) && (this._config.music || []).includes(entity.entity_id)) entity = this._viaMa(entity);
      if (act === "sp_xfer") {
        const t = this._transfer();
        this._armSheet(6e4);
        if (!t) return;
        this._xfer = `Moving ${t[1]} over\u2026`;
        this._runTransfer(t);
        clearTimeout(this._xferTimer);
        this._xferTimer = setTimeout(() => {
          this._xfer = null;
          this._syncSheet();
        }, 3e4);
        setTimeout(() => this._syncSheet(), 300);
        return;
      }
      if (act === "sp_out") {
        const call2 = outputCall(this._outputs(), this._hass.states, entity?.entity_id);
        this._armSheet(6e4);
        if (call2) {
          this._call(call2);
          this._rememberLeave(call2, entity?.entity_id);
          setTimeout(() => this._syncSheet(), 900);
        }
        return;
      }
      const call = act === "sp_pp" ? this._playCall("playpause", entity) || controlCall("playpause", entity) : volumeCall(entity, act === "sp_vol_up" ? 0.05 : -0.05);
      this._armSheet(6e4);
      if (!call) return;
      this._call(call);
      setTimeout(() => this._syncSheet(), 600);
    }
    _openSheet(name = "geyser") {
      this._sheet = name;
      clearTimeout(this._sheetTimer);
      this._sheetTimer = setTimeout(() => this._closeSheet(), name === "geyser" ? 3e4 : 6e4);
      this._syncSheet();
    }
    _armSheet(ms) {
      clearTimeout(this._sheetTimer);
      this._sheetTimer = setTimeout(() => this._closeSheet(), ms);
    }
    _closeSheet() {
      this._sheet = null;
      this._edit = null;
      clearTimeout(this._sheetTimer);
      this._syncSheet();
    }
    // Add, update or remove the geyser sheet in place, so opening it or pressing
    // a button never rebuilds (and flashes) the whole screen.
    _syncSheet() {
      if (!this._stage) return;
      const cur = this._stage.querySelector(".sheet-bg");
      if (!this._sheet) {
        if (cur) cur.remove();
        this._sheetHtmlLast = null;
        this._sheetShown = null;
        return;
      }
      const html = this._sheetHtml();
      if (cur && this._sheetHtmlLast === html) return;
      this._sheetHtmlLast = html;
      const holder = document.createElement("div");
      holder.innerHTML = html;
      const fresh = holder.firstElementChild;
      if (cur || this._sheetShown === this._sheet) fresh.style.animation = "none";
      this._sheetShown = this._sheet;
      if (cur) cur.replaceWith(fresh);
      else this._stage.appendChild(fresh);
    }
    // Uses the geyser's existing HA pieces: script.toggle_geyser (which also
    // verifies the state) and the existing timer, whose own automations switch
    // the geyser on when it starts and off when it finishes.
    _geyserAction(act) {
      const c = this._config;
      const svc = (d, s, data) => this._call([d, s, data]);
      const script = (state) => svc("script", "toggle_geyser", { target_state: state });
      clearTimeout(this._sheetTimer);
      this._sheetTimer = setTimeout(() => this._closeSheet(), 3e4);
      const timerOn = this._entity(c.geyser_timer)?.state === "active";
      if (act === "g_on") script("on");
      else if (act === "g_off") {
        if (timerOn) svc("timer", "cancel", { entity_id: c.geyser_timer });
        script("off");
      } else if (act === "g_timer") svc("timer", "start", { entity_id: c.geyser_timer });
      else if (act === "g_cancel") {
        svc("timer", "cancel", { entity_id: c.geyser_timer });
        script("off");
      }
      setTimeout(() => this._syncSheet(), 1500);
    }
  };
  customElements.define("wall-panel-card", WallPanelCard);
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "wall-panel-card",
    name: "Wall Panel",
    description: "Full-screen, scene-driven wall display: cinema, music, browsing, sleep, away, morning, day."
  });
})();
