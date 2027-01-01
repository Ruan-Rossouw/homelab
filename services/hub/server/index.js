import http from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { timingSafeEqual, createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { extname, join, normalize } from "node:path";
import { config } from "./config.js";
import { matchRoute, TABLET_PROXY, isPublicFile, listenerServesAdmin, hostAllowed } from "./policy.js";
import { createApi } from "./api.js";
import { HomeAssistant } from "./ha.js";
import { Machines } from "./machines.js";
import { buildGlance, buildHouse } from "./glance.js";
import * as fixtures from "./fixtures.js";
import { realFeatures, parseDays, parseFrom } from "./features.js";
import { clientIp } from "./validate.js";
import { startStatusPage, autoRestarts } from "./status-page.js";

const panel = JSON.parse(readFileSync(config.panelConfig, "utf8"));
const log = (...a) => console.log(new Date().toISOString(), ...a);

const ha = config.fixtures ? null : new HomeAssistant({ url: config.haUrl, token: config.haToken, log });
if (ha) ha.start();
const machines = new Machines({ prometheusUrl: config.prometheusUrl, dockerHosts: config.dockerHosts, dockerTokens: config.dockerTokens, machines: config.machines });

// The screens' API works in whole minutes, so an unchanged answer keeps its
// ETag and the browser gets a 304.
const minute = () => Math.floor(Date.now() / 60000) * 60000;
const realFeat = config.fixtures ? null : realFeatures({ ha, config, panel });
const realApi = config.fixtures ? null : createApi({ ha, panel, prometheusUrl: config.prometheusUrl, docker: machines, machineSpecs: config.machines, features: realFeat, now: minute });
const featuresFor = (u) => (config.fixtures ? fixtures.fixtureFeatures(panel, config.machines, u.searchParams.get("scenario")) : realFeat);
const apiFor = (u) => (config.fixtures ? fixtures.fixtureApi(panel, config.machines, u.searchParams.get("scenario")) : realApi);

// ---- data sources (real, or canned in test mode) ---------------------------
const fx = (u) => fixtures.scenario(u.searchParams.get("scenario") || "on-grid");
const statesFor = (u) => (config.fixtures ? fx(u).states : ha.states);
const clockNow = () => (config.fixtures ? fixtures.fixtureNow() : Date.now());
const haUp = () => config.fixtures || (ha.ready && ha.ws);

// Home Assistant's own attributes can carry things a browser should not get:
// exact locations and one-off access tokens. Strip those before sending.
const DROP = new Set(["latitude", "longitude", "gps_accuracy", "access_token", "source_type"]);
function clean(s) {
  const a = {};
  for (const [k, v] of Object.entries(s.attributes || {})) if (!DROP.has(k)) a[k] = v;
  if (typeof a.entity_picture === "string" && a.entity_picture.startsWith("/")) a.entity_picture = "/api/hass/proxy" + a.entity_picture;
  return { entity_id: s.entity_id, state: s.state, attributes: a, last_changed: s.last_changed, last_updated: s.last_updated };
}

// ---- wall panel heartbeat --------------------------------------------------
// Only the panel's Android WebView counts, so a laptop looking at /tablet can't
// hide a dead panel. Counted from start-up until the first beat.
let panelBeat = Date.now();
const isPanel = (req) => /; wv\)/.test(req.headers["user-agent"] || "");

// ---- admin token -----------------------------------------------------------
const tokenHash = config.adminToken ? createHash("sha256").update(config.adminToken).digest() : null;
const fails = new Map(); // ip -> {n, until}
// "ok", "no", or "locked" (too many wrong tokens). Locked is answered with 429,
// not 401: the app forgets its token on 401, and a valid token must survive
// someone else's wrong guesses.
function adminCheck(req) {
  if (!tokenHash) return { state: "no" }; // no token configured = admin routes are closed
  const ip = req.socket.remoteAddress;
  const f = fails.get(ip);
  if (f && f.until > Date.now() && f.n >= 5) return { state: "locked", retryS: Math.ceil((f.until - Date.now()) / 1000) };
  const given = (req.headers.authorization || "").replace(/^Bearer /, "");
  const ok = timingSafeEqual(createHash("sha256").update(given).digest(), tokenHash);
  if (ok) fails.delete(ip);
  else if (given) {
    // Only a wrong token counts. A request with no token at all (the page
    // checking whether you are signed in) must not lock the admin out.
    fails.set(ip, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 5 * 60000 });
    if (fails.size > 1000) fails.delete(fails.keys().next().value);
  }
  return { state: ok ? "ok" : "no" };
}

