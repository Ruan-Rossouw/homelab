// Energy Tariff Block Card
//
// Shows which inclining-block tariff block the grid usage is in, how far
// through it, and how much is left before the next one — for whichever
// month the Energy dashboard's date-picker has selected.
//
// Replaces a markdown card + gauge that read sensor.tshwane_tariff_block /
// sensor.tshwane_block_progress. Those sensors only ever describe the
// *current calendar month*, so they could not follow the date-picker.
//
// How it follows the picker (same approach as every card in this
// directory, see ../CLAUDE.md): attach to the shared energy collection and
// use data.end to decide which month to show. The tariff is cumulative
// per calendar month, so the picked range itself is not enough (a single
// day's usage says nothing about the block) — the card fetches the grid
// import from the 1st of that month up to the end of the selected range
// and works out the block from that. Pick a whole month and you get that
// month's final block; pick a day or week and you get the block you had
// reached by the end of it.
//
// The tariff table is NOT duplicated here: it is read from the `blocks`
// attribute of sensor.tshwane_tariff_block, which comes from the single
// table in packages/tshwane_tariff.yaml.
//
// This file is compiled by esbuild (see ../package.json) — edit this
// source, not the generated ../energy-tariff-block-card.js.

import { attachToEnergyCollection } from "./lib/energy-collection.js";
import { computeBlock, computeTransitions, monthWindow } from "./lib/tariff-block.js";

const TARIFF_ENTITY = "sensor.tshwane_tariff_block";

const STYLES = `
  :host { display: flex; height: 100%; }
  ha-card {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 6px;
    padding: 16px;
    min-height: 0;
  }
  .title {
    font-size: var(--ha-font-size-l, 16px);
    font-weight: var(--ha-font-weight-medium, 500);
    color: var(--primary-text-color);
  }
  .detail, .period {
    font-size: var(--ha-font-size-s, 12px);
    color: var(--primary-text-color);
    line-height: 1.4;
  }
  .period { color: var(--secondary-text-color); }
  .bar-row { display: flex; align-items: center; gap: 10px; }
  .bar {
    flex: 1;
    height: 10px;
    border-radius: 5px;
    background: var(--divider-color, rgba(127,127,127,0.3));
    overflow: hidden;
  }
  .bar-fill { height: 100%; border-radius: 5px; transition: width 0.3s; }
  .pct {
    font-size: var(--ha-font-size-s, 12px);
    color: var(--primary-text-color);
    min-width: 3em;
    text-align: right;
  }
  .history {
    margin-top: 6px;
    padding-top: 8px;
    border-top: 1px solid var(--divider-color);
    font-size: var(--ha-font-size-s, 12px);
    color: var(--primary-text-color);
  }
  .h-row { display: flex; justify-content: space-between; gap: 12px; line-height: 1.6; }
  .h-row span:last-child { color: var(--secondary-text-color); text-align: right; }
  .bar-row[hidden] { display: none; }
  .message { color: var(--secondary-text-color); font-size: 0.9rem; }
`;

function gridImportStatIds(prefs) {
  return (prefs.energy_sources || [])
    .filter((source) => source.type === "grid")
    .flatMap((source) =>
      source.flow_from ? source.flow_from.map((f) => f.stat_energy_from) : [source.stat_energy_from]
    )
    .filter(Boolean);
}

class EnergyTariffBlockCard extends HTMLElement {
  setConfig(config) {
    this._config = config || {};
    if (!this.shadowRoot) {
      this.attachShadow({ mode: "open" });
      this.shadowRoot.innerHTML = `
        <style>${STYLES}</style>
        <ha-card>
          <div class="title"></div>
          <div class="detail"></div>
          <div class="bar-row"><div class="bar"><div class="bar-fill"></div></div><div class="pct"></div></div>
          <div class="period"></div>
          <div class="history"></div>
        </ha-card>
      `;
    }
    const root = this.shadowRoot;
    this._titleEl = root.querySelector(".title");
    this._detailEl = root.querySelector(".detail");
    this._barRow = root.querySelector(".bar-row");
    this._fillEl = root.querySelector(".bar-fill");
    this._pctEl = root.querySelector(".pct");
    this._periodEl = root.querySelector(".period");
    this._historyEl = root.querySelector(".history");
    this._attachToCollection();
  }

  set hass(hass) {
    this._hass = hass;
    this._attachToCollection();
  }

  connectedCallback() {
    this._connected = true;
    this._attachToCollection();
  }

  disconnectedCallback() {
    this._connected = false;
    if (this._unsub) {
      this._unsub();
      this._unsub = undefined;
    }
  }

  getCardSize() {
    return 3;
  }

  getLayoutOptions() {
    return { grid_columns: 4, grid_rows: 3, grid_min_columns: 2 };
  }

  _message(text) {
    this._titleEl.textContent = "";
    this._detailEl.textContent = text;
    this._barRow.hidden = true;
    this._periodEl.textContent = "";
    this._historyEl.textContent = "";
  }

