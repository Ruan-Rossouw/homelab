import { test } from "node:test";
import assert from "node:assert/strict";
import { Machines } from "../server/machines.js";

function make(containers, calls = []) {
  const f = async (url, opts = {}) => {
    calls.push([opts.method || "GET", url]);
    if (url.includes("/containers/json")) return { ok: true, json: async () => containers };
    if (url.includes("/api/v1/query")) return { ok: true, json: async () => ({ status: "success", data: { result: [] } }) };
    return { ok: true, status: 204 };
  };
  return new Machines({ prometheusUrl: "http://p", dockerHosts: ["mac=http://dp:2375"], machines: ["mac=1.2.3.4"], fetchImpl: f });
}
const c = (name) => ({ Names: ["/" + name], Image: "i", State: "running", Status: "Up 1 hour" });

test("acts only on a container that exists", async () => {
  const calls = [];
  const m = make([c("radarr")], calls);
  await m.act("mac", "radarr", "restart");
  assert.ok(calls.some(([me, u]) => me === "POST" && u === "http://dp:2375/containers/radarr/restart"));
  await assert.rejects(m.act("mac", "nope", "restart"), /no such container/);
});
test("refuses an unknown machine", async () => {
  await assert.rejects(make([]).act("evil", "x", "stop"), /unknown machine/);
});
test("protected containers can be restarted but not stopped", async () => {
  const m = make([c("caddy"), c("hub")]);
  await assert.rejects(m.act("mac", "caddy", "stop"), /protected/);
  await assert.rejects(m.act("mac", "hub", "stop"), /protected/);
  await m.act("mac", "caddy", "restart");
});
test("a machine that does not answer shows as an error row, not a crash", async () => {
  const m = new Machines({ prometheusUrl: "http://p", dockerHosts: ["dell=http://x"], machines: ["dell=1.1.1.1"], fetchImpl: async () => { throw new Error("down"); } });
  const list = await m.containers();
  assert.equal(list[0].host, "dell"); assert.match(list[0].error, /did not answer/);
});
test("names with path tricks are refused", async () => {
  await assert.rejects(make([c("radarr")]).act("mac", "../images/x", "stop"), /no such container/);
});

test("sends the machine's token to its Docker guard, and only to it", async () => {
  const seen = [];
  const f = async (url, opts = {}) => {
    seen.push([url, (opts.headers || {}).Authorization]);
    if (url.includes("/containers/json")) return { ok: true, json: async () => [c("radarr")] };
    if (url.includes("/api/v1/query")) return { ok: true, json: async () => ({ status: "success", data: { result: [] } }) };
    return { ok: true, status: 204 };
  };
  const m = new Machines({ prometheusUrl: "http://p", dockerHosts: ["mac=http://a:2375", "dell=http://b:2375"], dockerTokens: ["dell=tok=en"], machines: ["mac=1", "dell=2"], fetchImpl: f });
  await m.containers();
  await m.act("dell", "radarr", "restart");
  const docker = seen.filter(([u]) => u.includes(":2375"));
  assert.ok(docker.filter(([u]) => u.startsWith("http://b:")).every(([, a]) => a === "Bearer tok=en"));
  assert.ok(docker.filter(([u]) => u.startsWith("http://a:")).every(([, a]) => a === undefined));
});
