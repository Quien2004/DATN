import test from "node:test";
import assert from "node:assert/strict";
import { monthExposure, exposureShade } from "../insights.mjs";
import { calendarMonth } from "../outings.mjs";
import { day, minute } from "../air.mjs";

const first = Date.parse("2026-12-01T00:00:00+07:00");
const plan = (start, duration) => ({
  target: first + start * minute,
  duration,
});
const log = (a, b) => ({ start: first + a * minute, end: first + b * minute });

test("split at Vietnam midnight and count overlaps once across both sources", () => {
  const rows = monthExposure(
    [plan(-30, 60), plan(20, 40), plan(1430, 70)],
    [log(15, 35), log(70, 90), log(1400, 1450)],
    first + 3 * day,
    first,
    31,
  );
  assert.equal(rows[0].total, 120);
  assert.deepEqual(rows[0].intervals, [
    log(0, 60),
    log(70, 90),
    log(1400, 1440),
  ]);
  assert.equal(rows[1].total, 60);
  assert.equal(rows[2].total, 0);
});
test("exclude unfinished plans and future days, update after deletion", () => {
  const items = [plan(30, 60), plan(90, 30), plan(1440, 60)];
  const summary = (list) =>
    monthExposure(list, [], first + 100 * minute, first, 31);
  assert.equal(summary(items)[0].total, 60);
  assert.equal(summary(items)[1].total, 0);
  assert.equal(summary(items.slice(1))[0].total, 0);
});
test("crossing a year boundary allocates minutes to both months", () => {
  const jan = calendarMonth(first, 1);
  const items = [plan(31 * 1440 - 15, 90)];
  const now = first + 32 * day;
  assert.equal(monthExposure(items, [], now, first, 31)[30].total, 15);
  assert.equal(monthExposure(items, [], now, jan.first, jan.days)[0].total, 75);
});
test("duration color thresholds", () => {
  assert.deepEqual(
    [0, 1, 29, 30, 59, 60, 119, 120, 1440].map(exposureShade),
    [0, 1, 1, 2, 2, 3, 3, 4, 4],
  );
});
