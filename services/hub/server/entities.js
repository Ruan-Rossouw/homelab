// The Home Assistant entities the app reads, by the hub's own names. A request
// never names an entity: it names a metric or an item, and this file says what
// that means. The tablet's panel.json supplies the ids the two share.
const L = "sensor.luxpower_inverter_";

export function entities(panel) {
  return {
    grid: panel.grid,
    soc: panel.battery,
    volts: panel.grid_volts,
    freq: `${L}grid_grid_frequency`,
    gridFrom: panel.grid_from,
    gridTo: panel.grid_to,
    pv: panel.pv_power,
    battPower: panel.battery_power,
    battTemp: panel.battery_temp,
    battVolts: panel.battery_volts,
    battAh: panel.battery_ah,
    cellMin: `${L}battery_bms_min_cell_temperature`,
    cellMax: `${L}battery_bms_max_cell_temperature`,
    chargeAllowed: "binary_sensor.luxpower_inverter_battery_bms_charge_allowed",
    dischargeAllowed: "binary_sensor.luxpower_inverter_battery_bms_discharge_allowed",
    chargeToday: panel.battery_charge_today,
    dischargeToday: panel.battery_discharge_today,
    importToday: panel.grid_today_kwh,
    costToday: panel.grid_cost,
    geyser: panel.geyser,
    geyserSwitch: panel.geyser_switch,
    geyserTimer: panel.geyser_timer,
    geyserSchedule: "schedule.geyser_schedule",
    geyserKwh: "sensor.utility_kitchen_geyser_energy_integral",
    geyserCost: "sensor.geyser_total_energy_cost",
    monthKwh: "sensor.total_grid_import_monthly",
    tariff: panel.tariff_block,
    rate: "sensor.tshwane_marginal_rate",
    faultText: `${L}active_fault_text`,
    warningText: `${L}active_warning_text`,
    inverterState: `${L}inverter_state`,
    inputType: `${L}ac_input_type`,
    radiator: `${L}radiator_temperature`,
    radiator2: `${L}radiator_temperature_2`,
    internal: `${L}internal_temperature`,
    runningTime: `${L}total_running_time`,
    pvTotal: `${L}pv_pv_energy_total`,
    sun: "sun.sun",
    weather: panel.weather,
  };
}