// ---- helpers ---------------------------------------------------------------
const SEC = {
  "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
const COMPRESS = /^(text\/|application\/(json|javascript|manifest\+json)|image\/svg)/;
const zipped = new Map(); // etag -> gzip of a static file
// A 200 GET of a file gets an ETag (304 when the browser has it already) and is
// gzipped when that is worth it. API answers are private: they are gzipped but
// never stored, so nothing is left on the device's disk or after signing out.
function send(res, status, body, type = "application/json; charset=utf-8", extra = {}) {
  let data = typeof body === "string" || Buffer.isBuffer(body) ? Buffer.from(body) : Buffer.from(JSON.stringify(body));
  const headers = { ...SEC, "Content-Type": type, "Cache-Control": "no-store", ...extra };
  const req = res.req;
  if (status === 200 && req.method === "GET") {
    let etag = null;
    if (res.api) headers["Cache-Control"] = "no-store";
    else {
      if (!extra["Cache-Control"]) headers["Cache-Control"] = "private, no-cache";
      etag = `W/"${createHash("sha1").update(data).digest("base64url")}"`;
      headers.ETag = etag;
    }
    headers.Vary = "Accept-Encoding, Authorization";
    if (etag && req.headers["if-none-match"] === etag) { res.writeHead(304, headers); return res.end(); }
    if (data.length > 1024 && COMPRESS.test(type) && /\bgzip\b/.test(req.headers["accept-encoding"] || "")) {
      let gz = etag ? zipped.get(etag) : undefined;
      if (!gz) { gz = gzipSync(data, { level: etag ? 9 : 4 }); if (etag) { zipped.set(etag, gz); if (zipped.size > 60) zipped.delete(zipped.keys().next().value); } }
      data = gz;
      headers["Content-Encoding"] = "gzip";
    }
  }
  headers["Content-Length"] = data.length;
  res.writeHead(status, headers);
  res.end(data);
}
const readBody = (req) => new Promise((resolve, reject) => {
  let n = 0; let over = false; const parts = [];
  req.on("data", (c) => {
    n += c.length;
    if (over) return;
    if (n > 64 * 1024) { over = true; parts.length = 0; reject(Object.assign(new Error("too large"), { status: 413, close: true })); } else parts.push(c);
  });
  req.on("end", () => { if (!over) try { resolve(parts.length ? JSON.parse(Buffer.concat(parts)) : {}); } catch { reject(Object.assign(new Error("bad json"), { status: 400 })); } });
});

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".png": "image/png", ".json": "application/json; charset=utf-8" };
// "/" and "/admin" are the same shell; the app picks its view from the path.
const PAGES = { "/": "index.html", "/admin": "index.html", "/tablet": "tablet.html" };
const SHORT_CACHE = /^\/(icons|splash)\//;

async function serveStatic(res, pathname, listener) {
  if (listener === "public" && !isPublicFile(pathname, config.publicAdmin)) return send(res, 404, { error: "not found" });
  const rel = PAGES[pathname] || pathname.slice(1);
  const file = normalize(join(config.webDir, rel));
  if (!file.startsWith(config.webDir)) return send(res, 404, { error: "not found" });
  try {
    const data = await readFile(file);
    send(res, 200, data, TYPES[extname(file)] || "application/octet-stream", { "Cache-Control": SHORT_CACHE.test(pathname) ? "public, max-age=86400" : "no-cache" });
  } catch { send(res, 404, { error: "not found" }); }
}

