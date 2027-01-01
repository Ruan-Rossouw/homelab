// The app's feature routes (weather, calendar, lists, history, controls) as one
// object. The real one talks to Home Assistant and Prometheus; fixture mode
// uses the canned one from fixtures.js. Both have the same methods.
import { Weather } from "./weather.js";
import { Calendars } from "./calendar.js";
import { Lists } from "./lists.js";
import { Controls } from "./controls.js";
import { parseYmd } from "./time.js";
import { bad } from "./validate.js";

export function realFeatures({ ha, config, panel }) {
  const weather = new Weather({ ha, entity: panel.weather });
  const calendars = new Calendars({ ha, haUrl: config.haUrl, token: config.haToken });
  const lists = new Lists({ ha });
  const controls = new Controls({ ha });
  return {
    weather: () => weather.get(),
    calendar: (days, from) => calendars.get(days, Date.now(), from),
    lists: () => lists.get(),
    listAct: (entity, action, body) => lists.act(entity, action, body),
    controls: () => controls.get(),
    controlAct: (kind, body) => controls.act(kind, body),
  };
}

// ?days= for the calendar: 1..62, default 7.
export function parseDays(v) {
  if (v === null || v === undefined || v === "") return 7;
  if (!/^\d{1,2}$/.test(v) || Number(v) < 1 || Number(v) > 62) throw bad("days must be 1 to 62");
  return Number(v);
}
// ?from=YYYY-MM-DD: the first day to show; today when absent.
export function parseFrom(v) {
  if (v === null || v === undefined || v === "") return null;
  const t = parseYmd(v);
  if (t === null) throw bad("from must be a date, YYYY-MM-DD");
  return t;
}
