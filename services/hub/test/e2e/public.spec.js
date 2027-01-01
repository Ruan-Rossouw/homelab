import { test, expect, PUBLIC, shellLoads } from "./helpers.js";

// The public listener is what Pangolin reaches. It serves the app shell and
// the glance, and no admin data, the tablet page or any code, whatever is asked.
test.describe("public listener", () => {
  // Device does not matter here, so run it once.
  test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name !== "desktop-chrome", "device does not matter here"); });
  for (const p of ["/api/house", "/api/machines", "/api/hass/stream", "/api/hass/proxy/x", "/api/calendar?days=7", "/api/lists", "/api/controls",
    "/api/today", "/api/attention", "/api/highlights", "/api/activity", "/api/timeline?hours=24", "/api/day/2026-12-22", "/api/series", "/api/series/soc", "/api/series/machine%3Amac%3Acpu",
    "/api/outages", "/api/outages/cut-1797956400", "/api/battery", "/api/geyser", "/api/runtime", "/api/cost", "/api/system", "/api/items", "/api/items/grid", "/api/items/grid/events",
    "/admin", "/admin.html", "/admin.js", "/glance.js", "/tablet", "/tablet.html", "/tablet.js", "/server/index.js", "/src/main.js", "/package.json", "/../package.json", "/%2e%2e/package.json", "/icons/../server/index.js", "/icons/%2e%2e/package.json"]) {
    test(`refuses ${p}`, async ({ request }) => {
      const r = await request.get(PUBLIC + p, { headers: { Authorization: "Bearer test-token" } });
      expect(r.status()).toBe(404);
    });
  }
  test("refuses container actions even with the admin token", async ({ request }) => {
    const r = await request.post(PUBLIC + "/api/containers/mac/home-assistant/stop", { headers: { Authorization: "Bearer test-token", "X-Hub": "1" } });
    expect(r.status()).toBe(404);
  });
  test("refuses every new write route even with the admin token", async ({ request }) => {
    const h = { Authorization: "Bearer test-token", "X-Hub": "1" };
    for (const [p, data] of [
      ["/api/lists/todo.todo/add", { summary: "x" }], ["/api/lists/todo.todo/update", { uid: "t1", status: "completed" }], ["/api/lists/todo.todo/remove", { uid: "t1" }],
      ["/api/controls/geyser", { on: true }], ["/api/controls/geyser-timer", { action: "cancel" }], ["/api/controls/music", { player: "media_player.kitchen_homepod", action: "pause" }],
      ["/api/controls/script", { id: "script.music_play_where_it_was" }], ["/api/controls/automation", { id: "automation.printer_keep_alive_print", on: false }],
    ]) expect((await request.post(PUBLIC + p, { headers: h, data })).status(), p).toBe(404);
  });
  test("the weather needs no token and works here", async ({ request }) => {
    const r = await request.get(PUBLIC + "/api/weather");
    expect(r.status()).toBe(200);
    const j = await r.json();
    expect(j.available).toBe(true);
    expect(typeof j.tempC).toBe("number");
  });
  for (const p of ["/", "/index.html", "/app.js", "/app.css", "/manifest.webmanifest", "/sw.js", "/icon.svg", "/icons/icon-192.png", "/splash/750x1334.png", "/splash-sizes.json", "/api/glance?scenario=off-grid", "/api/health"]) {
    test(`serves ${p}`, async ({ request }) => {
      expect((await request.get(PUBLIC + p)).status()).toBe(200);
    });
  }
  test("the shell loads whole on the public port: no failed request, nothing thrown", async ({ page }) => {
    await shellLoads(page, PUBLIC);
  });
  test("health says this listener has no admin", async ({ request }) => {
    expect((await (await request.get(PUBLIC + "/api/health")).json()).admin).toBe(false);
  });
  test("sends security headers", async ({ request }) => {
    const h = (await request.get(PUBLIC + "/")).headers();
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  });
});
