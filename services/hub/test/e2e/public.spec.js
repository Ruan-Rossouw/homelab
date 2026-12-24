import { test, expect } from "@playwright/test";
import { PUBLIC } from "./helpers.js";

// The public listener is what Pangolin reaches. It serves the app shell and
// the glance, and no admin data, the tablet page or any code, whatever is asked.
test.describe("public listener", () => {
  // Device does not matter here, so run it once.
  test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name !== "desktop-chrome", "device does not matter here"); });
  for (const p of ["/api/house", "/api/machines", "/api/hass/stream", "/api/hass/proxy/x", "/admin", "/admin.html", "/admin.js", "/glance.js", "/tablet", "/tablet.html", "/tablet.js", "/server/index.js", "/package.json", "/../package.json", "/%2e%2e/package.json", "/icons/../server/index.js", "/icons/%2e%2e/package.json"]) {
    test(`refuses ${p}`, async ({ request }) => {
      const r = await request.get(PUBLIC + p, { headers: { Authorization: "Bearer test-token" } });
      expect(r.status()).toBe(404);
    });
  }
  test("refuses container actions even with the admin token", async ({ request }) => {
    const r = await request.post(PUBLIC + "/api/containers/mac/home-assistant/stop", { headers: { Authorization: "Bearer test-token", "X-Hub": "1" } });
    expect(r.status()).toBe(404);
  });
  for (const p of ["/", "/index.html", "/app.js", "/app.css", "/manifest.webmanifest", "/sw.js", "/icon.svg", "/icons/icon-192.png", "/splash/750x1334.png", "/splash-sizes.json", "/api/glance?scenario=off-grid", "/api/health"]) {
    test(`serves ${p}`, async ({ request }) => {
      expect((await request.get(PUBLIC + p)).status()).toBe(200);
    });
  }
  test("health says this listener has no admin", async ({ request }) => {
    expect((await (await request.get(PUBLIC + "/api/health")).json()).admin).toBe(false);
  });
  test("sends security headers", async ({ request }) => {
    const h = (await request.get(PUBLIC + "/")).headers();
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  });
});
