// Search across everything that has a screen of its own.
import { esc } from "../core/dom.js";
import { use, request } from "../core/api.js";
import { dayShort, ymd, startOfDay, clock } from "../core/format.js";
import { link, itemLink } from "../core/router.js";
import { sheet } from "../ui/dialog.js";
import { row } from "../ui/parts.js";

const PAGES = [
  ["Power cuts and grid history", "grid outage load shedding", link("power", "grid"), "Power"], ["Battery", "soc charge", link("power", "battery"), "Power"], ["Runtime what-if", "how long", link("power", "runtime"), "Power"],
  ["Tariff block", "price rate", link("power", "tariff"), "Money"], ["This month's cost", "money bill", link("power", "cost-month"), "Money"], ["Solar", "pv panels", link("power", "solar"), "Power"], ["Inverter health", "faults", link("power", "inverter"), "Power"],
  ["Geyser", "hot water timer", link("control", "geyser"), "Control"], ["Music", "speakers", link("control", "music"), "Control"], ["Weather", "forecast rain", link("today", "weather"), "Today"], ["Needs attention", "alerts problems", link("today", "attention"), "Today"],
  ["Activity", "events log history", link("system", "activity"), "System"], ["Containers", "docker", link("system", "containers"), "System"], ["Settings", "theme sign out", link("system", "settings"), "System"],
];
const KIND = { metric: "Graph", automation: "Automation", script: "Script", player: "Speaker", list: "List", machine: "Machine", disk: "Disk", container: "Container", job: "Job" };

export function openSearch() {
  let entries = PAGES.map(([title, words, to, sub]) => ({ title, words, to, sub }));
  const d = sheet('<h2 id="search-title">Search</h2><label class="sr" for="q">Search everything</label><input id="q" type="search" placeholder="Battery, backup, geyser…" autocomplete="off" autocapitalize="off" spellcheck="false"><p class="sr" role="status" id="q-count"></p><ul class="rows results" id="q-results"></ul><div class="tools end"><button type="button" class="btn" data-close>Close</button></div>');
  d.setAttribute("aria-labelledby", "search-title");
  const input = d.querySelector("#q");
  const show = () => {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hits = entries.filter((x) => words.every((w) => `${x.title} ${x.words || ""} ${x.sub}`.toLowerCase().includes(w))).slice(0, 40);
    d.querySelector("#q-results").innerHTML = hits.map((x) => row({ to: x.to, title: x.title, sub: x.sub })).join("") || '<li class="row">Nothing matches.</li>';
    d.querySelector("#q-count").textContent = words.length ? `${hits.length} results` : "";
  };
  input.addEventListener("input", show);
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); d.querySelector("#q-results a")?.click(); } });
  show(); input.focus();
  const add = (list) => { if (!d.isConnected) return; entries = entries.concat(list.filter((x) => x.to)); show(); };
  request("/api/items").then((r) => add(r.items.filter((i) => !/^(grid|battery|geyser|runtime|tariff|cost|inverter|solar|weather)$/.test(i.id)).map((i) => ({ title: i.title, words: i.id, to: itemLink(i.id), sub: i.host ? `${KIND[i.kind] || i.kind} · ${i.host}` : KIND[i.kind] || i.kind })))).catch(() => {});
  request("/api/system").then((s) => add((s.machines || []).flatMap((m) => [["cpu", "CPU"], ["memory", "memory"], ["disk", "system disk"], ["load", "load"], ["temp", "temperature temp"], ["netin", "network in"], ["netout", "network out"]].map(([k, l]) => ({ title: `${m.name === "dell" ? "Dell" : "Mac"} ${l.replace(/ temp$/, "")}`, words: l, to: link("system", "metric", `machine:${m.name}:${k}`), sub: "Graph" }))))).catch(() => {});
  request("/api/outages").then((r) => add(r.outages.map((o) => ({ title: `Power cut, ${dayShort(o.start)}`, words: "outage", to: link("power", "outage", o.id), sub: clock(o.start) })))).catch(() => {});
  request(`/api/calendar?from=${ymd(startOfDay(Date.now()))}&days=62`).then((r) => add(r.events.map((e) => ({ title: e.title, words: `event calendar ${e.location || ""}`, to: link("plan", "event", ymd(e.start), e.id), sub: `Event · ${dayShort(e.start)}` })))).catch(() => {});
}
