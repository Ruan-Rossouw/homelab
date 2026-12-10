// Pure tariff-block maths for energy-tariff-block-card.js (kept free of DOM so it can be tested).

// Which block `kwh` falls in, given the shared table. `upto` is the
// cumulative monthly kWh at which a block ends (null = no limit). Same
// rule as packages/tshwane_tariff.yaml: you move up a block once usage is
// strictly past a limit.
export function computeBlock(blocks, kwh) {
  const finite = blocks.filter((b) => b.upto != null);
  const idx = finite.filter((b) => b.upto < kwh).length + 1;
  const block = blocks[idx - 1];
  const start = idx > 1 ? blocks[idx - 2].upto : 0;
  const end = block.upto;
  const left = end != null ? Math.max(end - kwh, 0) : null;
  const size = end != null ? end - start : null;
  const progress = size ? Math.min(((kwh - start) / size) * 100, 100) : null;
  const next = idx < blocks.length ? blocks[idx] : null;
  return {
    idx,
    rate: block.rate,
    start,
    end,
    left,
    progress,
    nextRate: next ? next.rate : null,
    rateStep: next ? next.rate - block.rate : null,
  };
}

// Offset (ms) of `timeZone` from UTC at the instant `date`.
function tzOffsetMs(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

// Midnight at the start of month `month` (0-based, may overflow into the
// next year) in `timeZone`, as an absolute Date.
function startOfMonth(year, month, timeZone) {
  const guess = Date.UTC(year, month, 1);
  const first = guess - tzOffsetMs(new Date(guess), timeZone);
  // Re-check at the corrected instant in case a DST change sits in between.
  return new Date(guess - tzOffsetMs(new Date(first), timeZone));
}

function yearMonthIn(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric" })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  return { year: +parts.year, month: +parts.month - 1 };
}

// The calendar month the selected range "belongs to": the month of its
// last moment (so a Dec 1–Dec 5 pick, or a whole-December pick, is
// December; a year pick shows the year's final month). With no end the
// range is open-ended, i.e. up to now. Month boundaries are midnight in
// `timeZone` (the zone the Energy dashboard itself is showing), not the
// browser's, so the 1st always lines up with the picker.
export function monthWindow(rangeEnd, timeZone, now = new Date()) {
  const ref = rangeEnd ? new Date(rangeEnd.getTime() - 1) : now;
  const { year, month } = yearMonthIn(ref, timeZone);
  const monthStart = startOfMonth(year, month, timeZone);
  const monthEnd = startOfMonth(year, month + 1, timeZone);
  const upTo = rangeEnd && rangeEnd < monthEnd ? rangeEnd : monthEnd;
  return { monthStart, monthEnd, upTo };
}

// When the month's running total crossed into each higher block.
// `points` are [{ start, change }] (start in ms, any order, duplicates
// from several sources are summed); `blocks` is the shared tariff table.
// Returns one entry per block entered, in order:
//   { block: 2, rate, at: <start ms of the bucket that took usage past the
//     limit>, atKwh: <the limit that was crossed> }
// Block 1 is not listed: you start the month in it.
export function computeTransitions(points, blocks) {
  const byStart = new Map();
  for (const p of points) {
    if (p.change == null) continue;
    byStart.set(p.start, (byStart.get(p.start) || 0) + p.change);
  }
  const limits = blocks.map((b, i) => ({ idx: i + 1, upto: b.upto })).filter((b) => b.upto != null);
  const out = [];
  let total = 0;
  let next = 0; // index into `limits` of the next limit to cross
  for (const start of [...byStart.keys()].sort((a, b) => a - b)) {
    total += byStart.get(start);
    // One bucket can in principle cross several limits.
    while (next < limits.length && total > limits[next].upto) {
      const entered = limits[next].idx + 1;
      out.push({ block: entered, rate: blocks[entered - 1].rate, at: start, atKwh: limits[next].upto });
      next++;
    }
  }
  return out;
}
