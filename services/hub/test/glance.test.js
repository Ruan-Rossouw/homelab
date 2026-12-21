import { test } from "node:test";
import assert from "node:assert/strict";
import { buildGlance } from "../server/glance.js";

const p = { grid: "g", battery: "b", battery_power: "bp", load_power: "l", pv_power: "pv", battery_kwh: 3.6, grid_cost: "gc" };
const st = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { state: String(v), last_changed: new Date(Date.now() - 600000).toISOString() }]));

test("on the grid: no runtime estimate", () => {
  const g = buildGlance(st({ g: "on", b: 90, bp: -300, l: 500, pv: 0 }), p);
  assert.equal(g.onGrid, true); assert.equal(g.runtimeMin, null); assert.equal(g.charging, true);
});
test("power cut: runtime from battery size and load", () => {
  const g = buildGlance(st({ g: "off", b: 60, bp: 1000, l: 1000, pv: 0 }), p);
  assert.equal(g.onGrid, false);
  assert.equal(g.runtimeMin, Math.round(3600 * 0.5 / 1000 * 60)); // (60-10)% of 3.6 kWh at 1 kW
});
test("unavailable grid sensor means unknown, not off", () => {
  const g = buildGlance(st({ g: "unavailable", b: 60 }), p);
  assert.equal(g.onGrid, null); assert.equal(g.stale, true);
});
test("missing entities never throw", () => {
  const g = buildGlance({}, p);
  assert.equal(g.onGrid, null); assert.equal(g.batteryPct, null);
});

test("cost is formatted with the currency and two decimals", () => {
  const s = st({ g: "on", b: 90, gc: "12.65038" });
  s.gc.attributes = { unit_of_measurement: "ZAR" };
  assert.equal(buildGlance(s, p).gridCostToday, "R 12.65");
  assert.equal(buildGlance(st({ g: "on", gc: "unknown" }), p).gridCostToday, null);
});

test("on the grid, house load is worked out when the backup output reads 0", () => {
  const q = { ...p, grid_from: "gf", grid_to: "gt" };
  const g = buildGlance(st({ g: "on", b: 90, bp: -200, l: 0, pv: 1000, gf: 800, gt: 0 }), q);
  assert.equal(g.loadW, 1600); // 800 from grid + 1000 solar - 200 into the battery
});
