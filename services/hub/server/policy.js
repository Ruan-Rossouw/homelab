// What each audience may do. Kept in one small file so it is easy to review.
// "public" = the listener Pangolin reaches. "lan" = the home network.

// Services the wall tablet (LAN, no login) may call, as "domain.service".
// Everything the wall-panel card calls today, and nothing else.
export const TABLET_SERVICES = new Set([
  "media_player.media_play", "media_player.media_pause", "media_player.media_play_pause",
  "media_player.media_stop", "media_player.media_next_track", "media_player.media_previous_track",
  "media_player.volume_set", "media_player.volume_up", "media_player.volume_down",
  "media_player.volume_mute", "media_player.turn_on", "media_player.turn_off",
  "media_player.select_source", "media_player.join", "media_player.unjoin",
  "media_player.play_media", "music_assistant.play_media",
  "remote.send_command", "script.turn_on", "script.music_play_where_it_was",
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
    return [v].flat().every((id) => typeof id === "string" && id.split(",").every((one) => /^[a-z_]+\.[a-z0-9_]+$/.test(one.trim()) && !/luxpower|inverter/i.test(one)));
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
  { method: "GET",  path: /^\/api\/house$/,                        on: ["lan"],           admin: true, pub: true },
  { method: "GET",  path: /^\/api\/machines$/,                     on: ["lan"],           admin: true, pub: true },
  { method: "POST", path: /^\/api\/containers\/[\w.-]+\/[\w.-]+\/(start|stop|restart)$/, on: ["lan"], admin: true, pub: true },
];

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
