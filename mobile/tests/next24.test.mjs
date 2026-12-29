import test from "node:test";
import assert from "node:assert/strict";
import { next24Hours, clock, date, hr } from "../air.mjs";
const origin = Date.parse("2026-12-26T08:01:00+07:00");
const iso = (t) => new Date(t).toISOString();
const forecasts = Array.from({ length: 24 }, (_, i) => ({
  origin: iso(origin),
  issued: iso(origin + 240000),
  time: iso(origin + (i + 1) * hr),
  horizon: i + 1,
  pm: i + 10,
  band: 42,
}));
test("24 giờ tới tính từ 17:42, không giữ dự báo đã qua hay đổi kỳ hạn của mô hình", () => {
  const now = Date.parse("2026-12-26T17:42:00+07:00");
  const hours = next24Hours({ forecasts }, now);
  assert.equal(hours.length, 24);
  assert.equal(hours[0].start, now);
  assert.equal(hours[23].end, now + 24 * hr);
  assert.equal(clock(hours[0].forecast.time), "18:01");
  assert.equal(hours[0].forecast.horizon, 10);
  assert.equal(clock(hours[6].forecast.time), "00:01");
  assert.equal(date(hours[6].forecast.time), "27/12");
  assert.equal(hours[14].forecast.horizon, 24);
  assert.ok(hours.slice(15).every((h) => h.forecast === null));
});
test("Loại đúng mốc đã đến hạn, để trống giờ bị thiếu và tự dịch khi thời gian trôi", () => {
  const d = { forecasts: forecasts.filter((f) => f.horizon !== 3) };
  const a = next24Hours(d, origin + hr);
  assert.equal(a[0].forecast.horizon, 2);
  assert.equal(a[1].forecast, null);
  assert.equal(a[2].forecast.horizon, 4);
  assert.equal(next24Hours(d, origin + 2 * hr)[0].forecast, null);
  assert.equal(next24Hours(null, origin).length, 24);
  assert.ok(next24Hours(d, origin + 24 * hr).every((h) => !h.forecast));
});
