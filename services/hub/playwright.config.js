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
  webServer: {
    command: "node server/index.js",
    url: "http://127.0.0.1:8180/api/health",
    reuseExistingServer: !process.env.CI,
    env: { NODE_OPTIONS: "--no-warnings", HUB_FIXTURES: "1", HUB_ADMIN_TOKEN: "test-token", HUB_LAN_PORT: "8180", HUB_PUBLIC_PORT: "8181" },
  },
});
