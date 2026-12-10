(() => {
  // src/lib/energy-collection.js
  function collectionKey(config, hass) {
    const configuredKey = config.collection_key;
    if (configuredKey) {
      return `_${configuredKey}`;
    }
    if (hass?.panelUrl) {
      return `_energy_${hass.panelUrl}`;
    }
    return "_energy";
  }
  function attachToEnergyCollection(hass, config, onData, onWaiting) {
    const key = collectionKey(config, hass);
    const collection = hass.connection[key];
    if (!collection) {
      onWaiting();
      return void 0;
    }
    return collection.subscribe(onData);
  }

  // src/lib/tariff-block.js
  function computeBlock(blocks, kwh) {
    const finite = blocks.filter((b) => b.upto != null);
    const idx = finite.filter((b) => b.upto < kwh).length + 1;
    const block = blocks[idx - 1];
    const start = idx > 1 ? blocks[idx - 2].upto : 0;
    const end = block.upto;
    const left = end != null ? Math.max(end - kwh, 0) : null;
    const size = end != null ? end - start : null;
    const progress = size ? Math.min((kwh - start) / size * 100, 100) : null;
    const next = idx < blocks.length ? blocks[idx] : null;
    return {
      idx,
      rate: block.rate,
      start,
      end,
      left,
      progress,
      nextRate: next ? next.rate : null,
      rateStep: next ? next.rate - block.rate : null
    };
  }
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
        second: "numeric"
      }).formatToParts(date).map((p) => [p.type, p.value])
    );
    const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
    return asUtc - Math.floor(date.getTime() / 1e3) * 1e3;
  }
  function startOfMonth(year, month, timeZone) {
    const guess = Date.UTC(year, month, 1);
    const first = guess - tzOffsetMs(new Date(guess), timeZone);
    return new Date(guess - tzOffsetMs(new Date(first), timeZone));
  }
  function yearMonthIn(date, timeZone) {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric" }).formatToParts(date).map((p) => [p.type, p.value])
    );
    return { year: +parts.year, month: +parts.month - 1 };
  }
  function monthWindow(rangeEnd, timeZone, now = /* @__PURE__ */ new Date()) {
    const ref = rangeEnd ? new Date(rangeEnd.getTime() - 1) : now;
    const { year, month } = yearMonthIn(ref, timeZone);
    const monthStart = startOfMonth(year, month, timeZone);
    const monthEnd = startOfMonth(year, month + 1, timeZone);
    const upTo = rangeEnd && rangeEnd < monthEnd ? rangeEnd : monthEnd;
    return { monthStart, monthEnd, upTo };
  }
  function computeTransitions(points, blocks) {
    const byStart = /* @__PURE__ */ new Map();
    for (const p of points) {
      if (p.change == null) continue;
      byStart.set(p.start, (byStart.get(p.start) || 0) + p.change);
    }
    const limits = blocks.map((b, i) => ({ idx: i + 1, upto: b.upto })).filter((b) => b.upto != null);
    const out = [];
    let total = 0;
    let next = 0;
    for (const start of [...byStart.keys()].sort((a, b) => a - b)) {
      total += byStart.get(start);
      while (next < limits.length && total > limits[next].upto) {
        const entered = limits[next].idx + 1;
        out.push({ block: entered, rate: blocks[entered - 1].rate, at: start, atKwh: limits[next].upto });
        next++;
      }
    }
    return out;
  }

  // src/energy-tariff-block-card.js
  var TARIFF_ENTITY = "sensor.tshwane_tariff_block";
  var STYLES = `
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
    return (prefs.energy_sources || []).filter((source) => source.type === "grid").flatMap(
      (source) => source.flow_from ? source.flow_from.map((f) => f.stat_energy_from) : [source.stat_energy_from]
    ).filter(Boolean);
  }
  var EnergyTariffBlockCard = class extends HTMLElement {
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
        this._unsub = void 0;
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
        () => this._message("Waiting for an Energy date-selection card\u2026")
      );
    }
    async _update(data) {
      const blocks = this._hass.states[TARIFF_ENTITY]?.attributes?.blocks;
      if (!Array.isArray(blocks) || !blocks.length) {
        this._message(`${TARIFF_ENTITY} has no "blocks" attribute \u2014 copy the updated tshwane_tariff.yaml and reload templates.`);
        return;
      }
      const statIds = gridImportStatIds(data.prefs);
      if (!statIds.length) {
        this._message("No grid import source configured");
        return;
      }
      const timeZone = this._hass.locale?.time_zone === "server" ? this._hass.config.time_zone : Intl.DateTimeFormat().resolvedOptions().timeZone;
      const { monthStart, monthEnd, upTo } = monthWindow(data.end, timeZone);
      const seq = this._seq = (this._seq || 0) + 1;
      const topOfHour = /* @__PURE__ */ new Date();
      topOfHour.setMinutes(0, 0, 0);
      const hourlyEnd = upTo < topOfHour ? upTo : topOfHour;
      const query = (start, end, period) => this._hass.callWS({
        type: "recorder/statistics_during_period",
        start_time: start.toISOString(),
        end_time: end.toISOString(),
        statistic_ids: statIds,
        period,
        types: ["change"]
      });
      let results;
      try {
        results = await Promise.all([
          query(monthStart, hourlyEnd, "hour"),
          ...upTo > hourlyEnd ? [query(hourlyEnd, upTo, "5minute")] : []
        ]);
      } catch (err) {
        this._message("Could not load usage for this month");
        return;
      }
      if (seq !== this._seq) return;
      const points = [];
      for (const stats of results) {
        for (const id of statIds) points.push(...stats[id] || []);
      }
      const kwh = points.reduce((sum, p) => sum + (p.change || 0), 0);
      const transitions = computeTransitions(points, blocks);
      const b = computeBlock(blocks, kwh);
      const money = (n) => `R${n.toFixed(2)}`;
      this._titleEl.textContent = `Block ${b.idx} \xB7 ${money(b.rate)}/kWh`;
      if (b.left != null) {
        this._detailEl.textContent = `${b.left.toFixed(1)} kWh until block ${b.idx + 1} (${money(b.nextRate)}/kWh, +${money(b.rateStep)}).`;
        this._barRow.hidden = false;
        const pct = Math.round(b.progress);
        this._fillEl.style.width = `${pct}%`;
        this._fillEl.style.background = pct >= 90 ? "var(--error-color, #db4437)" : pct >= 70 ? "var(--warning-color, #ffa600)" : "var(--success-color, #43a047)";
        this._pctEl.textContent = `${pct}%`;
      } else {
        this._detailEl.textContent = "Top block: every extra kWh costs this rate.";
        this._barRow.hidden = true;
      }
      const locale = this._hass.locale?.language;
      const monthLabel = new Date((monthStart.getTime() + monthEnd.getTime()) / 2).toLocaleDateString(locale, {
        month: "long",
        year: "numeric",
        timeZone
      });
      const now = /* @__PURE__ */ new Date();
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
      const stamp = (ms) => new Date(ms).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone });
      const rows = [`<div class="h-row"><span>Block 1</span><span>from the 1st \xB7 R${blocks[0].rate.toFixed(2)}/kWh</span></div>`];
      for (const t of transitions) {
        rows.push(
          `<div class="h-row"><span>Block ${t.block}</span><span>${stamp(t.at)} \xB7 after ${t.atKwh} kWh \xB7 R${t.rate.toFixed(2)}/kWh</span></div>`
        );
      }
      this._historyEl.innerHTML = rows.join("");
    }
  };
  if (!customElements.get("energy-tariff-block-card")) {
    customElements.define("energy-tariff-block-card", EnergyTariffBlockCard);
  }
  window.customCards = window.customCards || [];
  window.customCards.push({
    type: "energy-tariff-block-card",
    name: "Energy Tariff Block Card",
    description: "Inclining-block tariff position for the month chosen in the Energy date picker."
  });
})();
