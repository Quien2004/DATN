import test from "node:test";
import assert from "node:assert/strict";
import { aqiHourLabel } from "../assistant/shared.mjs";
import {
  todayView,
  hourLabel,
  hourQuestion,
  nightAt,
  answerAqi,
} from "../today.mjs";
import { defaults, forecastAqi, hr, minute, reply } from "../air.mjs";

const now = Date.parse("2026-12-28T01:26:00+07:00");
const iso = (time) => new Date(time).toISOString();
const origin = now - 25 * minute;
const forecasts = Array.from({ length: 24 }, (_, i) => ({
  time: iso(origin + (1 + i) * hr),
  horizon: i + 1,
  origin: iso(origin),
  issued: iso(origin + 4 * minute),
  pm: 15,
  band: [61, 66, 65, 52, 68, 60, 53, 52][i] ?? (i === 12 ? 43 : 70),
}));
const data = {
  forecasts,
  latest: { time: iso(now - minute), pm25: 15 },
  hourly: { time: iso(origin - hr), aqi: 55 },
};
const view = (overrides = {}) =>
  todayView({ data, now, ...overrides }, defaults);

test("NowCast labels the last complete hour separately from recent readings", () => {
  const at = Date.parse("2026-12-28T12:54:00+07:00");
  const hourly = { time: "2026-12-28T04:00:00Z", aqi: 78 };
  const latest = { time: iso(at - minute), pm25: 55.28, temp: 24.8, hum: 58 };
  const snapshot = { ...data, hourly, latest };
  const live = todayView({ data: snapshot, now: at }, defaults);
  assert.equal(live.aqi, 150);
  assert.equal(live.temp, 24.8);
  assert.equal(live.hum, 58);
  assert.match(
    reply("AQI hiện tại?", snapshot, defaults, at).text,
    /12:53.*150/,
  );
  const stale = todayView({ data: snapshot, now: at + 2 * minute }, defaults);
  assert.deepEqual([stale.aqi, stale.temp, stale.hum], [null, null, null]);
  assert.equal(aqiHourLabel(hourly.time, at), "11:00–12:00");
  assert.match(
    reply("NowCast hiện tại?", snapshot, defaults, at).text,
    /11:00–12:00.*78/,
  );
  assert.equal(
    aqiHourLabel("2026-12-31T16:00:00Z", Date.parse("2026-12-31T17:20:00Z")),
    "23:00 31/12–00:00 01/01",
  );
});

test("AQI hiện tại lấy từ trạm, AQI mỗi giờ lấy đúng mốc dự báo kể cả khi chỉ số bằng 0", () => {
  const latest = { ...data.latest, pm25: 0, temp: 0, hum: 0 };
  const v = view({
    data: {
      ...data,
      latest,
      forecasts: forecasts.map((f) => ({
        ...f,
        band: { 5: 57, 6: 59 }[f.horizon] ?? f.band,
      })),
    },
  });
  assert.equal(v.aqi, 0);
  assert.equal(v.aqiTime, latest.time);
  assert.equal(v.temp, 0);
  assert.equal(v.hum, 0);
  assert.equal(view().aqi, 62);
  assert.deepEqual(v.hours.slice(4, 6).map(forecastAqi), [57, 59]);
  for (const pm25 of [null, -1, NaN]) {
    const missing = view({
      data: { ...data, latest: { ...latest, pm25, temp: 99, hum: 101 } },
    });
    assert.equal(missing.aqi, null);
    assert.equal(missing.temp, null);
    assert.equal(missing.hum, null);
    assert.equal(missing.aqiTime, null);
    assert.equal(missing.hours.length, 24);
  }
});

test("Màn hình và trợ lý chọn cùng giờ ít bụi, mặc định không đọc thông số cảm biến", () => {
  const v = view();
  assert.equal(v.status, "Trung bình");
  assert.equal(v.hours.length, 24);
  assert.equal(hourLabel(v.best.time, false), "14h");
  const answer = reply("Giờ nào ít bụi nhất?", data, defaults, now);
  assert.equal(answer.facts.bestTime, v.best.time);
  assert.deepEqual(answerAqi(answer, false), { label: "14:01", value: 43 });
  assert.match(answer.facts.brief, /14:01/);
  for (const message of [
    answer.facts.brief,
    reply("Đi bộ bây giờ có ổn không?", data, defaults, now).facts.brief,
  ])
    assert.doesNotMatch(message, /AQI|µg|PM2|PM10/);
});

test("Chạm vào giờ nào thì hỏi đúng ngày và phút đó, kể cả qua nửa đêm", () => {
  for (const en of [false, true]) {
    const p = { ...defaults, en };
    for (const f of [forecasts[4], forecasts[22], forecasts[23]]) {
      const answer = reply(hourQuestion(f, now, p), data, p, now);
      assert.equal(answer.facts.requestedTime, f.time);
      assert.equal(answer.facts.issued, f.issued);
      assert.ok(answer.facts.brief);
      assert.equal(answerAqi(answer, en).value, forecastAqi(f));
    }
  }
  assert.ok(nightAt(now));
  assert.equal(nightAt(forecasts[4].time), false);
});

test("Không xếp hạng dữ liệu cũ hoặc mất kết nối, không tự điền giờ thiếu", () => {
  for (const v of [
    view({ error: true }),
    view({ now: now + 3 * hr }),
    view({ data: null }),
  ]) {
    assert.equal(v.best, null);
    assert.equal(v.hours.length, 0);
    assert.equal(v.index, -1);
    assert.equal(v.aqi, null);
    assert.equal(v.aqiTime, null);
  }
  assert.equal(
    view({ data: { ...data, forecasts: forecasts.slice(0, 1) } }).best,
    null,
  );
  const partial = view({
    data: { ...data, forecasts: forecasts.filter((f) => f.horizon !== 3) },
  });
  assert.equal(partial.hours.length, 23);
  assert.equal(partial.hours[2].horizon, 4);
});

test("Cảnh báo bụi hiện tại ưu tiên hơn mức theo giờ", () => {
  const spike = view({ dust: { status: "alert", spike: true } });
  assert.equal(spike.status, "Bụi tăng nhanh");
  assert.equal(spike.best, null);
  const high = { ...forecasts[0], band: 160 };
  assert.equal(
    view({ data: { ...data, forecasts: [high, ...forecasts.slice(1)] } })
      .warning.time,
    high.time,
  );
});
