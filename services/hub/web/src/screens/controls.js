// What the app can change: the switches and buttons, and what they send.
// A change shows at once and is put back if the house says no.
import { use, post, patch, refresh, peek } from "../core/api.js";
import { countdown, num } from "../core/format.js";
import { esc } from "../core/dom.js";
import { link } from "../core/router.js";
import { splitRow, toggle, btn, card, rows } from "../ui/parts.js";
import { toast, confirmBox } from "../ui/dialog.js";

export const CONTROLS = "/api/controls";
export const controls = () => use(CONTROLS, 14000);
export const busy = new Set();
const pending = new Set(); // what is in flight, by control
const later = new Map(); // the newest value waiting for its turn, by control
let minutes = 45;

async function run(key, change, path, body, done, refused) {
  if (pending.has(key)) return;
  pending.add(key);
  const undo = change ? patch(CONTROLS, change) : () => {};
  refresh((k) => k === "none");
  try {
    await post(path, body);
    if (done) toast(done);
  } catch (e) {
    undo();
    refused?.();
    if (e.status !== 401) toast(e.message, true);
  } finally {
    pending.delete(key);
    refresh((k) => k === "none");
    const next = later.get(key);
    if (next) { later.delete(key); next(); }
    setTimeout(() => refresh((k) => k === CONTROLS || k.startsWith("/api/items/") || k === "/api/geyser" || k === "/api/today"), 900);
  }
}

const powered = () => use("/api/today").data?.geyser?.hasPower !== false;
export function geyserRow(c, { to = link("control", "geyser"), next } = {}) {
  const g = c?.geyser;
  if (!g) return splitRow({ key: "geyser", to, icon: "flame", title: "Geyser", sub: "Loading…" }, "");
  const noPower = !powered();
  const sub = !g.available ? "Not available right now" : noPower ? "No power: own grid feed" : g.on ? (g.powerW > 100 ? `Heating, ${num(g.powerW / 1000, 1)} kW` : "On, not heating") : `Off${next ? ` · next ${next}` : ""}`;
  return splitRow({ key: "geyser", to, icon: "flame", title: "Geyser", sub }, toggle(g.on, "Geyser", "geyser", { disabled: !g.available || (noPower && !g.on) || pending.has("geyser") }));
}

// Timer buttons and the countdown. Heating is not offered without power.
export function timerPanel(c, boost) {
  const g = c.geyser; const t = g.timer || { state: "idle" };
  if (t.state === "active" || t.state === "paused") {
    return `<div class="timer"><div><small>${t.state === "paused" ? "Timer paused" : "Switches off in"}</small><b class="countdown" data-until="${t.finishesAt || ""}" data-paused="${t.state === "paused"}">${t.finishesAt ? countdown(t.finishesAt - Date.now()) : "–"}</b></div>${btn("timer-cancel", "Cancel timer", { cls: "danger", disabled: pending.has("timer") })}</div>`;
  }
  if (!powered()) return '<p class="note">No heating during a power cut: the geyser has no power.</p>';
  const off = !g.available || pending.has("timer");
  return `<p class="note">Heat for a set time, then switch off${boost ? `. One hour is about R${num(boost.cost, 0)} (estimate)` : ""}.</p><div class="tools">${[[30, "30 min"], [60, "1 hour"], [120, "2 hours"]].map(([m, l]) => btn("timer-start", l, { data: { min: m }, disabled: off })).join("")}</div>
  <div class="tools"><div class="stepper" role="group" aria-label="Custom minutes">${btn("minus", "", { ic: "minus", aria: "Fewer minutes", disabled: minutes <= 5 })}<output aria-live="polite">${minutes} min</output>${btn("plus", "", { ic: "plus", aria: "More minutes", disabled: minutes >= 240 })}</div>${btn("timer-start", `Start ${minutes} min`, { cls: "primary", data: { min: minutes }, disabled: off })}</div>`;
}

