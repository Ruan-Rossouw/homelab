import { expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { mkdirSync } from "node:fs";

// Things that must hold on every device, for every view and state.
export async function looksSane(page, testInfo, name) {
  // Nothing wider than the screen (a sideways scrollbar on a phone).
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(over, "page scrolls sideways").toBeLessThanOrEqual(1);
  // Everything you can tap is big enough for a thumb.
  const small = await page.evaluate(() => [...document.querySelectorAll("button, a, input, [role=button]")]
    .filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return { t: (e.textContent || e.id || e.tagName).trim().slice(0, 30), w: r.width, h: r.height }; })
    .filter((r) => r.h < 44 || r.w < 44));
  expect(small, "tap targets under 44px").toEqual([]);
  // Accessibility basics: contrast, labels, names.
  const a11y = await new AxeBuilder({ page }).disableRules(["region", "landmark-one-main", "page-has-heading-one"]).analyze();
  expect(a11y.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  // Keep every screenshot for the gallery, pass or fail.
  const dir = `gallery/${testInfo.project.name}`;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: `${dir}/${name}.png`, fullPage: true });
}
