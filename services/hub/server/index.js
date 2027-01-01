import http from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { timingSafeEqual, createHash } from "node:crypto";
import { extname, join, normalize } from "node:path";
import { config } from "./config.js";
import { matchRoute, TABLET_PROXY, isPublicFile, listenerServesAdmin } from "./policy.js";
import { HomeAssistant } from "./ha.js";
import { Machines } from "./machines.js";
import { buildGlance, buildHouse } from "./glance.js";
import * as fixtures from "./fixtures.js";

const panel = JSON.parse(readFileSync(config.panelConfig, "utf8"));
const log = (...a) => console.log(new Date().toISOString(), ...a);

const ha = config.fixtures ? null : new HomeAssistant({ url: config.haUrl, token: config.haToken, log });
if (ha) ha.start();
const machines = new Machines({ prometheusUrl: config.prometheusUrl, dockerHosts: config.dockerHosts, dockerTokens: config.dockerTokens, machines: config.machines });

// ---- data sources (real, or canned in test mode) ---------------------------
const fx = (u) => fixtures.scenario(u.searchParams.get("scenario") || "on-grid");
const statesFor = (u) => (config.fixtures ? fx(u).states : ha.states);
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

// ---- admin token -----------------------------------------------------------
const tokenHash = config.adminToken ? createHash("sha256").update(config.adminToken).digest() : null;
const fails = new Map(); // ip -> {n, until}
function adminOk(req) {
  if (!tokenHash) return false; // no token configured = admin routes are closed
  const ip = req.socket.remoteAddress;
  const f = fails.get(ip);
  if (f && f.until > Date.now() && f.n >= 5) return false;
  const given = (req.headers.authorization || "").replace(/^Bearer /, "");
  const ok = timingSafeEqual(createHash("sha256").update(given).digest(), tokenHash);
  if (ok) fails.delete(ip);
  else fails.set(ip, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 5 * 60000 });
  return ok;
}

// ---- helpers ---------------------------------------------------------------
const SEC = {
  "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "X-Frame-Options": "DENY",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Content-Security-Policy": "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};
function send(res, status, body, type = "application/json; charset=utf-8", extra = {}) {
  res.writeHead(status, { ...SEC, "Content-Type": type, "Cache-Control": "no-store", ...extra });
  res.end(typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const readBody = (req) => new Promise((resolve, reject) => {
  let n = 0; const parts = [];
  req.on("data", (c) => { n += c.length; if (n > 64 * 1024) { reject(Object.assign(new Error("too large"), { status: 413 })); req.destroy(); } else parts.push(c); });
  req.on("end", () => { try { resolve(parts.length ? JSON.parse(Buffer.concat(parts)) : {}); } catch { reject(Object.assign(new Error("bad json"), { status: 400 })); } });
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
  for (const r of sse) r.write(msg);
});

async function handle(req, res, listener) {
  // A request target such as "//[" is not a URL. Outside a try this would be an
  // unhandled rejection, which ends the process.
  let u;
  try { u = new URL(req.url, "http://hub"); } catch { return send(res, 400, { error: "bad request" }); }
  const path = u.pathname;
  try {
    if (!path.startsWith("/api/")) {
      if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });
      return serveStatic(res, path, listener);
    }
    const route = matchRoute(req.method, path, listener, config.publicAdmin);
    if (!route) return send(res, 404, { error: "not found" });
    // A browser on another site must not be able to make this page act.
    if (req.method === "POST") {
      const o = req.headers.origin;
      if (req.headers["x-hub"] !== "1" || (o && new URL(o).host !== req.headers.host)) return send(res, 403, { error: "forbidden" });
    }
    if (route.admin && !adminOk(req)) return send(res, 401, { error: "admin token needed" });

    if (path === "/api/health") return send(res, 200, { ok: true, ha: !!haUp(), admin: listenerServesAdmin(listener, config.publicAdmin) });
    if (path === "/api/glance") {
      const g = buildGlance(statesFor(u), panel, Date.now());
      return send(res, 200, { ...g, stale: g.stale || !haUp() });
    }
    if (path === "/api/house") return send(res, 200, buildHouse(statesFor(u), panel));
    if (path === "/api/machines") {
      if (config.fixtures) return send(res, 200, fx(u).machines);
      const [stats, containers] = await Promise.all([machines.stats(), machines.containers()]);
      return send(res, 200, { machines: stats, containers });
    }
    if (path.startsWith("/api/containers/")) {
      const [, , , host, name, action] = path.split("/");
      log("container action", host, name, action, "from", req.socket.remoteAddress, "via", listener);
      if (config.fixtures) return send(res, 200, { ok: true, fixture: true });
      return send(res, 200, await machines.act(host, name, action));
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
    send(res, e.status || 502, { error: e.message || "failed" });
  }
}

export function start() {
  const mk = (listener, port) => http.createServer((q, r) => handle(q, r, listener)).listen(port, () => log(`hub ${listener} listener on :${port}`));
  const servers = [mk("lan", config.lanPort), mk("public", config.publicPort)];
  return { servers, close: () => { servers.forEach((s) => s.close()); if (ha) ha.stop(); } };
}

if (import.meta.url === `file://${process.argv[1]}`) start();
