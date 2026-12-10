import { test } from "node:test";
import assert from "node:assert/strict";
import { computeFit } from "./fit.js";

test("the 1280x800 kiosk is untouched, and so is anything close to it", () => {
  for (const [w, h] of [[1280, 800], [1280, 752], [1280, 720], [1366, 768], [1400, 900]]) {
    const f = computeFit(w, h);
    assert.equal(f.identity, true, `${w}x${h}`);
    assert.equal(f.scale, 1);
    assert.equal(f.narrow, false);
  }
});

test("smaller landscape screens shrink to a box of at least 1280x740", () => {
  const t = computeFit(1024, 768);
  assert.equal(t.narrow, false);
  assert.ok(t.width >= 1279 && t.height >= 739);
  const p = computeFit(844, 390);
  assert.ok(p.width >= 1279 && p.height >= 739);
  assert.ok(p.scale < 0.6);
  const small = computeFit(1280, 699); // just under the kiosk's height: shrink a touch
  assert.ok(small.scale < 1 && small.scale > 0.9);
});

test("big screens scale up to a box of at least 1280x740", () => {
  const f = computeFit(1920, 1080);
  assert.ok(f.scale > 1.4 && f.scale < 1.6);
  assert.ok(f.width >= 1279 && f.height >= 739);
});

test("portrait screens get the narrow layout in a box of at least 720x1100", () => {
  for (const [w, h] of [[390, 844], [768, 1024], [1080, 1920]]) {
    const f = computeFit(w, h);
    assert.equal(f.narrow, true, `${w}x${h}`);
    assert.equal(f.identity, false);
    assert.ok(f.width >= 719 && f.height >= 1099, `${w}x${h} -> ${f.width}x${f.height}`);
  }
});

test("a near-square screen is treated as landscape", () => {
  const f = computeFit(1000, 1020);
  assert.equal(f.narrow, false);
  assert.ok(f.width >= 1279);
});
