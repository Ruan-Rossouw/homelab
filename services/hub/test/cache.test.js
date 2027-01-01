// The hub runs in 192 MB. Every screen asks for windows that end "now", so what
// the cache keeps must not grow with how long the app has been open.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { Cache } from "../server/cache.js";
import { Sources } from "../server/sources.js";

const H = 3600000;

test("expired answers are swept out, not kept until the cache is full", async () => {
  let t = 0;
  const c = new Cache({ max: 100, now: () => t });
  for (let i = 0; i < 50; i++) { await c.get(`k${i}`, 1000, async () => i); t += 2000; }
  assert.equal(c.map.size, 1);
});

test("a window that moves with the clock keeps one entry", async () => {
  let t = 1800000000000;
  const ha = { states: {}, request: async () => ({}), rest: async () => [] };
  const src = new Sources({ ha, prometheusUrl: "http://p", now: () => t, fetchImpl: async () => ({ json: async () => ({ status: "success", data: { result: [] } }) }) });
  const sizes = new Set();
  for (let i = 0; i < 100; i++, t += 6 * 60000) {
    await src.stats(["a"], "hour", t - 24 * H, t, ["mean"]);
    await src.hourlyAll("b");
    await src.promRange("up", t - 24 * H, t, 300);
    sizes.add(src.cache.map.size);
  }
  assert.ok(Math.max(...sizes) <= 4, `entries: ${[...sizes]}`);
});

test("a day of use stays inside a small heap", () => {
  // Each answer is about 1 MB; keeping 150 of them (as it once did) dies here.
  const script = `
    import { Sources } from "${new URL("../server/sources.js", import.meta.url).href}";
    let t = 1800000000000;
    const row = (i) => ({ start: t - i * 3600000, mean: i, min: i, max: i });
    const ha = { states: {}, request: async () => ({ a: Array.from({ length: 8000 }, (_, i) => row(i)) }) };
    const src = new Sources({ ha, prometheusUrl: "http://p", now: () => t });
    for (let i = 0; i < 300; i++, t += 300000) await src.stats(["a"], "hour", t - (9000 + (i % 40)) * 3600000, t, ["mean"]);
    console.log("ok");
  `;
  const out = execFileSync(process.execPath, ["--max-old-space-size=64", "--input-type=module", "-e", script], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  assert.equal(out.trim(), "ok");
});

test("a window that ended a moment ago is not mistaken for the current one", () => {
  const src = new Sources({ ha: { states: {} }, prometheusUrl: "http://p", now: () => 10 * H + 60000 });
  assert.equal(src.window(9 * H, 11 * H, 11 * H), `now-${2 * H}`);
  assert.equal(src.window(8 * H, 10 * H, 11 * H), `${8 * H}-${10 * H}`);
});