export function playerRow(p, { transport = false } = {}) {
  const id = p.id.split(".")[1];
  const off = p.state === "off" || p.state === "unavailable"; const playing = p.state === "playing";
  const sub = off ? "Off" : p.title ? `${playing ? "" : "Paused · "}${p.title}${p.artist ? ` · ${p.artist}` : ""}` : playing ? "Playing" : "Nothing playing";
  const b = (act, ic, label) => btn("music", "", { cls: "round", ic, aria: `${label} on ${p.name}`, data: { player: p.id, do: act }, disabled: off || pending.has(`music:${p.id}`) });
  const main = b(playing ? "pause" : "play", playing ? "pause" : "play", playing ? "Pause" : "Play");
  if (!transport) return splitRow({ key: p.id, to: link("control", "player", id), icon: "music", title: p.name, sub }, main);
  const vol = p.volume === null ? 0 : Math.round(p.volume * 100);
  return `<div class="transport">${b("previous", "prev", "Previous track")}${main}${b("next", "next", "Next track")}</div>
  <div class="volume"><label for="vol-${esc(id)}">Volume</label><input id="vol-${esc(id)}" type="range" min="0" max="100" step="1" value="${vol}" data-volume="${esc(p.id)}" aria-label="Volume for ${esc(p.name)}"${off || p.volume === null ? " disabled" : ""}><output>${vol}%</output></div>`;
}
export const musicCard = (c) => (c.music?.length ? card("Music", rows(c.music.map((p) => playerRow(p))), { to: link("control", "music"), more: "Open" }) : "");

export function geyserSet(on) {
  const c = peek(CONTROLS); if (!c) return;
  const go = () => run("geyser", (d) => { d.geyser.on = on; if (!on) d.geyser.timer = { state: "idle", finishesAt: null, durationSec: null }; }, "/api/controls/geyser", { on }, on ? "Geyser on" : "Geyser off");
  if (!on && c.geyser.timer?.state !== "idle") return confirmBox("Switch the geyser off?", "A timer is running. Switching off also cancels it.", "Switch off", go, true);
  return go();
}

export const actions = {
  geyser: (el) => geyserSet(el.getAttribute("aria-checked") !== "true"),
  "timer-start": (el) => {
    const m = Number(el.dataset.min);
    run("timer", (d) => { d.geyser.on = true; d.geyser.timer = { state: "active", finishesAt: Date.now() + m * 60000, durationSec: m * 60 }; }, "/api/controls/geyser-timer", { action: "start", minutes: m }, `Geyser timer started: ${m % 60 === 0 ? `${m / 60} h` : `${m} min`}`);
  },
  "timer-cancel": () => run("timer", (d) => { d.geyser.timer = { state: "idle", finishesAt: null, durationSec: null }; }, "/api/controls/geyser-timer", { action: "cancel" }, "Timer cancelled"),
  minus: () => { minutes = Math.max(5, minutes - 5); refresh((k) => k === "none"); },
  plus: () => { minutes = Math.min(240, minutes + 5); refresh((k) => k === "none"); },
  music: (el) => {
    const { player, do: action } = el.dataset;
    const change = action === "play" || action === "pause" ? (d) => { d.music.find((p) => p.id === player).state = action === "play" ? "playing" : "paused"; } : null;
    run(`music:${player}`, change, "/api/controls/music", { player, action });
  },
  script: (el) => {
    const { id, name } = el.dataset;
    confirmBox(`Run ${name}?`, "It does exactly what it does at home.", "Run", () => run(`script:${id}`, null, "/api/controls/script", { id }, `${name} ran`));
  },
  automation: (el) => {
    const { id, name } = el.dataset; const on = el.getAttribute("aria-checked") !== "true";
    const go = () => run(`automation:${id}`, (d) => { const a = d.automations.find((x) => x.id === id); if (a) a.on = on; }, "/api/controls/automation", { id, on }, `${name} turned ${on ? "on" : "off"}`);
    if (on) return go();
    return confirmBox(`Turn off ${name}?`, "It will stop running until you turn it on again.", "Turn off", go, true);
  },
};
// Its own queue: a slider moved while something is sending is sent next, not lost.
export function volume(player, v) {
  const key = `volume:${player}`;
  if (pending.has(key)) return later.set(key, () => volume(player, v));
  const was = peek(CONTROLS)?.music?.find((p) => p.id === player)?.volume;
  // Put the slider back by hand: a refusal that beats the next redraw leaves the
  // markup unchanged, so the redraw alone would keep the refused value.
  const refused = () => { if (was != null) for (const el of document.querySelectorAll("[data-volume]")) if (el.dataset.volume === player) { el.value = Math.round(was * 100); el.nextElementSibling.textContent = `${el.value}%`; } };
  return run(key, (d) => { d.music.find((p) => p.id === player).volume = v; }, "/api/controls/music", { player, action: "volume", volume: v }, undefined, refused);
}
