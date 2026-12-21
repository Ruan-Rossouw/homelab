// The wall tablet: the existing wall-panel card, unchanged, fed by the hub
// instead of by Home Assistant's own frontend. The card only needs a `hass`
// object (states, callService, callWS, hassUrl), so that is all we build.
import "../home-assistant/custom-cards/src/wall-panel-card.js";

const hass = {
  states: {},
  hassUrl: (p) => p, // artwork paths are already rewritten to /api/hass/proxy/...
  callService: (domain, service, data, target) => post("/api/hass/service", { domain, service, data, target }),
  callWS: (msg) => post("/api/hass/ws", msg),
};
function post(url, body) {
  return fetch(url, { method: "POST", headers: { "Content-Type": "application/json", "X-Hub": "1" }, body: JSON.stringify(body) })
    .then((r) => r.json().then((j) => { if (!r.ok) throw new Error(j.error || r.status); return j; }));
}

let card = null;
function push() {
  if (!card) return;
  hass.states = Object.assign({}, hass.states); // a new object each time, as HA does
  card.hass = hass;
}
function connect(panel) {
  const es = new EventSource("/api/hass/stream" + location.search);
  es.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === "reset") {
      hass.states = Object.fromEntries(m.s.map((s) => [s.entity_id, s]));
      if (m.panel && !card) {
        card = document.createElement("wall-panel-card");
        card.setConfig(m.panel);
        document.body.appendChild(card);
      }
    } else if (m.t === "state") hass.states[m.s.entity_id] = m.s;
    push();
  };
  // EventSource reconnects by itself; the card keeps its last states meanwhile.
}
connect();
