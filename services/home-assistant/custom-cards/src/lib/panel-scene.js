// Pure scene logic for wall-panel-card — no DOM, no HA objects beyond plain
// state objects ({ state, attributes }), so it can be unit-tested with
// `node --test` (see panel-scene.test.js).
//
// A "scene" is what the wall panel should show right now, derived from what
// is happening in the house. Priority, highest first:
//
//   cinema   a video is playing on the TV            -> black, backlight min
//   music    a music player is playing                -> album art
//   browsing the TV is paused, or on and idle         -> artwork / poster
//   sleep    inside the sleep window, nothing playing -> black
//   away     nobody home                              -> dim clock
//   morning  inside the morning window                -> greeting + summary
//   day      anything else                            -> clock + summary
//
// Sleep is checked *after* media on purpose: starting a film at 01:00 must
// still go to Cinema, not stay asleep.

export const SCENES = ["cinema", "music", "browsing", "sleep", "away", "outage", "morning", "day"];

const VIDEO_TYPES = new Set(["video", "movie", "tvshow", "episode", "tv_show"]);
const MUSIC_TYPES = new Set(["music", "track", "album", "playlist", "podcast"]);

// "HH:MM" -> minutes since midnight, or null when malformed.
export function parseClock(text) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(text ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

// True when `now` falls in [start, end), handling windows that wrap past
// midnight (22:30 -> 06:00). start === end means "never".
export function inWindow(now, start, end) {
  const s = parseClock(start);
  const e = parseClock(end);
  if (s === null || e === null || s === e) return false;
  const t = now.getHours() * 60 + now.getMinutes();
  return s < e ? t >= s && t < e : t >= s || t < e;
}

export function mediaKind(entity) {
  if (!entity || entity.state !== "playing") return null;
  const type = String(entity.attributes?.media_content_type ?? "").toLowerCase();
  if (MUSIC_TYPES.has(type)) return "music";
  if (VIDEO_TYPES.has(type)) return "video";
  // Unknown type: treat as video only when it clearly isn't a music app.
  const app = String(entity.attributes?.app_name ?? "").toLowerCase();
  if (/music|spotify|podcast|tidal|deezer/.test(app)) return "music";
  return "video";
}

const ACTIVE_TV_STATES = new Set(["playing", "paused", "idle", "buffering"]);
const POWER_OFF_STATES = new Set(["off", "standby", "unavailable", "unknown"]);

// The Apple TV's media entity never reports that the TV was switched off: in
// practice it only flips between idle, paused and playing, and its remote
// entity stays "on". So a paused or idle TV that has not changed for a while
// is treated as off, otherwise the info screen would stay up forever. A real
// power signal (`tvPower`, e.g. the TV's own integration or a smart plug)
// wins immediately when there is one.
export function tvIsOff(tv, tvPower, now, timeoutMs) {
  if (tvPower && POWER_OFF_STATES.has(tvPower.state)) return true;
  if (!tv || !(timeoutMs > 0)) return false;
  if (tv.state !== "paused" && tv.state !== "idle") return false;
  const since = Date.parse(tv.last_changed);
  return Number.isFinite(since) && now.getTime() - since > timeoutMs;
}

export const DEFAULT_BROWSING_TIMEOUT_MS = 15 * 60 * 1000;

// How long the music screen stays after music is paused, so a short pause does
// not throw the panel back to the home screen.
export const DEFAULT_MUSIC_LINGER_MS = 30 * 1000;

// A music player that was paused moments ago (null if none).
export function recentlyPausedMusic(players, now, lingerMs) {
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

// `input`:
//   now          Date
//   tv           media_player state object (or undefined)
//   music        array of media_player state objects
//   people       array of person state objects
//   sleep        { start, end }   e.g. { start: "22:30", end: "06:00" }
//   morning      { start, end }   e.g. { start: "06:00", end: "10:00" }
export function computeScene(input) {
  const {
    now, tv, music = [], people = [], sleep, morning, tvPower,
    browsingTimeoutMs = DEFAULT_BROWSING_TIMEOUT_MS,
    musicLingerMs = DEFAULT_MUSIC_LINGER_MS,
    grid,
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

  // Mains is down (the inverter's grid sensor reads off): show the power-cut screen.
  if (grid && grid.state === "off") {
    return { scene: "outage", source: null };
  }

  if (morning && inWindow(now, morning.start, morning.end)) {
    return { scene: "morning", source: null };
  }

  return { scene: "day", source: null };
}

// Per-scene hold times (ms): a *candidate* scene must stay the candidate for
// this long before it is adopted. Stops a one-second pause or an app
// switching from flashing the panel. Leaving a scene is governed by the
// scene being entered, so "cinema" ends only after `browsing`'s hold.
export const DEFAULT_HOLD_MS = {
  cinema: 5000,
  music: 3000,
  browsing: 8000,
  sleep: 0,
  away: 30000,
  outage: 5000,
  morning: 0,
  day: 3000,
};

// Immutable stepper. `state` starts as { scene: null }. `candidateSince` is
// when the current candidate first appeared, not when the scene began.
export function stepScene(state, candidate, nowMs, hold = DEFAULT_HOLD_MS) {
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

// ---- Jellyfin now-playing (sensor.jellyfin_now_playing, see
// ../../packages/jellyfin_now_playing.yaml) ---------------------------------

// The sensor's `data` attribute is a JSON string or, after HA's native
// rendering, already an object. Returns null unless something is playing.
export function parseJellyfin(entity) {
  if (!entity || (entity.state !== "playing" && entity.state !== "paused")) return null;
  let d = entity.attributes?.data;
  if (typeof d === "string") {
    try { d = JSON.parse(d); } catch (e) { return null; }
  }
  if (!d || typeof d !== "object" || !d.title) return null;
  return d;
}

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Only borrow Jellyfin's description when it is clearly the same thing the TV
// is showing: the Apple TV's title must equal Jellyfin's series or episode
// title (punctuation and case ignored), so a stale or different session can
// never put the wrong film's description under the right poster.
export function matchesJellyfin(tv, jf) {
  if (!tv || !jf) return false;
  if (tv.state !== "playing" && tv.state !== "paused") return false;
  const t = norm(tv.attributes?.media_title);
  if (!t) return false;
  return t === norm(jf.title) || t === norm(jf.episode_title);
}

// True when two labels are the same apart from case and punctuation, e.g. an
// album that is just the artist's name ("Francois van Coke" / "Francois Van
// Coke"), so the card can skip the repeated line.
export function sameText(a, b) {
  const x = norm(a);
  return x !== "" && x === norm(b);
}

// The episode line and the info chips under the title.
export function jellyfinFacts(jf) {
  const parts = [];
  if (jf.season != null) parts.push(`S${jf.season}`);
  if (jf.episode != null) parts.push(`E${jf.episode}`);
  if (jf.episode_title) parts.push(jf.episode_title);
  const chips = [];
  if (jf.year) chips.push(String(jf.year));
  if (jf.rating != null) chips.push(`★ ${jf.rating}`);
  if (jf.runtime_min) chips.push(`${jf.runtime_min} min`);
  if (jf.official_rating) chips.push(jf.official_rating);
  if (Array.isArray(jf.genres) && jf.genres.length) chips.push(jf.genres.slice(0, 2).join(" · "));
  return { line: parts.join(" · "), chips };
}

// ---- Touch controls (music and the paused info screen) -----------------------

// media_player supported_features bits (Home Assistant).
const FEATURE = { PAUSE: 1, VOLUME_SET: 4, PREVIOUS: 16, NEXT: 32, VOLUME_STEP: 1024, PLAY: 16384 };

// Which on-screen buttons a player can honour, from its supported_features, so
// the panel never shows a button that would do nothing.
export function mediaControls(entity) {
  const f = Number(entity?.attributes?.supported_features) || 0;
  const has = (bit) => (f & bit) !== 0;
  const playPause = has(FEATURE.PAUSE) || has(FEATURE.PLAY);
  return {
    playPause,
    previous: has(FEATURE.PREVIOUS),
    next: has(FEATURE.NEXT),
    volume: has(FEATURE.VOLUME_STEP) || has(FEATURE.VOLUME_SET),
    any: playPause || has(FEATURE.PREVIOUS) || has(FEATURE.NEXT) || has(FEATURE.VOLUME_STEP) || has(FEATURE.VOLUME_SET),
  };
}

// The Home Assistant service a button should call: [domain, service, data] or
// null when the player cannot do it. Play/pause is explicit (pause while
// playing, play otherwise) rather than a toggle, so a late state update cannot
// make a tap do the opposite of what the screen shows.
export function controlCall(action, entity) {
  const id = entity?.entity_id;
  if (!id) return null;
  const c = mediaControls(entity);
  switch (action) {
    case "playpause":
      if (!c.playPause) return null;
      return ["media_player", entity.state === "playing" ? "media_pause" : "media_play", { entity_id: id }];
    case "previous": return c.previous ? ["media_player", "media_previous_track", { entity_id: id }] : null;
    case "next": return c.next ? ["media_player", "media_next_track", { entity_id: id }] : null;
    case "volume_up": return c.volume ? ["media_player", "volume_up", { entity_id: id }] : null;
    case "volume_down": return c.volume ? ["media_player", "volume_down", { entity_id: id }] : null;
    default: return null;
  }
}

// One volume step for a single player: an exact level when it can be set
// (clamped to 0..1, so repeated taps never overshoot), else its own up/down
// step. delta is a fraction, e.g. 0.05 or -0.05.
export function volumeCall(entity, delta) {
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

// ---- Last film and the idle carousel -----------------------------------------

function asObject(v) {
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { return null; } }
  return v && typeof v === "object" ? v : null;
}

// Where the Jellyfin details for a *paused* TV come from: the item playing now
// if it matches the TV's title ("now"), otherwise the last item the sensor
// remembered ("last": when Moonfin leaves playback Jellyfin drops the item but
// the Apple TV still says "paused <title>"). Null when neither matches, so a
// stale item can never appear under a different title.
export function jellyfinSource(sensor, tv) {
  if (!sensor || !tv || tv.state !== "paused") return null;
  const now = parseJellyfin(sensor);
  if (now && matchesJellyfin(tv, now)) return { data: now, from: "now" };
  const last = asObject(sensor.attributes?.last);
  if (last && last.title && matchesJellyfin(tv, last)) return { data: last, from: "last" };
  return null;
}

export function jellyfinForTv(sensor, tv) {
  const hit = jellyfinSource(sensor, tv);
  return hit ? hit.data : null;
}

export const DEFAULT_LAST_FILM_MS = 2 * 60 * 1000;

// Whether the info screen should give way to the idle carousel. With Moonfin
// the Apple TV rarely reports "idle": leaving playback leaves it "paused" on
// the film, so a plain idle check would almost never show the carousel. So the
// carousel also takes over once Jellyfin has had no playing item for
// `lastFilmMs` (the sensor has been idle that long): until then the screen
// shows the film you were just watching, after that the carousel. A pause
// *inside* a film keeps the item in Jellyfin, so it keeps its details.
export function carouselWanted(sensor, tv, nowMs, lastFilmMs = DEFAULT_LAST_FILM_MS) {
  if (!tv) return false;
  if (tv.state === "idle") return true;
  if (tv.state !== "paused") return false;
  const hit = jellyfinSource(sensor, tv);
  if (!hit || hit.from !== "last") return false;
  const since = Date.parse(sensor.last_changed);
  return Number.isFinite(since) && nowMs - since >= lastFilmMs;
}

function asList(v) {
  if (typeof v === "string") { try { v = JSON.parse(v); } catch (e) { return []; } }
  return Array.isArray(v) ? v.filter((i) => i && i.title && i.poster) : [];
}

// "Continue watching" first, then "Recently added", the same title only once
// (a show you are halfway through is not also listed as new), capped so the
// rotation stays short. Each item gets the label it is shown under.
export function carouselItems(library, max = 14) {
  const seen = new Set();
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

// Which item to show now: steps through the list on a fixed clock, so it
// advances on its own with no state to keep.
export function carouselPick(items, nowMs, stepMs = 15000) {
  if (!items.length) return null;
  return items[Math.floor(nowMs / stepMs) % items.length];
}

// Rough time the battery can carry the load: usable energy (the pack size, or
// failing that amp-hours x volts, times the charge above the reserve) over the load. Null when something is unknown or
// the load is negligible. `ah` and `volts` come from the inverter; the real
// usable capacity depends on the battery bank, so treat the result as approximate.
export function outageRuntimeMin({ soc, ah, volts, loadW, reservePct = 10, capacityWh }) {
  const cap = Number.isFinite(Number(capacityWh)) && Number(capacityWh) > 0 ? Number(capacityWh) : Number(ah) * Number(volts);
  const n = [soc, cap, loadW].map(Number);
  if (n.some((v) => !Number.isFinite(v)) || n[2] < 20) return null;
  const usableWh = n[1] * Math.max(0, n[0] - reservePct) / 100;
  return Math.round((usableWh / n[2]) * 60);
}

export function fmtMinutes(min) {
  if (!Number.isFinite(min) || min < 0) return "";
  const h = Math.floor(min / 60), m = min % 60;
  return h > 0 ? `${h} h ${String(m).padStart(2, "0")} min` : `${m} min`;
}
