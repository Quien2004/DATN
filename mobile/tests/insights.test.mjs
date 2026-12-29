import test from "node:test";
import assert from "node:assert/strict";
import {
  rangeFor,
  warnings,
  upcoming,
  exposure,
  exposureSummary,
  planComparison,
  rankPlans,
} from "../insights.mjs";
import { hr, minute, defaults, reply } from "../air.mjs";
import { reconcileAlerts } from "../forecastAlerts.mjs";

const now = Date.parse("2026-12-27T21:00:00+07:00");
const stamp = (h) => new Date(now + h * hr).toISOString();
function station(bands) {
  return {
    latest: { time: stamp(0), pm25: 10 },
    forecasts: bands.map((band, i) => ({
      band,
      horizon: i + 1,
      time: stamp(i + 1),
      issued: stamp(0),
      origin: stamp(0),
      pm: 10 + i,
      native: true,
    })),
  };
}

test("Alert only above 100, once per episode, one to three hours ahead", () => {
  const d = station([100, 101, 120, 55, 130]);
  assert.deepEqual(
    warnings(d, now).map((w) => w.at),
    [now, now + 2 * hr],
  );
  assert.equal(warnings(station([110]), now)[0].at, now);
  assert.equal(upcoming(d, now + 16 * minute).length, 0);
  d.latest.time = stamp(3);
  assert.deepEqual(warnings(d, now + 3 * hr), []);
});

test("Planner checks end point across midnight and excludes missing hours", () => {
  const d = station([60, 90, 42, 48, 55]);
  const plans = rankPlans(d, now, "22:00", "02:00", 40);
  assert.equal(plans[0].time, now + 3 * hr);
  assert.equal(plans[0].peak, 48);
  assert.equal(rankPlans(d, now, "20:00", "02:00", 40)[0].time, now + 3 * hr);
  d.forecasts.splice(2, 1);
  assert.deepEqual(rankPlans(d, now, "23:00", "01:00", 90), []);
  assert.deepEqual(rankPlans(d, now, "23:00", "23:20", 40), []);
});

test("Completed outings and manual logs only count a shared minute once", () => {
  const plans = [
    [-1500, 75],
    [-60, 30],
    [-45, 30],
    [-10, 20],
    [30, 15],
  ].map(([start, duration]) => ({ target: now + start * minute, duration }));
  const report = exposureSummary(
    plans,
    [{ start: now - 20 * minute, end: now }],
    [
      [now - minute, 16],
      [now - 30 * minute, 24],
      [now - 80 * minute, 50],
    ],
    now,
  );
  assert.equal(report.planned, 60);
  assert.equal(report.logged, 20);
  assert.equal(report.total, 75);
  assert.equal(report.pastMinutes, 120);
  assert.equal(report.measured, 2);
  assert.equal(report.mean, 20);
  assert.equal(exposureSummary(plans, [], [], now).mean, null);
});
test("A 40-minute activity compares two hourly forecasts, not just departure", () => {
  const data = station([61, 63, 63, 73, 78]);
  const plan = { target: now + hr - minute, duration: 40 };
  const best = rankPlans(data, now, "21:59", "01:59", 40, plan.target)[0];
  assert.deepEqual(
    best.readings.map((r) => r.aqi),
    [61, 63],
  );
  assert.equal(planComparison(data, now, plan, best).improvement, 0);
  const cleaner = station([61, 63, 50, 55, 73]);
  const option = rankPlans(cleaner, now, "21:59", "01:59", 40, plan.target)[0];
  assert.equal(planComparison(cleaner, now, plan, option).improvement, 8);
});

test("Phone refresh replaces revised warnings and leaves independent reminders intact", async () => {
  const scheduled = new Map([["outing", {}]]);
  const storage = new Map();
  let count = 0;
  const N = {
    SchedulableTriggerInputTypes: { DATE: "date" },
    getAllScheduledNotificationsAsync: () =>
      [...scheduled.keys()].map((identifier) => ({ identifier })),
    cancelScheduledNotificationAsync: (id) => scheduled.delete(id),
    scheduleNotificationAsync: (notification) => {
      count++;
      scheduled.set(notification.identifier, notification);
      return notification.identifier;
    },
  };
  const S = {
    getItem: (k) => storage.get(k),
    setItem: (k, v) => storage.set(k, v),
    removeItem: (k) => storage.delete(k),
  };
  const update = (band, enabled = true) =>
    reconcileAlerts(N, S, station([30, 40, 50, band]), enabled, false, now);
  await update(115);
  await update(115);
  assert.equal(count, 1);
  assert.equal([...scheduled.values()][1].trigger.date.getTime(), now + hr);
  await update(130);
  assert.equal(count, 2);
  assert.match([...scheduled.values()][1].content.body, /130/);
  await update(80);
  assert.deepEqual([...scheduled.keys()], ["outing"]);
  await update(110);
  await update(110, false);
  assert.deepEqual([...scheduled.keys()], ["outing"]);
});

test("Reference interval uses the selected horizon and enough observations", () => {
  const d = station([60, 65]);
  d.quality = { 1: { samples: 30, p90: 12 }, 2: { samples: 29, p90: 3 } };
  assert.deepEqual(rangeFor(d, d.forecasts[0]), { low: 0, high: 22, n: 30 });
  assert.equal(rangeFor(d, d.forecasts[1]), null);
});

test("Diary excludes gaps, duplicate readings and the end of the interval", () => {
  const history = [
    [now - 3 * minute, 10],
    [now - minute, 20],
    [now - minute, 20],
    [now, 70],
  ];
  const row = exposure(history, now, 3);
  assert.equal(row.n, 2);
  assert.equal(row.mean, 15);
  assert.equal(row.integral, 0.5);
  assert.equal(exposure([], now, 3), null);
});

test("Retrieval uses sources, binds the current forecast and respects priority intents", () => {
  const d = station([65]);
  d.forecasts[0].shap = { base: 8, effects: { pm25: 2 } };
  const ask = (text) => reply(text, d, defaults, now);
  assert.match(ask("SHAP là gì?").text, /mobile_shap.py/);
  assert.match(ask("SHAP là gì?").text, /pm25 \+2.00/);
  assert.match(ask("Khoảng dự báo tính thế nào?").text, /mobile_read.py/);
  assert.match(ask("NowCast là gì?").text, /src\/qc.py/);
  assert.equal(ask("Không thở được, SHAP là gì?").kind, "urgent");
  assert.doesNotMatch(ask("So sánh 22h và 23h").text, /Nguồn ·/);
});
