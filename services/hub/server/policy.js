// What each audience may do. Kept in one small file so it is easy to review.
// "public" = the listener Pangolin reaches. "lan" = the home network.

// Services the wall tablet (LAN, no login) may call, as "domain.service".
// Everything the wall-panel card calls today, and nothing else.
// Automations about people coming and going: their run times and names are
// never shown as history (it would say who was home, and when).
export const PRESENCE = /arriv|leav|presence|person|anyone|everyone|nobody|zone|_home\b|away/i;

export const TABLET_SERVICES = new Set([
  "media_player.media_play", "media_player.media_pause", "media_player.media_play_pause",
  "media_player.media_stop", "media_player.media_next_track", "media_player.media_previous_track",
  "media_player.volume_set", "media_player.volume_up", "media_player.volume_down",
  "media_player.volume_mute", "media_player.turn_on", "media_player.turn_off",
  "media_player.select_source", "media_player.join", "media_player.unjoin",
  "media_player.play_media", "music_assistant.play_media",
  "remote.send_command", "script.turn_on", "script.music_play_where_it_was", "script.toggle_geyser",
  "switch.turn_on", "switch.turn_off", "timer.start", "timer.cancel", "timer.finish",
  "todo.update_item", "todo.add_item", "todo.remove_item", "todo.get_items",
  "input_text.set_value", "calendar.get_events", "weather.get_forecasts",
  "logbook.log",
]);

// The tablet has no login, so its service calls may name single entities only:
// never the inverter, "all", or a whole area, device, floor or label.
export function tabletTargetsAllowed(...parts) {
  return parts.every((p) => Object.entries(p || {}).every(([k, v]) => {
    if (["area_id", "device_id", "floor_id", "label_id"].includes(k)) return false;
    if (k !== "entity_id") return true;
    return [v].flat().every((id) => typeof id === "string" && id.split(",").every((one) => /^[a-z_]+\.[a-z0-9_]+$/.test(one.trim()) && !isInverterEntity(one)));
  }));
}

// Raw websocket message types the card sends through callWS.
export const TABLET_WS_TYPES = new Set([
  "call_service", "recorder/statistics_during_period", "fire_event", "todo/item/list",
]);

export const TABLET_EVENTS = new Set(["wall_panel_loaded"]);

// URL paths on Home Assistant the tablet may fetch through the hub (artwork).
export const TABLET_PROXY = /^\/(api\/(media_player_proxy|image_proxy)\/|local\/|api\/jellyfin\/|api\/image\/serve\/)/;

