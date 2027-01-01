// Weather for the Home tab: the entity's current state plus hourly and daily
// forecasts. Home Assistant keeps forecasts out of the entity's attributes, so
// they are fetched by subscribing once (the same way the wall panel does it)
// and cached for ten minutes.
const LABELS = {
  sunny: "Sunny", "clear-night": "Clear", cloudy: "Cloudy", partlycloudy: "Partly cloudy", rainy: "Rainy",
  pouring: "Pouring", lightning: "Thunder", "lightning-rainy": "Thunderstorm", snowy: "Snow",
  "snowy-rainy": "Sleet", fog: "Fog", windy: "Windy", "windy-variant": "Windy", hail: "Hail", exceptional: "Exceptional",
};
export const conditionLabel = (c) => LABELS[c] || (c ? c.charAt(0).toUpperCase() + c.slice(1).replace(/[-_]/g, " ") : "Unknown");

const num = (v) => { if (v === null || v === undefined || v === "") return null; const n = Number(v); return Number.isFinite(n) ? n : null; };
const r1 = (v) => (v === null ? null : Math.round(v * 10) / 10);
const r0 = (v) => (v === null ? null : Math.round(v));

// Wind in whatever unit HA reports -> km/h.
const WIND = { "km/h": 1, "m/s": 3.6, mph: 1.609344, kn: 1.852, "ft/s": 1.09728 };
const kph = (v, unit) => { const n = num(v); return n === null ? null : Math.round(n * (WIND[unit] ?? 1)); };

function startOfLocalDay(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }

export function mapHourly(list, now, max = 24) {
  const out = [];
  for (const f of Array.isArray(list) ? list : []) {
    const t = Date.parse(f && f.datetime);
    const temp = num(f && f.temperature);
    if (!Number.isFinite(t) || temp === null || t < now - 3600000) continue; // the hour in progress is still useful
    out.push({ t, tempC: r1(temp), condition: String(f.condition || ""), rainPct: r0(num(f.precipitation_probability)) });
    if (out.length >= max) break;
  }
  return out;
}

export function mapDaily(list, now, max = 7) {
  const today = startOfLocalDay(now);
  const out = [];
  for (const f of Array.isArray(list) ? list : []) {
    const t0 = Date.parse(f && f.datetime);
    const hi = num(f && f.temperature);
    if (!Number.isFinite(t0) || hi === null) continue;
    const t = startOfLocalDay(t0);
    if (t < today) continue;
    out.push({ t, hiC: r1(hi), loC: r1(num(f.templow)), condition: String(f.condition || ""), rainPct: r0(num(f.precipitation_probability)) });
    if (out.length >= max) break;
  }
  return out;
}

export function buildWeather(state, forecasts, now = Date.now(), updatedAt = now) {
  if (!state || state.state === "unavailable" || state.state === "unknown") return { available: false };
  const a = state.attributes || {};
  return {
    available: true,
    condition: state.state, label: conditionLabel(state.state),
    tempC: r1(num(a.temperature)), feelsC: r1(num(a.apparent_temperature)),
    humidityPct: r0(num(a.humidity)), windKph: kph(a.wind_speed, a.wind_speed_unit),
    pressureHpa: r0(num(a.pressure)),
    hourly: mapHourly(forecasts && forecasts.hourly, now), daily: mapDaily(forecasts && forecasts.daily, now),
    updatedAt,
  };
}

export class Weather {
  constructor({ ha, entity, ttlMs = 10 * 60000 }) { Object.assign(this, { ha, entity, ttlMs, cache: null, inflight: null }); }

  async _forecasts() {
    const get = (type) => this.ha.subscribeOnce({ type: "weather/subscribe_forecast", forecast_type: type, entity_id: this.entity })
      .then((ev) => (ev && ev.forecast) || []).catch(() => null);
    const [hourly, daily] = await Promise.all([get("hourly"), get("daily")]);
    return { hourly, daily };
  }

  async get(now = Date.now()) {
    const state = this.entity && this.ha.states[this.entity];
    if (!state) return { available: false };
    if (!this.cache || now - this.cache.at > this.ttlMs) {
      this.inflight ||= this._forecasts().then((f) => {
        // A failed half keeps the old data rather than blanking the card.
        const old = this.cache ? this.cache.f : {};
        this.cache = { at: now, f: { hourly: f.hourly ?? old.hourly ?? [], daily: f.daily ?? old.daily ?? [] } };
      }).finally(() => { this.inflight = null; });
      try { await this.inflight; } catch { /* no forecast yet: still show the current weather */ }
    }
    return buildWeather(state, this.cache ? this.cache.f : {}, now, this.cache ? this.cache.at : now);
  }
}
