// One server-side connection to Home Assistant. Browsers never see the token:
// they ask the hub, and the hub asks HA, after the policy allows it.
import { TABLET_SERVICES, TABLET_WS_TYPES, TABLET_EVENTS, ADMIN_SERVICES, tabletTargetsAllowed } from "./policy.js";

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
    this.retryMs = 5000;
  }

  start() { this._connect(); }
  stop() { this.closed = true; clearInterval(this.pinger); try { this.ws && this.ws.close(); } catch { /* ignore */ } }

  _connect() {
    if (this.closed) return;
    const ws = new WebSocket(this.url.replace(/^http/, "ws") + "/api/websocket");
    this.ws = ws;
    ws.onmessage = (ev) => this._onMessage(JSON.parse(ev.data));
    ws.onclose = ws.onerror = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      clearInterval(this.pinger);
      this.ready = false;
      for (const p of this.pending.values()) p.reject(new Error("Home Assistant disconnected"));
      this.pending.clear();
      this._emit(null); // tell browsers the data may be stale
      if (!this.closed) setTimeout(() => this._connect(), this.retryMs);
    };
  }

  _onMessage(m) {
    if (m.type === "auth_required") return this.ws.send(JSON.stringify({ type: "auth", access_token: this.token }));
    if (m.type === "auth_invalid") {
      // Retrying a bad token every few seconds gets the hub's address banned.
      this.retryMs = Math.min(this.retryMs * 4, 30 * 60000);
      this.log.error("Home Assistant rejected the token"); return;
    }
    if (m.type === "auth_ok") {
      this.retryMs = 5000;
      this._keepAlive(this.ws);
      this.request({ type: "get_states" }).then((list) => {
        this.states = Object.fromEntries(list.map((s) => [s.entity_id, s]));
        this.ready = true;
        this._emit(null);
      }).catch((e) => this.log.error("get_states failed", e.message));
      this.request({ type: "subscribe_events", event_type: "state_changed" }).catch(() => {});
      return;
    }
    if (m.type === "event" && this.subs && this.subs.has(m.id)) { this.subs.get(m.id)(m.event); return; }
    if (m.type === "event" && m.event && m.event.event_type === "state_changed") {
      const d = m.event.data;
      if (d.new_state) this.states[d.entity_id] = d.new_state; else delete this.states[d.entity_id];
      this._emit(d.new_state || null, d.entity_id);
      return;
    }
    if (m.type === "pong" && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); p.resolve(null); return; }
    if (m.type === "result" && this.pending.has(m.id)) {
      const p = this.pending.get(m.id);
      this.pending.delete(m.id);
      if (m.success) p.resolve(m.result); else p.reject(Object.assign(new Error(m.error?.message || "failed"), { code: m.error?.code }));
    }
  }

  // A half-open connection would otherwise leave old data shown as live.
  _keepAlive(ws) {
    clearInterval(this.pinger);
    this.pinger = setInterval(() => {
      this.request({ type: "ping" }, 10000).catch(() => {
        if (this.ws !== ws) return;
        ws.onclose();
        try { ws.close(); } catch { /* ignore */ }
      });
    }, 30000);
    this.pinger.unref?.();
  }

  // A GET on Home Assistant's REST API, with a size cap so one long answer
  // cannot exhaust the hub's memory.
  async rest(path, maxBytes = 6 * 1024 * 1024) {
    const r = await fetch(this.url + path, { headers: { Authorization: `Bearer ${this.token}` }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw Object.assign(new Error(`Home Assistant said ${r.status}`), { status: 502 });
    const parts = []; let n = 0;
    for await (const chunk of r.body) {
      n += chunk.length;
      if (n > maxBytes) throw Object.assign(new Error("too much data for that range"), { status: 413 });
      parts.push(chunk);
    }
    return JSON.parse(Buffer.concat(parts).toString("utf8"));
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

  // For the admin routes only: a service from ADMIN_SERVICES, called with
  // values the caller built itself (never a browser's raw request).
  callAdmin(domain, service, data = {}, target) {
    if (!ADMIN_SERVICES.has(`${domain}.${service}`)) throw Object.assign(new Error("service not allowed"), { status: 403 });
    return this.request({ type: "call_service", domain, service, service_data: data, ...(target ? { target } : {}) });
  }

  // Subscribe, take the first event (HA sends the current value at once), and
  // unsubscribe. Used for the weather forecast.
  subscribeOnce(msg, timeoutMs = 10000) {
    return new Promise((resolve, reject) => {
      if (!this.ws || this.ws.readyState !== 1) return reject(new Error("Home Assistant is not connected"));
      this.subs = this.subs || new Map();
      const id = this.nextId++;
      let done = false;
      const finish = (fn, v) => {
        if (done) return; done = true; clearTimeout(t); this.subs.delete(id);
        try { this.ws && this.ws.readyState === 1 && this.request({ type: "unsubscribe_events", subscription: id }).catch(() => {}); } catch { /* ignore */ }
        fn(v);
      };
      const t = setTimeout(() => finish(reject, new Error("Home Assistant timed out")), timeoutMs);
      this.subs.set(id, (ev) => finish(resolve, ev));
      this.pending.set(id, { resolve: () => {}, reject: (e) => finish(reject, e) });
      this.ws.send(JSON.stringify({ ...msg, id }));
    });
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
