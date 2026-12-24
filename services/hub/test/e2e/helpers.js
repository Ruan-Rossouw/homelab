import { expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdirSync } from "node:fs";

export const PUBLIC = "http://127.0.0.1:8181";
export const TOKEN = "test-token";

// Axe: no serious or critical violations (contrast, labels, names).
export async function axeClean(page) {
  const a11y = await new AxeBuilder({ page }).disableRules(["region", "landmark-one-main", "page-has-heading-one"]).analyze();
  expect(a11y.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
}

// Things that must hold on every device, for every view and state.
export async function looksSane(page, testInfo, name) {
  // Nothing wider than the screen (a sideways scrollbar on a phone).
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "page scrolls sideways").toBeLessThanOrEqual(1);
  // Everything you can tap is big enough for a thumb.
  const small = await page.evaluate(() => [...document.querySelectorAll("button, a, input, [role=button]")]
    .filter((e) => e.offsetParent !== null || getComputedStyle(e).position === "fixed")
    .filter((e) => { const s = getComputedStyle(e); return s.visibility !== "hidden" && s.display !== "none" && e.getClientRects().length; })
    .map((e) => { const r = e.getBoundingClientRect(); return { t: (e.textContent || e.id || e.tagName).trim().slice(0, 30), w: r.width, h: r.height }; })
    .filter((r) => r.h < 44 || r.w < 44));
  expect(small, "tap targets under 44px").toEqual([]);
  await axeClean(page);
  // Keep every screenshot for the gallery, pass or fail.
  const dir = `gallery/${testInfo.project.name}`;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}

// Open an admin tab on the LAN listener and sign in with the test token.
export async function signIn(page, path = "/#house", scenario = "on-grid") {
  const [p, hash] = path.split("#");
  await page.goto(`${p}?scenario=${scenario}${hash ? "#" + hash : ""}`);
  await page.fill("#tk", TOKEN);
  await page.click("#login-submit");
}

export const isPhone = (page) => (page.viewportSize()?.width ?? 1024) < 768;

// A screenshot of the whole page as it looks when you scroll to the end: the
// viewport grows to the page height so the fixed tab bar sits at the bottom
// (a plain fullPage shot would paste it over the middle of the content).
export async function snap(page, name) {
  const vp = page.viewportSize();
  const h = await page.evaluate(() => Math.ceil(document.documentElement.scrollHeight));
  if (h > vp.height) {
    await page.setViewportSize({ width: vp.width, height: h });
    await page.waitForTimeout(250);
  }
  await expect(page).toHaveScreenshot(name);
  if (h > vp.height) await page.setViewportSize(vp);
}
