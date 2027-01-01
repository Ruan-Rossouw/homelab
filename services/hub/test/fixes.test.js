// Faults found by trying the app on real data, and on a phone.
process.env.TZ = "Africa/Johannesburg";
process.env.HUB_FIXTURE_NOW = "2026-12-24T10:00:00+02:00";

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { fixtureFeatures } = await import("../server/fixtures.js");
const { fixtureApi } = await import("../server/fixtures.js");
const { Sources } = await import("../server/sources.js");
const { System } = await import("../server/system.js");

const features = (name) => fixtureFeatures(panel, ["mac=192.168.68.114", "dell=192.168.68.110"], name);
const panel = JSON.parse(readFileSync(new URL("../panel.json", import.meta.url), "utf8"));
const get = (path) => {
  const u = new URL(path, "http://x");
  return fixtureApi(panel, ["mac=192.168.68.114", "dell=192.168.68.110"]).handle(u.pathname, u.searchParams);
};

test("money and energy windows say when the data really starts, so there is an Earlier", async () => {
  for (const id of ["total", "cost", "gcost", "kwh", "import", "gkwh"]) {
    for (const range of ["7d", "30d"]) {
      const d = await get(`/api/series/${id}?range=${range}`);
      assert.ok(d.coverage.from < d.from, `${id} ${range}: data from ${new Date(d.coverage.from).toISOString()}`);
    }
  }
  const week = await get("/api/series/total?range=7d");
  const month = await get("/api/series/total?range=30d");
  assert.equal(week.coverage.from, month.coverage.from);
});

test("event times are whole milliseconds, so they can be used as a page cursor", async () => {
  const ha = { request: async () => [{ when: 1798735285.7397268, entity_id: "a" }] };
  const src = new Sources({ ha, prometheusUrl: "http://x" });
  const [e] = await src.logbook(["a"]);
  assert.equal(e.t, 1798735285739);
});

const T = new Date("2026-12-24T12:00:00+02:00").getTime();

test("time nobody could see a machine does not count as time down", async () => {
  const series = (ip, values) => ({ metric: { instance: `${ip}:9100` }, values: values.map((v, i) => [T - (values.length - i) * 300000, v]) });
  const src = { promRange: async (q) => (q.startsWith("up") ? [series("1.1.1.1", [1, 0, 0, 1]), series("2.2.2.2", [1, 0, 0, 1])] : []) };
  const d = await new System({ src, machines: { mac: "1.1.1.1", dell: "2.2.2.2" }, watcher: "mac", now: () => T }).downtime();
  assert.equal(d.mac.upPct, 50);
  assert.equal(d.dell.upPct, 100);
});

test("a success clears the failure left over from the run before it", async () => {
  const h = (n) => new Date("2026-12-24T00:00:00+02:00").getTime() + n * 3600000;
  const m = (name, values) => ({ metric: { __name__: name, instance: "1.1.1.1:9100" }, values });
  const range = [
    // yesterday's failure stays up until today's run at 02:00
    m("homelab_backup_failed", [[h(-20), 1], [h(0), 1], [h(1), 1], [h(3), 0]]),
    m("homelab_backup_last_success_timestamp_seconds", [[h(3), h(2) / 1000]]),
  ];
  const src = { promNow: async () => range.map((r) => ({ metric: r.metric, value: [0, r.values.at(-1)[1]] })), promRange: async () => range };
  const [job] = await new System({ src, machines: { mac: "1.1.1.1" }, watcher: "mac", now: () => T }).jobs();
  assert.deepEqual(job.days.slice(-2).map((d) => d.status), ["failed", "ok"]);
});

test("a calendar or list that cannot be read says so, not that it is empty", async () => {
  const cal = await features("error").calendar(7);
  assert.ok(cal.failed.length);
  assert.equal((await features().calendar(7)).failed, undefined);
  const { Lists } = await import("../server/lists.js");
  const { LIST_ENTITIES } = await import("../server/policy.js");
  const ha = { states: { [LIST_ENTITIES[0]]: { attributes: {} } }, callWS: async () => { throw new Error("no"); } };
  assert.equal((await new Lists({ ha }).get()).lists[0].error, true);
});
