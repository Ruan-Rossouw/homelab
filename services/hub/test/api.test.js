// The screens' API against the fixtures' pretend house, clock pinned.
process.env.TZ = "Africa/Johannesburg";
process.env.HUB_FIXTURE_NOW = "2026-12-24T10:00:00+02:00";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { fixtureApi } = await import("../server/fixtures.js");
const { Cache } = await import("../server/cache.js");
const { priceKwh } = await import("../server/energy.js");
const { summarise } = await import("../server/series.js");
const { triggerKind } = await import("../server/activity.js");
const { PRESENCE, hostAllowed, matchRoute } = await import("../server/policy.js");

const panel = JSON.parse(readFileSync(new URL("../panel.json", import.meta.url), "utf8"));
const specs = ["mac=192.168.68.114", "dell=192.168.68.110"];
const NOW = Date.parse("2026-12-24T10:00:00+02:00");
const H = 3600000;
const get = (path, scenario) => {
  const u = new URL(path, "http://x");
  return fixtureApi(panel, specs, scenario).handle(u.pathname, u.searchParams);
};

const PATHS = [
  "/api/today", "/api/attention", "/api/highlights", "/api/activity", "/api/timeline", "/api/day/2026-12-22",
  "/api/series", "/api/series/soc", "/api/series/total?range=30d", "/api/outages", "/api/battery", "/api/geyser",
  "/api/runtime", "/api/cost", "/api/system", "/api/items",
];

test("every endpoint answers in every scenario that has sources", async () => {
  for (const s of ["on-grid", "off-grid", "low-battery", "grid-unknown", "data-gap", "empty"]) {
    for (const p of PATHS) {
      const data = await get(p, s);
      assert.ok(data && typeof data === "object", `${s} ${p}`);
      assert.doesNotThrow(() => JSON.stringify(data));
    }
  }
});

test("every item in the index opens, with its series and events", async () => {
  const { items, missing } = await get("/api/items");
  assert.deepEqual(missing, []);
  for (const kind of ["energy", "equipment", "weather", "metric", "player", "script", "automation", "list", "machine", "disk", "container", "job"]) {
    assert.ok(items.some((i) => i.kind === kind), kind);
  }
  for (const i of items) {
    const d = await get(`/api/items/${i.id}`);
    assert.equal(d.id, i.id);
    assert.ok(d.title, i.id);
    for (const s of d.series) {
      const r = await get(s.url);
      assert.ok(Array.isArray(r.points) && r.points.length, s.url);
    }
    if (d.events) assert.ok(Array.isArray((await get(d.events.url)).events), i.id);
  }
});

test("long ranges come from statistics and say how far they go", async () => {
  const month = await get("/api/series/soc?range=30d");
  assert.equal(month.bucket, "3h");
  assert.equal(month.points.length, 240);
  assert.ok(month.points[0][1] !== null, "30 days really has its first day");
  const year = await get("/api/series/import?range=12m");
  assert.equal(year.points.length, 12);
  assert.equal(new Date(year.coverage.from).getMonth(), 7, "data starts in August");
  assert.equal(year.points[0][1], null, "no data before that is null, not zero");
});

test("a hole in the data is null and listed, never a zero or a line", async () => {
  const r = await get("/api/series/soc?range=7d");
  const gap = r.gaps.find((g) => g.from === new Date(2026, 11, 18, 5).getTime());
  assert.ok(gap);
  assert.ok(r.points.filter((p) => p[0] >= gap.from && p[0] < gap.to).every((p) => p[1] === null));
  const recent = await get("/api/timeline?hours=24", "data-gap");
  assert.ok(recent.grid.some((s) => s.state === "nodata"));
});

test("min and max are the extremes inside each bucket, not of the averages", async () => {
  const r = await get("/api/series/gridw?range=7d");
  assert.ok(r.summary.max > Math.max(...r.points.map((p) => p[1] ?? 0)));
  assert.deepEqual(summarise([[1, 10, 2, 30], [2, null, null, null]], "line"), { total: null, avg: 10, min: 2, minAt: 1, max: 30, maxAt: 1, latest: 10 });
});

