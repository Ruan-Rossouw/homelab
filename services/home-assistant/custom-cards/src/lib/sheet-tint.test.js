import { test } from "node:test";
import assert from "node:assert/strict";
import { sheetTint } from "./sheet-tint.js";

test("sheetTint follows the artwork palette", () => {
  const t = sheetTint("music", [[200, 100, 50], [100, 100, 100], [0, 0, 255]]);
  assert.equal(t.bg, "rgba(84,42,21,0.95)");
  assert.equal(t.glass, "rgba(100,50,25,0.6)");
  assert.match(t.full, /^radial-gradient\(.*linear-gradient\(160deg, rgb\(68,34,17\) 0%, rgb\(46,46,46\) 100%\)$/);
  assert.ok(t.dim && t.shadow);
});

test("sheetTint keeps defaults without a palette or for scenes with no colours of their own", () => {
  assert.equal(sheetTint("music", null), null);
  assert.equal(sheetTint("away", [[1, 2, 3]]), null);
  assert.equal(sheetTint("cinema", null), null);
  for (const scene of ["day", "morning", "outage"]) {
    const t = sheetTint(scene);
    assert.ok(t.glass.startsWith("rgba(") && t.full.startsWith("linear-gradient"));
  }
});

test("day sheets follow the live sky when its colours are given", () => {
  const t = sheetTint("day", null, [[10, 20, 30], [40, 50, 60], [70, 80, 90]]);
  assert.match(t.full, /rgb\(10,20,30\)/);
  assert.match(t.full, /rgb\(70,80,90\)/);
});
