import test from "node:test";
import assert from "node:assert/strict";
import {
  defaults,
  reply,
  outlook,
  rule,
  confidence,
  slotAt,
  limited,
} from "../air.mjs";

const now = Date.parse("2026-12-24T08:10Z");
const iso = (n) => new Date(n).toISOString();
const f = (offset, h, pm) => ({
  time: iso(slotAt(now, offset) + 120000),
  origin: iso(slotAt(now, offset - h) + 120000),
  issued: iso(slotAt(now, offset - h) + 300000),
  horizon: h,
  pm,
  band: pm > 35 ? 120 : 72,
  native: true,
});
const d = {
  latest: { time: iso(now - 120000), pm25: 18, temp: 28, hum: 85 },
  hourly: { time: iso(slotAt(now, -1)), aqi: 82 },
  forecasts: [
    f(3, 24, 20),
    f(6, 6, 16),
    f(3, 3, 41),
    f(1, 3, 12),
    f(1, 1, 18),
    f(2, 3, 88),
    f(24, 24, 21),
  ],
};
const ask = (q, c = defaults) => reply(q, d, c, now);
test("Lời vừa nói ưu tiên hơn vai trò trước đó", () => {
  const a = ask("18:00 chạy bộ 40 phút", {
    ...defaults,
    group: "work",
    flex: false,
  });
  assert.doesNotMatch(a.text, /giữa ca/);
  assert.match(a.text, /21:02/);
  assert.doesNotMatch(ask("đón con thì sao", a.context).text, /dời sang/);
  assert.match(ask("Dự báo nhiệt độ 18h?").text, /chỉ dự báo AQI/);
});
test("Các kỳ hạn cùng gốc, không lấp giờ thiếu từ bản cũ", () => {
  const { timeline } = outlook(d, now);
  assert.equal(timeline.length, 24);
  assert.equal(timeline[0].horizon, 1);
  assert.equal(timeline[1], null);
  assert.equal(timeline[2].pm, 41);
  assert.equal(timeline[23].horizon, 24);
  assert.equal(confidence(d, timeline[2], now, false), "Chưa đủ đối chiếu");
});
test("Hỏi liên tiếp, chuyển chủ đề, trở lại kế hoạch", () => {
  const run = ask("18 giờ mình chạy bộ 40 phút");
  const pickup = ask("Nếu phải đón con thì sao?", run.context);
  assert.match(pickup.text, /chờ trong nhà/);
  assert.doesNotMatch(pickup.text, /40 phút|dời sang/);
  const missing = ask("19:30 thì sao?", pickup.context);
  assert.match(missing.text, /Chưa có dự báo sát 19:30/);
  assert.match(ask("Nhiệt độ?", missing.context).text, /28,0/);
  assert.match(ask("Độ ẩm?", missing.context).text, /85,0/);
  assert.match(
    ask("Vì sao bụi ảnh hưởng đến tôi?", missing.context).text,
    /Bụi mịn/,
  );
  assert.doesNotMatch(
    ask("Tôi thích đọc sách", pickup.context).text,
    /Đón con/,
  );
});
test("Hỏi ca làm, tiết học, nhóm nhạy cảm, ngoại ngữ", () => {
  const shift = ask(
    "Khi nào bụi cao nhất trong ca?",
    ask("18h chạy bộ").context,
  );
  assert.match(shift.text, /bắt đầu/);
  assert.match(ask("16h đến 22h", shift.context).text, /cao nhất.*18:02/);
  assert.match(ask("Tiết 3 học ngoài sân được không?").text, /Tiết học/);
  assert.match(
    ask("Is it OK to cycle this afternoon?").text,
    /point|available/,
  );
  assert.equal(limited(defaults), true);
  assert.equal(limited({ ...defaults, distance: "1,5" }), false);
  assert.notEqual(rule(1, { group: "senior" }), rule(1, { group: "healthy" }));
});

test("24 independent horizons keep their precise target minutes across midnight", () => {
  const forecasts = Array.from({ length: 24 }, (_, index) =>
    f(index + 1, index + 1, index + 1),
  );
  const { timeline } = outlook(
    { ...d, forecasts: [...forecasts.reverse(), f(1, 6, 123)] },
    now,
  );
  assert.deepEqual(
    timeline.map((x) => x.pm),
    Array.from({ length: 24 }, (_, i) => i + 1),
  );
  const afterFirst = Date.parse(timeline[0].time) + 60000;
  const later = outlook({ ...d, forecasts }, afterFirst);
  assert.equal(later.timeline[0].horizon, 1);
  assert.equal(later.slots[0].horizon, 2);
  assert.match(reply("+1h đi bộ?", { ...d, forecasts }, defaults, afterFirst).text, /đã qua/);
  for (const row of timeline)
    assert.equal(
      Date.parse(row.time) - Date.parse(row.origin),
      row.horizon * 3600000,
    );
  assert.match(
    reply("+17h bao nhiêu?", { ...d, forecasts }, defaults, now).text,
    /AQI 72/,
  );
});
