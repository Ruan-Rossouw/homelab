// Local-time helpers. The process runs in the house's time zone (TZ in
// compose.yml), which is also Home Assistant's, so its day and month buckets
// line up with ours.
export const MIN = 60000;
export const HOUR = 3600000;
export const DAY = 86400000;

export const dayStart = (ms, plus = 0) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + plus); return d.getTime(); };
export const monthStart = (ms, plus = 0) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); d.setDate(1); d.setMonth(d.getMonth() + plus); return d.getTime(); };
export const hourStart = (ms) => { const d = new Date(ms); d.setMinutes(0, 0, 0); return d.getTime(); };
const pad = (n) => String(n).padStart(2, "0");
export const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
// "YYYY-MM-DD" -> local midnight, or null.
export function parseYmd(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ""));
  if (!m) return null;
  const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime();
  return ymd(t) === s ? t : null;
}
export const round = (v, d = 2) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
export const sum = (a) => a.reduce((x, y) => x + (Number.isFinite(y) ? y : 0), 0);
export const num = (v) => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
