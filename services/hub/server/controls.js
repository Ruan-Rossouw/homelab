// What the app can change: the geyser (and its timer), the music players, a
// short list of scripts and the switches of non-locked automations. Every
// entity id is checked against the lists in policy.js, and each Home Assistant
// call is built here from validated values; no service name or entity id from
// the request is ever passed through as it came.
import { GEYSER, GEYSER_TIMER_MAX_MIN, MUSIC_PLAYERS, MUSIC_ACTIONS, SCRIPTS, isLockedAutomation, isInverterEntity, PRESENCE } from "./policy.js";
import { bad, obj, str, oneOf, boolean } from "./validate.js";

const num = (s) => { const n = s && s.state !== "" ? Number(s.state) : NaN; return s && Number.isFinite(n) ? n : null; };
const ok = (s) => !!s && s.state !== "unavailable" && s.state !== "unknown";
const ms = (v) => { const t = Date.parse(v); return Number.isFinite(t) ? t : null; };
const ID = /^[a-z_]+\.[a-z0-9_]+$/;

// "1:00:00" or "0:45:30" -> seconds
export function durationSec(v) {
  const m = /^(\d+):(\d{2}):(\d{2})(?:\.\d+)?$/.exec(String(v || ""));
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

const pad = (n) => String(n).padStart(2, "0");
export const durationString = (minutes) => `${Math.floor(minutes / 60)}:${pad(minutes % 60)}:00`;

export function listControls(states, now = Date.now()) {
  const sw = states[GEYSER.switch];
  const tm = states[GEYSER.timer];
  const tstate = tm && ["active", "paused"].includes(tm.state) ? tm.state : "idle";
  const a = (tm && tm.attributes) || {};
  let finishesAt = null;
  if (tstate === "active") finishesAt = ms(a.finishes_at);
  if (tstate === "paused" && durationSec(a.remaining) !== null) finishesAt = now + durationSec(a.remaining) * 1000;
  return {
    geyser: {
      available: ok(sw), on: !!sw && sw.state === "on", powerW: num(states[GEYSER.power]),
      timer: { state: tstate, finishesAt, durationSec: tstate === "idle" ? null : durationSec(a.duration) },
    },
    music: MUSIC_PLAYERS.filter((id) => states[id]).map((id) => {
      const s = states[id]; const at = s.attributes || {};
      const vol = Number(at.volume_level);
      return {
        id, name: String(at.friendly_name || id), state: s.state,
        title: at.media_title ? String(at.media_title) : null, artist: at.media_artist ? String(at.media_artist) : null,
        volume: at.volume_level !== undefined && at.volume_level !== null && Number.isFinite(vol) ? vol : null,
      };
    }),
    scripts: SCRIPTS.filter((id) => states[id]).map((id) => ({ id, name: String(states[id].attributes.friendly_name || id) })),
    automations: Object.keys(states).filter((id) => id.startsWith("automation.") && !isInverterEntity(id)).sort().map((id) => {
      const s = states[id]; const at = s.attributes || {};
      const name = String(at.friendly_name || id);
      const presence = PRESENCE.test(`${id} ${name}`);
      return { id, name, on: s.state === "on", lastTriggered: presence ? null : ms(at.last_triggered), presence, locked: isLockedAutomation(id, name) };
    }),
  };
}

// ---- POST bodies -> the Home Assistant calls to make ------------------------
// Each returns an array of { domain, service, data, target? } in order.

export function geyserCalls(body, states = {}) {
  const on = boolean(obj(body).on, "on");
  const calls = [];
  // Like the wall panel: turning it off also cancels a running timer first.
  if (!on && states[GEYSER.timer] && states[GEYSER.timer].state === "active") calls.push({ domain: "timer", service: "cancel", data: {}, target: { entity_id: GEYSER.timer } });
  calls.push({ domain: "script", service: "toggle_geyser", data: { target_state: on ? "on" : "off" } });
  return calls;
}

export function geyserTimerCalls(body, states = {}) {
  const b = obj(body);
  const action = oneOf(b.action, "action", ["start", "cancel"]);
  if (action === "cancel") {
    const calls = [{ domain: "timer", service: "cancel", data: {}, target: { entity_id: GEYSER.timer } }];
    if (states[GEYSER.timer] && states[GEYSER.timer].state !== "idle") calls.push({ domain: "script", service: "toggle_geyser", data: { target_state: "off" } });
    return calls;
  }
  const m = b.minutes;
  if (!Number.isInteger(m) || m < 1 || m > GEYSER_TIMER_MAX_MIN) throw bad(`minutes must be a whole number from 1 to ${GEYSER_TIMER_MAX_MIN}`);
  return [{ domain: "timer", service: "start", data: { duration: durationString(m) }, target: { entity_id: GEYSER.timer } }];
}

const PLAYER_SERVICE = { play: "media_play", pause: "media_pause", next: "media_next_track", previous: "media_previous_track", volume: "volume_set" };
export function musicCalls(body) {
  const b = obj(body);
  const player = oneOf(b.player, "player", MUSIC_PLAYERS);
  const action = oneOf(b.action, "action", MUSIC_ACTIONS);
  const data = {};
  if (action === "volume") {
    if (typeof b.volume !== "number" || !Number.isFinite(b.volume) || b.volume < 0 || b.volume > 1) throw bad("volume must be a number from 0 to 1");
    data.volume_level = Math.round(b.volume * 100) / 100;
  }
  return [{ domain: "media_player", service: PLAYER_SERVICE[action], data, target: { entity_id: player } }];
}

export function scriptCalls(body) {
  const id = oneOf(obj(body).id, "id", SCRIPTS);
  return [{ domain: "script", service: "turn_on", data: {}, target: { entity_id: id } }];
}

export function automationCalls(body, states = {}) {
  const b = obj(body);
  const id = str(b.id, "id", { max: 100 });
  const on = boolean(b.on, "on");
  if (!ID.test(id) || !id.startsWith("automation.") || isInverterEntity(id)) throw bad("automation not allowed", 403);
  const s = states[id];
  if (!s) throw bad("automation not found", 404);
  if (isLockedAutomation(id, s.attributes && s.attributes.friendly_name)) throw bad("this automation is locked in the app", 403);
  return [{ domain: "automation", service: on ? "turn_on" : "turn_off", data: {}, target: { entity_id: id } }];
}

const BUILDERS = { geyser: geyserCalls, "geyser-timer": geyserTimerCalls, music: musicCalls, script: scriptCalls, automation: automationCalls };
export const buildControlCalls = (kind, body, states) => {
  if (!Object.hasOwn(BUILDERS, kind)) throw bad("unknown control", 404);
  return BUILDERS[kind](body, states);
};

export class Controls {
  constructor({ ha }) { this.ha = ha; }
  get() { return listControls(this.ha.states, Date.now()); }
  async act(kind, body) {
    const calls = buildControlCalls(kind, body, this.ha.states);
    for (const c of calls) await this.ha.callAdmin(c.domain, c.service, c.data, c.target);
    return { ok: true };
  }
}
