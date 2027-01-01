// Every screen the app has, by tab. The first of each list is the tab itself.
export const SCREENS = {
  today: ["today", "today/attention", "today/weather", "today/weather/1798149600000"],
  power: ["power", "power/grid", "power/outage/cut-1797956400", "power/outage/cut-1790697600", "power/battery", "power/runtime", "power/tariff", "power/cost-month", "power/day/2026-12-17", "power/day/2026-12-24", "power/inverter", "power/solar",
    ...["total", "cost", "gcost", "kwh", "import", "gkwh", "charge", "discharge", "soc", "temp", "battw", "load", "gridw", "volts", "geyser", "invtemp"].map((m) => `power/${m}`)],
  control: ["control", "control/geyser", "control/music", "control/player/kitchen_homepod", "control/auto/printer_keep_alive_print", "control/auto/alert_power_cut", "control/script/music_play_where_it_was"],
  plan: ["plan", "plan/date/2026-12-24", "plan/date/2026-12-17", "plan/event/2026-12-24/cacbb88507d8f148", "plan/list/todo.reminders", "plan/list/todo.shopping_list", "plan/item/todo.reminders/r3"],
  system: ["system", "system/machine/mac", "system/machine/dell", "system/disk/dell-sdb", "system/container/mac/home-assistant", "system/container/dell/jellyfin", "system/job/backup", "system/job/security-scan",
    "system/metric/machine%3Amac%3Acpu", "system/metric/container%3Amac%3Aprometheus%3Amemory", "system/metric/disk%3Adell-sdb%3Aused", "system/containers", "system/activity", "system/uptime", "system/settings"],
};
