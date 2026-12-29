import test from "node:test";
import assert from "node:assert/strict";
import { defaults, reply, hr, minute, clock } from "../air.mjs";

const now = Date.parse("2026-12-27T23:30:00+07:00");
const stamp = (h) => new Date(now - 28 * minute + h * hr).toISOString();
const station = {
  latest: { time: new Date(now - minute).toISOString(), pm25: 14 },
  hourly: { time: stamp(-1), aqi: 64 },
  forecasts: Array.from({ length: 24 }, (_, i) => ({
    origin: stamp(0),
    issued: stamp(0),
    time: stamp(i + 1),
    horizon: i + 1,
    native: true,
    pm: 10 + i,
    band: [25, 80, 64, 81, 79, 88, 48, 90, 52, 53, 68, 78][i] ?? 70,
    shap: { effects: { pm25: i + 1, temp: -0.5 } },
  })),
  quality: { 7: { samples: 45, p90: 3 } },
};
const ask = (q, context = defaults, data = station) =>
  reply(q, data, context, now);

test("Tomorrow morning, then SHAP and interval use the same selected forecast", () => {
  const a = ask("Sáng mai giờ nào ít bụi nhất?");
  assert.equal(clock(a.facts.bestTime), "06:02");
  const b = ask("Vì sao?", a.context);
  assert.match(b.text, /06:02.*28\/12/);
  assert.match(b.text, /PM2.5 gần nhất.*\+7,0/);
  assert.equal(b.chips[0], "Sai số thế nào?");
  const c = ask(b.chips[0], b.context);
  assert.match(c.text, /13,0–19,0/);
  assert.doesNotMatch(ask("Vì sao?", defaults).text, /SHAP/);
  assert.match(ask("7h", ask("Sai số thế nào?").context).text, /30 cặp/);
});

test("Follow-up chooses only between the two compared hours", () => {
  const a = ask("So sánh 7h và 9h");
  const b = ask("Vậy chọn giờ nào?", a.context);
  assert.match(b.text, /09:02.*37 điểm.*07:02/);
  assert.equal(b.context.time, "09:02");
  assert.match(ask("Tại sao?", b.context).text, /09:02.*AQI 53/);
});

test("Flexible schedule checks a full window instead of using the minimum instant", () => {
  const a = ask("Chạy bộ 40p từ 6h đến 9h");
  assert.equal(a.facts.forecastKind, "window");
  assert.equal(a.facts.peak, 53);
  assert.match(a.text, /08:02–08:42/);
  assert.equal(a.context.duration, 40);
  assert.match(ask("6 giờ rưỡi chạy bộ dc ko?").text, /06:30/);
  assert.match(ask("Còn 9g?", a.context).text, /40 phút.*09:02/);
});

test("A three-hour outlook is separate from historical trends", () => {
  const a = ask("AQI 3 giờ tới?");
  assert.deepEqual(
    a.facts.points.map((p) => clock(p.time)),
    ["00:02", "01:02", "02:02"],
  );
  const q = "Bụi 3 giờ qua tăng hay giảm?";
  assert.match(ask(q).text, /Chưa đủ số đo/);
  const history = Array.from({ length: 180 }, (_, i) => [
    now - (180 - i) * minute,
    i < 90 ? 10 : 15,
  ]);
  assert.match(
    ask(q, defaults, { ...station, history }).text,
    /tăng 5,0.*3 giờ/,
  );
  assert.match(ask("Không khí bây giờ?").text, /AQI ước tính 60/);
  assert.match(ask("Độ ẩm 3 giờ qua?").text, /chỉ có lịch sử PM2.5/);
  assert.match(ask("AQI 8h tối?").text, /20:02/);
});

test("No explanation for a different issue when a forecast is missing", () => {
  const ctx = ask("Dự báo 6h30?").context;
  assert.match(ask("Tại sao?", ctx).text, /mấy giờ/);
  const old = ask("AQI lúc 9h?").context;
  assert.match(
    reply("Có chắc không?", station, old, now + 3 * hr).text,
    /đã cũ/,
  );
  assert.equal(ask("không thở được, tại sao?", old).kind, "urgent");
});
