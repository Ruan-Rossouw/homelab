// The app shell: which screen to show, the tabs, the master and detail panes,
// and every click. See README.md.
import { esc, morph } from "./core/dom.js";
import { use, peek, token, setToken, request, refresh, forget, on, status } from "./core/api.js";
import { route, link, TABS } from "./core/router.js";
import { icon } from "./core/icons.js";
import { clock, countdown, ymd, startOfDay } from "./core/format.js";
import { draw, resetCharts } from "./ui/charts.js";
import { toast, closeDialogs, confirmBox } from "./ui/dialog.js";
import { skeleton, empty } from "./ui/parts.js";
import * as today from "./screens/today.js";
import * as power from "./screens/power.js";
import * as control from "./screens/control.js";
import * as plan from "./screens/plan.js";
import * as system from "./screens/system.js";
import { metric, csv } from "./screens/metric.js";
import { item, runAction, moreEvents } from "./screens/item.js";
import * as ctl from "./screens/controls.js";
import { openSearch } from "./screens/search.js";

const NAMES = { today: ["Today", "sun"], power: ["Power", "bolt"], control: ["Control", "toggle"], plan: ["Plan", "cal"], system: ["System", "server"] };
const ROOTS = { today: today.today, power: power.power, control: control.control, plan: plan.plan, system: system.system };
const METRICS = /^(total|cost|gcost|kwh|import|gkwh|charge|discharge|soc|temp|battw|load|gridw|volts|geyser|invtemp)$/;
const DETAILS = {
  today: { attention: today.attention, weather: today.weather },
  power: { grid: power.grid, outage: power.outage, battery: power.battery, runtime: power.runtime, tariff: power.tariff, "cost-month": power.costMonth, day: power.day, inverter: power.inverter, solar: power.solar },
  control: { geyser: control.geyser, music: control.music, player: control.player, auto: (c) => item(`automation:${c.args[0]}`), script: (c) => item(`script:${c.args[0]}`) },
  plan: { date: plan.date, event: plan.event, list: plan.listScreen, item: plan.listItem },
  system: {
    machine: (c) => item(`machine:${c.args[0]}`), disk: (c) => item(`disk:${c.args[0]}`), container: (c) => item(`container:${c.args[0]}:${c.args[1]}`), job: (c) => item(`job:${c.args[0]}`),
    metric: (c) => metric(c.args[0] || "", c.r, "Graph"), containers: system.containers, activity: system.activity, uptime: system.uptime, settings: system.settings,
  },
};
// What the wide layout opens beside a tab that has nothing picked yet.
const defaultDetail = (tab) => ({ power: ["grid"], control: ["geyser"], plan: ["date", ymd(startOfDay(Date.now()))], system: ["machine", peek("/api/system")?.machines?.[0]?.name || "mac"] })[tab];

const app = document.getElementById("app");
const wide = matchMedia("(min-width: 1040px)");
let filter = ""; let loginError = ""; let queued = false;

// ---- who is looking --------------------------------------------------------
// admin: this listener serves the admin screens (false only on the public port
// with the admin app switched off). signedIn: there is a token to try.
const health = () => use("/api/health", 600000);
const admin = () => health().data?.admin !== false;
const signedIn = () => admin() && !!token();

function signOut(message = "") {
  setToken(""); forget(); resetCharts(); closeDialogs(); loginError = message;
  render();
}
on({ changed: () => schedule(), unauthorised: () => { if (token()) signOut("That token was not accepted."); } });

async function signIn(value) {
  const button = document.getElementById("login-submit");
  if (button) button.disabled = true;
  try {
    await request("/api/controls", { tok: value });
    setToken(value); loginError = ""; forget(); document.activeElement?.blur(); render(); focusTitle();
  } catch (e) {
    loginError = e.message; if (button) button.disabled = false; render();
    document.getElementById("tk")?.focus();
  }
}

// ---- drawing ---------------------------------------------------------------
const header = (view, detail) => `<header class="bar">${detail ? `<button type="button" class="ib back" data-act="back" aria-label="Back">${icon("back")}</button>` : ""}<h1 class="${detail ? "small" : ""}" tabindex="-1">${view.crumb ? `<span class="crumb">${esc(view.crumb)}</span>` : ""}${esc(view.title)}</h1>${signedIn() ? `<button type="button" class="ib" data-act="search" aria-label="Search">${icon("search")}</button>${detail ? "" : bell()}` : ""}</header>`;
const attentionData = () => (signedIn() ? use("/api/attention", 60000).data : null);

