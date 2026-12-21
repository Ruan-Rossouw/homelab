// The "are we on the grid?" payload. Pure functions of the HA state map, so
// the same code feeds Mieke's glance, the admin house view and the tests.
import { outageRuntimeMin } from "../../home-assistant/custom-cards/src/lib/panel-scene.js";

const onGridKnown = (states, p) => { const g = states[p.grid]; return !!g && g.state === "on"; };
const money = (s) => {
  const v = s && s.state !== "" ? Number(s.state) : NaN;
  if (!Number.isFinite(v)) return null;
  const u = s.attributes && s.attributes.unit_of_measurement;
  return `${u === "ZAR" ? "R " : u ? u + " " : ""}${v.toFixed(2)}`;
};
const num = (s) => {
  const v = s && Number(s.state);
  return s && s.state !== "" && Number.isFinite(v) ? v : null;
};

export function buildGlance(states, p, now = Date.now()) {
  const grid = states[p.grid];
  const soc = num(states[p.battery]);
  const flow = num(states[p.battery_power]); // + discharging, - charging
  let load = num(states[p.load_power]);
  // The inverter's backup-output sensor reads 0 while the grid is up, so work
  // the house load out the way the wall panel does: grid + battery + solar.
  const pv = num(states[p.pv_power]) ?? 0;
  if (!(load > 0) && onGridKnown(states, p)) {
    const home = (num(states[p.grid_from]) ?? 0) - (num(states[p.grid_to]) ?? 0) + (flow ?? 0) + pv;
    if (home > 0) load = Math.round(home);
  }
  if (!(load > 0) && flow > 0) load = flow;
  const known = !!grid && grid.state !== "unavailable" && grid.state !== "unknown";
  const onGrid = known ? grid.state === "on" : null;
  const run = onGrid === false
    ? outageRuntimeMin({
        soc, ah: num(states[p.battery_ah]), volts: num(states[p.battery_volts]),
        loadW: load, reservePct: p.battery_reserve_pct ?? 10,
        capacityWh: p.battery_kwh ? p.battery_kwh * 1000 : undefined,
      })
    : null;
  const since = grid && Date.parse(grid.last_changed);
  return {
    now,
    onGrid,                       // true | false | null (unknown)
    sinceMs: Number.isFinite(since) ? Math.max(0, now - since) : null,
    batteryPct: soc,
    charging: flow == null ? null : flow < -20,
    loadW: load,
    runtimeMin: run,
    solarW: num(states[p.pv_power]),
    gridCostToday: money(states[p.grid_cost]),
    stale: !known,
  };
}

// Everything the admin house view shows: the glance plus the raw numbers.
export function buildHouse(states, p, now = Date.now()) {
  const g = buildGlance(states, p, now);
  const n = (k) => num(states[p[k]]);
  return {
    ...g,
    details: {
      gridVolts: n("grid_volts"), gridFromW: n("grid_from"), gridToW: n("grid_to"),
      gridTodayKwh: n("grid_today_kwh"), exportTodayKwh: n("grid_export_today_kwh"),
      pvTodayKwh: n("pv_today_kwh"), batteryTempC: n("battery_temp"),
      batteryVolts: n("battery_volts"), batteryAh: n("battery_ah"), batteryPowerW: n("battery_power"),
      chargeTodayKwh: n("battery_charge_today"), dischargeTodayKwh: n("battery_discharge_today"),
      geyserW: n("geyser"), geyserOn: states[p.geyser_switch]?.state === "on",
      tariffBlock: states[p.tariff_block]?.state ?? null,
    },
    people: (p.people || []).map((id) => ({
      id, name: states[id]?.attributes?.friendly_name || id, state: states[id]?.state || "unknown",
    })),
  };
}
