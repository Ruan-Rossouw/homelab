import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allowed, createGuard } from "../guard/guard.js";

test("allows exactly list, start, stop, restart and ping", () => {
  for (const [m, u] of [["GET", "/containers/json"], ["GET", "/containers/json?all=1"], ["GET", "/_ping"],
    ["POST", "/containers/radarr/restart"], ["POST", "/containers/home-assistant/stop?t=10"], ["POST", "/containers/a.b_c-1/start"]]) {
    assert.ok(allowed(m, u), `${m} ${u}`);
  }
});

test("refuses everything else", () => {
  for (const [m, u] of [
    ["POST", "/containers/create"], ["POST", "/containers/create?name=x"], ["POST", "/containers/x/exec"], ["POST", "/containers/x/kill"],
    ["POST", "/containers/x/pause"], ["POST", "/containers/x/update"], ["POST", "/containers/x/rename?name=y"], ["POST", "/containers/prune"],
    ["DELETE", "/containers/x"], ["DELETE", "/containers/x?force=1"], ["GET", "/containers/x/json"], ["GET", "/containers/x/logs"],
    ["GET", "/containers/x/archive?path=/etc"], ["PUT", "/containers/x/archive"], ["GET", "/images/json"], ["GET", "/volumes"], ["GET", "/networks"],
    ["GET", "/info"], ["GET", "/version"], ["POST", "/build"], ["POST", "/images/create"], ["GET", "/events"], ["GET", "/system/df"],
    ["POST", "/containers/../images/x/restart"], ["POST", "/containers/x/../create/restart"], ["POST", "/containers//restart"],
    ["POST", "/containers/x/restart/../../exec"], ["GET", "/containers/json?all=1&filters=x"], ["POST", "/v1.41/containers/x/restart"],
    ["POST", "/containers/x/restart?t=1;rm"], ["POST", "/containers/-x/restart"], ["POST", "/containers/x%2Fy/restart"],
  ]) assert.equal(allowed(m, u), false, `${m} ${u}`);
});

test("forwards allowed requests to the socket and refuses the rest without touching it", async () => {
  const sock = join(tmpdir(), `guard-test-${process.pid}.sock`);
  const seen = [];
  const docker = http.createServer((req, res) => { seen.push(`${req.method} ${req.url}`); res.writeHead(200, { "Content-Type": "application/json" }); res.end("[]"); });
  await new Promise((r) => docker.listen(sock, r));
  const guard = createGuard(sock);
  await new Promise((r) => guard.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${guard.address().port}`;
  try {
    assert.equal((await fetch(base + "/containers/json?all=1")).status, 200);
    assert.equal((await fetch(base + "/containers/radarr/restart", { method: "POST", body: "{\"Cmd\":1}" })).status, 200);
    assert.equal((await fetch(base + "/containers/create", { method: "POST", body: "{}" })).status, 403);
    assert.equal((await fetch(base + "/containers/x", { method: "DELETE" })).status, 403);
    assert.deepEqual(seen, ["GET /containers/json?all=1", "POST /containers/radarr/restart"]);
  } finally {
    guard.close(); docker.close();
  }
});

test("with a token set, requests without it are refused before anything else", async () => {
  const sock = join(tmpdir(), `guard-token-${process.pid}.sock`);
  const seen = [];
  const docker = http.createServer((req, res) => { seen.push(req.url); res.writeHead(200); res.end("[]"); });
  await new Promise((r) => docker.listen(sock, r));
  const guard = createGuard(sock, "s3cret");
  await new Promise((r) => guard.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${guard.address().port}`;
  try {
    assert.equal((await fetch(base + "/containers/json")).status, 401);
    assert.equal((await fetch(base + "/containers/json", { headers: { Authorization: "Bearer wrong" } })).status, 401);
    assert.equal((await fetch(base + "/containers/create", { method: "POST" })).status, 401);
    assert.equal((await fetch(base + "/containers/json", { headers: { Authorization: "Bearer s3cret" } })).status, 200);
    assert.equal((await fetch(base + "/containers/create", { method: "POST", headers: { Authorization: "Bearer s3cret" } })).status, 403);
    assert.deepEqual(seen, ["/containers/json"]);
  } finally {
    guard.close(); docker.close();
  }
});
