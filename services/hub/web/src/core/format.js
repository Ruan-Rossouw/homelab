const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const LDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const LMONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const p2 = (v) => String(v).padStart(2, "0");
export const clock = (t) => { const d = new Date(t); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
export const dayNum = (t) => { const d = new Date(t); return `${d.getDate()} ${MONTHS[d.getMonth()]}`; };
export const dayShort = (t) => `${DAYS[new Date(t).getDay()]} ${dayNum(t)}`;
export const dayLong = (t) => { const d = new Date(t); return `${LDAYS[d.getDay()]} ${d.getDate()} ${LMONTHS[d.getMonth()]}`; };
export const monthName = (t) => LMONTHS[new Date(t).getMonth()];
export const ymd = (t) => { const d = new Date(t); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
export const parseYmd = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null; };
export const startOfDay = (t, plus = 0) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + plus); return d.getTime(); };
// "today 14:05", "Tue 22 Dec 14:05"
export const when = (t, now = Date.now()) => {
  if (t === null || t === undefined) return "–";
  const diff = Math.round((startOfDay(t) - startOfDay(now)) / 86400000);
  const day = diff === 0 ? "Today" : diff === -1 ? "Yesterday" : diff === 1 ? "Tomorrow" : dayShort(t);
  return `${day} ${clock(t)}`;
};
// For the middle of a sentence: "today 10:00", but still "Sun 13 Dec 03:00".
export const midWhen = (t) => when(t).replace(/^(Today|Yesterday|Tomorrow)/, (w) => w.toLowerCase());
export const group = (s) => s.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
export function num(v, digits) {
  if (v === null || v === undefined || v === "") return "–";
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  const d = digits ?? (Math.abs(n) >= 100 || Number.isInteger(n) ? 0 : Math.abs(n) >= 10 ? 1 : 2);
  const [i, f] = Math.abs(n).toFixed(d).split(".");
  const trimmed = f ? f.replace(/0+$/, "") : "";
  return `${n < 0 && +n.toFixed(d) !== 0 ? "−" : ""}${group(i)}${trimmed ? "." + trimmed : ""}`;
}
export function money(v) {
  if (v === null || v === undefined) return "–";
  const [i, f] = Math.abs(v).toFixed(Math.abs(v) < 100 ? 2 : 0).split(".");
  return `${v < 0 ? "−" : ""}R${group(i)}${f ? "." + f : ""}`;
}
export function size(bytes) {
  if (bytes === null || bytes === undefined) return "–";
  if (bytes >= 1e12) return `${num(bytes / 1e12, 1)} TB`;
  if (bytes >= 1e9) return `${num(bytes / 1e9, 0)} GB`;
  return `${num(bytes / 1e6, 0)} MB`;
}
// minutes -> "4 h 37", "45 min", "2 d 3 h"
export function dur(min) {
  if (min === null || min === undefined) return "–";
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  if (m < 48 * 60) return `${Math.floor(m / 60)} h${m % 60 ? ` ${p2(m % 60)}` : ""}`;
  return `${Math.floor(m / 1440)} d ${Math.floor((m % 1440) / 60)} h`;
}
export function countdown(ms) {
  const s = Math.max(0, Math.round(ms / 1000)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${p2(m)}` : m}:${p2(s % 60)}`;
}
// value with its unit, as text
export function val(v, unit) {
  if (v === null || v === undefined || v === "") return "–";
  if (unit === "time") return when(v);
  if (unit === "bytes") return size(v);
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (unit === "R") return money(v);
  if (typeof v !== "number") return String(v);
  if (!unit) return num(v);
  return unit === "%" || unit === "°" ? `${num(v)}${unit}` : `${num(v)} ${unit}`;
}
export const cap = (s) => { const t = String(s ?? "").replace(/[_-]+/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
export const plural = (n, word) => `${num(n)} ${word}${n === 1 ? "" : "s"}`;
