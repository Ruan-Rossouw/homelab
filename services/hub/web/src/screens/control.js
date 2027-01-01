// Control: geyser, music, scripts and automations.
import { esc } from "../core/dom.js";
import { use, peek } from "../core/api.js";
import { clock, when, midWhen, dayShort, num, money, val, cap, ymd, dur } from "../core/format.js";
import { link } from "../core/router.js";
import { row, splitRow, rows, card, tag, value, kpis, note, pad, pending, missing, empty, btn, toggle } from "../ui/parts.js";
import { chart, bucketLabels } from "../ui/charts.js";
import { tapeCard } from "./common.js";
import { controls, geyserRow, timerPanel, playerRow, musicCard, busy } from "./controls.js";
import { eventsCard } from "./item.js";

export function control({ filter }) {
  const e = controls(); const c = e.data;
  if (!c) return { title: "Control", crumb: "Things you can change", body: pending(e, "/api/controls") };
  const g = peek("/api/geyser") || use("/api/geyser", 120000).data;
  let body = e.error ? `<div class="wide banner">${esc(e.error.message)}</div>` : "";
  const next = g?.now.nextScheduled ? midWhen(g.now.nextScheduled) : "";
  body += card("Geyser", `${rows([geyserRow(c, { next })])}<div class="body">${timerPanel(c, g?.boost)}</div>`, { to: link("control", "geyser"), more: "History", cls: "tone-geyser" });
  body += musicCard(c);
  if (c.scripts?.length) body += card("Scripts", rows(c.scripts.map((s) => splitRow({ key: s.id, to: link("control", "script", s.id.split(".")[1]), icon: "play", title: s.name, sub: "Script" }, btn("script", "Run", { data: { id: s.id, name: s.name }, aria: `Run ${s.name}` })))));
  if (c.automations?.length) {
    const q = filter.trim().toLowerCase();
    const list = c.automations.filter((a) => !q || `${a.name} ${a.id}`.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
    const items = list.map((a) => splitRow(
      { key: a.id, to: link("control", "auto", a.id.split(".")[1]), title: a.name, sub: a.locked ? "Locked in the app" : a.presence ? "Run times are not shown" : `Last ran ${a.lastTriggered ? midWhen(a.lastTriggered) : "never"}` },
      a.locked ? `<span class="locked">${tag("", "lock", a.on ? "On" : "Off")}</span>` : toggle(a.on, a.name, "automation", { data: { id: a.id, name: a.name } }),
    ));
    body += card("Automations", `<div class="body"><label class="sr" for="auto-search">Search automations</label><input id="auto-search" data-filter type="search" placeholder="Search automations" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(filter)}"></div>${list.length ? rows(items, "Automations") : `<div class="body">No automations match “${esc(filter)}”.</div>`}${c.automations.some((a) => a.locked) ? '<p class="note body">Locked ones protect the house (alerts, battery, panel) and cannot be changed here.</p>' : ""}`, { cls: "wide" });
  }
  return { title: "Control", crumb: "Things you can change", body };
}

export function geyser() {
  const path = "/api/geyser"; const e = use(path); const g = e.data;
  const c = controls().data;
  if (!g) return { title: "Geyser", crumb: "Control", body: pending(e, path) };
  const n = g.now; const noPower = n.hasPower === false;
  const on = c ? c.geyser.on : n.on;
  const power = noPower || !on ? 0 : n.powerW;
  let body = value(noPower ? "No power" : !on ? "Off" : power > 100 ? "Heating" : "On, not heating", num((power || 0) / 1000, 1), { unit: "kW", lead: noPower ? "The geyser is on its own grid feed: it has no power in a power cut." : n.nextScheduled ? `Next scheduled: ${midWhen(n.nextScheduled)}.` : "", tags: noPower ? tag("warn", "warn", "Power cut") : "" });
  body += card("Switch and timer", `${rows([geyserRow(c, { to: null })])}<div class="body">${c ? timerPanel(c, g.boost) : ""}</div>`, { cls: "wide" });
  const tl = use("/api/timeline?hours=24").data;
  if (tl) body += tapeCard("geyser-tape", tl, "Last 24 hours", link("power", "day", ymd(tl.to)));
  if (g.days?.length) {
    body += card("Energy per day", `<div class="body">${chart("geyser-days", { type: "bar", unit: "kWh", color: "geyser", day: true, label: "Geyser energy per day, 30 days", points: g.days.map((x) => ({ t: x.t, v: x.heatingMin === null ? null : x.kwh, partial: x.partial, ...bucketLabels(x.t, "day") })) })}</div>`, { cls: "wide", to: link("power", "gkwh"), more: "History" });
    const have = g.days.filter((x) => x.heatingMin !== null);
    const sum = (k) => have.reduce((a, x) => a + (x[k] || 0), 0);
    const usual = (g.usualHours || []).map((v, h) => [v, h]).filter(([v]) => v > 0).sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, h]) => h).sort((a, b) => a - b);
    body += kpis([
      [`Energy, ${have.length} days`, val(Math.round(sum("kwh") * 10) / 10, "kWh"), "", link("power", "gkwh")],
      [`Cost, ${have.length} days`, money(sum("cost")), "", link("power", "gcost")],
      ["Heating time", dur(sum("heatingMin")), `in ${have.length} days`, link("power", "geyser")],
      ["Usual times", usual.length ? usual.map((h) => `${String(h).padStart(2, "0")}h`).join(", ") : "–", "when it mostly heats"],
    ]);
  }
  if (g.log?.length) body += card("Switched", rows(g.log.slice(0, 12).map((x) => row({ key: x.t, to: link("power", "day", ymd(x.t)), icon: "flame", title: x.on ? "Switched on" : "Switched off", sub: [when(x.t), x.by].filter(Boolean).join(" · ") }))), { cls: "half" });
  const autos = c?.automations.filter((a) => /geyser/i.test(`${a.id} ${a.name}`)) || [];
  if (autos.length) body += card("Schedule and automations", rows(autos.map((a) => row({ key: a.id, to: link("control", "auto", a.id.split(".")[1]), icon: "toggle", title: a.name, sub: `${a.locked ? "Locked · " : ""}${a.on ? "On" : "Off"}` }))), { cls: "half" });
  body += note(g.note);
  return { title: "Geyser", crumb: "Control", body };
}

export function music() {
  const e = controls(); const c = e.data;
  if (!c) return { title: "Music", crumb: "Control", body: pending(e, "/api/controls") };
  return { title: "Music", crumb: "Control", body: c.music.length ? card("Speakers", rows(c.music.map((p) => playerRow(p))), { cls: "wide" }) : empty("No speakers found.") };
}

export function player({ args }) {
  const e = controls(); const c = e.data;
  if (!c) return { title: "Speaker", crumb: "Music", body: pending(e, "/api/controls") };
  const p = c.music.find((x) => x.id === `media_player.${args[0]}`);
  if (!p) return { title: "Speaker", crumb: "Music", body: empty("That speaker is not here.") };
  const playing = p.state === "playing";
  let body = value(playing ? "Now playing" : cap(p.state), p.title || (playing ? "Playing" : "Nothing"), { lead: p.artist || "", cls: "wide words" });
  body += pad(playerRow(p, { transport: true }), "wide", "transport");
  body += eventsCard(`player:${args[0]}`, "Recently played", "Nothing recorded lately.");
  body += note("Recently played goes back about 10 days.");
  return { title: p.name, crumb: "Music", body };
}
