import { test, expect, authed, go, visit, only, title } from "./helpers.js";
import { SCREENS } from "./screens.js";

// "Every number is tappable": on the five tabs, any visible text with a digit
// must sit inside something you can press. Detail screens are where you arrive,
// so there the big value, plain facts and notes may stand on their own.
const ALWAYS = "a[href], button, input, select, output, summary, label, header, h2, .sr, svg, .note, .tip, .foot, .countdown, .timer, .pager";
const ON_DETAIL = `${ALWAYS}, .value, .kpis, div.row, .legend, .pager, table, .prose, .days14, .hours`;

async function leftovers(page, selector, allowed) {
  return page.evaluate(([selector, allowed]) => {
    const out = [];
    for (const root of document.querySelectorAll(selector)) {
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = w.nextNode())) {
        const t = n.nodeValue.replace(/\s+/g, " ").trim();
        const el = n.parentElement;
        if (!/\d/.test(t) || !el || !el.getClientRects().length || getComputedStyle(el).visibility === "hidden" || el.closest(allowed)) continue;
        out.push(`${el.tagName.toLowerCase()}.${el.className}: ${t.slice(0, 60)}`);
      }
    }
    return out;
  }, [selector, allowed]);
}

for (const scenario of ["on-grid", "off-grid"]) {
  test(`every number on the five tabs is pressable (${scenario})`, async ({ page }, testInfo) => {
    only(testInfo, "desktop-chrome", "iphone-15");
    const bad = {};
    await authed(page, "today", scenario);
    for (const [tab, list] of Object.entries(SCREENS)) {
      await go(page, list[0]);
      const l = await leftovers(page, ".pane.master", ALWAYS);
      if (l.length) bad[tab] = l;
    }
    expect(bad).toEqual({});
  });
}

test("numbers on detail screens are values, facts or links, never stray text", async ({ page }, testInfo) => {
  only(testInfo, "desktop-chrome");
  test.setTimeout(180000);
  const bad = {};
  await authed(page, "today");
  for (const path of Object.values(SCREENS).flatMap((l) => l.slice(1))) {
    await go(page, path);
    const l = await leftovers(page, ".pane.detail", ON_DETAIL);
    if (l.length) bad[path] = l;
  }
  expect(bad).toEqual({});
});

test("signed out, nothing links into the house", async ({ page }, testInfo) => {
  only(testInfo, "desktop-chrome", "iphone-15");
  await visit(page, "", "off-grid");
  await expect(title(page)).toHaveText("Power cut");
  await expect(page.locator(".deck a")).toHaveCount(0);
  const hrefs = await page.locator("#app a[href]").evaluateAll((a) => a.map((x) => x.getAttribute("href")));
  expect(hrefs.filter((h) => h !== "#/today" && !h.startsWith("#/today/weather"))).toEqual([]);
});

test("the audit itself catches a plain number", async ({ page }, testInfo) => {
  only(testInfo, "desktop-chrome");
  await authed(page, "today");
  await page.waitForLoadState("networkidle"); // a late answer would redraw the planted number away
  await page.evaluate(() => { const p = document.createElement("p"); p.textContent = "Plain 42 W"; document.querySelector(".pane.master .wrap").appendChild(p); });
  expect(await leftovers(page, ".pane.master", ALWAYS)).toEqual(["p.: Plain 42 W"]);
});
