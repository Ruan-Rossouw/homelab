import { test, expect, shellLoads } from "./helpers.js";

// The optional admin app on the public port (HUB_PUBLIC_ADMIN=1, the second
// hub in playwright.config.js: LAN 8182, public 8183). The data routes are
// there, but every one still needs the admin token, and the write routes the
// X-Hub header. The same routes are 404 when the flag is off (public.spec.js).
const PUB = "http://127.0.0.1:8183";
const LAN = "http://127.0.0.1:8182";
const AUTH = { Authorization: "Bearer test-token" };
const ADMIN_GETS = ["/api/calendar?days=7", "/api/lists", "/api/controls", "/api/today", "/api/series/soc?range=7d", "/api/items", "/api/outages", "/api/system"];

test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name !== "desktop-chrome", "device does not matter here"); });

for (const [name, base] of [["public", PUB], ["lan", LAN]]) {
  test.describe(`${name} listener with the public admin flag on`, () => {
    test("health says admin is served", async ({ request }) => {
      expect((await (await request.get(base + "/api/health")).json()).admin).toBe(true);
    });
    for (const p of ADMIN_GETS) {
      test(`GET ${p} is 401 without a token and 200 with it`, async ({ request }) => {
        expect((await request.get(base + p)).status()).toBe(401);
        expect((await request.get(base + p, { headers: { Authorization: "Bearer wrong" } })).status()).toBe(401);
        expect((await request.get(base + p, { headers: AUTH })).status()).toBe(200);
      });
    }
    test("the weather stays open", async ({ request }) => {
      expect((await request.get(base + "/api/weather")).status()).toBe(200);
    });
    test("POSTs need the token and the X-Hub header", async ({ request }) => {
      for (const [p, data] of [["/api/lists/todo.todo/add", { summary: "x" }], ["/api/controls/geyser", { on: true }], ["/api/controls/script", { id: "script.music_play_where_it_was" }]]) {
        expect((await request.post(base + p, { data })).status(), `${p} bare`).toBe(403);
        expect((await request.post(base + p, { data, headers: { "X-Hub": "1" } })).status(), `${p} no token`).toBe(401);
        expect((await request.post(base + p, { data, headers: AUTH })).status(), `${p} no X-Hub`).toBe(403);
        expect((await request.post(base + p, { data, headers: { ...AUTH, "X-Hub": "1" } })).status(), `${p} ok`).toBe(200);
      }
    });
    test("the tablet and the code stay private", async ({ request }) => {
      if (base === PUB) for (const p of ["/api/hass/stream", "/tablet", "/tablet.js", "/server/index.js", "/package.json"]) expect((await request.get(base + p, { headers: AUTH })).status(), p).toBe(404);
    });
  });
}

test("the admin app opens on the public port and asks for the token", async ({ page }) => {
  await page.goto(`${PUB}/admin?scenario=on-grid`);
  await page.fill("#tk", "test-token");
  await page.click("#login-submit");
  await page.click("#tab-control");
  await expect(page.locator(".pane.master [role=switch][aria-label=Geyser]")).toBeVisible();
});

test("the shell loads whole on the public port with the admin flag on, and charts work", async ({ page }) => {
  await shellLoads(page, PUB);
  await page.goto(`${PUB}/?scenario=on-grid#/power/soc`);
  await page.fill("#tk", "test-token");
  await page.click("#login-submit");
  await expect(page.locator(".pane.detail [data-chart] svg")).toBeVisible();
});
