// Starts the real server (fixture mode) on throwaway ports and checks routing.
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const web = mkdtempSync(join(tmpdir(), "hub-web-"));
mkdirSync(join(web, "icons")); mkdirSync(join(web, "splash"));
for (const f of ["index.html", "app.js", "app.css", "sw.js", "tablet.html", "tablet.js", "icons/a.png", "splash/1x1.png"]) writeFileSync(join(web, f), "x");
writeFileSync(join(web, "splash-sizes.json"), "[]");

let port = 19000 + Math.floor(Math.random() * 500) * 2;
async function withServer(publicAdmin, fn) {
  const lan = port++, pub = port++;
  const child = spawn(process.execPath, ["server/index.js"], {
    env: { ...process.env, HUB_FIXTURES: "1", HUB_ADMIN_TOKEN: "t0k", HUB_PUBLIC_ADMIN: publicAdmin ? "1" : "0", HUB_LAN_PORT: String(lan), HUB_PUBLIC_PORT: String(pub), HUB_WEB_DIR: web + "/" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    await new Promise((resolve, reject) => { child.stdout.on("data", (d) => /public listener/.test(String(d)) && resolve()); child.on("exit", reject); setTimeout(() => reject(new Error("no start")), 8000); });
    const get = (l, p, h) => fetch(`http://127.0.0.1:${l === "lan" ? lan : pub}${p}`, { headers: h });
    await fn(get, { lan, pub });
  } finally { child.kill(); }
}

test("health reports admin per listener", async () => {
  await withServer(false, async (get) => {
    assert.equal((await (await get("lan", "/api/health")).json()).admin, true);
    const pub = await (await get("pub", "/api/health")).json();
    assert.equal(pub.admin, false); assert.equal(pub.ok, true); assert.ok("ha" in pub);
  });
  await withServer(true, async (get) => {
    assert.equal((await (await get("pub", "/api/health")).json()).admin, true);
  });
});

test("public static allowlist, cache headers and traversal", async () => {
  await withServer(false, async (get) => {
    for (const p of ["/", "/index.html", "/app.js", "/sw.js", "/splash-sizes.json"]) {
      const r = await get("pub", p); assert.equal(r.status, 200, p); assert.equal(r.headers.get("cache-control"), "no-cache", p);
    }
    const png = await get("pub", "/icons/a.png");
    assert.equal(png.status, 200); assert.equal(png.headers.get("content-type"), "image/png"); assert.match(png.headers.get("cache-control"), /max-age=86400/);
    assert.equal((await get("pub", "/splash/1x1.png")).status, 200);
    assert.equal((await get("pub", "/splash-sizes.json")).headers.get("content-type"), "application/json; charset=utf-8");
    assert.equal((await get("pub", "/admin")).status, 404);
    for (const p of ["/tablet", "/tablet.html", "/tablet.js", "/../package.json", "/%2e%2e/package.json", "/server/index.js", "/icons/../tablet.js"]) {
      assert.equal((await get("pub", p)).status, 404, p);
    }
    assert.equal((await get("lan", "/tablet")).status, 200);
    assert.equal((await get("lan", "/admin")).status, 200);
  });
  await withServer(true, async (get) => {
    assert.equal((await get("pub", "/admin")).status, 200);
    assert.equal((await get("pub", "/tablet")).status, 404);
  });
});

test("admin data routes: 404 on public when off, 401 without token when on, never the tablet routes", async () => {
  await withServer(false, async (get) => {
    for (const p of ["/api/house", "/api/machines"]) assert.equal((await get("pub", p, { Authorization: "Bearer t0k" })).status, 404, p);
    assert.equal((await get("lan", "/api/machines")).status, 401);
    assert.equal((await get("lan", "/api/machines", { Authorization: "Bearer t0k" })).status, 200);
  });
  await withServer(true, async (get) => {
    for (const p of ["/api/house", "/api/machines"]) {
      assert.equal((await get("pub", p)).status, 401, p);
      assert.equal((await get("pub", p, { Authorization: "Bearer t0k" })).status, 200, p);
    }
    assert.equal((await get("pub", "/api/hass/stream")).status, 404);
  });
});

test("a request target that is not a URL is refused and the server stays up", async () => {
  await withServer(false, async (get, ports) => {
    const status = await new Promise((resolve, reject) => http.get({ host: "127.0.0.1", port: ports.pub, path: "//[" }, (r) => { r.resume(); resolve(r.statusCode); }).on("error", reject));
    assert.equal(status, 400);
    assert.equal((await get("pub", "/api/health")).status, 200);
  });
});

test("compressed answers that are never stored, revalidated files, and a lockout that is not a 401", async () => {
  await withServer(false, async (get, ports) => {
    const auth = { Authorization: "Bearer t0k" };
    const a = await get("lan", "/api/outages", auth);
    assert.equal(a.status, 200);
    assert.equal(a.headers.get("content-encoding"), "gzip");
    assert.equal(a.headers.get("cache-control"), "no-store", "private data is never written to disk");
    assert.equal(a.headers.get("etag"), null);
    assert.ok((await a.json()).outages.length);
    const b = await get("lan", "/api/outages", { ...auth, "If-None-Match": "*" });
    assert.equal(b.status, 200);
    const file = await get("lan", "/app.css");
    const c = await get("lan", "/app.css", { "If-None-Match": file.headers.get("etag") });
    assert.equal(c.status, 304, "files are still revalidated");
    assert.equal((await get("lan", "/api/items/machine%3Amac", auth)).status, 200);
    assert.equal((await get("lan", "/api/history?metric=battery", auth)).status, 404);
    // a rebinding page's own domain is refused on the no-login tablet routes
    const status = await new Promise((resolve, reject) => http.get({ host: "127.0.0.1", port: ports.lan, path: "/api/hass/stream", headers: { Host: "evil.example.com" } }, (r) => { r.resume(); resolve(r.statusCode); }).on("error", reject));
    assert.equal(status, 403);
    for (let i = 0; i < 5; i++) assert.equal((await get("lan", "/api/house", { Authorization: "Bearer wrong" })).status, 401);
    const locked = await get("lan", "/api/house", auth);
    assert.equal(locked.status, 429);
    assert.ok(Number(locked.headers.get("retry-after")) > 0);
  });
});