// Route table: which listeners reach which route, and whether the admin
// token is needed. Anything not listed is a 404 on both.
// Routes marked `pub` are the admin ones that the public listener may also
// answer, but only when the operator switches that on (HUB_PUBLIC_ADMIN=1).
// The wall tablet's routes (hass/*) are never reachable from the public side.
export const ROUTES = [
  { method: "GET",  path: /^\/api\/glance$/,                       on: ["public", "lan"], admin: false },
  { method: "GET",  path: /^\/api\/health$/,                       on: ["public", "lan"], admin: false },
  { method: "GET",  path: /^\/api\/hass\/stream$/,                 on: ["lan"],           admin: false },
  { method: "POST", path: /^\/api\/hass\/(service|ws)$/,           on: ["lan"],           admin: false },
  { method: "GET",  path: /^\/api\/hass\/proxy\//,                 on: ["lan"],           admin: false },
  // The tablet's page says it is alive; Home Assistant asks how long ago.
  { method: "POST", path: /^\/api\/hass\/beat$/,                   on: ["lan"],           admin: false },
  { method: "GET",  path: /^\/api\/panel$/,                        on: ["lan"],           admin: false },
  { method: "GET",  path: /^\/api\/house$/,                        on: ["lan"],           admin: true, pub: true },
  { method: "GET",  path: /^\/api\/machines$/,                     on: ["lan"],           admin: true, pub: true },
  { method: "POST", path: /^\/api\/containers\/[\w.-]+\/[\w.-]+\/(start|stop|restart)$/, on: ["lan"], admin: true, pub: true },
  // Weather is glance level: no token, both listeners.
  { method: "GET",  path: /^\/api\/weather$/,                      on: ["public", "lan"], admin: false },
  // Everything below needs the admin token and follows HUB_PUBLIC_ADMIN.
  { method: "GET",  path: /^\/api\/calendar$/,                     on: ["lan"],           admin: true, pub: true },
  { method: "GET",  path: /^\/api\/lists$/,                        on: ["lan"],           admin: true, pub: true },
  { method: "POST", path: /^\/api\/lists\/[\w.]+\/(add|update|remove)$/, on: ["lan"],    admin: true, pub: true },
  // The app's screens (read only): today, metrics, power, system, items.
  { method: "GET",  path: /^\/api\/(today|attention|highlights|activity|timeline|series|outages|battery|geyser|runtime|cost|system|items)$/, on: ["lan"], admin: true, pub: true },
  { method: "GET",  path: /^\/api\/(day|series|outages|items)\/[\w.:-]+$/, on: ["lan"], admin: true, pub: true },
  { method: "GET",  path: /^\/api\/items\/[\w.:-]+\/events$/,     on: ["lan"],           admin: true, pub: true },
  { method: "GET",  path: /^\/api\/controls$/,                     on: ["lan"],           admin: true, pub: true },
  { method: "POST", path: /^\/api\/controls\/(geyser|geyser-timer|music|script|automation)$/, on: ["lan"], admin: true, pub: true },
];

// The LAN routes with no login (the tablet's) only answer to names that mean
// this house: an IP address, a single-label or local name, or one listed in
// HUB_ALLOWED_HOSTS. A web page elsewhere that points its own domain at the
// hub's address (DNS rebinding) is refused.
export function hostAllowed(host, extra = []) {
  const h = String(host || "").toLowerCase().replace(/:\d+$/, "");
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(h) || /^\[[0-9a-f:.]+\]$/.test(h) || /^[a-z0-9-]+$/.test(h)
    || /\.(home|local|lan|home\.arpa|ts\.net)$/.test(h) || extra.includes(h);
}

export function matchRoute(method, pathname, listener, publicAdmin = false) {
  const r = ROUTES.find((x) => x.method === method && x.path.test(pathname));
  if (!r) return null;
  if (r.on.includes(listener)) return r;
  if (listener === "public" && publicAdmin && r.pub) return r;
  return null;
}

// Static files the public listener serves. The app is one shell (index.html +
// app.js), so the admin UI code ships on the public listener either way; only
// "/admin" (the same shell, opened on the admin tab) is gated by publicAdmin,
// and the admin DATA routes are gated separately by matchRoute plus the token.
// The tablet page and its bundle are never public.
export const PUBLIC_FILES = ["/", "/index.html", "/app.js", "/app.css", "/manifest.webmanifest", "/sw.js", "/icon.svg", "/splash-sizes.json"];
export const PUBLIC_ADMIN_FILES = ["/admin"];
const PUBLIC_DIRS = /^\/(icons|splash)\/[\w.-]+\.(png|svg)$/;

export function isPublicFile(pathname, publicAdmin = false) {
  if (PUBLIC_FILES.includes(pathname)) return true;
  if (publicAdmin && PUBLIC_ADMIN_FILES.includes(pathname)) return true;
  return PUBLIC_DIRS.test(pathname) && !pathname.includes("..");
}

// What /api/health says about this listener: does it serve the admin routes?
export function listenerServesAdmin(listener, publicAdmin = false) {
  return listener === "lan" || (listener === "public" && !!publicAdmin);
}

// Containers that must never be stopped from the app, because the app (or
// the way back to it) depends on them.
export const PROTECTED_CONTAINERS = new Set(["hub", "docker-proxy", "newt", "caddy", "tailscale", "adguard"]);

// ---- what the app may change (exact entity ids, never a whole domain) -------
// Used by server/controls.js and server/lists.js. Anything not named here is
// refused, and the inverter is deliberately nowhere in this file.

// The only to-do lists the app may read and edit.
export const LIST_ENTITIES = ["todo.reminders", "todo.todo", "todo.shopping_list"];

// The geyser: the switch is only read; it is turned on and off the way the
// wall panel does it, through the script that also verifies the result, and
// the timer's own automations switch it on and off.
export const GEYSER = { switch: "switch.geyser_switch_1", timer: "timer.geyser_timer", script: "script.toggle_geyser", power: "sensor.geyser_power" };
export const GEYSER_TIMER_MAX_MIN = 240;

// Speakers the wall panel's music card uses (HomePod, kitchen, Apple TV
// output). The TV and the wall panel's own media player are not here.
export const MUSIC_PLAYERS = ["media_player.kitchen_homepod", "media_player.kitchen_kitchen", "media_player.entertainment_room_living_room_4"];
export const MUSIC_ACTIONS = ["play", "pause", "next", "previous", "volume"];

// Scripts the wall panel already calls (its "play where it was" button).
// script.toggle_geyser is reached only through the geyser route.
export const SCRIPTS = ["script.music_play_where_it_was"];

// Automations: all can be listed, but anything that matches this is shown
// locked and refuses to switch (alerts, the wall panel, inverter/battery/grid
// logic, watchdogs). Matched on the entity id and the friendly name.
export const LOCKED_AUTOMATION = /inverter|luxpower|battery|grid|backup|alert|watchdog|heartbeat|monitor|security|firewall|panel_power|wall_panel|geyser_.*(verify|off)/;
export const isLockedAutomation = (id, name = "") =>
  LOCKED_AUTOMATION.test(`${id} ${String(name).toLowerCase().replace(/[^a-z0-9]+/g, "_")}`.toLowerCase());

// Belt and braces: whatever else changes, no route of the app may touch or
// show the inverter.
export const isInverterEntity = (id) => /luxpower|inverter/i.test(String(id));

// The only Home Assistant services the admin routes ever call, each with
// values the hub builds itself from validated input.
export const ADMIN_SERVICES = new Set([
  "script.toggle_geyser", "script.turn_on", "timer.start", "timer.cancel",
  "media_player.media_play", "media_player.media_pause", "media_player.media_next_track",
  "media_player.media_previous_track", "media_player.volume_set",
  "todo.add_item", "todo.update_item", "todo.remove_item",
  "automation.turn_on", "automation.turn_off",
]);
