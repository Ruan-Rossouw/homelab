// Plan: what is coming, the month, and the lists (with every edit).
import { esc } from "../core/dom.js";
import { use, peek, post, patch, refresh } from "../core/api.js";
import { clock, when, dayShort, dayNum, dayLong, LMONTHS, num, cap, ymd, parseYmd, startOfDay, p2 } from "../core/format.js";
import { link, withQuery, itemLink } from "../core/router.js";
import { icon, chev } from "../core/icons.js";
import { row, splitRow, rows, card, tag, value, note, pad, pending, missing, empty, btn } from "../ui/parts.js";
import { toast, confirmBox } from "../ui/dialog.js";
import * as nav from "../core/nav.js";
import { staleBanner } from "./today.js";
import { eventRow } from "./common.js";

const LISTS = "/api/lists";
const lists = () => use(LISTS, 30000);
const calPath = (from, days) => `/api/calendar?from=${ymd(from)}&days=${days}`;
const hash = (s) => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 0);
const calColor = (id) => `var(--cal${Math.abs(hash(id)) % 8})`;
const hidden = new Set(); // calendars switched off
let days = 14;
export const openDone = new Set();
export const drafts = new Map();
const edits = new Map(); // what a failed Save had typed, by item
const editKey = (form) => `${form.dataset.list}/${form.dataset.uid}`;
export function typed(input) {
  const form = input.closest("form.edit"); const e = form && edits.get(editKey(form));
  if (e) e[input.id === "ed-text" ? "text" : "due"] = input.value;
}
// A calendar or list the house could not read is not an empty one.
const unread = (names, path) => (names?.length ? missing(names, path) : "");

const overdue = (i) => i.status !== "completed" && i.due !== null && i.due < startOfDay(Date.now());
const dueText = (i) => {
  if (i.status === "completed") return i.completed ? `Done ${dayShort(i.completed)}` : "Done";
  if (i.due === null) return "";
  const t = new Date(i.due); const time = t.getHours() || t.getMinutes() ? ` ${clock(i.due)}` : "";
  return `${overdue(i) ? "Overdue · " : ""}Due ${dayShort(i.due)}${time}`;
};

