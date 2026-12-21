import { test, expect } from "@playwright/test";

// The public listener is what Pangolin reaches. It may answer the glance and
// nothing else, whatever is asked.
const PUBLIC = "http://127.0.0.1:8181";
test.describe("public listener", () => {
  // Device does not matter here, so run it once.
  test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name !== "desktop-chrome", "device does not matter here"); });
  for (const p of ["/api/house", "/api/machines", "/api/hass/stream", "/admin", "/tablet", "/admin.js", "/tablet.js", "/server/index.js", "/../package.json", "/%2e%2e/package.json"]) {
    test(`refuses ${p}`, async ({ request }) => {
      const r = await request.get(PUBLIC + p, { headers: { Authorization: "Bearer test-token" } });
      expect(r.status()).toBe(404);
    });
  }
  test("refuses container actions even with the admin token", async ({ request }) => {
    const r = await request.post(PUBLIC + "/api/containers/mac/home-assistant/stop", { headers: { Authorization: "Bearer test-token", "X-Hub": "1" } });
    expect(r.status()).toBe(404);
  });
  test("serves the glance", async ({ request }) => {
    expect((await request.get(PUBLIC + "/api/glance?scenario=off-grid")).ok()).toBeTruthy();
    expect((await request.get(PUBLIC + "/")).ok()).toBeTruthy();
  });
  test("sends security headers", async ({ request }) => {
    const h = (await request.get(PUBLIC + "/")).headers();
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  });
});
