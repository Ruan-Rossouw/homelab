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

// Tells the hub this page is up and connected. Home Assistant restarts the
// panel's app when these stop while the screen is on.
function beat() {
  if (stream.readyState === 1) post("/api/hass/beat", {}).catch(() => {});
}

let card = null;
let stream = null;
function push() {
  if (!card) return;
  hass.states = Object.assign({}, hass.states); // a new object each time, as HA does
  card.hass = hass;
}
function connect() {
  const es = new EventSource("/api/hass/stream" + location.search);
  stream = es;
  es.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.t === "reset") {
      hass.states = Object.fromEntries(m.s.map((s) => [s.entity_id, s]));
      if (m.panel && !card) {
        card = document.createElement("wall-panel-card");
        card.setConfig(m.panel);
        document.body.appendChild(card);
        beat();
        setInterval(beat, 60000);
      }
    } else if (m.t === "state") hass.states[m.s.entity_id] = m.s;
    push();
  };
  // EventSource reconnects by itself after a dropped connection, but gives up
  // for good on an error answer, such as the proxy's while the hub restarts.
  // The card keeps its last states meanwhile.
  es.onerror = () => { if (es.readyState === 2) setTimeout(connect, 5000); };
}
connect();
