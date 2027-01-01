// History and Back. The rules:
// - opening something adds one entry, so Back (in the app, the browser's button
//   or its swipe) returns to the screen you came from;
// - tabs keep at most one entry: Today is the first, whichever other tab is open
//   sits on top of it, so Back from a tab returns to Today;
// - a link to the screen you just came from goes back instead of adding a copy;
// - scroll position and search text belong to the entry, not to the screen.
import { route, parse, link } from "./router.js";
import { closeDialogs } from "../ui/dialog.js";

const STORE = "hub.entries";
const ROOT = "hub.root";
const newKey = () => Math.random().toString(36).slice(2, 10);
const read = (k) => { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } };
const write = (k, v) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } };

const saved = new Map(read(STORE) || []); // entry key -> { y, filter }
const gone = new Set(); // paths of things that were deleted
let hooks = { render: () => {}, focus: () => {}, keepFilter: () => false };
export let filter = "";
export const setFilter = (v) => { filter = v; remember(); };

// This entry: how far it is from the first one, its name, and what is below it.
let cur = history.state?.key ? history.state : { depth: history.state?.depth ?? 0, key: newKey(), from: null, path: route().path };
history.replaceState(cur, "");
history.scrollRestoration = "manual";
export const depth = () => cur.depth;
export const isTab = () => !!cur.tab;

let want = null; let wantTimer = 0; // a position the page is not tall enough for yet
let pendingRoot = null; let rootTimer = 0;
let holding = false; // between asking the browser to move and it doing so

function remember() {
  saved.delete(cur.key);
  saved.set(cur.key, { y: want ?? window.scrollY, filter });
  while (saved.size > 80) saved.delete(saved.keys().next().value);
  write(STORE, [...saved]);
}
function scrollToSaved(y) {
  want = y || null;
  clearTimeout(wantTimer);
  wantTimer = setTimeout(() => { want = null; }, 8000);
  settle();
  if (!y) window.scrollTo(0, 0);
}
// Called after every draw.
export function settle() {
  if (want === null) return;
  window.scrollTo(0, want);
  if (Math.abs(window.scrollY - want) < 2) want = null;
}

function show(y) {
  closeDialogs(); hooks.render(); scrollToSaved(y); hooks.focus();
}

// Make this entry show `href` instead, without adding one (pagers, ranges, and
// leaving a screen there is nothing to go back to).
export function replace(href) {
  const path = parse(href).path; const moved = path !== cur.path;
  if (moved) { cur = { ...cur, path }; filter = ""; }
  history.replaceState(cur, "", href);
  if (moved) show(0); else hooks.render();
  remember();
}

const HOME = "today";
function place(href) {
  write(ROOT, null);
  const path = parse(href).path;
  filter = "";
  if (path === HOME) {
    cur = { depth: 0, key: newKey(), from: null, path };
    history.replaceState(cur, "", href);
  } else {
    // Today stays underneath, as it was left if it is already there
    const s = history.state;
    if (!(s?.depth === 0 && s.path === HOME)) history.replaceState({ depth: 0, key: newKey(), from: null, path: HOME }, "", link(HOME));
    cur = { depth: 1, key: newKey(), from: HOME, path, tab: true };
    history.pushState(cur, "", href);
  }
  show(0); remember();
}

// A tab: back to the first entry, then show the tab there (or on top of it).
export function toRoot(href) {
  if (holding) return; // a second tap while the browser is still going back
  remember();
  if (cur.depth === 0) return place(href);
  pendingRoot = href; holding = true;
  write(ROOT, href); // in case going back loads the page afresh
  const n = cur.depth;
  clearTimeout(rootTimer);
  // Browsers keep about 50 entries; further back than that does nothing.
  rootTimer = setTimeout(() => { pendingRoot = null; holding = false; place(href); }, 1500);
  history.go(-n);
}

export function back(fallback) {
  if (cur.depth > 0) history.back();
  else replace(fallback);
}

// Leave a screen whose subject is being deleted.
export function leave(path, href) {
  gone.add(path);
  if (cur.depth > 0 && cur.from === parse(href).path) history.back(); else replace(href);
}
export const restore = (path) => gone.delete(path);

// A plain click on a link inside the app. True when it has been dealt with.
export function follow(href) {
  if (href === location.hash) { window.scrollTo(0, 0); return true; }
  if (cur.depth > 0 && !href.includes("?") && parse(href).path === cur.from) { history.back(); return true; }
  return false;
}

// True while the history and the page disagree: nothing should be drawn then.
export function moving() {
  if (holding) return true;
  if (history.state?.key !== cur.key) { arrived(); return true; }
  return false;
}

function arrived() {
  const s = history.state;
  if (pendingRoot) {
    const href = pendingRoot; pendingRoot = null; holding = false;
    clearTimeout(rootTimer);
    return place(href);
  }
  holding = false;
  if (s?.key === cur.key) return hooks.render();
  const fresh = !s?.key;
  // Back with a sheet or a question open only closes it.
  if (!fresh && s.depth !== cur.depth && document.querySelector("dialog[open]")) {
    holding = true; closeDialogs();
    return history.go(cur.depth - s.depth);
  }
  remember();
  const r = route();
  if (fresh) {
    const keep = hooks.keepFilter(cur.path, r.path) ? filter : "";
    cur = { depth: cur.depth + 1, key: newKey(), from: cur.path, path: r.path };
    history.replaceState(cur, "");
    filter = keep;
    show(0);
  } else {
    cur = s;
    if (gone.has(r.path)) {
      if (cur.depth === 0) return replace(`#/${r.tab}`);
      holding = true;
      return history.back();
    }
    const old = saved.get(cur.key);
    filter = old?.filter || "";
    show(old?.y || 0);
  }
}

export function start(h) {
  hooks = { ...hooks, ...h };
  addEventListener("popstate", arrived);
  addEventListener("hashchange", () => { if (!holding) arrived(); });
  let timer = 0;
  addEventListener("scroll", () => { clearTimeout(timer); timer = setTimeout(() => { if (!holding && history.state?.key === cur.key) remember(); }, 150); }, { passive: true });
  addEventListener("pagehide", remember);
  document.addEventListener("visibilitychange", () => { if (document.hidden) remember(); });
  // once the person moves the page themselves, leave it where they put it
  for (const type of ["touchstart", "wheel", "keydown", "mousedown"]) addEventListener(type, () => { want = null; }, { passive: true });
  const root = read(ROOT);
  if (root && cur.depth === 0) { write(ROOT, null); cur = { ...cur, path: parse(root).path, from: null }; history.replaceState(cur, "", root); }
  const old = saved.get(cur.key);
  filter = old?.filter || "";
  want = old?.y || null;
  if (want) wantTimer = setTimeout(() => { want = null; }, 8000);
}
