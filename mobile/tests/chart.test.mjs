import test from "node:test";
import assert from "node:assert/strict";
import { chartRows } from "../chart.mjs";
const start = Date.parse("2026-12-29T00:00:00+07:00"),
  hour = 3600000,
  now = start + 8 * hour;
const point = (h) => ({
  time: new Date(start + h * hour).toISOString(),
  band: 65,
});
test("separate measured hours, gaps and future forecasts", () => {
  const rows = chartRows(
    start,
    now,
    [
      [start + 60000, 55.17, 149, 130],
      [start + now, 5, 28, null],
      [now, 40, 112, null],
    ],
    [point(3), point(9), point(23), point(24)],
  );
  assert.deepEqual(rows, [
    {
      time: start + 60000,
      measured: true,
      pm: 55.17,
      band: 149,
      predicted: 130,
    },
    point(9),
    point(23),
  ]);
});
test("only show data in the selected Vietnam day", () => {
  const hours = [point(23), point(24), point(28)];
  assert.deepEqual(
    chartRows(start + 24 * hour, now, [], hours),
    hours.slice(1),
  );
  assert.deepEqual(chartRows(start + 48 * hour, now, [], hours), []);
});