// ---- request handling ------------------------------------------------------
const sse = new Set();
if (ha) ha.listeners.add((s, id) => {
  const msg = s ? `data: ${JSON.stringify({ t: "state", s: clean(s) })}\n\n` : `data: ${JSON.stringify({ t: "reset", s: Object.values(ha.states).map(clean), up: !!ha.ready })}\n\n`;
  for (const r of sse) {
    // A browser that stopped reading must not make the hub buffer for it.
    if (r.writableLength > 1024 * 1024) { sse.delete(r); r.destroy(); } else r.write(msg);
  }
});

// The app's own routes. Returns undefined when the path is not one of them.
// Control and list writes are logged with the caller and the entity only.
async function handleFeature(req, res, u, path, listener) {
  const q = (k) => u.searchParams.get(k);
  const reply = (data) => { send(res, 200, data); return true; };
  const features = featuresFor(u);
  if (path === "/api/weather") return reply(await features.weather());
  if (path === "/api/calendar") return reply(await features.calendar(parseDays(q("days")), parseFrom(q("from"))));
  if (path === "/api/lists") return reply(await features.lists());
  if (path === "/api/controls") return reply(await features.controls());
  let m = /^\/api\/lists\/([\w.]+)\/(add|update|remove)$/.exec(path);
  if (m) {
    const body = await readBody(req);
    log("list", m[2], m[1], "from", clientIp(req), "via", listener);
    return reply(await features.listAct(m[1], m[2], body));
  }
  m = /^\/api\/controls\/([\w-]+)$/.exec(path);
  if (m && req.method === "POST") {
    const body = await readBody(req);
    const b = body && typeof body === "object" ? body : {};
    const what = [b.on, b.action, b.minutes, b.player, b.id].filter((v) => v !== undefined && v !== null).join(" ");
    log("control", m[1], what.slice(0, 80).replace(/[^\w. :=-]/g, "?"), "from", clientIp(req), "via", listener);
    return reply(await features.controlAct(m[1], body));
  }
  return false;
}