test("comparisons use only complete buckets, and say when there is no earlier data", async () => {
  const week = await get("/api/series/total?range=7d");
  assert.equal(week.comparison.buckets, 5, "today (partial) and the day with the gap are left out");
  assert.ok(Number.isFinite(week.comparison.deltaPct));
  const old = await get("/api/series/import?range=12m");
  assert.equal(old.comparison.deltaPct, null);
  assert.equal(old.comparison.basis, "No earlier data");
});

test("outage log: exact recent times, hour-accurate older ones, battery used", async () => {
  const s = await get("/api/outages");
  assert.equal(s.stats.count, 9);
  const recent = s.outages[0];
  assert.equal(recent.precision, "exact");
  assert.equal(recent.minutes, 45);
  assert.ok(recent.batteryUsedPct > 0);
  const oct = s.outages.find((o) => new Date(o.start).getMonth() === 9 && new Date(o.start).getDate() === 1);
  assert.equal(oct.precision, "hour");
  assert.ok(Math.abs(oct.minutes - 140) <= 5, "estimated from hourly voltage");
  assert.equal(s.heatmap.flat().reduce((a, b) => a + b, 0), 9);
  const one = await get(`/api/outages/${recent.id}`);
  assert.equal(one.geyser.hadPower, false);
  assert.ok(one.timeline.grid.some((x) => x.state === "cut"));
  await assert.rejects(get("/api/outages/cut-1"), (e) => e.status === 404);
});

test("power cut: ongoing outage, geyser without power, attention first", async () => {
  const t = await get("/api/today", "off-grid");
  assert.equal(t.grid.state, "cut");
  assert.equal(t.flows.geyserW, 0);
  assert.equal(t.geyser.hasPower, false);
  assert.ok(t.runtime.now.until > NOW);
  assert.equal(t.attention.items[0].id, "grid-off");
  assert.equal((await get("/api/outages", "off-grid")).ongoing.minutes, 55);
  assert.deepEqual((await get("/api/items/geyser", "off-grid")).actions, []);
});

test("cost adds the two grid feeds and projects through the tariff blocks", async () => {
  const c = await get("/api/cost");
  const { soFar, projected } = c.month;
  assert.ok(Math.abs(soFar.total - soFar.house - soFar.geyser) < 0.02);
  assert.ok(soFar.geyser > 0);
  assert.ok(projected.cost > soFar.total && /estimate/.test(projected.basis));
  assert.equal(priceKwh([{ upto: 100, rate: 1 }, { upto: null, rate: 2 }], 150), 200);
});

test("the feed has no people or places in it", async () => {
  const { events } = await get("/api/activity?limit=200");
  assert.ok(events.length > 20);
  assert.ok(!/person\.|arrives|leaves|Ruan|Mieke/i.test(JSON.stringify(events)));
  assert.ok(PRESENCE.test("automation.play_music_when_anyone_arrives"));
  assert.equal(triggerKind("state of person.someone"), null);
  const first = await get("/api/activity?limit=5");
  const next = await get(`/api/activity?limit=5&before=${first.next}`);
  assert.ok(next.events.every((e) => e.t < first.next));
  const arrive = await get("/api/items/automation:play_music_when_anyone_arrives");
  assert.equal(arrive.events, null);
  await assert.rejects(get("/api/items/automation:play_music_when_anyone_arrives/events"), (e) => e.status === 404);
  await assert.rejects(get("/api/items/automation:alert_inverter_fault_x/events"), (e) => e.status === 404);
});

test("no data at all is an empty answer, not a crash", async () => {
  assert.deepEqual((await get("/api/outages", "empty")).outages, []);
  const s = await get("/api/series/soc?range=7d", "empty");
  assert.ok(s.points.every((p) => p[1] === null));
  assert.equal(s.coverage.from, null);
  assert.equal((await get("/api/series/machine:mac:cpu", "empty")).coverage.from, null);
  assert.equal((await get("/api/cost", "empty")).month.projected, null);
});

