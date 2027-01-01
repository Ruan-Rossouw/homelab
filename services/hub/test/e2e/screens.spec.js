import { test, expect, authed, go, ready, layoutProblems, junk, axeClean, snap, only, visit, detail, master, LOGIC } from "./helpers.js";
import { SCREENS } from "./screens.js";

// Every tab and every detail screen: on all devices it fits, can be tapped and
// shows real values; on one phone and one desktop it also passes axe in light
// and dark.
for (const [tab, list] of Object.entries(SCREENS)) {
  test(`${tab}: every screen fits, is tappable and shows real values`, async ({ page }) => {
    test.setTimeout(180000);
    const bad = {};
    await authed(page, list[0]);
    for (const path of list) {
      await go(page, path);
      const pane = path.includes("/") ? detail(page) : master(page);
      const p = [...await layoutProblems(page), ...await junk(page)];
      const text = await pane.innerText();
      if (/There is no such screen|not there any more|is not here|not on the (list|calendar) any more|Try again/.test(text)) p.push(`broken screen: ${text.slice(0, 120)}`);
      if (p.length) bad[path] = p;
    }
    expect(bad).toEqual({});
  });

  for (const scheme of ["light", "dark"]) {
    test(`${tab}: axe on every screen, ${scheme}`, async ({ page }, testInfo) => {
      only(testInfo, ...LOGIC);
      test.setTimeout(240000);
      await page.emulateMedia({ colorScheme: scheme });
      await authed(page, list[0]);
      for (const path of list) {
        await go(page, path);
        await axeClean(page, path);
      }
    });
  }
}

// Baselines: the five tabs, the cut, two detail screens and the signed-out view.
const SHOTS = [
  ["today", "today"], ["today-cut", "today", "off-grid"], ["power", "power"], ["control", "control"], ["plan", "plan"], ["system", "system"],
  ["metric-battery", "power/soc"], ["outage", "power/outage/cut-1797956400"],
];
for (const [name, path, scenario] of SHOTS) {
  test(`looks: ${name}`, async ({ page }, testInfo) => {
    await authed(page, path, scenario);
    await page.waitForTimeout(400);
    await ready(page);
    await snap(page, testInfo, name);
  });
}
test("looks: signed out in a power cut", async ({ page }, testInfo) => {
  await visit(page, "", "off-grid");
  await expect(master(page)).toContainText("25 °C");
  await snap(page, testInfo, "signed-out-cut");
});
