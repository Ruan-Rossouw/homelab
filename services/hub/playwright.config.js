// The device matrix. Every change runs the glance, admin and tablet views on
// each of these, against canned data (see fixtures/), and compares
// screenshots with the committed baselines in test/__screenshots__.
import { defineConfig, devices } from "@playwright/test";

// Phones and tablets you actually carry, a small old phone as the worst
// case, the MacBook, and the wall panel's own 1280x800.
const matrix = {
  "iphone-se":        { ...devices["iPhone SE"] },
  "iphone-15":        { ...devices["iPhone 15"] },
  "iphone-15-pro-max": { ...devices["iPhone 15 Pro Max"] },
  "pixel-7":          { ...devices["Pixel 7"] },
  "small-android":    { ...devices["Galaxy S9+"] },
  "ipad-portrait":    { ...devices["iPad (gen 11)"] },
  "ipad-landscape":   { ...devices["iPad (gen 11) landscape"] },
  "android-tablet":   { ...devices["Galaxy Tab S4"] },
  "macbook-air":      { ...devices["Desktop Safari"], viewport: { width: 1440, height: 900 } },
  "desktop-chrome":   { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
  "desktop-firefox":  { ...devices["Desktop Firefox"], viewport: { width: 1280, height: 800 } },
  // The Frameo frame: 1280x800 landscape, touch, an old Android WebView.
  "wall-panel":       { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, hasTouch: true },
};

const fixtureEnv = {
  NODE_OPTIONS: "--no-warnings", HUB_FIXTURES: "1", HUB_ADMIN_TOKEN: "test-token",
  TZ: "Africa/Johannesburg", HUB_FIXTURE_NOW: "2026-12-24T10:00:00+02:00",
};

export default defineConfig({
  testDir: "test/e2e",
  snapshotPathTemplate: "test/__screenshots__/{projectName}/{testFilePath}/{arg}{ext}",
  fullyParallel: true,
  workers: process.env.CI ? 2 : 1,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  expect: { toHaveScreenshot: { maxDiffPixelRatio: 0.01, animations: "disabled" } },
  use: { baseURL: "http://127.0.0.1:8180", serviceWorkers: "block", trace: "off", reducedMotion: "reduce", timezoneId: "Africa/Johannesburg", locale: "en-ZA" },
  projects: Object.entries(matrix).map(([name, use]) => ({ name, use })),
  // Two hubs on canned data. The clock is pinned (and the timezone set) so
  // the calendar, weather, history and timer screenshots are identical on every
  // run; test/e2e/helpers.js pins the browser to the same moment.
  webServer: [
    {
      command: "node server/index.js",
      url: "http://127.0.0.1:8180/api/health",
      reuseExistingServer: !process.env.CI,
      env: { ...fixtureEnv, HUB_LAN_PORT: "8180", HUB_PUBLIC_PORT: "8181" },
    },
    // The same hub with the optional admin app on its public port (what a
    // Pangolin-fronted install turns on). Only used by public-admin.spec.js.
    {
      command: "node server/index.js",
      url: "http://127.0.0.1:8182/api/health",
      reuseExistingServer: !process.env.CI,
      env: { ...fixtureEnv, HUB_LAN_PORT: "8182", HUB_PUBLIC_PORT: "8183", HUB_PUBLIC_ADMIN: "1" },
    },
    // A third hub for the lockout test only (it locks the whole hub for five minutes).
    {
      command: "node server/index.js",
      url: "http://127.0.0.1:8184/api/health",
      reuseExistingServer: !process.env.CI,
      env: { ...fixtureEnv, HUB_LAN_PORT: "8184", HUB_PUBLIC_PORT: "8185" },
    },
  ],
});
