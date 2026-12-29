import test from "node:test";
import assert from "node:assert/strict";
import {
  clock,
  reply,
  defaults,
  parseTime,
  clean,
  nextTime,
  outlook,
} from "../air.mjs";
const now = Date.parse("2026-12-22T15:10:00+07:00");
const station = {
  latest: { time: "2026-12-22T08:07:00Z", pm25: 18 },
  hourly: { time: "2026-12-22T07:00:00Z", aqi: 72 },
  forecasts: [
    { time: "2026-12-22T11:02:00Z", pm: 41, horizon: 3 },
    { time: "2026-12-22T14:02:00Z", pm: 16, horizon: 6 },
  ].map((f) => ({
    ...f,
    origin: "2026-12-22T08:02:00Z",
    issued: "2026-12-22T08:05:00Z",
  })),
};
const ask = (text, p = defaults) => reply(text, station, p, now);
test("Giờ Việt Nam và ngày kế tiếp", () => {
  assert.equal(parseTime(clean("6 giờ chiều")), "18:00");
  assert.equal(parseTime(clean("21h30")), "21:30");
  assert.equal(clock(now), "15:10");
  assert.equal(nextTime("07:00", now), Date.parse("2026-12-23T07:00:00+07:00"));
});
test("Gợi ý đổi giờ khi có mốc ít bụi hơn", () => {
  const a = ask("6 giờ chiều chạy bộ 40 phút có ổn không?", {
    ...defaults,
    sensitive: true,
  });
  assert.match(a.text, /21:02/);
  assert.match(a.text, /ho hoặc/);
  assert.match(ask("Nếu đi đón con thì sao?", a.context).text, /chờ trong nhà/);
  assert.match(ask("19:30 thì sao?", a.context).text, /Chưa có dự báo/);
  assert.equal(ask("Không khí bây giờ?", a.context).context.time, "18:00");
});
test("Không dùng dữ liệu cũ hay thiếu để tư vấn", () => {
  assert.match(reply("chạy bộ bây giờ", null, defaults, now).text, /Chưa có/);
  assert.match(
    reply("chạy bộ bây giờ", station, defaults, now + 900000).text,
    /Chưa có/,
  );
  assert.equal(outlook(station, now + 7200000).points.length, 0);
  assert.match(
    reply("khó thở nghiêm trọng", null, defaults, now).text,
    /khẩn cấp/,
  );
});
test("Không tự điền mốc dự báo", () => {
  assert.match(ask("Dự báo 19:30 bao nhiêu?").text, /Chưa có/);
  assert.match(ask("Dự báo 18:00 bao nhiêu?").text, /AQI 115/);
});