  _attachToCollection() {
    if (!this._hass || !this._connected || this._unsub) return;
    this._unsub = attachToEnergyCollection(
      this._hass,
      this._config,
      (data) => this._update(data),
      () => this._message("Waiting for an Energy date-selection card…")
    );
  }

  async _update(data) {
    const blocks = this._hass.states[TARIFF_ENTITY]?.attributes?.blocks;
    if (!Array.isArray(blocks) || !blocks.length) {
      this._message(`${TARIFF_ENTITY} has no "blocks" attribute — copy the updated tshwane_tariff.yaml and reload templates.`);
      return;
    }
    const statIds = gridImportStatIds(data.prefs);
    if (!statIds.length) {
      this._message("No grid import source configured");
      return;
    }

    const timeZone =
      this._hass.locale?.time_zone === "server"
        ? this._hass.config.time_zone
        : Intl.DateTimeFormat().resolvedOptions().timeZone;
    const { monthStart, monthEnd, upTo } = monthWindow(data.end, timeZone);
    const seq = (this._seq = (this._seq || 0) + 1);
    // Hourly statistics only exist for completed hours, so the hour in
    // progress comes from the 5-minute statistics instead — otherwise the
    // total would lag the live sensor by up to an hour of usage.
    const topOfHour = new Date();
    topOfHour.setMinutes(0, 0, 0);
    const hourlyEnd = upTo < topOfHour ? upTo : topOfHour;
    const query = (start, end, period) =>
      this._hass.callWS({
        type: "recorder/statistics_during_period",
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        statistic_ids: statIds,
        period,
        types: ["change"],
      });
    let results;
    try {
      results = await Promise.all([
        query(monthStart, hourlyEnd, "hour"),
        ...(upTo > hourlyEnd ? [query(hourlyEnd, upTo, "5minute")] : []),
      ]);
    } catch (err) {
      this._message("Could not load usage for this month");
      return;
    }
    // A newer date selection arrived while this request was in flight.
    if (seq !== this._seq) return;

    const points = [];
    for (const stats of results) {
      for (const id of statIds) points.push(...(stats[id] || []));
    }
    const kwh = points.reduce((sum, p) => sum + (p.change || 0), 0);
    const transitions = computeTransitions(points, blocks);

    const b = computeBlock(blocks, kwh);
    const money = (n) => `R${n.toFixed(2)}`;
    this._titleEl.textContent = `Block ${b.idx} · ${money(b.rate)}/kWh`;

    if (b.left != null) {
      this._detailEl.textContent =
        `${b.left.toFixed(1)} kWh until block ${b.idx + 1} ` +
        `(${money(b.nextRate)}/kWh, +${money(b.rateStep)}).`;
      this._barRow.hidden = false;
      const pct = Math.round(b.progress);
      this._fillEl.style.width = `${pct}%`;
      this._fillEl.style.background =
        pct >= 90 ? "var(--error-color, #db4437)" : pct >= 70 ? "var(--warning-color, #ffa600)" : "var(--success-color, #43a047)";
      this._pctEl.textContent = `${pct}%`;
    } else {
      this._detailEl.textContent = "Top block: every extra kWh costs this rate.";
      this._barRow.hidden = true;
    }

    const locale = this._hass.locale?.language;
    // Label from the middle of the month so no zone can tip it into a neighbour.
    const monthLabel = new Date((monthStart.getTime() + monthEnd.getTime()) / 2).toLocaleDateString(locale, {
      month: "long",
      year: "numeric",
      timeZone,
    });
    const now = new Date();
    const isCurrentMonth = now >= monthStart && now < monthEnd;
    const wholeMonth = data.end && data.end >= monthEnd;
    let when;
    if (isCurrentMonth && (!data.end || data.end > now)) {
      when = `so far this month (${monthLabel})`;
    } else if (wholeMonth) {
      when = `in ${monthLabel}`;
    } else {
      const lastDay = new Date(data.end.getTime() - 1).toLocaleDateString(locale, { day: "numeric", month: "short", timeZone });
      when = `in ${monthLabel}, up to ${lastDay}`;
    }
    this._periodEl.textContent = `${kwh.toFixed(1)} kWh used ${when}`;

    // History of block changes within that month, as of the end of the range.
    const stamp = (ms) =>
      new Date(ms).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone });
    const rows = [`<div class="h-row"><span>Block 1</span><span>from the 1st · R${blocks[0].rate.toFixed(2)}/kWh</span></div>`];
    for (const t of transitions) {
      rows.push(
        `<div class="h-row"><span>Block ${t.block}</span><span>${stamp(t.at)} · after ${t.atKwh} kWh · R${t.rate.toFixed(2)}/kWh</span></div>`
      );
    }
    this._historyEl.innerHTML = rows.join("");
  }
}

if (!customElements.get("energy-tariff-block-card")) {
  customElements.define("energy-tariff-block-card", EnergyTariffBlockCard);
}

window.customCards = window.customCards || [];
window.customCards.push({
  type: "energy-tariff-block-card",
  name: "Energy Tariff Block Card",
  description: "Inclining-block tariff position for the month chosen in the Energy date picker.",
});