async function handle(req, res, listener) {
  // A request target such as "//[" is not a URL. Outside a try this would be an
  // unhandled rejection, which ends the process.
  let u;
  try { u = new URL(req.url, "http://hub"); } catch { return send(res, 400, { error: "bad request" }); }
  let path = u.pathname;
  try {
    res.api = path.startsWith("/api/");
    if (!res.api) {
      if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });
      return serveStatic(res, path, listener);
    }
    // Item ids carry colons, which a browser may send encoded.
    if (/^\/api\/(day|series|outages|items)\//.test(path)) {
      try { path = decodeURIComponent(path); } catch { return send(res, 400, { error: "bad request" }); }
    }
    const route = matchRoute(req.method, path, listener, config.publicAdmin);
    if (!route) return send(res, 404, { error: "not found" });
    // A browser on another site must not be able to make this page act.
    if (req.method === "POST") {
      const o = req.headers.origin;
      let sameOrigin = true;
      if (o) { try { sameOrigin = new URL(o).host === req.headers.host; } catch { sameOrigin = false; } }
      if (req.headers["x-hub"] !== "1" || !sameOrigin) return send(res, 403, { error: "forbidden" });
    }
    if (listener === "lan" && path.startsWith("/api/hass/") && !hostAllowed(req.headers.host, config.allowedHosts)) return send(res, 403, { error: "unknown host name" });
    if (route.admin) {
      const a = adminCheck(req);
      if (a.state === "locked") return send(res, 429, { error: "too many wrong tokens, try again later" }, undefined, { "Retry-After": String(a.retryS) });
      if (a.state !== "ok") return send(res, 401, { error: "admin token needed" });
    }

    if (path === "/api/health") return send(res, 200, { ok: true, ha: !!haUp(), admin: listenerServesAdmin(listener, config.publicAdmin) });
    if (path === "/api/panel") return send(res, 200, { seconds: Math.round((Date.now() - panelBeat) / 1000) });
    if (path === "/api/hass/beat") {
      if (isPanel(req)) panelBeat = Date.now();
      return send(res, 200, { ok: true });
    }
    if (path === "/api/glance") {
      const g = buildGlance(statesFor(u), panel, clockNow());
      return send(res, 200, { ...g, stale: g.stale || !haUp() });
    }
    if (path === "/api/house") return send(res, 200, buildHouse(statesFor(u), panel, clockNow()));
    if (path === "/api/machines") {
      if (config.fixtures) return send(res, 200, fx(u).machines);
      const [stats, containers] = await Promise.all([realApi.machineStats(), realApi.containerList()]);
      return send(res, 200, { machines: stats, containers });
    }
    if (await handleFeature(req, res, u, path, listener)) return;
    if (req.method === "GET" && route.admin) {
      const data = await apiFor(u).handle(path, u.searchParams);
      if (data !== undefined) return send(res, 200, data);
    }
    if (path.startsWith("/api/containers/")) {
      const [, , , host, name, action] = path.split("/");
      log("container action", host, name, action, "from", req.socket.remoteAddress, "via", listener);
      if (config.fixtures) return send(res, 200, { ok: true, fixture: true });
      const done = await machines.act(host, name, action);
      realApi.changed();
      return send(res, 200, done);
    }
    // ---- wall tablet (LAN) ----
    if (path === "/api/hass/stream") {
      res.writeHead(200, { ...SEC, "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
      const first = Object.values(statesFor(u)).map(clean);
      res.write(`data: ${JSON.stringify({ t: "reset", s: first, up: !!haUp(), panel })}\n\n`);
      if (config.fixtures) return; // stays open, no updates
      sse.add(res);
      const ping = setInterval(() => res.write(": ping\n\n"), 20000);
      req.on("close", () => { clearInterval(ping); sse.delete(res); });
      return;
    }
    if (path === "/api/hass/service") {
      const b = await readBody(req);
      if (config.fixtures) return send(res, 200, { ok: true });
      return send(res, 200, await ha.callService(String(b.domain), String(b.service), b.data || {}, b.target));
    }
    if (path === "/api/hass/ws") {
      const b = await readBody(req);
      if (config.fixtures) return send(res, 200, { response: {} });
      return send(res, 200, (await ha.callWS(b)) ?? {});
    }
    if (path.startsWith("/api/hass/proxy/")) {
      const p = path.slice("/api/hass/proxy".length) + u.search;
      if (!TABLET_PROXY.test(p) || p.includes("..")) return send(res, 403, { error: "not allowed" });
      if (config.fixtures) return send(res, 404, { error: "no artwork in fixtures" });
      const r = await fetch(config.haUrl + p, { headers: { Authorization: `Bearer ${config.haToken}` }, signal: AbortSignal.timeout(15000) });
      const buf = Buffer.from(await r.arrayBuffer());
      return send(res, r.status, buf, r.headers.get("content-type") || "application/octet-stream", { "Cache-Control": "max-age=300" });
    }
    return send(res, 404, { error: "not found" });
  } catch (e) {
    // Our own errors carry a status and a message meant for the caller.
    // Anything else may name internal addresses: log it, say nothing.
    if (!e.status) log("request failed", path, e.message);
    send(res, e.status || 502, { error: e.status ? e.message : "could not get that right now" }, undefined, e.close ? { Connection: "close" } : {});
  }
}

export function start() {
  const mk = (listener, port) => http.createServer((q, r) => handle(q, r, listener)).listen(port, () => log(`hub ${listener} listener on :${port}`));
  const servers = [mk("lan", config.lanPort), mk("public", config.publicPort)];
  const stopStatus = config.fixtures ? null : startStatusPage({
    token: config.notionToken, page: config.notionStatusPage, log,
    attention: () => realApi.handle("/api/attention", new URLSearchParams()),
    restarts: () => autoRestarts(config.prometheusUrl, config.machines),
  });
  return { servers, close: () => { servers.forEach((s) => s.close()); stopStatus?.(); if (ha) ha.stop(); } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const hub = start();
  // Node is PID 1 in the container and would otherwise wait out Docker's kill timer.
  for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { hub.close(); process.exit(0); });
}
