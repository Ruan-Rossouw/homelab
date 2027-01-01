// One server-side connection to Home Assistant. Browsers never see the token:
// they ask the hub, and the hub asks HA, after the policy allows it.
import { TABLET_SERVICES, TABLET_WS_TYPES, TABLET_EVENTS, tabletTargetsAllowed } from "./policy.js";

export class HomeAssistant {
  constructor({ url, token, log = console }) {
    this.url = url.replace(/\/$/, "");
    this.token = token;
    this.log = log;
    this.states = {};
    this.listeners = new Set(); // (entity) => void
    this.ready = false;
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
  }

  start() { this._connect(); }
  stop() { this.closed = true; try { this.ws && this.ws.close(); } catch { /* ignore */ } }

  _connect() {
    if (this.closed) return;
    const ws = new WebSocket(this.url.replace(/^http/, "ws") + "/api/websocket");
    this.ws = ws;
    ws.onmessage = (ev) => this._onMessage(JSON.parse(ev.data));
    ws.onclose = ws.onerror = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.ready = false;
      for (const p of this.pending.values()) p.reject(new Error("Home Assistant disconnected"));
      this.pending.clear();
      this._emit(null); // tell browsers the data may be stale
      if (!this.closed) setTimeout(() => this._connect(), 5000);
    };
  }

  _onMessage(m) {
    if (m.type === "auth_required") return this.ws.send(JSON.stringify({ type: "auth", access_token: this.token }));
    if (m.type === "auth_invalid") { this.log.error("Home Assistant rejected the token"); return; }
    if (m.type === "auth_ok") {
      this.request({ type: "get_states" }).then((list) => {
        this.states = Object.fromEntries(list.map((s) => [s.entity_id, s]));
        this.ready = true;
        this._emit(null);
      }).catch((e) => this.log.error("get_states failed", e.message));
      this.request({ type: "subscribe_events", event_type: "state_changed" }).catch(() => {});
      return;
    }
    if (m.type === "event" && m.event && m.event.event_type === "state_changed") {
      const d = m.event.data;
      if (d.new_state) this.states[d.entity_id] = d.new_state; else delete this.states[d.entity_id];
      this._emit(d.new_state || null, d.entity_id);
      return;
    }
    if (m.type === "result" && this.pending.has(m.id)) {
      const p = this.pending.get(m.id);
      this.pending.delete(m.id);
      if (m.success) p.resolve(m.result); else p.reject(Object.assign(new Error(m.error?.message || "failed"), { code: m.error?.code }));
    }
  }

  _emit(entity, id) { for (const l of this.listeners) l(entity, id); }

  request(msg, timeoutMs = 15000) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== 1) return reject(new Error("Home Assistant is not connected"));
      const id = this.nextId++;
      const t = setTimeout(() => { this.pending.delete(id); reject(new Error("Home Assistant timed out")); }, timeoutMs);
      this.pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this.ws.send(JSON.stringify({ ...msg, id }));
    });
  }

  // --- what a browser may ask for (allowlisted) ----------------------------

  callService(domain, service, data = {}, target) {
    if (!TABLET_SERVICES.has(`${domain}.${service}`)) throw Object.assign(new Error("service not allowed"), { status: 403 });
    if (!tabletTargetsAllowed(data, target)) throw Object.assign(new Error("target not allowed"), { status: 403 });
    return this.request({ type: "call_service", domain, service, service_data: data, ...(target ? { target } : {}) });
  }

  callWS(msg) {
    if (!msg || !TABLET_WS_TYPES.has(msg.type)) throw Object.assign(new Error("message not allowed"), { status: 403 });
    if (msg.type === "call_service") {
      if (!TABLET_SERVICES.has(`${msg.domain}.${msg.service}`)) throw Object.assign(new Error("service not allowed"), { status: 403 });
      const { type, domain, service, service_data, target, return_response } = msg;
      if (!tabletTargetsAllowed(service_data, target)) throw Object.assign(new Error("target not allowed"), { status: 403 });
      return this.request({ type, domain, service, service_data, target, return_response });
    }
    if (msg.type === "fire_event" && !TABLET_EVENTS.has(msg.event_type)) throw Object.assign(new Error("event not allowed"), { status: 403 });
    const { id, ...rest } = msg;
    return this.request(rest);
  }
}
