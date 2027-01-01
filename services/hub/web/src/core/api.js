// One cache of the last good answer per address. Screens ask with use(); a
// stale answer is shown while a new one is fetched, then the page re-renders.
const KEY = "hub-admin-token";
export const token = () => { try { return localStorage.getItem(KEY) || ""; } catch { return memToken; } };
let memToken = "";
export const setToken = (v) => { memToken = v; try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch { /* private mode */ } };

const cache = new Map();
const hooks = { changed: () => {}, unauthorised: () => {} };
export const on = (h) => Object.assign(hooks, h);
export const status = { updated: 0, offline: false };

// The page's own query (?scenario= in fixture mode) goes with every request.
const url = (path) => path + (location.search ? (path.includes("?") ? "&" : "?") + location.search.slice(1) : "");

const isPublic = (path) => /^\/api\/(glance|weather|health)$/.test(path);
export async function request(path, { method = "GET", body, auth = !isPublic(path), tok } = {}) {
  const headers = {};
  if (auth) headers.Authorization = `Bearer ${tok ?? token()}`;
  if (method === "POST") headers["X-Hub"] = "1";
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15000);
  let res; let json = null;
  try {
    res = await fetch(url(path), { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: abort.signal });
    try { json = await res.json(); } catch { /* not json */ }
  } catch {
    throw Object.assign(new Error("Can't reach the house right now."), { offline: true });
  } finally { clearTimeout(timer); }
  if (res.ok && json) return json;
  const wait = Number(res.headers.get("retry-after")) || 0;
  const message = res.status === 429 ? `Too many wrong tokens. Try again in ${Math.ceil(wait / 60) || 5} min.` : res.status === 401 ? "That token was not accepted." : res.status === 404 ? "This is not there any more." : (json && json.error) || "Something went wrong.";
  throw Object.assign(new Error(message), { status: res.status });
}

function load(path, e) {
  const generation = e.gen;
  e.loading = request(path).then((data) => {
    if (cache.get(path) !== e || e.gen !== generation) return;
    e.data = data; e.error = null; e.at = Date.now(); status.updated = e.at; status.offline = false;
  }, (err) => {
    if (cache.get(path) !== e || e.gen !== generation) return;
    e.error = err; e.at = Date.now();
    if (err.offline) status.offline = true;
    if (err.status === 401) hooks.unauthorised();
  }).finally(() => { if (e.gen === generation) e.loading = null; hooks.changed(); });
}

export function use(path, ttl = 60000) {
  let e = cache.get(path);
  if (!e) { e = { data: null, error: null, at: 0, loading: null, gen: 0 }; cache.set(path, e); }
  if (!e.loading && Date.now() - e.at >= ttl) load(path, e);
  return e;
}
export const peek = (path) => cache.get(path)?.data ?? null;
export const refresh = (match = () => true) => { for (const [k, e] of cache) if (match(k)) { e.at = 0; e.gen++; e.loading = null; } hooks.changed(); };
export const forget = () => { cache.clear(); };
// Show a change at once; returns how to put it back.
export function patch(path, change) {
  const e = cache.get(path);
  if (!e?.data) return () => {};
  const before = JSON.stringify(e.data);
  change(e.data); e.gen++; e.loading = null; e.at = Date.now();
  hooks.changed();
  return () => { e.data = JSON.parse(before); hooks.changed(); };
}
export const post = (path, body) => request(path, { method: "POST", body }).catch((e) => { if (e.status === 401) hooks.unauthorised(); throw e; });