// The badges count what has not been looked at yet on this device. The list
// itself keeps every problem until its cause clears.
const SEEN = "hub.seen";
const mark = (x) => `${x.id}:${x.severity}`;
const alarms = () => (attentionData()?.items || []).filter((x) => x.severity !== "info");
let seen = [];
try { seen = JSON.parse(localStorage.getItem(SEEN)) || []; } catch {}
const unseen = () => alarms().filter((x) => !seen.includes(mark(x)));
function noteSeen() {
  const d = attentionData();
  if (!d) return;
  const now = alarms().map(mark);
  // forget what has cleared, so it counts again if it comes back
  const next = location.hash.startsWith("#/today/attention") ? now : d.missing?.length ? seen : seen.filter((m) => now.includes(m));
  if (String(next) === String(seen)) return;
  seen = next;
  try { localStorage.setItem(SEEN, JSON.stringify(seen)); } catch {}
}
function bell() {
  const n = unseen().length;
  return `<a class="ib bell" href="${link("today", "attention")}" aria-label="Needs attention, ${n} new item${n === 1 ? "" : "s"}">${icon("bell")}${n ? `<span class="badge">${n}</span>` : ""}</a>`;
}
function tabs(current) {
  const list = signedIn() ? TABS : ["today"];
  const n = unseen().filter((x) => /^(machine|disk|job|container):/.test(x.item)).length;
  return `<nav class="tabs${list.length === 1 ? " solo" : ""}" aria-label="Main" data-key="tabs"><div class="brand" aria-hidden="true">Hub</div>${list.map((t) => `<a href="${link(t)}" id="tab-${t}"${t === current ? ' aria-current="page"' : ""}>${icon(NAMES[t][1])}<span>${NAMES[t][0]}</span>${t === "system" && n ? `<span class="badge"><span class="sr">, </span>${n}<span class="sr"> need attention</span></span>` : ""}</a>`).join("")}<div class="foot">${status.offline ? "Offline" : status.updated ? `Updated ${clock(status.updated)}` : ""}</div></nav>`;
}

function views() {
  const r = route();
  const ctx = { r, args: r.args, filter, signedIn: signedIn() };
  const h = health();
  if (!h.data && !h.error) return { tab: "today", master: { title: "Home", body: skeleton() }, detail: null };
  // Signed out: the quick answer and the weather, nothing else.
  if (!signedIn()) {
    if (!admin()) {
      if (r.tab === "today" && r.screen === "weather") return { tab: "today", master: today.publicToday({ canSignIn: false }), detail: today.weather(ctx) };
      return { tab: "today", master: today.publicToday({ canSignIn: false }), detail: null };
    }
    if (r.tab === "today" && r.screen === "weather") return { tab: "today", master: today.publicToday({ canSignIn: true, error: loginError }), detail: today.weather(ctx) };
    if (r.tab === "today" && !r.screen) return { tab: "today", master: today.publicToday({ canSignIn: true, error: loginError }), detail: null };
    const what = { power: "power history", control: "the controls", plan: "calendars and lists", system: "machines and containers", today: "this" }[r.tab];
    return { tab: "today", master: { title: "Sign in", body: today.signInForm(what, loginError) }, detail: null };
  }
  let screen = r.screen; let args = r.args;
  if (!screen && wide.matches && defaultDetail(r.tab)) [screen, ...args] = defaultDetail(r.tab);
  let detail = null;
  if (screen) {
    const fn = DETAILS[r.tab][screen];
    if (fn) detail = fn({ ...ctx, args });
    else if (r.tab === "power" && METRICS.test(screen)) detail = metric(screen, r, "Power");
    else detail = { title: "Not found", body: empty("There is no such screen.") };
  }
  return { tab: r.tab, master: ROOTS[r.tab](ctx), detail, path: screen ? `#/${r.tab}/${[screen, ...args].map(encodeURIComponent).join("/")}` : null };
}

function render() {
  queued = false;
  noteSeen();
  const v = views();
  document.body.classList.toggle("has-detail", !!v.detail);
  document.body.classList.toggle("signed-out", !signedIn());
  const pane = (view, detail) => (view ? `${header(view, detail)}<div class="wrap" data-key="${esc(detail ? `d:${route().path}` : `m:${v.tab}`)}">${view.body}</div>` : "");
  morph(app, `${tabs(v.tab)}<main id="main" data-key="main"><div class="pane master" data-key="master">${pane(v.master, false)}</div><div class="pane detail" data-key="detail">${pane(v.detail, true)}</div></main>`);
  // the row that is open beside the list is marked
  for (const a of app.querySelectorAll(".master a.row")) if (v.path && a.getAttribute("href") === v.path) a.setAttribute("aria-current", "true");
  draw();
  const title = (v.detail || v.master).title;
  document.title = title === "Today" ? "Home" : `${title} · Home`;
  tick();
}
export function schedule() { if (!queued) { queued = true; requestAnimationFrame(render); } }

// ---- navigation ------------------------------------------------------------
// Each history entry carries its depth, so Back knows whether the page before
// is ours; a deep link goes up to its tab instead.
let depth = history.state?.depth ?? 0;
if (history.state?.depth === undefined) history.replaceState({ depth }, "");
let last = route().path;
const scrolls = new Map();
function focusTitle() {
  requestAnimationFrame(() => {
    const h = app.querySelector(route().screen ? ".pane.detail h1" : ".pane.master h1");
    h?.focus({ preventScroll: true });
  });
}
function navigated() {
  const r = route();
  let back = false;
  if (history.state?.depth === undefined) { depth += 1; history.replaceState({ depth }, ""); } else { back = history.state.depth < depth; depth = history.state.depth; }
  if (r.path === last) return render();
  // remember where the page we leave was scrolled to
  scrolls.set(last, lastScroll);
  last = r.path; filter = "";
  closeDialogs(); render();
  window.scrollTo(0, back ? scrolls.get(r.path) || 0 : 0);
  focusTitle();
}
let lastScroll = 0;
addEventListener("scroll", () => { lastScroll = window.scrollY; }, { passive: true });
history.scrollRestoration = "manual";
addEventListener("hashchange", navigated);
function goBack() {
  if (depth > 0) history.back();
  else { const r = route(); location.replace(r.args.length && r.screen === "list" ? link(r.tab) : link(r.tab)); }
}
function replaceWith(href) {
  history.replaceState({ depth }, "", href);
  last = route().path;
  render();
}