test("when sources fail, combined screens say which parts are missing", async () => {
  const t = await get("/api/today", "error");
  assert.ok(t.missing.includes("cost") && t.missing.includes("timeline"));
  assert.equal(t.cost, null);
  assert.equal((await get("/api/system", "error")).missing.length, 5);
  await assert.rejects(get("/api/series/soc", "error"), (e) => e.status === 502);
});

test("machine history: 90 days, thinned out, with what is really covered", async () => {
  const r = await get("/api/series/machine:mac:cpu?range=90d");
  assert.equal(r.range, "90d");
  assert.equal(r.coverage.retentionDays, 90);
  assert.ok(r.points.length <= 361, "about 360 points however long the range");
  assert.ok(r.coverage.pct < 25, "the fixtures only hold 15 days, and that is what it says");
  assert.ok(r.coverage.from > r.from);
  assert.ok(r.gaps.length >= 1);
  assert.ok(r.points.some((p) => p[1] !== null && p[3] > p[1] && p[2] < p[1]));
  await assert.rejects(get("/api/series/machine:mac:cpu?range=15d"), (e) => e.status === 400);
  await assert.rejects(get("/api/series/machine:mac:cpu?range=90d&offset=1"), (e) => e.status === 400);
});

test("a machine the Mac could not see is no data, not down", async () => {
  const { System } = await import("../server/system.js");
  const T = 1000000000000;
  const series = (ip, values) => ({ metric: { instance: `${ip}:9100` }, values: values.map((v, i) => [T - (values.length - i) * 300000, v]) });
  const src = { promRange: async (q) => (q.startsWith("up") ? [series("1.1.1.1", [1, 0, 0, 1]), series("2.2.2.2", [1, 0, 0, 1])] : []) };
  const d = await new System({ src, machines: { mac: "1.1.1.1", dell: "2.2.2.2" }, watcher: "mac", now: () => T }).downtime();
  assert.equal(d.mac.periods[0].state, "down");
  assert.equal(d.dell.periods[0].state, "nodata");
});

test("bad ids, ranges and dates are refused", async () => {
  const bad = ["/api/series/nope", "/api/series/soc?range=2y", "/api/series/soc?offset=x", "/api/series/machine:nas:cpu",
    "/api/series/container:mac:a%7Db:cpu", "/api/items/switch.luxpower_x", "/api/items/list:todo.secret", "/api/items/constructor",
    "/api/day/2027-01-01", "/api/day/yesterday", "/api/activity?limit=1000", "/api/timeline?hours=9999", "/api/series/disk:dell-zz:used"];
  for (const p of bad) await assert.rejects(get(p), (e) => e.status === 400 || e.status === 404, p);
});

test("the cache shares one request and forgets failures", async () => {
  const c = new Cache({ max: 2 });
  let n = 0;
  const make = async () => ++n;
  assert.deepEqual(await Promise.all([c.get("a", 1000, make), c.get("a", 1000, make)]), [1, 1]);
  await assert.rejects(c.get("b", 1000, async () => { throw new Error("x"); }));
  assert.equal(await c.get("b", 1000, make), 2);
  await c.get("c", 1000, make); await c.get("d", 1000, make);
  assert.equal(c.map.size, 2);
});

test("new routes are admin, public only with the flag; host names for the tablet", () => {
  for (const p of ["/api/today", "/api/items/machine:mac", "/api/items/machine:mac/events", "/api/series/soc", "/api/day/2026-12-22", "/api/system"]) {
    assert.equal(matchRoute("GET", p, "lan").admin, true, p);
    assert.equal(matchRoute("GET", p, "public", false), null, p);
    assert.equal(matchRoute("GET", p, "public", true).admin, true, p);
    assert.equal(matchRoute("POST", p, "lan"), null, p);
  }
  for (const h of ["192.168.68.114:8180", "127.0.0.1:18180", "hub.home", "hub", "localhost:8180", "mac.tail1.ts.net", "[::1]:8180"]) assert.ok(hostAllowed(h), h);
  for (const h of ["evil.example.com", "192.168.1.1.nip.io", ""]) assert.ok(!hostAllowed(h), h);
  assert.ok(hostAllowed("house.example.com", ["house.example.com"]));
});
