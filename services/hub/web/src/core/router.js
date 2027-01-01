// Hash routes: #/<tab>[/<screen>[/<args>]]?r=&o=&c=&t=. Range and view choices
// live in the query and replace history; drill-downs push.
import { enc } from "./dom.js";
export const TABS = ["today", "power", "control", "plan", "system"];
const OLD = { home: "today", house: "control", machines: "system" };

export const route = () => parse(location.hash);
export function parse(hash) {
  const raw = hash.replace(/^#\/?/, "");
  const [path, query] = raw.split("?");
  const parts = path.split("/").filter(Boolean).map((p) => { try { return decodeURIComponent(p); } catch { return p; } });
  const first = OLD[parts[0]] || parts[0];
  const tab = TABS.includes(first) ? first : "today";
  const rest = TABS.includes(first) ? parts.slice(1) : [];
  return { tab, screen: rest[0] || null, args: rest.slice(1), path: [tab, ...rest].join("/"), q: new URLSearchParams(query || "") };
}
export const link = (...parts) => "#/" + parts.map(enc).join("/");
export function withQuery(extra) {
  const r = route();
  for (const [k, v] of Object.entries(extra)) if (v === null || v === "") r.q.delete(k); else r.q.set(k, v);
  const q = r.q.toString();
  return `#/${r.path.split("/").map(enc).join("/")}${q ? "?" + q : ""}`;
}
export function itemLink(id) {
  const [kind, ...rest] = String(id ?? "").split(":");
  const key = rest.join(":");
  const plain = { grid: ["power", "grid"], battery: ["power", "battery"], geyser: ["control", "geyser"], runtime: ["power", "runtime"], tariff: ["power", "tariff"], cost: ["power", "cost-month"], inverter: ["power", "inverter"], solar: ["power", "solar"], weather: ["today", "weather"] };
  if (!rest.length) return plain[kind] ? link(...plain[kind]) : null;
  if (kind === "series") return link("power", key);
  if (kind === "outage") return link("power", "outage", key);
  if (kind === "machine" || kind === "disk" || kind === "job") return link("system", kind, key);
  if (kind === "container") return link("system", "container", ...rest);
  if (kind === "list") return link("plan", "list", key);
  if (kind === "automation") return link("control", "auto", key);
  if (kind === "script" || kind === "player") return link("control", kind, key);
  return null;
}