// ---- events ----------------------------------------------------------------
const actions = {
  ...ctl.actions, ...plan.actions,
  back: goBack,
  search: openSearch,
  retry: (el) => refresh((k) => k === el.dataset.path),
  refresh: () => { refresh(); toast("Refreshing…"); },
  csv: (el) => csv(el.dataset.path),
  theme: (el) => { try { localStorage.setItem("hub-theme", el.dataset.v); } catch { /* private mode */ } applyTheme(); render(); },
  "sign-out": () => confirmBox("Sign out?", "The token is removed from this device.", "Sign out", () => { location.hash = link("today"); signOut(); }),
  "item-action": (el) => runAction(el.dataset.item, el.dataset.action),
  "more-events": (el) => moreEvents(el.dataset.id),
  "more-activity": () => { system.moreActivity(); render(); },
};
document.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-replace]");
  if (a && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button === 0) { e.preventDefault(); replaceWith(a.getAttribute("href")); return; }
  const tab = e.target.closest("nav.tabs a");
  if (tab && tab.getAttribute("href") === location.hash) { e.preventDefault(); window.scrollTo(0, 0); return; }
  const b = e.target.closest("[data-act]");
  if (b && !b.disabled) actions[b.dataset.act]?.(b);
});
document.addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.id === "login-form") { const v = document.getElementById("tk").value; if (v) signIn(v); else document.getElementById("tk").focus(); return; }
  if (e.target.matches("form.add, form.edit")) plan.submit(e.target);
});
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.matches("[data-filter]")) { filter = t.value; render(); } else if (t.matches(".add-input")) plan.drafts.set(t.closest("form").dataset.list, t.value);
  else if (t.matches("[data-volume]")) t.nextElementSibling.textContent = `${t.value}%`;
});
document.addEventListener("change", (e) => { if (e.target.matches("[data-volume]")) { ctl.volume(e.target.dataset.volume, Number(e.target.value) / 100); e.target.blur(); } });

// Countdowns tick without redrawing the page.
function tick() {
  for (const el of document.querySelectorAll(".countdown[data-until]")) {
    const until = Number(el.dataset.until);
    if (!until || el.dataset.paused === "true") continue;
    el.textContent = countdown(until - Date.now());
    if (until - Date.now() < -3000) { el.dataset.until = ""; refresh((k) => k === ctl.CONTROLS); }
  }
}
setInterval(tick, 1000);
// Stale answers are fetched again as the page is redrawn.
setInterval(() => { if (!document.hidden) schedule(); }, 5000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) schedule(); });
addEventListener("online", () => refresh());
let width = innerWidth; let resize = 0;
addEventListener("resize", () => { clearTimeout(resize); resize = setTimeout(() => { if (innerWidth !== width) { width = innerWidth; render(); } }, 120); });

// Swipe from the left edge to go back, and pull to refresh (an installed app has
// neither).
let touch = null;
const ptr = document.getElementById("ptr");
addEventListener("touchstart", (e) => {
  touch = e.touches.length === 1 && !document.querySelector("dialog[open]") ? { x: e.touches[0].clientX, y: e.touches[0].clientY, top: window.scrollY <= 0 && !e.target.closest(".plot, input, .hours"), pull: 0 } : null;
}, { passive: true });
addEventListener("touchmove", (e) => {
  if (!touch?.top) return;
  const dy = e.touches[0].clientY - touch.y; const dx = Math.abs(e.touches[0].clientX - touch.x);
  touch.pull = window.scrollY <= 0 && dy > dx ? dy * 0.55 : 0;
  ptr.style.opacity = Math.min(1, touch.pull / 64); ptr.style.transform = `translateY(${Math.min(touch.pull, 80) * 0.5}px)`;
}, { passive: true });
addEventListener("touchend", (e) => {
  if (!touch) return;
  const dx = e.changedTouches[0].clientX - touch.x; const dy = Math.abs(e.changedTouches[0].clientY - touch.y);
  if (touch.x < 28 && dx > 70 && dy < 60 && route().screen) goBack();
  else if (touch.pull >= 56) { refresh(); toast("Refreshing…"); }
  ptr.style.opacity = ""; ptr.style.transform = ""; touch = null;
}, { passive: true });

function applyTheme() {
  const t = system.theme();
  if (t === "auto") delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
}

applyTheme();
// "/admin" is the same app.
render();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
