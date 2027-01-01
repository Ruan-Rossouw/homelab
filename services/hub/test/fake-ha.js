// A tiny stand-in for Home Assistant: just enough of its websocket and REST
// to run the hub against, and it records every service call. Test use only.
import http from "node:http";
import { createHash } from "node:crypto";

export const FAKE_TOKEN = "ha-test-token";
const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function frame(text) {
  const p = Buffer.from(text);
  const head = p.length < 126 ? Buffer.from([0x81, p.length]) : p.length < 65536 ? Buffer.from([0x81, 126, p.length >> 8, p.length & 255]) : null;
  if (!head) throw new Error("fake HA: payload too large");
  return Buffer.concat([head, p]);
}

function* decode(buf) {
  let o = 0;
  while (o + 2 <= buf.length) {
    const op = buf[o] & 15; let len = buf[o + 1] & 127; let h = 2;
    if (len === 126) { len = buf.readUInt16BE(o + 2); h = 4; }
    const mask = buf.subarray(o + h, o + h + 4); h += 4;
    const data = Buffer.from(buf.subarray(o + h, o + h + len)).map((b, i) => b ^ mask[i % 4]);
    o += h + len;
    if (op === 1) yield data.toString();
  }
}

// opts: { states: {id: {state, attributes}}, events: {calId: [...]}, lists: {id: [...]}, forecasts: {hourly, daily}, history: [...] }
export async function startFakeHa(opts = {}) {
  const calls = []; const requests = [];
  const states = Object.entries(opts.states || {}).map(([entity_id, s]) => ({ entity_id, attributes: {}, last_changed: new Date().toISOString(), ...s }));
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    if (req.headers.authorization !== `Bearer ${FAKE_TOKEN}`) { res.writeHead(401); return res.end("{}"); }
    const u = new URL(req.url, "http://x");
    res.setHeader("Content-Type", "application/json");
    let m = /^\/api\/calendars\/([\w.]+)$/.exec(u.pathname);
    if (m) return res.end(JSON.stringify((opts.events || {})[m[1]] || []));
    if (u.pathname.startsWith("/api/history/period/")) return res.end(JSON.stringify(opts.history || []));
    res.writeHead(404); res.end("{}");
  });
  server.on("upgrade", (req, socket) => {
    const key = req.headers["sec-websocket-key"];
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${createHash("sha1").update(key + GUID).digest("base64")}\r\n\r\n`);
    const send = (o) => socket.write(frame(JSON.stringify(o)));
    send({ type: "auth_required" });
    socket.on("error", () => {});
    socket.on("data", (buf) => {
      for (const txt of decode(buf)) onMsg(JSON.parse(txt));
    });
    function onMsg(m) {
      {
        const ok = (result = null) => send({ id: m.id, type: "result", success: true, result });
        if (m.type === "auth") return send({ type: m.access_token === FAKE_TOKEN ? "auth_ok" : "auth_invalid" });
        if (m.type === "get_states") return ok(states);
        if (m.type === "call_service") { calls.push({ domain: m.domain, service: m.service, data: m.service_data, target: m.target }); return ok({}); }
        if (m.type === "todo/item/list") return ok({ items: (opts.lists || {})[m.entity_id] || [] });
        if (m.type === "weather/subscribe_forecast") { ok(); return send({ id: m.id, type: "event", event: { type: m.forecast_type, forecast: (opts.forecasts || {})[m.forecast_type] || [] } }); }
        return ok();
      }
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, calls, requests, close: () => { server.closeAllConnections(); server.close(); } };
}
