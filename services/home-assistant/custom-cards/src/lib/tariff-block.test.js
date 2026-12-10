import { test } from "node:test";
import assert from "node:assert/strict";
import { computeBlock, computeTransitions, monthWindow } from "./tariff-block.js";

const blocks = [
  { upto: 100, rate: 3.7274 },
  { upto: 400, rate: 4.3622 },
  { upto: 650, rate: 4.7525 },
  { upto: null, rate: 5.1234 },
];

test("computeBlock: first, middle and top block", () => {
  assert.equal(computeBlock(blocks, 0).idx, 1);
  assert.equal(computeBlock(blocks, 100).idx, 1); // strictly past a limit to move up
  const mid = computeBlock(blocks, 250);
  assert.equal(mid.idx, 2);
  assert.equal(mid.left, 150);
  assert.equal(Math.round(mid.progress), 50);
  assert.equal(mid.nextRate, 4.7525);
  const top = computeBlock(blocks, 900);
  assert.equal(top.idx, 4);
  assert.equal(top.left, null);
  assert.equal(top.nextRate, null);
});

test("monthWindow: month of the range's last moment, capped at its end, in the given zone", () => {
  const tz = "Africa/Johannesburg"; // UTC+2, no DST
  const at = (y, m, d) => new Date(Date.UTC(y, m, d) - 2 * 3600e3); // local midnight
  const day = monthWindow(at(2026, 10, 16), tz); // Nov 15 selected
  assert.deepEqual(day.monthStart, at(2026, 10, 1));
  assert.deepEqual(day.upTo, at(2026, 10, 16));
  const month = monthWindow(at(2026, 11, 1), tz); // all of November
  assert.deepEqual(month.monthStart, at(2026, 10, 1));
  assert.deepEqual(month.upTo, at(2026, 11, 1));
  const year = monthWindow(at(2027, 0, 1), tz); // all of 2026 -> December
  assert.deepEqual(year.monthStart, at(2026, 11, 1));
  assert.deepEqual(year.monthEnd, at(2027, 0, 1));
});

test("monthWindow: UTC and a DST zone", () => {
  const utc = monthWindow(new Date(Date.UTC(2026, 11, 5)), "UTC");
  assert.deepEqual(utc.monthStart, new Date(Date.UTC(2026, 11, 1)));
  // New York: March 2026 starts in EST (UTC-5) and ends in EDT (UTC-4).
  const ny = monthWindow(new Date(Date.UTC(2026, 2, 20)), "America/New_York");
  assert.deepEqual(ny.monthStart, new Date(Date.UTC(2026, 2, 1, 5)));
  assert.deepEqual(ny.monthEnd, new Date(Date.UTC(2026, 3, 1, 4)));
});

test("computeTransitions: records when each block was entered", () => {
  const H = 3600e3;
  const pts = [
    { start: 0 * H, change: 60 },
    { start: 1 * H, change: 30 }, // total 90
    { start: 2 * H, change: 20 }, // 110 -> enters block 2 here
    { start: 3 * H, change: 100 }, // 210
    { start: 4 * H, change: 500 }, // 710 -> crosses 400 and 650 in one bucket
  ];
  const t = computeTransitions(pts, blocks);
  assert.deepEqual(
    t.map((x) => [x.block, x.at / H, x.atKwh]),
    [[2, 2, 100], [3, 4, 400], [4, 4, 650]]
  );
  assert.equal(t[0].rate, 4.3622);
});

test("computeTransitions: sums sources per bucket, ignores nulls, handles none", () => {
  const H = 3600e3;
  const t = computeTransitions(
    [
      { start: 0, change: 70 },
      { start: 0, change: 40 }, // second source, same bucket: 110
      { start: H, change: null },
    ],
    blocks
  );
  assert.deepEqual(t.map((x) => x.block), [2]);
  assert.deepEqual(computeTransitions([], blocks), []);
  assert.deepEqual(computeTransitions([{ start: 0, change: 100 }], blocks), []); // not strictly past
});