function agenda(cal, from) {
  const list = cal.events.filter((e) => !hidden.has(e.calendar));
  if (!list.length) return `<div class="body">${cal.failed ? "The calendar could not be read." : cal.events.length ? "Every calendar with events is switched off above." : `Nothing planned in the next ${days} days.`}</div>`;
  const groups = new Map();
  for (const e of list) { const k = Math.max(startOfDay(e.start), from); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
  return [...groups].map(([k, evs]) => `<h3 class="dayhead"><a href="${link("plan", "date", ymd(k))}">${esc(k === from ? `Today, ${dayShort(k)}` : dayLong(k))} ›</a></h3>${rows(evs.map((e) => row({ key: `${e.id}-${k}`, to: link("plan", "event", ymd(e.start), e.id), lead: `<span class="evtime">${e.allDay ? "All day" : `${clock(e.start)}<small>${clock(e.end)}</small>`}</span><span class="cbar" style="background:${calColor(e.calendar)}"></span>`, title: e.title, sub: [cal.calendars.find((c) => c.id === e.calendar)?.name, e.location].filter(Boolean).join(" · ") })))}`).join("");
}

function monthGrid(q) {
  const now = new Date();
  const m = /^(\d{4})-(\d{2})$/.exec(q.get("m") || "");
  const first = new Date(m ? +m[1] : now.getFullYear(), m ? +m[2] - 1 : now.getMonth(), 1);
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const path = calPath(first.getTime(), count);
  const cal = use(path).data;
  const marked = new Set();
  for (const e of cal?.events || []) {
    if (hidden.has(e.calendar)) continue;
    for (let t = startOfDay(e.start), i = 0; t < e.end && i < 62; t = startOfDay(t, 1), i++) marked.add(ymd(t));
  }
  const lead = (first.getDay() + 6) % 7;
  const ym = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}`;
  const cells = Array.from({ length: count }, (_, i) => {
    const t = new Date(first.getFullYear(), first.getMonth(), i + 1).getTime();
    const has = marked.has(ymd(t)); const today = ymd(t) === ymd(Date.now());
    return `<a class="${today ? "today" : ""}"${i === 0 && lead ? ` style="grid-column-start:${lead + 1}"` : ""} href="${link("plan", "date", ymd(t))}" aria-label="${dayNum(t)}${has ? ", has events" : ""}"${today ? ' aria-current="date"' : ""}>${i + 1}${has ? "<i></i>" : ""}</a>`;
  });
  const title = `${LMONTHS[first.getMonth()]} ${first.getFullYear()}`;
  return card(title, `<div class="pager body"><a class="ib" data-replace href="${withQuery({ m: ym(new Date(first.getFullYear(), first.getMonth() - 1, 1)) })}" aria-label="Previous month">${icon("back")}</a><span>${title}</span><a class="ib" data-replace href="${withQuery({ m: ym(new Date(first.getFullYear(), first.getMonth() + 1, 1)) })}" aria-label="Next month">${icon("chev")}</a></div><div class="body month">${["M", "T", "W", "T", "F", "S", "S"].map((d) => `<span aria-hidden="true">${d}</span>`).join("")}${cells.join("")}</div>`, { cls: "month-card" });
}

export function plan({ r }) {
  const today = startOfDay(Date.now());
  const path = calPath(today, days);
  const e = use(path); const cal = e.data;
  const l = lists();
  let body = (e.error && cal) || (l.error && l.data) ? staleBanner() : "";
  body += unread(cal?.failed, path);
  if (cal) {
    const chips = cal.calendars.length > 1 ? `<div class="chips" role="group" aria-label="Calendars">${cal.calendars.map((c) => `<button type="button" class="chip" data-act="calendar" data-id="${esc(c.id)}" aria-pressed="${!hidden.has(c.id)}"><i style="background:${calColor(c.id)}"></i>${esc(c.name)}</button>`).join("")}</div>` : "";
    const seg = `<div class="seg" role="group" aria-label="Days to show">${[7, 14, 30].map((n) => `<button type="button" data-act="days" data-n="${n}" aria-pressed="${days === n}">${n} days</button>`).join("")}</div>`;
    body += card("Coming up", `<div class="body">${seg}<details class="filters" data-key="filters"><summary>Calendars${hidden.size ? ` (${hidden.size} off)` : ""}</summary>${chips}</details></div>${agenda(cal, today)}`, { cls: "agenda" });
  } else body += pending(e, path);
  if (l.data) {
    body += card("Lists", rows(l.data.lists.map((x) => {
      const open = x.items.filter((i) => i.status !== "completed"); const over = open.filter(overdue).length;
      return row({ key: x.id, to: link("plan", "list", x.id), icon: "list", title: x.name, sub: x.error ? "Could not load" : `${x.items.length - open.length} done`, val: x.error ? "?" : String(open.length), valsub: x.error ? "not loaded" : "open", extra: over ? tag("warn", "warn", `${over} overdue`) : "" });
    })), {});
  } else body += pending(l, LISTS);
  body += monthGrid(r.q);
  return { title: "Plan", crumb: "Agenda and lists", body };
}

export function date({ args }) {
  const t = parseYmd(args[0]) ?? startOfDay(Date.now());
  const path = calPath(t, 1); const e = use(path); const cal = e.data;
  if (!cal) return { title: dayLong(t), crumb: "Calendar", body: pending(e, path) };
  let body = `<nav class="pager wide days" aria-label="Day"><a class="btn" data-replace href="${link("plan", "date", ymd(startOfDay(t, -1)))}">${icon("back")}${dayNum(startOfDay(t, -1))}</a><a class="btn" data-replace href="${link("plan", "date", ymd(startOfDay(t, 1)))}">${dayNum(startOfDay(t, 1))}${icon("chev")}</a></nav>`;
  body += unread(cal.failed, path);
  body += card("Events", cal.events.length ? rows(cal.events.map((x) => eventRow(x, cal.calendars))) : `<div class="body">${cal.failed ? "The calendar could not be read." : "Nothing planned."}</div>`, { cls: "wide" });
  const due = (lists().data?.lists || []).flatMap((x) => x.items.filter((i) => i.due !== null && ymd(i.due) === ymd(t)).map((i) => itemRow(x, i)));
  if (due.length) body += card("Due that day", rows(due), { cls: "wide" });
  if (t <= Date.now()) body += card("The house that day", rows([row({ to: link("power", "day", ymd(t)), icon: "bolt", title: "Power on this day", sub: "Grid, battery, geyser and cost" })]), { cls: "wide" });
  return { title: dayLong(t), crumb: "Calendar", body };
}

export function event({ args }) {
  const t = parseYmd(args[0]) ?? startOfDay(Date.now());
  const path = calPath(t, 1); const e = use(path); const cal = e.data;
  if (!cal) return { title: "Event", crumb: "Calendar", body: pending(e, path) };
  const ev = cal.events.find((x) => x.id === args[1]);
  if (!ev) return { title: "Event", crumb: "Calendar", body: empty("That event is not on the calendar any more.") };
  const name = cal.calendars.find((c) => c.id === ev.calendar)?.name || ev.calendar;
  const length = ev.allDay ? Math.round((ev.end - ev.start) / 86400000) : null;
  let body = value(dayLong(ev.start), ev.allDay ? "All day" : clock(ev.start), { lead: ev.allDay ? (length > 1 ? `${length} days, to ${dayShort(ev.end - 1)}` : "") : `until ${ymd(ev.end) === ymd(ev.start) ? clock(ev.end) : when(ev.end)}`, cls: "wide words" });
  body += card("Details", rows([
    row({ to: link("plan", "date", ymd(ev.start)), lead: `<span class="cbar" style="background:${calColor(ev.calendar)}"></span>`, title: name, sub: "Calendar · open this day" }),
    ...(ev.location ? [row({ icon: "home", title: ev.location, sub: "Where" })] : []),
  ]), { cls: "wide" });
  if (ev.description) body += pad(`<h2>Notes</h2><p class="prose">${esc(ev.description)}</p>`, "wide", "desc");
  return { title: ev.title, crumb: "Event", body };
}

// ---- lists -----------------------------------------------------------------
function itemRow(l, i) {
  const done = i.status === "completed";
  const check = `<button type="button" class="check" role="checkbox" aria-checked="${done}" aria-label="${done ? "Mark not done" : "Mark done"}: ${esc(i.summary)}" data-act="tick" data-list="${esc(l.id)}" data-uid="${esc(i.uid)}">${icon(done ? "check" : "circle")}</button>`;
  return `<li class="item${done ? " done" : ""}" data-key="${esc(i.uid)}">${check}<a class="row" href="${link("plan", "item", l.id, i.uid)}"><span class="t"><b>${esc(i.summary)}</b>${dueText(i) ? `<small class="${overdue(i) ? "over" : ""}">${esc(dueText(i))}</small>` : ""}</span>${chev}</a></li>`;
}

export function listScreen({ args }) {
  const e = lists(); const d = e.data;
  if (!d) return { title: "List", crumb: "Lists", body: pending(e, LISTS) };
  const l = d.lists.find((x) => x.id === args[0]);
  if (!l) return { title: "List", crumb: "Lists", body: empty("That list is not here.") };
  const open = l.items.filter((i) => i.status !== "completed"); const done = l.items.filter((i) => i.status === "completed");
  let body = l.error ? missing([l.name], LISTS) : "";
  body += value("Open", l.error ? "?" : num(open.length), { lead: open.filter(overdue).length ? `${open.filter(overdue).length} overdue.` : "" });
  body += `<section class="card wide" data-key="open">${open.length ? rows(open.map((i) => itemRow(l, i)), "Open items") : `<div class="body pad-top">${l.error ? "This list could not be read." : "Nothing open."}</div>`}
  <form class="add" data-list="${esc(l.id)}" autocomplete="off"><label class="sr" for="add-item">Add item to ${esc(l.name)}</label><input class="add-input" id="add-item" type="text" maxlength="200" placeholder="Add item" enterkeyhint="done" value="${esc(drafts.get(l.id) || "")}"><button type="submit" class="btn primary" aria-label="Add">${icon("plus")}</button></form></section>`;
  if (done.length) body += `<section class="card wide" data-key="done"><button type="button" class="row" data-act="done-list" data-list="${esc(l.id)}" aria-expanded="${openDone.has(l.id)}"><span class="t"><b>Completed (${done.length})</b></span>${icon("chev", openDone.has(l.id) ? "chev turn" : "chev")}</button>${openDone.has(l.id) ? rows(done.map((i) => itemRow(l, i)), "Completed items") : ""}</section>`;
  return { title: l.name, crumb: "Lists", body };
}

const dateValue = (t) => (t === null ? "" : ymd(t));
export function listItem({ args }) {
  const e = lists(); const d = e.data;
  if (!d) return { title: "Item", crumb: "Lists", body: pending(e, LISTS) };
  const l = d.lists.find((x) => x.id === args[0]);
  const i = l?.items.find((x) => x.uid === args[1]);
  if (!i) return { title: "Item", crumb: "Lists", body: empty("That item is not on the list any more.") };
  const done = i.status === "completed";
  const edit = edits.get(`${l.id}/${i.uid}`);
  let body = value("Status", done ? "Done" : "Open", { lead: dueText(i) || "No due date", cls: "wide words" });
  body += pad(`<form class="edit" data-list="${esc(l.id)}" data-uid="${esc(i.uid)}" novalidate><label for="ed-text">Title</label><input id="ed-text" class="field" type="text" maxlength="200" value="${esc(edit?.text ?? i.summary)}" enterkeyhint="done">
  <label for="ed-due">Due date</label><div class="tools"><input id="ed-due" class="field" type="date" value="${esc(edit?.due ?? dateValue(i.due))}" data-was="${dateValue(i.due)}">${i.due === null ? "" : btn("clear-due", "Clear date", { data: { list: l.id, uid: i.uid } })}</div>
  <div class="tools"><button type="submit" class="btn primary">Save</button>${btn("tick", done ? "Mark not done" : "Mark done", { data: { list: l.id, uid: i.uid } })}${btn("remove-item", "Delete item", { cls: "danger", data: { list: l.id, uid: i.uid } })}</div>${edit ? `<p class="prose" role="status">Not saved yet. Press Save to try again.</p>` : ""}</form>`, "wide", "edit");
  if (i.description) body += pad(`<h2>Notes</h2><p class="prose">${esc(i.description)}</p>`, "wide", "desc");
  body += card("In", rows([row({ to: link("plan", "list", l.id), icon: "list", title: l.name })]), { cls: "wide" });
  return { title: i.summary, crumb: l.name, body };
}

// Show the change, send it, put it back if the house says no.
async function write(id, action, body, change, done) {
  const undo = patch(LISTS, (d) => { const l = d.lists.find((x) => x.id === id); if (l && change) change(l); });
  try {
    await post(`/api/lists/${encodeURIComponent(id)}/${action}`, body);
    if (done) toast(done);
    refresh((k) => k === LISTS);
    return true;
  } catch (e) {
    undo();
    if (e.status !== 401) toast(e.message, true);
    return false;
  }
}
const find = (list, uid) => peek(LISTS)?.lists.find((x) => x.id === list)?.items.find((i) => i.uid === uid);

export const actions = {
  calendar: (el) => { const id = el.dataset.id; if (hidden.has(id)) hidden.delete(id); else hidden.add(id); refresh((k) => k === "none"); },
  days: (el) => { days = Number(el.dataset.n); refresh((k) => k === "none"); },
  "done-list": (el) => { const id = el.dataset.list; if (openDone.has(id)) openDone.delete(id); else openDone.add(id); refresh((k) => k === "none"); },
  tick: (el) => {
    const { list, uid } = el.dataset; const i = find(list, uid); if (!i) return;
    const status = i.status === "completed" ? "needs_action" : "completed";
    write(list, "update", { uid, status }, (l) => { const x = l.items.find((y) => y.uid === uid); x.status = status; x.completed = status === "completed" ? Date.now() : null; });
  },
  "clear-due": (el) => {
    const { list, uid } = el.dataset;
    const input = document.getElementById("ed-due");
    if (input) { input.value = ""; input.blur(); }
    write(list, "update", { uid, due: null }, (l) => { l.items.find((y) => y.uid === uid).due = null; }, "Date cleared");
  },
  "remove-item": (el) => {
    const { list, uid } = el.dataset; const i = find(list, uid); if (!i) return;
    confirmBox("Delete this item?", `“${i.summary}” will be removed from the list.`, "Delete", () => {
      const path = `plan/item/${list}/${uid}`;
      write(list, "remove", { uid }, (l) => { l.items = l.items.filter((x) => x.uid !== uid); }, "Deleted").then((ok) => { if (!ok) nav.restore(path); });
      nav.leave(path, link("plan", "list", list));
    }, true);
  },
};

export function submit(form) {
  if (form.classList.contains("add")) {
    const id = form.dataset.list; const input = form.querySelector("input"); const v = input.value.trim();
    if (!v) return input.focus();
    drafts.delete(id); input.value = ""; input.setAttribute("value", "");
    return write(id, "add", { summary: v, due: null }, (l) => { l.items.push({ uid: `new-${Date.now()}`, summary: v, status: "needs_action", due: null, description: null, completed: null }); }).then((ok) => {
      if (ok || drafts.get(id)) return;
      drafts.set(id, v); // what was typed comes back for another go
      const now = document.querySelector("form.add input");
      if (now && now.closest("form").dataset.list === id && !now.value) now.value = v;
    });
  }
  const { list, uid } = form.dataset; const i = find(list, uid); if (!i) return;
  const text = form.querySelector("#ed-text").value.trim(); const due = form.querySelector("#ed-due");
  if (!text || text.length > 200) return toast("Enter a title (200 characters at most).", true);
  const body = { uid };
  if (text !== i.summary) body.summary = text;
  if (due.value !== due.getAttribute("data-was")) body.due = due.value ? parseYmd(due.value) : null;
  if (Object.keys(body).length === 1) return toast("Nothing to save.");
  document.activeElement?.blur();
  const kept = { text, due: due.value };
  return write(list, "update", body, (l) => { const x = l.items.find((y) => y.uid === uid); if (body.summary) x.summary = body.summary; if ("due" in body) x.due = body.due; }, "Saved").then((ok) => {
    if (ok) edits.delete(editKey(form)); else { edits.set(editKey(form), kept); refresh((k) => k === "none"); }
  });
}
